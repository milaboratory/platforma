import { deriveDataFromStorage } from "@platforma-sdk/model";
import { ModelAPIVersionMismatchError } from "@milaboratories/pl-errors";
import { z } from "zod";
import { projectIdInput, blockIdInput } from "./ids";
import type { ToolContext, ToolRegistrar } from "./types";
import { summarizeOutputs } from "./tokens";
import { safeEval } from "./sandbox";
import { errorResult, hints, textResult, transformFailedResult } from "./types";

export function registerBlockStateTools(server: ToolRegistrar, ctx: ToolContext): void {
  server.registerTool(
    "get_project_overview",
    {
      title: "Get Project Overview",
      annotations: hints.read,
      description:
        "Get project overview with all blocks and their statuses (calculationStatus, canRun, stale, errors, upstreams/downstreams)",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
      }),
    },
    async ({ projectId }) => {
      return await ctx.withProject(projectId, async (project) => {
        const overview = await project.overview.getValue();
        if (!overview) return errorResult("Project overview not available yet.");
        return textResult({
          label: overview.meta.label,
          blocks: overview.blocks.map((b) => ({
            id: b.id,
            title: b.title ?? b.label,
            calculationStatus: b.calculationStatus,
            canRun: b.canRun,
            stale: b.stale,
            inputsValid: b.inputsValid,
            outputErrors: b.outputErrors,
            upstreams: b.upstreams,
            downstreams: b.downstreams,
          })),
        });
      });
    },
  );

  server.registerTool(
    "get_block_state",
    {
      title: "Get Block State",
      annotations: hints.read,
      description:
        "Get block state. Returns block args (data) and a concise output summary with token estimates by default. " +
        "Use `transform` to extract specific data server-side without loading full outputs into context.\n\n" +
        "Default: returns `{ data, outputs: [{ key, ok, hasValue, tokensEstimate }] }`\n\n" +
        "Transform examples:\n" +
        "- `outputs.logs?.value` — get one specific output value\n" +
        "- `data` — get only block args\n" +
        "- `({ preset: outputs.preset?.value, qc: outputs.qc?.value })` — get specific outputs",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID"),
        transform: z
          .string()
          .optional()
          .describe(
            "JS expression evaluated server-side against full block state. " +
              "Available variables: `data` (block args), `outputs` (raw outputs object). " +
              "Omit for default concise summary.",
          ),
        transformTimeout: z
          .number()
          .optional()
          .default(5000)
          .describe("Timeout in ms for transform evaluation (default 5000)."),
      }),
    },
    async ({ projectId, blockId, transform, transformTimeout }) => {
      return await ctx.withProject(projectId, async (project) => {
        const state = await project.getBlockState(blockId).getValue();
        ctx.rememberHandles(projectId, state.outputs);
        const data = deriveDataFromStorage(state.blockStorage);
        if (transform) {
          try {
            const result = await safeEval(
              transform,
              { data, outputs: state.outputs },
              transformTimeout,
            );
            return textResult(result);
          } catch (e: unknown) {
            return transformFailedResult(
              e,
              "Check your JS expression syntax. Available variables: data, outputs.",
            );
          }
        }
        return textResult({
          data,
          outputs: summarizeOutputs(state.outputs as Record<string, unknown> | undefined),
        });
      });
    },
  );

  server.registerTool(
    "set_block_data",
    {
      title: "Set Block Data",
      annotations: hints.destructive,
      description: "Set the user-facing data of a block (triggers args derivation and staging)",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID"),
        data: z.record(z.string(), z.unknown()).describe("Block data object"),
      }),
    },
    async ({ projectId, blockId, data }) => {
      return await ctx.withProject(projectId, async (project) => {
        // V1 state shape: { args, uiState } — callers may pass either the full state
        // or just the args object. Unwrap once for both V2 and V1 paths.
        const value = data.args ?? data;

        // Try V2 (BlockModelV3 storage facade) first, fall back to V1 (legacy setBlockArgs).
        try {
          await project.mutateBlockStorage(
            blockId,
            { operation: "update-block-data", value },
            ctx.getAuthorMarker(),
          );
        } catch (e: unknown) {
          if (e instanceof ModelAPIVersionMismatchError) {
            await project.setBlockArgs(blockId, value, ctx.getAuthorMarker());
          } else {
            throw e;
          }
        }
        return textResult({ ok: true });
      });
    },
  );
}
