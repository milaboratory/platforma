import { isAnyLogHandle } from "@milaboratories/pl-model-common";
import type { AnyLogHandle, BlockId, LogsDriver, ProjectId } from "@milaboratories/pl-model-common";
import { z } from "zod";
import { isPlainObject } from "@milaboratories/helpers";
import type { Tool } from "./define";
import { defineTool } from "./define";
import { projectIdInput, blockIdInput } from "./ids";
import type { ToolContext } from "./context";
import { hints } from "./hints";
import { refusalResult, textResult } from "./results";
import { type BlockLookupProject, findBlock } from "./block-lookup";
import { errorMessage, requireCallback } from "./errors";
import { type PageBounds, page, pagingArgs } from "./paging";

/** The logs one get_block_logs call reads: each log is up to `lines` lines, so few fit. */
const LOGS_PAGE: PageBounds = { defaultLimit: 10, maxLimit: 100 };

/** How deep into an output value log handles are looked for. */
const MAX_DEPTH = 8;

/** The most arrays and objects of one output walked when looking for log handles. */
export const MAX_NODES = 20_000;

/** One log a block's outputs carry. */
export type LogEntry = {
  /** The output that carries the log handle. */
  outputKey: string;
  /**
   * Where in the output's value: the key of a `{ data: [{ key, value }] }` entry (a sample, a
   * run), or the keys and indices leading to the handle; empty for a handle that is the value.
   */
  path: string[];
  handle: AnyLogHandle;
};

/** The key a log is given in the result: the output key, then its path, joined by `/`. */
export function logKey(entry: Pick<LogEntry, "outputKey" | "path">): string {
  return [entry.outputKey, ...entry.path].join("/");
}

/** The log handles of a block's outputs, and the outputs whose walk stopped at a limit. */
export type FoundLogs = { entries: LogEntry[]; cutOutputs: string[] };

/**
 * Finds every log handle in a block's outputs (output key → `{ok, value}`), in output order:
 * the value itself, an entry of a `{ data: [{ key, value }] }` map (named by its key), or any
 * other place in arrays and objects. Failed outputs, entries that are not objects and keys that
 * are not arrays are passed over. The walk of each output stops at {@link MAX_DEPTH} and at
 * {@link MAX_NODES} arrays and objects; values that cannot hold a handle (numbers, other strings)
 * are not counted. An output whose walk stopped is in `cutOutputs`.
 */
export function collectLogHandles(outputs: Record<string, unknown>): FoundLogs {
  const entries: LogEntry[] = [];
  const cutOutputs: string[] = [];
  let nodes = 0;
  let cut = false;

  const walk = (outputKey: string, v: unknown, path: string[], depth: number): void => {
    if (isAnyLogHandle(v)) {
      entries.push({ outputKey, path, handle: v });
      return;
    }
    const isArray = Array.isArray(v);
    if (!isArray && !isPlainObject(v)) return;
    if (++nodes > MAX_NODES || depth > MAX_DEPTH) {
      cut = true;
      return;
    }
    if (isArray) {
      v.forEach((item, i) => walk(outputKey, item, [...path, String(i)], depth + 1));
      return;
    }
    for (const [key, item] of Object.entries(v)) {
      if (key === "data" && Array.isArray(item)) {
        item.forEach((entry, i) => {
          if (isPlainObject(entry) && Array.isArray(entry.key))
            walk(outputKey, entry.value, [...path, ...entry.key.map(String)], depth + 1);
          else walk(outputKey, entry, [...path, "data", String(i)], depth + 1);
        });
      } else walk(outputKey, item, [...path, key], depth + 1);
    }
  };

  for (const [outputKey, output] of Object.entries(outputs)) {
    if (!isPlainObject(output) || output.ok !== true) continue;
    nodes = 0;
    cut = false;
    walk(outputKey, output.value, [], 0);
    if (cut) cutOutputs.push(outputKey);
  }
  return { entries, cutOutputs };
}

/** What the result says of outputs whose walk stopped at a limit. */
export function cutNote(cutOutputs: string[]): string {
  const [noun, verb, owner] =
    cutOutputs.length > 1 ? ["Outputs", "are", "their"] : ["Output", "is", "its"];
  return (
    `${noun} ${cutOutputs.join(", ")} ${verb} too large or too deep to search whole: some of ` +
    `${owner} logs may be missed.`
  );
}

/**
 * The last `lines` lines of each log of `entries`, by {@link logKey}. A log that cannot be read is
 * in `readErrors` with the error, not among the logs.
 */
