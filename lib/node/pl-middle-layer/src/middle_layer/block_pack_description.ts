import path from "node:path";
import { pathToFileURL } from "node:url";
import type { BlockKindReference } from "@milaboratories/pl-model-common";
import {
  isFileNotFound,
  KindContractFileName,
  KindDeclarationFileName,
  loadPackDescriptionRaw,
  readFacadeKindDependency,
  resolveFacadeKind,
} from "@platforma-sdk/block-tools";
import type { BlockPackSpecAny } from "../model";
import type { BlockPackPreparer } from "../mutator/block-pack/block_pack";
import type { V2RegistryProvider } from "../block_registry/registry-v2-provider";

/** The `contract.d.ts` of a block kind: the declaration of its params agents read. */
export interface KindDeclaration {
  text: string;
  /** Where the file is: its registry URL, or a `file:` URL for a dev block. */
  url: string;
}

/** What a block pack is, read without adding it to a project. */
export interface DescribedBlockPack {
  /** The kind the block's model was compiled against; absent for a block that declares none. */
  kind?: BlockKindReference;
  /**
   * The kind {@link declaration} was looked up for. For a dev block it is the kind package the
   * block folder depends on, which can differ from {@link kind} until the model is rebuilt.
   * Absent when no declaration could be looked up: a block without a kind, or a spec type with
   * no kind files (only `from-registry-v2` and `dev-v2` have them).
   */
  declaredKind?: BlockKindReference;
  /** The `contract.d.ts` of {@link declaredKind}, when it has one. */
  declaration?: KindDeclaration;
  /**
   * A {@link declaredKind} without a `contract.d.ts` was built before kinds carried one: the URL
   * of the `kind.d.ts` it was published with, when it has one.
   */
  legacyDeclarationUrl?: string;
  /**
   * The homepage the block names in its meta (`url`). Read only when there is no
   * {@link declaration}, as where to look for the params; absent when the block names none or
   * its meta could not be read.
   */
  homepage?: string;
}

/** `undefined` when `read` fails: a missing homepage leaves only a pointer out. */
async function optional<T>(read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read();
  } catch {
    return undefined;
  }
}

/** The files of one kind version, wherever they are, and the block's homepage. */
type KindFiles = {
  /** The file's bytes; `undefined` when the version has no such file. */
  read(fileName: string): Promise<Buffer | undefined>;
  url(fileName: string): string;
  homepage(): Promise<string | undefined>;
};

/** The `contract.d.ts` of a kind; without one, where its older declarations are. */
async function declarationOf(
  declaredKind: BlockKindReference,
  files: KindFiles,
): Promise<
  Pick<DescribedBlockPack, "declaredKind" | "declaration" | "legacyDeclarationUrl" | "homepage">
> {
  const contract = await files.read(KindContractFileName);
  if (contract !== undefined)
    return {
      declaredKind,
      declaration: { text: contract.toString("utf8"), url: files.url(KindContractFileName) },
    };
  const legacy = await files.read(KindDeclarationFileName);
  const homepage = await optional(files.homepage);
  return {
    declaredKind,
    ...(legacy !== undefined ? { legacyDeclarationUrl: files.url(KindDeclarationFileName) } : {}),
    ...(homepage !== undefined ? { homepage } : {}),
  };
}

async function kindDeclaration(
  registries: V2RegistryProvider,
  spec: BlockPackSpecAny,
  kind: BlockKindReference | undefined,
): Promise<Omit<DescribedBlockPack, "kind">> {
  switch (spec.type) {
    case "from-registry-v2": {
      if (kind === undefined) return {};
      const registry = registries.getRegistry(spec.registryUrl);
      return await declarationOf(kind, {
        read: async (fileName) => await registry.readKindFile(kind, fileName),
        url: (fileName) => registry.kindFileUrl(kind, fileName),
        homepage: async () => await registry.getBlockHomepage(spec.id),
      });
    }
    case "dev-v2": {
      const dependency = readFacadeKindDependency(spec.folder);
      if (dependency === undefined) return {};
      const resolved = await resolveFacadeKind(spec.folder, dependency.npmName);
      return await declarationOf(resolved.ref, {
        read: async (fileName) => {
          try {
            return await resolved.fileReader(fileName);
          } catch (e: unknown) {
            if (isFileNotFound(e)) return undefined;
            throw e;
          }
        },
        url: (fileName) => pathToFileURL(path.join(resolved.distDir, fileName)).toString(),
        homepage: async () => (await loadPackDescriptionRaw(spec.folder)).meta.url,
      });
    }
    default:
      return {};
  }
}

/**
 * Reads what `spec` is: its kind from the model, and the `contract.d.ts` of its kind from the
 * registry (`from-registry-v2`) or the kind package of the block folder (`dev-v2`).
 *
 * @throws when the model cannot be read; `RegistryReadError` when a kind file is there but
 *   cannot be read; for `dev-v2`, when the kind package is declared but not built
 */
export async function describeBlockPack(
  preparer: Pick<BlockPackPreparer, "getBlockConfigContainer">,
  registries: V2RegistryProvider,
  spec: BlockPackSpecAny,
): Promise<DescribedBlockPack> {
  const container = await preparer.getBlockConfigContainer(spec);
  const kind = container.kind;
  return {
    kind,
    ...(await kindDeclaration(registries, spec, kind)),
  };
}
