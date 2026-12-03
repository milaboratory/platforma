import { asBlockId, type BlockId, type ProjectId } from "@milaboratories/pl-model-common";
import type { BlockReadiness, BlockStateOverview } from "@milaboratories/pl-middle-layer";
import { clip } from "./tokens";
import { errorResult } from "./types";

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

/** The most issues (blockers and warnings together) a readiness lists. */
export const MAX_READINESS_ISSUES = 20;

/** The most characters of one readiness message. */
export const READINESS_MESSAGE_CHARS = 500;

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
  /** How many issues were left out past {@link MAX_READINESS_ISSUES}. */
  moreIssues?: number;
};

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
 * above, and what its model makes of its current data (`model`, from the middle layer's
 * `getBlockReadiness`; `undefined` while it has none).
 */
export function buildReadiness(
  block: ReadinessOverviewBlock,
  blocks: readonly ReadinessOverviewBlock[],
  model: BlockReadiness | undefined,
): Readiness {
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
  if (model !== undefined) {
    const { prerun } = model;
    readiness.prerun = prerun.type;
    if (prerun.type === "blocked" || prerun.type === "failed")
      readiness.prerunReason = clip(prerun.error, READINESS_MESSAGE_CHARS);
    else if (prerun.type === "skipped")
      readiness.prerunReason = "The block's model gives no pre-run args for this data.";
    if (prerun.type !== "failed")
      for (const issue of prerun.issues) if (issue.severity !== "error") warn(issue.message);
  }
  return boundIssues(readiness);
}

/** Cuts the messages and keeps at most {@link MAX_READINESS_ISSUES} issues, blockers first. */
function boundIssues(readiness: Readiness): Readiness {
  const total = readiness.blockers.length + readiness.warnings.length;
  const blockers = readiness.blockers
    .slice(0, MAX_READINESS_ISSUES)
    .map((b) => ({ ...b, message: clip(b.message, READINESS_MESSAGE_CHARS) }));
  const warnings = readiness.warnings
    .slice(0, MAX_READINESS_ISSUES - blockers.length)
    .map((w) => clip(w, READINESS_MESSAGE_CHARS));
  const kept = blockers.length + warnings.length;
  return {
    ...readiness,
    blockers,
    warnings,
    ...(kept < total ? { moreIssues: total - kept } : {}),
  };
}

/** The error of a tool given a block id the project does not have. */
export function unknownBlockResult(projectId: ProjectId, blockId: BlockId, nothingChanged = false) {
  return errorResult(
    `Block ${blockId} is not in project ${projectId}.${nothingChanged ? " Nothing was changed." : ""}`,
    "Use get_project_overview to list the block ids of the project.",
  );
}

/** What {@link findBlock} needs of a project. */
export type BlockLookupProject<B extends { id: string }> = {
  overview: { getValue(): Promise<{ blocks: B[] } | undefined> };
};

/**
 * Finds a block in the project overview. A block the project does not have, or a project whose
 * overview is not ready, comes back as the error result to return.
 */
export async function findBlock<B extends { id: string }>(
  project: BlockLookupProject<B>,
  projectId: ProjectId,
  blockId: BlockId,
  options: { nothingChanged?: boolean } = {},
): Promise<{ block: B; error?: undefined } | { block?: undefined; error: ToolErrorResult }> {
  const overview = await project.overview.getValue();
  if (overview === undefined)
    return { error: errorResult("Project overview not available yet. Try again.") };
  const block = overview.blocks.find((b) => b.id === blockId);
  if (block === undefined)
    return { error: unknownBlockResult(projectId, blockId, options.nothingChanged) };
  return { block };
}

type ToolErrorResult = ReturnType<typeof errorResult>;
