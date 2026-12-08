import { asBlockId, type BlockId } from "@milaboratories/pl-model-common";
import type { BlockReadiness, BlockStateOverview } from "@milaboratories/pl-middle-layer";
import { errorMessage } from "./errors";

/**
 * Where a block stands, from the stored fields of its overview entry only (nothing is run):
 * `running`, `limbo` (its results are from before an upstream changed: an upstream failed, was
 * stopped or ran again), `failed` (the last run, of the current configuration, ended with errors
 * in its outputs), `up-to-date` (results match the configuration), `ready` (can run now),
 * `blocked` (cannot run: its inputs or an upstream are not valid, or a reference is missing).
 * A stale block whose outputs failed is `ready` or `blocked`: the failure is of an older
 * configuration.
 */
export type BlockStatus = "running" | "limbo" | "failed" | "up-to-date" | "ready" | "blocked";

export function blockStatus(
  b: Pick<BlockStateOverview, "calculationStatus" | "stale" | "canRun" | "outputErrors">,
): BlockStatus {
  if (b.calculationStatus === "Running") return "running";
  if (b.calculationStatus === "Limbo") return "limbo";
  if (b.calculationStatus === "Done" && !b.stale) return b.outputErrors ? "failed" : "up-to-date";
  return b.canRun ? "ready" : "blocked";
}

/** What a block's results are when its data, or the data of a block above, changed after its run. */
export const STALE_RESULTS_NOTE =
  "The results are from an earlier configuration: the block's data, or the data of a block " +
  "above, changed after its last run. run_block runs it again.";

/**
 * `{ stale: true, note }` for a block whose run is over but whose results no longer follow its
 * data ({@link STALE_RESULTS_NOTE}); nothing for any other block.
 */
export function staleResults(
  b: Pick<BlockStateOverview, "calculationStatus" | "stale">,
): { stale: true; note: string } | Record<string, never> {
  return b.calculationStatus === "Done" && b.stale ? { stale: true, note: STALE_RESULTS_NOTE } : {};
}

/** One thing that keeps a block from running. */
export type ReadinessBlocker = {
  /**
   * `args`: the block's own model refuses its data (the message is the model's);
   * `missing-reference`: the data refers to a block that is not in the project or not above;
   * `upstream`: a block above cannot run.
   */
  kind: "args" | "missing-reference" | "upstream";
  message: string;
  /** The block a `missing-reference` or `upstream` blocker is about. */
  blockId?: BlockId;
};

/**
 * Whether a block can run, and why not, as per-block tools return it. The messages come from the
 * block's own model (its `args()`, `argsIssues()`, `prerunArgs()` and `prerunArgsIssues()`) and
 * from stored facts of the project (references, the state of the blocks above); the server adds
 * no judgement of its own about the data.
 */
export type Readiness = {
  status: BlockStatus;
  blockers: ReadinessBlocker[];
  /** Warnings the block's model found in its data; they do not keep it from running. */
  warnings: string[];
  /**
   * Whether the block's pre-run (the part of the workflow that runs on every change of the data,
   * before run_block) runs on the current data: `staged`; `skipped` (the model gives no pre-run
   * args), `blocked` (the model found errors) or `failed` (the model threw) mean the pre-run
   * outputs still show an earlier configuration. Absent when the block has no model readiness.
   */
  prerun?: "staged" | "skipped" | "blocked" | "failed";
  /** Why the pre-run does not run on the current data, in the model's words where it has them. */
  prerunReason?: string;
  /**
   * Why the block's model could not tell its readiness (the error of the model's run): the
   * blockers, warnings and pre-run state only the model gives are missing then.
   */
  modelError?: string;
};

/**
 * What the block's model makes of its current data: its readiness (`undefined` while it has
 * none), or the error that kept the model from telling it.
 */
export type ModelReadiness = { model: BlockReadiness | undefined } | { modelError: string };

/** What {@link buildReadiness} reads of a block of the project overview. */
export type ReadinessOverviewBlock = Pick<
  BlockStateOverview,
  | "id"
  | "calculationStatus"
  | "stale"
  | "canRun"
  | "outputErrors"
  | "missingReference"
  | "upstreams"