export async function readLogs(
  logDriver: Pick<LogsDriver, "lastLines">,
  entries: readonly LogEntry[],
  lines: number,
): Promise<{ logs: Record<string, string>; readErrors: Record<string, string> }> {
  const logs: Record<string, string> = {};
  const readErrors: Record<string, string> = {};
  for (const entry of entries) {
    const key = logKey(entry);
    try {
      const response = await logDriver.lastLines(entry.handle, lines);
      logs[key] = response.shouldUpdateHandle
        ? "[log handle stale — block may still be running, retry later]"
        : new TextDecoder().decode(response.data);
    } catch (err: unknown) {
      // A log that cannot be read is said apart from the logs, not given as one.
      readErrors[key] = errorMessage(err);
    }
  }
  return { logs, readErrors };
}

/** What get_block_logs reads of a project; a middle-layer `Project` has it. */
export type BlockLogsProject = BlockLookupProject<{ id: string }> & {
  getBlockState(blockId: BlockId): { getValue(): Promise<{ outputs?: Record<string, unknown> }> };
};

/** The input of get_block_logs, without the project. */
export type BlockLogsInput = {
  blockId: BlockId;
  lines: number;
  sampleId?: string;
  limit?: number;
  offset?: number;
};

/**
 * get_block_logs on one project: the log handles of the block's outputs (see
 * {@link collectLogHandles}), those of `sampleId` when given, one page of them read with
 * `logDriver` (see {@link readLogs}).
 */
export async function blockLogsResult(
  project: BlockLogsProject,
  projectId: ProjectId,
  input: BlockLogsInput,
  logDriver: () => Pick<LogsDriver, "lastLines">,
) {
  const { blockId, lines, sampleId, limit, offset } = input;
  const { refusal: notFound } = await findBlock(project, projectId, blockId);
  if (notFound) return refusalResult(notFound);
  const state = await project.getBlockState(blockId).getValue();
  if (!state.outputs)
    return refusalResult(
      "no-outputs",
      "Block has no outputs yet.",
      "The block may not have been run. Use get_project_overview to check its calculationStatus, then run_block if needed.",
    );

  // Scan all outputs for log handles (log+ready:// or log+live://)
  const { entries: logEntries, cutOutputs } = collectLogHandles(state.outputs);

  if (logEntries.length === 0) {
    return refusalResult(
      "no-logs",
      "No log handles found in block outputs." +
        (cutOutputs.length > 0 ? ` ${cutNote(cutOutputs)}` : ""),
      "This block may not produce logs, or it hasn't run yet. Use get_block_outputs to inspect available output types.",
    );
  }

  const { items, ...paging } = page(
    sampleId
      ? logEntries.filter((e) => e.path.includes(sampleId) || e.outputKey === sampleId)
      : logEntries,
    { limit, offset },
    LOGS_PAGE,
  );
  const { logs: results, readErrors } = await readLogs(logDriver(), items, lines);

  return textResult(
    {
      logs: results,
      ...(Object.keys(readErrors).length > 0 ? { readErrors } : {}),
      ...paging,
      ...(cutOutputs.length > 0 ? { note: cutNote(cutOutputs) } : {}),
    },
    {
      hint:
        "Ask for less: fewer `lines`, a smaller `limit` with `offset` to page, or " +
        "`sampleId` for one sample's log.",
    },
  );
}

export function logTools(ctx: ToolContext): Tool[] {
  return [
    defineTool({
      name: "get_block_logs",
      title: "Get Block Logs",
      hints: hints.read,
      description:
        "Read execution logs for a block. Finds the log handles in the block's outputs (an " +
        "output that is a log, or holds logs per sample or run, at any depth) and reads them, " +
        `${LOGS_PAGE.defaultLimit} logs at a time. Result: \`{ logs, readErrors?, total, offset, ` +
        "hasMore }`, `logs` keyed `<output key>/<sample or run id>` (the output key alone for an " +
        "output that is one log); `readErrors` gives, by the same key, why a log could not be " +
        "read; page with `offset` and `limit`.",
      input: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID"),
        lines: z.number().optional().default(100).describe("Number of lines per log (default 100)"),
        sampleId: z
          .string()
          .optional()
          .describe(
            "Only the logs of this sample or run id, or of this output key (reads all if omitted)",
          ),
        ...pagingArgs("logs", LOGS_PAGE),
      }),
      handler: async ({ projectId, ...input }) =>
        await ctx.withProject(projectId, (project) =>
          blockLogsResult(project, projectId, input, () => ctx.requireMl().driverKit.logDriver),
        ),
    }),
    defineTool({
      name: "get_app_log",
      title: "Get Application Log",
      hints: hints.read,
      description: "Read recent lines from the application log. Useful for debugging errors.",
      input: z.object({
        lines: z.number().optional().default(50).describe("Number of lines to return (default 50)"),
        search: z.string().optional().describe("Filter lines containing this substring"),
      }),
      handler: async ({ lines, search }) => {
        const readAppLog = requireCallback(
          ctx.callbacks,
          "readAppLog",
          "Reading the application log",
        );
        const log = await readAppLog(lines, search);
        return textResult({ log });
      },
    }),
  ];
}
