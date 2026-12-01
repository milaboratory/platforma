import type { BlockStateOverview, Project } from "@milaboratories/pl-middle-layer";
import { z } from "zod";
import type { ToolContext, ToolRegistrar } from "./types";
import { blockView, isLegacy, modelApiVersionOf, readStorageView } from "./block-storage";
import { readinessOf } from "./block-state";
import { awaitImportsDone } from "./imports";
import { findBlock } from "./readiness";
import { expressionTimeoutText, safeEval } from "./sandbox";
import { awaitBlockSettled, clampWait, pendingOutputKeys, progressReporter } from "./settle";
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

/** The block's overview fields every answer of `await_block_done` carries. */
function blockInfo(block: BlockStateOverview) {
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
  project: Project,
  projectId: string,
  blockId: string,
  status: "NotCalculated" | "Limbo",
) {
  const { block, error } = await findBlock(project, projectId, blockId);
  if (error) return error;
  const state = await project.getBlockState(blockId).getValue();
  return textResult({
    status,
    note: status === "Limbo" ? LIMBO_NOTE : NOT_CALCULATED_NOTE,
    block: blockInfo(block),
    readiness: await readinessOf(project, blockId),
    ...blockView(block, state),
    outputsSettled: pendingOutputKeys(state.outputs).length === 0,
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
        "failed, was stopped, or ran again) returns at once with a `note`; run_block starts it. " +
        "`waitForImports` also waits for the files the block imports (its `imports` summary).",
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
          .default(5000)
          .describe(expressionTimeoutText("transform evaluation", 5000)),
        waitForImports: z
          .boolean()
          .optional()
          .describe(
            "Also wait until the files the block imports are uploaded or indexed (its `imports` " +
              "summary has nothing left to finish), within the same `timeout` (default false).",
          ),
      }),
    },
    async ({ projectId, blockId, timeout, transform, transformTimeout, waitForImports }, call) => {
      return await ctx.withProject(projectId, async (project) => {
        const found = await findBlock(project, projectId, blockId);
        if (found.error) return found.error;
        const initial = found.block.calculationStatus;
        if (initial === "NotCalculated" || initial === "Limbo")
          return await stoppedAnswer(project, projectId, blockId, initial);

        const timeoutMs = clampWait(timeout, AWAIT_DEFAULT_MS, AWAIT_MIN_MS, AWAIT_MAX_MS);
        const settle = await awaitBlockSettled(project, blockId, {
          timeoutMs,
          signal: call?.mcpReq.signal,
          waitForRun: true,
          onProgress: progressReporter(call, "Waiting for the block to finish"),
        });
        ctx.rememberHandles(projectId, settle.state.outputs);

        if (settle.stoppedBy === "block-gone")
          return errorResult(
            `Block ${blockId} was removed from project ${projectId} while waiting.`,
            "Use get_project_overview to list the block ids of the project.",
          );
        if (settle.stoppedBy === "not-calculated")
          return await stoppedAnswer(project, projectId, blockId, "NotCalculated");
        if (settle.stoppedBy === "limbo")
          return await stoppedAnswer(project, projectId, blockId, "Limbo");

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
        let waitedMs = settle.waitedMs;
        if (waitForImports === true) {
          const imports = await awaitImportsDone(project.getBlockState(blockId), {
            timeoutMs: Math.max(0, timeoutMs - settle.waitedMs),
            signal: call?.mcpReq.signal,
            onProgress: progressReporter(call, "Waiting for the block's imports"),
          });
          ctx.rememberHandles(projectId, imports.state.outputs);
          waitedMs += imports.waitedMs;
          if (!imports.done)
            return timedOutResult({
              status: "Done",
              settled: true,
              waitedMs,
              imports: imports.imports,
              hint:
                "The block's run is over but some of its files are still uploading or being " +
                "indexed. Call await_block_done with waitForImports again.",
            });
          state = imports.state;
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
              transformTimeout,
              { narrow: ["outputs"] },
            );
            return textResult({ status: "Done", block: info, result });
          } catch (e: unknown) {
            return transformFailedResult(
              e,
              "Check your JS expression syntax. Available variables: data, outputs, block.",
            );
          }
        }

        return textResult({
          status: "Done",
          block: info,
          waitedMs,
          readiness: await readinessOf(project, blockId),
          ...blockView(block, state),
        });
      });
    },
  );
}
