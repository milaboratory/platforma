import type { BlockReadiness, BlockStateOverview } from "@milaboratories/pl-middle-layer";
import { z } from "zod";
import type { AuthorMarker, ToolContext, ToolRegistrar } from "./types";
import { blockView, isLegacy, modelApiVersionOf, readStorageView } from "./block-storage";
import { readinessOf } from "./block-state";
import { awaitImportsDone } from "./imports";
import { findBlock, staleResults } from "./readiness";
import { expressionTimeoutText, safeEval } from "./sandbox";
import {
  awaitBlockSettled,
  clampWait,
  pendingOutputKeys,
  progressReporter,
  type SettleStateComputable,
  type WaitContext,
} from "./settle";
import { errorResult, hints, textResult, timedOutResult, transformFailedResult } from "./types";

/**
 * The default wait of `await_block_done`, in milliseconds: under the 60 s after which common MCP
 * clients give up on a request (D-018).
 */
export const AWAIT_DEFAULT_MS = 50_000;
/** The shortest wait `await_block_done` takes. */
export const AWAIT_MIN_MS = 1_000;
/** The longest wait `await_block_done` takes, for clients whose request timeout is that long. */
export const AWAIT_MAX_MS = 600_000;

/** Default timeout of a `transform` of `await_block_done`, in milliseconds. */
const DEFAULT_TRANSFORM_TIMEOUT = 5000;

/** What a block in limbo means, and what brings it back. */
export const LIMBO_NOTE =
  "The block is in limbo: its results are from before a block above it changed. That happens " +
  "when a block above failed or was stopped, and also when a block above was run again: a run " +
  "of an upstream block moves the settled blocks below it to limbo. run_block on this block " +
  "runs it again, together with the stale blocks above it.";

/** What a block that is not calculated means. */
export const NOT_CALCULATED_NOTE =
  "The block has not been run, or its run was reset before it finished. There is nothing to " +
  "wait for: run_block starts it, then call await_block_done again.";

/** What `await_block_done` reads of a block of the project overview. */
export type AwaitOverviewBlock = Pick<
  BlockStateOverview,
  | "id"
  | "title"
  | "label"
  | "calculationStatus"
  | "canRun"
  | "stale"
  | "outputErrors"
  | "missingReference"
  | "upstreams"
  | "featureFlags"
>;

/** What `await_block_done` reads of a block state. */
export type AwaitBlockState = {
  author?: AuthorMarker | undefined;
  outputs?: Record<string, unknown> | undefined;
  blockStorage: unknown;
};

/** What `await_block_done` needs of a project; a middle-layer `Project` has it. */
export type AwaitProject = {
  overview: { getValue(): Promise<{ blocks: AwaitOverviewBlock[] } | undefined> };
  getBlockState(blockId: string): SettleStateComputable<AwaitBlockState> & {
    getValue(): Promise<AwaitBlockState>;
  };
  getBlockReadiness(blockId: string): { getValue(): Promise<BlockReadiness | undefined> };
};

/** Input of {@link awaitBlockDone}: the arguments of `await_block_done`. */
export type AwaitInput = {
  projectId: string;
  blockId: string;
  timeout?: number;
  transform?: string;
  transformTimeout?: number;
  waitForImports?: boolean;
};

/** The block's overview fields every answer of `await_block_done` carries. */
function blockInfo(block: AwaitOverviewBlock) {
  return {
    id: block.id,
    title: block.title ?? block.label,
    calculationStatus: block.calculationStatus,
    canRun: block.canRun,
    stale: block.stale,
    outputErrors: block.outputErrors,
  };
}

/** The answer for a block whose status ends the wait without results: not calculated, in limbo. */
async function stoppedAnswer(
  project: AwaitProject,
  projectId: string,
  blockId: string,
  status: "NotCalculated" | "Limbo",
  waitedMs: number,
) {
  const { block, error } = await findBlock(project, projectId, blockId);
  if (error) return error;
  const state = await project.getBlockState(blockId).getValue();
  return textResult({
    status,
    note: status === "Limbo" ? LIMBO_NOTE : NOT_CALCULATED_NOTE,
    block: blockInfo(block),
    waitedMs,
    readiness: await readinessOf(project, blockId),
    ...blockView(block, state),
    outputsSettled: pendingOutputKeys(state.outputs).length === 0,
  });
}