> & { title?: string; label?: string };

/**
 * Builds the readiness of `block` from its overview entry, the overview entries of the blocks
 * above, and what its model makes of its current data (from the middle layer's
 * `getBlockReadiness`; see {@link ModelReadiness}).
 */
export function buildReadiness(
  block: ReadinessOverviewBlock,
  blocks: readonly ReadinessOverviewBlock[],
  fromModel: ModelReadiness,
): Readiness {
  const model = "model" in fromModel ? fromModel.model : undefined;
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const name = (id: string) => {
    const b = byId.get(id);
    const title = b?.title ?? b?.label;
    return title === undefined ? id : `"${title}" (${id})`;
  };

  const blockers: ReadinessBlocker[] = [];
  const warnings: string[] = [];
  const warn = (message: string) => {
    if (!warnings.includes(message)) warnings.push(message);
  };

  if (model !== undefined) {
    if (model.args.type === "absent") blockers.push({ kind: "args", message: model.args.error });
    else
      for (const issue of model.args.issues)
        if (issue.severity === "error") blockers.push({ kind: "args", message: issue.message });
        else warn(issue.message);

    for (const ref of model.missingReferences)
      blockers.push({
        kind: "missing-reference",
        blockId: ref.blockId,
        message:
          ref.reason === "unknown-block"
            ? `The data refers to block ${ref.blockId}, which is not in the project.`
            : `The data refers to block ${name(ref.blockId)}, which is not above this block.`,
      });
  } else if (block.missingReference) {
    blockers.push({
      kind: "missing-reference",
      message: "The data refers to a block that is not in the project or not above this block.",
    });
  }

  for (const id of block.upstreams) {
    const upstream = byId.get(id);
    if (upstream !== undefined && blockStatus(upstream) === "blocked")
      blockers.push({
        kind: "upstream",
        blockId: asBlockId(id),
        message: `Block ${name(id)} above cannot run; get_block_state on it says why.`,
      });
  }

  const readiness: Readiness = { status: blockStatus(block), blockers, warnings };
  if ("modelError" in fromModel) readiness.modelError = fromModel.modelError;
  if (model !== undefined) {
    const { prerun } = model;
    readiness.prerun = prerun.type;
    if (prerun.type === "blocked" || prerun.type === "failed")
      readiness.prerunReason = prerun.error;
    else if (prerun.type === "skipped")
      readiness.prerunReason = "The block's model gives no pre-run args for this data.";
    if (prerun.type !== "failed")
      for (const issue of prerun.issues) if (issue.severity !== "error") warn(issue.message);
  }
  return readiness;
}

/** What {@link readinessOf} reads of a project; a middle-layer `Project` has it. */
export type ReadinessProject = {
  overview: { getValue(): Promise<{ blocks: ReadinessOverviewBlock[] } | undefined> };
  getBlockReadiness(blockId: BlockId): { getValue(): Promise<BlockReadiness | undefined> };
};

/**
 * The readiness of a block (see {@link Readiness}): the block's overview entry, those of the blocks
 * above, and what its model makes of its current data. `undefined` when the project has no such
 * block. A model that cannot be run leaves out what only the model says, and `modelError` says why.
 */
export async function readinessOf(
  project: ReadinessProject,
  blockId: BlockId,
): Promise<Readiness | undefined> {
  const overview = await project.overview.getValue();
  const block = overview?.blocks.find((b) => b.id === blockId);
  if (overview === undefined || block === undefined) return undefined;
  return buildReadiness(block, overview.blocks, await modelReadinessOf(project, blockId));
}

/**
 * What the block's model makes of its current data, or the error of the model's run when it cannot
 * be run. The model runs on the first ask and again only after the project changed.
 */
export async function modelReadinessOf(
  project: Pick<ReadinessProject, "getBlockReadiness">,
  blockId: BlockId,
): Promise<ModelReadiness> {
  let model: BlockReadiness | undefined;
  try {
    model = await project.getBlockReadiness(blockId).getValue();
  } catch (e: unknown) {
    // The readiness is read alongside what a tool answers: the error goes into it, the answer
    // stands.
    return { modelError: errorMessage(e) };
  }
  return { model };
}
