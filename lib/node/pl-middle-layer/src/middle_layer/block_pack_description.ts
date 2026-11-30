import type { BlockKindReference } from "@milaboratories/pl-model-common";
import { extractConfig } from "@platforma-sdk/model";
import type { RelativeContentReader } from "@platforma-sdk/block-tools";
import {
  isFileNotFound,
  KindDeclarationFileName,
  KindParamsDeclarationFileName,
  readFacadeKindDependency,
  resolveFacadeKind,
} from "@platforma-sdk/block-tools";
import type { BlockPackSpecAny } from "../model";
import type { BlockPackPreparer } from "../mutator/block-pack/block_pack";
import type { V2RegistryProvider } from "../block_registry/registry-v2-provider";

/** A TypeScript declaration file of a block kind. */
export interface KindDeclaration {
  /** `params.d.ts` (the params alone) when the kind publishes one, else `kind.d.ts`. */
  fileName: string;
  text: string;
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
  /** The kind's declarations, when {@link declaredKind} has any. */
  declaration?: KindDeclaration;
}

/** Declaration files, the preferred one first. */
const DECLARATION_FILES = [KindParamsDeclarationFileName, KindDeclarationFileName];

async function firstDeclaration(
  read: (fileName: string) => Promise<Buffer | undefined>,
): Promise<KindDeclaration | undefined> {
  for (const fileName of DECLARATION_FILES) {
    const bytes = await read(fileName);
    if (bytes !== undefined) return { fileName, text: bytes.toString("utf8") };
  }
  return undefined;
}

function absentWhenNotFound(reader: RelativeContentReader) {
  return async (fileName: string): Promise<Buffer | undefined> => {
    try {
      return await reader(fileName);
    } catch (e: unknown) {
      if (isFileNotFound(e)) return undefined;
      throw e;
    }
  };
}

async function kindDeclaration(
  registries: V2RegistryProvider,
  spec: BlockPackSpecAny,
  kind: BlockKindReference | undefined,
): Promise<Pick<DescribedBlockPack, "declaredKind" | "declaration">> {
  switch (spec.type) {
    case "from-registry-v2": {
      if (kind === undefined) return {};
      const registry = registries.getRegistry(spec.registryUrl);
      const declaration = await firstDeclaration(
        async (fileName) => await registry.readKindFile(kind, fileName),
      );
      return { declaredKind: kind, declaration };
    }
    case "dev-v2": {
      const dependency = readFacadeKindDependency(spec.folder);
      if (dependency === undefined) return {};
      const resolved = await resolveFacadeKind(spec.folder, dependency.npmName);
      const declaration = await firstDeclaration(absentWhenNotFound(resolved.fileReader));
      return { declaredKind: resolved.ref, declaration };
    }
    default:
      return {};
  }
}

/**
 * Reads what `spec` is: its kind and model API version from the model, and the declarations of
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