/**
 * Waits for a block's run to finish and its outputs to settle, and with `waitForImports` for its
 * files to upload; returns the result of `await_block_done`. One clock and one progress reporter
 * run across both waits, so the progress a client sees only grows. A block that was never run or
 * is in limbo has no run to wait for, but its imports are still waited for when asked: its
 * pre-run may be uploading files. `onOutputs` is told about every block state's outputs read.
 */
export async function awaitBlockDone(
  project: AwaitProject,
  input: AwaitInput,
  options: { call?: WaitContext; onOutputs?: (outputs: unknown) => void } = {},
) {
  const { projectId, blockId, transform, waitForImports } = input;
  const { call } = options;
  const found = await findBlock(project, projectId, blockId);
  if (found.error) return found.error;

  const timeoutMs = clampWait(input.timeout, AWAIT_DEFAULT_MS, AWAIT_MIN_MS, AWAIT_MAX_MS);
  const start = Date.now();
  const report = progressReporter(call, "Waiting for the block to finish");
  const progress = (message: string) =>
    report === undefined ? undefined : () => report(Date.now() - start, timeoutMs, message);
  const signal = call?.mcpReq.signal;

  /** Waits for the block's imports with what is left of the time; `undefined` when they are in. */
  const importsLeft = async (status: string) => {
    const imports = await awaitImportsDone(project.getBlockState(blockId), {
      timeoutMs: Math.max(0, timeoutMs - (Date.now() - start)),
      signal,
      onProgress: progress("Waiting for the block's imports"),
    });
    options.onOutputs?.(imports.state.outputs);
    if (imports.done) return { state: imports.state };
    return {
      result: timedOutResult({
        status,
        settled: status === "Done",
        waitedMs: Date.now() - start,
        imports: imports.imports,
        hint:
          (status === "Done"
            ? "The block's run is over but some of its files "
            : "The block has not run; some of the files its data names ") +
          "are still uploading or being indexed. Call await_block_done with waitForImports again.",
      }),
    };
  };

  const stopped = async (status: "NotCalculated" | "Limbo") => {
    if (waitForImports === true) {
      const left = await importsLeft(status);
      if (left.result !== undefined) return left.result;
    }
    return await stoppedAnswer(project, projectId, blockId, status, Date.now() - start);
  };

  const initial = found.block.calculationStatus;
  if (initial === "NotCalculated" || initial === "Limbo") return await stopped(initial);

  const settle = await awaitBlockSettled(project, blockId, {
    timeoutMs,
    signal,
    waitForRun: true,
    onProgress: progress("Waiting for the block to finish"),
  });
  options.onOutputs?.(settle.state.outputs);

  if (settle.stoppedBy === "block-gone")
    return errorResult(
      `Block ${blockId} was removed from project ${projectId} while waiting.`,
      "Use get_project_overview to list the block ids of the project.",
    );
  if (settle.stoppedBy === "not-calculated") return await stopped("NotCalculated");
  if (settle.stoppedBy === "limbo") return await stopped("Limbo");

  if (!settle.settled)
    return timedOutResult({
      status: settle.calculationStatus ?? "Unknown",
      settled: false,
      waitedMs: settle.waitedMs,
      pendingOutputs: settle.pendingOutputs,
      ...(settle.waitingOn !== undefined ? { waitingOn: settle.waitingOn } : {}),
      runningUpstreams: settle.runningUpstreams,
      hint:
        settle.stoppedBy === "upstream-running" && settle.waitingOn !== undefined
          ? `The outputs wait for block ${settle.waitingOn} above, which is running: ` +
            "await_block_done on it, then on this block."
          : settle.calculationStatus === "Running"
            ? "Not finished: the block is still running. Call await_block_done again."
            : "Not finished: some outputs are still computing. Call await_block_done again.",
    });

  let state = settle.state;
  if (waitForImports === true) {
    const left = await importsLeft("Done");
    if (left.result !== undefined) return left.result;
    state = left.state;
  }

  const { block, error } = await findBlock(project, projectId, blockId);
  if (error) return error;
  const info = blockInfo(block);

  if (transform) {
    const legacy = isLegacy(modelApiVersionOf(block, state.blockStorage));
    try {
      const result = await safeEval(
        transform,
        {
          data: legacy ? undefined : readStorageView(state.blockStorage).data,
          outputs: state.outputs,
          block: info,
        },
        input.transformTimeout ?? DEFAULT_TRANSFORM_TIMEOUT,
        { narrow: ["outputs"] },
      );
      return textResult({ status: "Done", block: info, ...staleResults(block), result });
    } catch (e: unknown) {
      return transformFailedResult(
        e,
        "Check your JS expression syntax. Available variables: data, outputs, block.",
      );
    }
  }

  return textResult({
    status: "Done",
    ...staleResults(block),
    block: info,
    waitedMs: Date.now() - start,
    readiness: await readinessOf(project, blockId),
    ...blockView(block, state),
  });
}

