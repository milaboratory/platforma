import type { BlockId, ProjectId } from "@milaboratories/pl-model-common";
import { z } from "zod";
import type { Tool } from "./define";
import { defineTool } from "./define";
import { blockIdInput, projectIdInput } from "./ids";
import type { ToolContext } from "./context";
import { hints } from "./hints";
import { refusalResult, textResult, transformFailedResult } from "./results";
import { blockView, readStorageView } from "./block-storage";
import { readinessOf, type Readiness, type ReadinessProject } from "./readiness";
import { findBlock } from "./block-lookup";
import { pendingOutputKeys } from "./settle";
import { safeEval, transformArgs } from "./sandbox";

/**
 * The top-level fields of the default get_block_state answer that stay whole when the answer is
 * over the size limit: small, and what an agent acts on. The data, plugins and output list are
 * outlined.
 */
export const BLOCK_STATE_KEPT_FIELDS = [
  "dataVersion",
  "outputsSettled",
  "outputsNote",
  "imports",
  "readiness",
] as const;

/** The default answer of get_block_state: the block's view, its outputs settled or not, readiness. */
export function blockStateResult(
  state: { blockStorage: unknown; outputs?: Record<string, unknown> },
  readiness: Readiness | undefined,
) {
  return textResult(
    {
      ...blockView(state),
      outputsSettled: pendingOutputKeys(state.outputs).length === 0,
      readiness,
    },
    { keep: BLOCK_STATE_KEPT_FIELDS },
  );
}

/** What get_block_state reads of a project; a middle-layer `Project` has it. */
export type BlockStateProject = ReadinessProject & {
  getBlockState(blockId: BlockId): {
    getValue(): Promise<{ blockStorage: unknown; outputs?: Record<string, unknown> }>;
  };
};

/**
 * The answer of get_block_state: the block's default view with its readiness
 * ({@link blockStateResult}), or with `transform`, the value of that expression evaluated in the
 * sandbox against the block's data, plugins and outputs.
 */
export async function blockState(
  project: BlockStateProject,
  projectId: ProjectId,
  blockId: BlockId,
  expression: { transform?: string; transformTimeout?: number },
) {
  const { transform, transformTimeout } = expression;
  const { refusal: notFound } = await findBlock(project, projectId, blockId);
  if (notFound) return refusalResult(notFound);
  const state = await project.getBlockState(blockId).getValue();
  if (transform) {
    const storage = readStorageView(state.blockStorage);
    try {
      const result = await safeEval(
        transform,
        {
          data: storage.data,
          plugins: Object.fromEntries(
            Object.entries(storage.plugins).map(([handle, p]) => [handle, p.data]),
          ),
          outputs: state.outputs,
        },
        transformTimeout,
      );
      return textResult(result);
    } catch (e: unknown) {
      return transformFailedResult(
        e,
        "Check your JS expression syntax. Available variables: data, plugins, outputs.",
      );
    }
  }
  return blockStateResult(state, await readinessOf(project, blockId));
}

export function blockStateTools(ctx: ToolContext): Tool[] {
  return [
    defineTool({
      name: "get_block_state",
      title: "Get Block State",
      hints: hints.read,
      description:
        "Get one block: its data (the configuration set_block_data writes), the data of its " +
        "plugins, and a summary of its outputs.\n\n" +
        "Default result: `{ dataVersion, data, plugins?, outputs: [{ key, " +
        "status, hasValue, tokensEstimate? }], outputsNote?, outputsSettled, readiness }`. " +
        "Output `status` is ok, pending (no final value yet) or error; `outputsNote` says how " +
        "to read an error. " +
        "`outputsSettled` is true when no output is pending. `readiness`: `{ status, blockers: " +
        "[{ kind, message, blockId? }], warnings, prerun, prerunReason?, modelError? }`, why the " +
        "block can or cannot run, in the words of the block's own model (kind args), or a " +
        "missing reference or a block above that cannot run; `prerun` says whether the pre-run " +
        "outputs follow the current data (staged) or still show an earlier one; `modelError` " +
        "says why the block's model could not tell its readiness: then `status` and `blockers` " +
        "rest on the project's stored facts alone, and `ready` does not mean the model accepts " +
        "the data. The options a block offers for " +
        "results of blocks above appear only once those results exist, and some blocks publish " +
        "results only from their run: if an option is missing and the block above has not run, " +
        "run it first (run_block, await_block_done). An answer over the size limit is an " +
        "outline of keys, types and sizes, with " +
        `${BLOCK_STATE_KEPT_FIELDS.map((k) => `\`${k}\``).join(", ")} given whole.\n\n` +
        "Transform examples:\n" +
        "- `outputs.logs?.value` — one output value\n" +
        "- `data.settings` — one part of the data\n" +
        '- `plugins["counter"]` — one plugin\'s data\n' +
        "- `({ preset: outputs.preset?.value, qc: outputs.qc?.value })` — several outputs",
      input: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID"),
        ...transformArgs(
          "JS expression evaluated server-side against the block. " +
            "Available variables: `data` (block data), `plugins` (plugin handle → plugin " +
            "data), `outputs` (raw outputs object). Omit for the default view.",
        ),
      }),
      handler: async ({ projectId, blockId, ...expression }) =>
        await ctx.withProject(projectId, (project) =>
          blockState(project, projectId, blockId, expression),
        ),
    }),
  ];
}
