import type { PlTreeEntry } from "@milaboratories/pl-tree";
import type {
  ComputableCtx,
  ComputableStableDefined,
  ComputableValueOrErrors,
} from "@milaboratories/computable";
import { Computable } from "@milaboratories/computable";
import { constructBlockContext, constructBlockContextArgsOnly } from "./block_ctx";
import type { ProjectStructure } from "../model/project_model";
import { blockArgsAuthorKey, ProjectStructureKey } from "../model/project_model";
import { allBlocks } from "../model/project_model_util";
import { missingBlockReferences } from "../model/args";
import type { BlockReadiness, DerivedArgs, DerivedPrerunArgs } from "../model/args_derivation";
import { BLOCK_STORAGE_FACADE_VERSION } from "@platforma-sdk/model";
import { ifNotUndef } from "../cfg_render/util";
import type { MiddleLayerEnvironment } from "./middle_layer";
import { getBlockPackInfo } from "./util";
import type { AuthorMarker, BlockStateInternalV3 } from "@milaboratories/pl-model-middle-layer";
import { computableFromCfgOrRF } from "./render";
import { resourceIdToString } from "@milaboratories/pl-client";
import { deepFreeze, notEmpty } from "@milaboratories/ts-helpers";
import { extractCodeWithInfo } from "@platforma-sdk/model";
import { getDebugFlags } from "../debug";
import type { BlockId } from "@milaboratories/pl-model-common";

export type BlockParameters = Omit<
  BlockStateInternalV3,
  "outputs" | "navigationState" | "columnLinks"
>;

export function getBlockParameters(
  projectEntry: PlTreeEntry,
  blockId: string,
): Computable<BlockParameters>;
export function getBlockParameters(
  projectEntry: PlTreeEntry,
  blockId: string,
  cCtx: ComputableCtx,
): BlockParameters;
export function getBlockParameters(
  projectEntry: PlTreeEntry,
  blockId: string,
  cCtx?: ComputableCtx,
): BlockParameters | Computable<BlockParameters> {
  if (cCtx === undefined)
    return Computable.make((c) => getBlockParameters(projectEntry, blockId, c), {
      key: `inputs#${resourceIdToString(projectEntry.rid)}#${blockId}`,
    });

  const prj = cCtx.accessor(projectEntry).node();
  const ctx = constructBlockContextArgsOnly(projectEntry, blockId);
  const blockStorageJson = ctx.blockStorage(cCtx);
  // Parse raw storage JSON - UI will derive data using sdk/model
  const blockStorage =
    blockStorageJson !== undefined ? deepFreeze(JSON.parse(blockStorageJson)) : undefined;
  return {
    author: prj.getKeyValueAsJson<AuthorMarker>(blockArgsAuthorKey(blockId)),
    blockStorage,
  };
}

export function blockOutputs(
  projectEntry: PlTreeEntry,
  blockId: string,
  env: MiddleLayerEnvironment,
): ComputableStableDefined<Record<string, ComputableValueOrErrors<unknown>>> {
  const key = "outputs#" + resourceIdToString(projectEntry.rid) + "#" + blockId;
  return Computable.make(
    (c) => {
      if (getDebugFlags().logOutputRecalculations) {
        console.log(
          `blockOutput recalculation : ${key} (${c.changeSourceMarker}; ${c.bodyInvocations} invocations)`,
        );
      }

      const prj = c.accessor(projectEntry).node();
      const ctx = constructBlockContext(projectEntry, blockId);

      return ifNotUndef(getBlockPackInfo(prj, blockId), ({ cfg, bpId, info }) => {
        const outputs: Record<string, Computable<any>> = {};
        for (const [cellId, cellCfg] of Object.entries(cfg.outputs)) {
          const computableOutput = computableFromCfgOrRF(
            env,
            ctx,
            cellCfg,
            extractCodeWithInfo(cfg),
            bpId,
            {},
            info.source,
          );
          outputs[cellId] = Computable.wrapError(computableOutput, 1);
        }
        return outputs;
      });
    },
    { key },
  ).withStableType();
}

/**
 * What keeps a block from running or from being staged, as its model sees its current storage:
 * runs the block's args and prerun args derivations again (nothing is written) and lists the
 * references in the derived args to blocks it cannot read from. `undefined` for a block whose
 * model is not on model API version 2, and while the block pack or storage is not loaded.
 *
 * The computable is lazy: the model runs only when the value is asked for, and again only after
 * the project changed.
 */
export function blockReadiness(
  projectEntry: PlTreeEntry,
  blockId: BlockId,
  env: MiddleLayerEnvironment,
): Computable<BlockReadiness | undefined> {
  return Computable.make(
    (c) => {
      const prj = c.accessor(projectEntry).node();
      const bp = getBlockPackInfo(prj, blockId);
      if (bp === undefined || bp.cfg.modelAPIVersion !== BLOCK_STORAGE_FACADE_VERSION)
        return undefined;
      const storageJson = constructBlockContextArgsOnly(projectEntry, blockId).blockStorage(c);
      if (storageJson === undefined) return undefined;

      const structure = notEmpty(prj.getKeyValueAsJson<ProjectStructure>(ProjectStructureKey));
      const blockIds = [...allBlocks(structure)].map((b) => b.id);
      const args = env.projectHelper.deriveArgsFromStorage(bp.cfg, storageJson);
      const prerun = env.projectHelper.derivePrerunArgsDetailedFromStorage(bp.cfg, storageJson);
      return {
        args: argsReadiness(args),
        prerun: prerunReadiness(prerun),
        missingReferences:
          args.type === "absent" ? [] : missingBlockReferences(args.args, blockId, blockIds),
      } satisfies BlockReadiness;
    },
    { key: `readiness#${resourceIdToString(projectEntry.rid)}#${blockId}` },
  );
}

function argsReadiness(derived: DerivedArgs): BlockReadiness["args"] {
  if (derived.type !== "absent") return { type: derived.type, issues: derived.issues };
  const cause = derived.error.cause;
  return {
    type: "absent",
    error:
      cause instanceof Error ? `${derived.error.message}: ${cause.message}` : derived.error.message,
  };
}

function prerunReadiness(derived: DerivedPrerunArgs): BlockReadiness["prerun"] {
  if (derived.type === "staged") return { type: "staged", issues: derived.issues };
  return derived;
}