export function registerAwaitTools(server: ToolRegistrar, ctx: ToolContext): void {
  server.registerTool(
    "await_block_done",
    {
      title: "Wait for Block",
      annotations: hints.read,
      description:
        "Wait for a block's run to finish and its outputs to settle. Returns the block status " +
        "and the block view of get_block_state (data, plugins, output summary, readiness). Use " +
        "`transform` to extract specific data server-side on completion.\n\n" +
        `Waits up to \`timeout\` (default ${AWAIT_DEFAULT_MS} ms, under the 60 s after which ` +
        "most clients give up; raise it only when your client waits longer). A wait that runs " +
        "out is not an error: `{ timedOut: true, status, pendingOutputs, waitingOn?, " +
        "runningUpstreams }`, the block is not finished: call again. A block that was never run " +
        "(status NotCalculated) or is in limbo (results from before a block above changed: it " +
        "failed, was stopped, or ran again) returns with a `note`; run_block starts it. A " +
        "block whose results are from an earlier configuration (its data, or the data of a " +
        "block above, changed after the run) is Done with `stale: true` and a `note`. " +
        "`waitForImports` also waits for the files the block imports (its `imports` summary), " +
        "for a block that has not run too: its pre-run uploads the files its data names.",
      inputSchema: z.object({
        projectId: z.string().describe("Project ID"),
        blockId: z.string().describe("Block ID to wait for"),
        timeout: z
          .number()
          .optional()
          .default(AWAIT_DEFAULT_MS)
          .describe(
            `The longest wait in ms (default ${AWAIT_DEFAULT_MS}, from ${AWAIT_MIN_MS} to ` +
              `${AWAIT_MAX_MS}).`,
          ),
        transform: z
          .string()
          .optional()
          .describe(
            "JS expression evaluated server-side when block completes. " +
              "Available variables: `data` (block data), `outputs` (raw outputs), `block` (status info). " +
              "Omit for default concise summary.",
          ),
        transformTimeout: z
          .number()
          .optional()
          .default(DEFAULT_TRANSFORM_TIMEOUT)
          .describe(expressionTimeoutText("transform evaluation", DEFAULT_TRANSFORM_TIMEOUT)),
        waitForImports: z
          .boolean()
          .optional()
          .describe(
            "Also wait until the files the block imports are uploaded or indexed (its `imports` " +
              "summary has nothing left to finish), within the same `timeout` (default false).",
          ),
      }),
    },
    async (input, call) => {
      return await ctx.withProject(input.projectId, (project) =>
        awaitBlockDone(project, input, {
          call,
          onOutputs: (outputs) => ctx.rememberHandles(input.projectId, outputs),
        }),
      );
    },
  );
}
