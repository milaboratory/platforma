import path from "node:path";
import { pathToFileURL } from "node:url";
import type { BlockKindReference } from "@milaboratories/pl-model-common";
import { extractConfig } from "@platforma-sdk/model";
import type { KindDeclarationFormat } from "@platforma-sdk/block-tools";
import {
  isFileNotFound,
  KindDeclarationFileName,
  kindDeclarationFormat,
  loadPackDescriptionRaw,
  readFacadeKindDependency,
  resolveFacadeKind,
} from "@platforma-sdk/block-tools";
import type { BlockPackSpecAny } from "../model";
import type { BlockPackPreparer } from "../mutator/block-pack/block_pack";
import type { V2RegistryProvider } from "../block_registry/registry-v2-provider";

/** The `kind.d.ts` of a block kind. */
export interface KindDeclaration {
  /**
   * `built` when the file is the declaration kind builds write for agents (it starts with
   * `KindDeclarationMarker`): one file with the kind's own types, importing SDK types. `legacy`
   * for a file built before, with every dependency inlined.
   */
  format: KindDeclarationFormat;
  text: string;
  /** Where the file is: its registry URL, or a `file:` URL for a dev block. */
  url: string;
}

/** What a block pack is, read without adding it to a project. */
export interface DescribedBlockPack {
  /** The kind the block's model was compiled against; absent for a block that declares none. */
  kind?: BlockKindReference;
  /** The block API version of the model. */
  modelAPIVersion: number;
  /**
   * The kind {@link declaration} was looked up for. For a dev block it is the kind package the
   * block folder depends on, which can differ from {@link kind} until the model is rebuilt.
   * Absent when no declaration could be looked up: a block without a kind, or a spec type with
   * no kind files (only `from-registry-v2` and `dev-v2` have them).
   */
  declaredKind?: BlockKindReference;
  /** The `kind.d.ts` of {@link declaredKind}, when it has one. */
  declaration?: KindDeclaration;
  /**
   * The homepage the block names in its meta (`url`). Read only for a `legacy`
   * {@link declaration}, where it is where to look for the params; absent when the block names
   * none or its meta could not be read.
   */
  homepage?: string;
}

function declarationOf(bytes: Buffer, url: string): KindDeclaration {
  const text = bytes.toString("utf8");
  return { format: kindDeclarationFormat(text), text, url };
}

/** `undefined` when `read` fails: a missing homepage leaves only a pointer out. */
async function optional<T>(read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read();
  } catch {
    return undefined;
  }
}

async function kindDeclaration(
  registries: V2RegistryProvider,
  spec: BlockPackSpecAny,
  kind: BlockKindReference | undefined,
): Promise<Pick<DescribedBlockPack, "declaredKind" | "declaration" | "homepage">> {
  switch (spec.type) {
    case "from-registry-v2": {
      if (kind === undefined) return {};
      const registry = registries.getRegistry(spec.registryUrl);
      const bytes = await registry.readKindFile(kind, KindDeclarationFileName);
      if (bytes === undefined) return { declaredKind: kind };
      const declaration = declarationOf(bytes, registry.kindFileUrl(kind, KindDeclarationFileName));
      if (declaration.format === "built") return { declaredKind: kind, declaration };
      const homepage = await optional(async () => await registry.getBlockHomepage(spec.id));
      return { declaredKind: kind, declaration, ...(homepage !== undefined ? { homepage } : {}) };
    }
    case "dev-v2": {
      const dependency = readFacadeKindDependency(spec.folder);
      if (dependency === undefined) return {};
      const resolved = await resolveFacadeKind(spec.folder, dependency.npmName);
      let bytes: Buffer;
      try {
        bytes = await resolved.fileReader(KindDeclarationFileName);
      } catch (e: unknown) {
        if (isFileNotFound(e)) return { declaredKind: resolved.ref };
        throw e;
      }
      const declaration = declarationOf(
        bytes,
        pathToFileURL(path.join(resolved.distDir, KindDeclarationFileName)).toString(),
      );
      if (declaration.format === "built") return { declaredKind: resolved.ref, declaration };
      const homepage = await optional(
        async () => (await loadPackDescriptionRaw(spec.folder)).meta.url,
      );
      return {
        declaredKind: resolved.ref,
        declaration,
        ...(homepage !== undefined ? { homepage } : {}),
      };
    }
    default:
      return {};
  }
}

/**
 * Reads what `spec` is: its kind and model API version from the model, and the `kind.d.ts` of
 * its kind from the registry (`from-registry-v2`) or the kind package of the block folder
 * (`dev-v2`).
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
    modelAPIVersion: extractConfig(container).modelAPIVersion,
    ...(await kindDeclaration(registries, spec, kind)),
  };
}
