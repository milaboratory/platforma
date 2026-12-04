import { isAnyLogHandle } from "@milaboratories/pl-model-common";
import type { AnyLogHandle } from "@milaboratories/pl-model-common";
import { z } from "zod";
import { projectIdInput, blockIdInput } from "./ids";
import type { ToolContext, ToolRegistrar } from "./types";
import { errorResult, hints, textResult } from "./types";
import { findBlock } from "./readiness";
import { page, pagingArgs } from "./paging";

/** How many logs get_block_logs reads when the caller does not say. */
export const LOGS_DEFAULT_LIMIT = 10;
/** The most logs one get_block_logs call reads. */
export const LOGS_MAX_LIMIT = 100;

export function registerLogTools(server: ToolRegistrar, ctx: ToolContext): void {
  server.registerTool(
    "get_block_logs",
    {
      title: "Get Block Logs",
      annotations: hints.read,
      description:
        "Read execution logs for a block. Extracts log handles from block outputs and reads log " +
        `content, ${LOGS_DEFAULT_LIMIT} logs at a time. Result: \`{ logs, total, offset, ` +
        "hasMore }`, `logs` keyed by sample/run ID; page with `offset` and `limit`.",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID"),
        lines: z.number().optional().default(100).describe("Number of lines per log (default 100)"),
        sampleId: z
          .string()
          .optional()
          .describe("Specific sample/key to read logs for (reads all if omitted)"),
        ...pagingArgs("logs", LOGS_DEFAULT_LIMIT, LOGS_MAX_LIMIT),
      }),
    },
    async ({ projectId, blockId, lines, sampleId, limit, offset }) => {
      return await ctx.withProject(projectId, async (project) => {
        const { error } = await findBlock(project, projectId, blockId);
        if (error) return error;
        const state = await project.getBlockState(blockId).getValue();
        if (!state.outputs)
          return errorResult(
            "Block has no outputs yet.",
            "The block may not have been run. Use get_project_overview to check its calculationStatus, then run_block if needed.",
          );

        // Scan all outputs for log handles (log+ready:// or log+live://)
        const outputs = state.outputs as Record<
          string,
          { ok?: boolean; value?: { data?: { key: string[]; value: unknown }[] } }
        >;
        const logEntries: { outputKey: string; key: string[]; handle: AnyLogHandle }[] = [];
        for (const [outputKey, output] of Object.entries(outputs)) {
          if (!output?.ok || !output.value?.data) continue;
          for (const entry of output.value.data) {
            if (isAnyLogHandle(entry.value)) {
              logEntries.push({ outputKey, key: entry.key, handle: entry.value });
            }
          }
        }

        if (logEntries.length === 0) {
          return errorResult(
            "No log handles found in block outputs.",
            "This block may not produce logs, or it hasn't run yet. Use get_block_outputs to inspect available output types.",
          );
        }

        const logDriver = ctx.requireMl().driverKit.logDriver;
        const results: Record<string, string> = {};
        const { items, ...paging } = page(
          sampleId ? logEntries.filter((e) => e.key.includes(sampleId)) : logEntries,
          offset,
          limit ?? LOGS_DEFAULT_LIMIT,
        );

        for (const entry of items) {
          const key = entry.key.join("/");
          try {
            const response = await logDriver.lastLines(entry.handle, lines);
            if (response.shouldUpdateHandle) {
              results[key] = "[log handle stale — block may still be running, retry later]";
            } else {
              results[key] = new TextDecoder().decode(response.data);
            }
          } catch (err) {
            results[key] = `Error reading log: ${err}`;
          }
        }

        return textResult(
          { logs: results, ...paging },
          {
            hint:
              "Ask for less: fewer `lines`, a smaller `limit` with `offset` to page, or " +
              "`sampleId` for one sample's log.",
          },
        );
      });
    },
  );

  server.registerTool(
    "get_app_log",
    {
      title: "Get Application Log",
      annotations: hints.read,
      description: "Read recent lines from the application log. Useful for debugging errors.",
      inputSchema: z.object({
        lines: z.number().optional().default(50).describe("Number of lines to return (default 50)"),
        search: z.string().optional().describe("Filter lines containing this substring"),
      }),
    },
    async ({ lines, search }) => {
      if (!ctx.callbacks.readAppLog) {
        return errorResult(
          "App log reading is not available.",
          "This feature requires the desktop app integration.",
        );
      }
      const log = await ctx.callbacks.readAppLog(lines, search);
      return textResult({ log });
    },
  );
}
