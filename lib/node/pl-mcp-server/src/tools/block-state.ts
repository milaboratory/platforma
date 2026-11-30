import type { BlockStateOverview } from "@milaboratories/pl-middle-layer";
import { ModelAPIVersionMismatchError } from "@milaboratories/pl-errors";
import { z } from "zod";
import type { AuthorMarker, ToolContext, ToolRegistrar } from "./types";
import {
  blockView,
  deepEqual,
  diffValues,
  isLegacy,
  legacyError,
  missingTopLevelKeys,
  modelApiVersionOf,
  readStorageView,
} from "./block-storage";
import { clip } from "./tokens";
import { safeEval } from "./sandbox";
import { errorResult, hints, textResult, transformFailedResult } from "./types";
import { isRecord } from "./value-outline";

/** The most characters of an output or exports error the project overview carries per block. */
const OVERVIEW_ERROR_CHARS = 300;

/** Default timeout of a `transform` or `update` expression, in milliseconds. */
const DEFAULT_EXPRESSION_TIMEOUT = 5000;

/**
 * Where a block stands, from the stored fields of its overview entry only (nothing is run):
 * `running`, `limbo` (waits for an upstream that failed, stopped or runs again), `up-to-date`
 * (results match the configuration), `ready` (can run now), `blocked` (cannot run: its inputs or an
 * upstream are not valid, or a reference is missing).
 */
export type BlockStatus = "running" | "limbo" | "up-to-date" | "ready" | "blocked";

export function blockStatus(
  b: Pick<BlockStateOverview, "calculationStatus" | "stale" | "canRun">,
): BlockStatus {
  if (b.calculationStatus === "Running") return "running";
  if (b.calculationStatus === "Limbo") return "limbo";
  if (b.calculationStatus === "Done" && !b.stale) return "up-to-date";
  return b.canRun ? "ready" : "blocked";
}

/** What {@link setBlockData} needs of a project; a `Project` of the middle layer has it. */
export type BlockDataProject = {
  overview: {
    getValue(): Promise<
      | {
          blocks: {
            id: string;
            featureFlags?: { requiresModelAPIVersion?: unknown } | undefined;
          }[];
        }
      | undefined
    >;
  };
  getBlockState(blockId: string): { getValue(): Promise<{ blockStorage: unknown }> };
  mutateBlockStorage(
    blockId: string,
    payload: { operation: string; value: unknown },
    author?: AuthorMarker,
  ): Promise<void>;
};

const setBlockDataInput = z.object({
  projectId: z.string().describe("Project ID"),
  blockId: z.string().describe("Block ID"),
  pluginId: z
    .string()
    .optional()
    .describe(
      "Write the data of this plugin of the block instead of the block's own data: a handle " +
        "listed under `plugins` by get_block_state.",
    ),
  data: z
    .unknown()
    .optional()
    .describe(
      "The whole new data (the block's, or the plugin's with `pluginId`): the value " +
        "get_block_state returned, changed. Not a patch. Give `data` or `update`, not both.",
    ),
  update: z
    .string()
    .optional()
    .describe(
      "Instead of `data`: a JS expression evaluated in the server against the current data, " +
        "available as `data`; its value is the whole new data. " +
        "Example: `({ ...data, numbers: [1, 2, 3] })`.",
    ),
  removeKeys: z
    .array(z.string())
    .optional()
    .describe(
      "Top-level keys of the current data the write removes on purpose. A write that leaves out " +
        "a top-level key not named here is refused.",
    ),
  updateTimeout: z
    .number()
    .optional()
    .describe(
      `Timeout in ms for the \`update\` expression (default ${DEFAULT_EXPRESSION_TIMEOUT}).`,
    ),
});

/** Input of the `set_block_data` tool. */
export type SetBlockDataInput = z.infer<typeof setBlockDataInput>;

/**
 * Writes a block's data, or one plugin's data, whole (D-004, D-007). The steps:
 *
 * 1. the block must be on BlockModelV3 (D-003): a legacy block gets an error, nothing is written;
 * 2. the current value is read from the block's storage; a plugin must be one the block registers;
 * 3. the new value is `data`, or the value of `update` evaluated against the current one;
 * 4. guards: a plain-object value stays a plain object; no top-level key of the current value is
 *    dropped unless it is named in `removeKeys`;
 * 5. a value equal to the current one is not written: `unchanged: true`;
 * 6. one `mutateBlockStorage`: `update-block-data`, or `update-plugin-data` with `pluginId`.
 *
 * Returns `{ok, unchanged?, changes, moreChanges?}`, the changed paths of the write.
 */
export async function setBlockData(
  project: BlockDataProject,
  author: AuthorMarker,
  input: Omit<SetBlockDataInput, "projectId">,
) {
  const { blockId, pluginId, data, update, removeKeys, updateTimeout } = input;
  if ((data === undefined) === (update === undefined))
    return errorResult(
      "Give either `data` or `update`. Nothing was changed.",
      "`data` is the whole new value; `update` is an expression computing it from the current " +
        "one.",
    );

  const overview = await project.overview.getValue();
  if (!overview) return errorResult("Project overview not available yet. Nothing was changed.");
  const block = overview.blocks.find((b) => b.id === blockId);
  if (!block)
    return errorResult(
      `Block ${blockId} not found. Nothing was changed.`,
      "Use get_project_overview to list the block IDs of the project.",
    );

  const state = await project.getBlockState(blockId).getValue();
  if (isLegacy(modelApiVersionOf(block, state.blockStorage))) return legacyError(blockId);

  const storage = readStorageView(state.blockStorage);
  let current: unknown;
  if (pluginId !== undefined) {
    const plugin = storage.plugins[pluginId];
    if (plugin === undefined) {
      const known = Object.keys(storage.plugins);
      return errorResult(
        `Block ${blockId} has no plugin "${pluginId}". Nothing was changed.`,
        known.length > 0
          ? `Its plugins: ${known.join(", ")}.`
          : "The block has no plugins: omit pluginId to write the block's own data.",
      );
    }
    current = plugin.data;
  } else {
    current = storage.data;
  }

  let next: unknown;
  if (update !== undefined) {
    try {
      next = await safeEval(update, { data: current }, updateTimeout ?? DEFAULT_EXPRESSION_TIMEOUT);
    } catch (e: unknown) {
      return transformFailedResult(
        e,
        "Nothing was changed. The expression gets the current data as `data` and must return " +
          "the whole new data, e.g. `({ ...data, key: 1 })`.",
      );
    }
    if (next === undefined || next === null)
      return errorResult(
        "The `update` expression returned no value. Nothing was changed.",
        "Return the whole new data, e.g. `({ ...data, key: 1 })`.",
      );
  } else {
    next = data;
  }

  if (isRecord(current) && !isRecord(next))
    return errorResult(
      "The current data is an object; the new data must be an object too. Nothing was changed.",
      "Read the data with get_block_state, change it and write the whole object back.",
    );

  const allowed = new Set(removeKeys ?? []);
  const dropped = missingTopLevelKeys(current, next).filter((k) => !allowed.has(k));
  if (dropped.length > 0)
    return errorResult(
      `The new data leaves out top-level keys of the current data: ${dropped.join(", ")}. ` +
        "Nothing was changed.",
      "Send the whole object: read it with get_block_state, change it and write all of it back. " +
        "To remove keys on purpose, name them in `removeKeys`.",
    );

  if (deepEqual(current, next)) return textResult({ ok: true, unchanged: true, changes: [] });

  const payload =
    pluginId !== undefined
      ? { operation: "update-plugin-data", pluginId, value: next }
      : { operation: "update-block-data", value: next };
  try {
    await project.mutateBlockStorage(blockId, payload, author);
  } catch (e: unknown) {
    if (e instanceof ModelAPIVersionMismatchError) return legacyError(blockId);
    throw e;
  }
  return textResult({ ok: true, ...diffValues(current, next) });
}

export function registerBlockStateTools(server: ToolRegistrar, ctx: ToolContext): void {
  server.registerTool(
    "get_project_overview",
    {
      title: "Get Project Overview",
      annotations: hints.read,
      description:
        "Get the project's blocks in order, each with its status and what it depends on. " +
        "`status`: running, limbo (waits for an upstream), up-to-date, ready (can run), blocked " +
        "(cannot run: invalid inputs, an invalid upstream or a missing reference). " +
        "`modelApiVersion` 1 marks a legacy block, which MCP reads but does not write. " +
        "Built from stored state; no block model is run.",
      inputSchema: z.object({
        projectId: z.string().describe("Project ID"),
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
            subtitle: b.subtitle,
            modelApiVersion: modelApiVersionOf(b),
            status: blockStatus(b),
            calculationStatus: b.calculationStatus,
            canRun: b.canRun,
            stale: b.stale,
            inputsValid: b.inputsValid,
            missingReference: b.missingReference,
            outputErrors: b.outputErrors,
            outputsError:
              b.outputsError === undefined ? undefined : clip(b.outputsError, OVERVIEW_ERROR_CHARS),
            exportsError:
              b.exportsError === undefined ? undefined : clip(b.exportsError, OVERVIEW_ERROR_CHARS),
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
        "Get one block: its data (the configuration set_block_data writes), the data of its " +
        "plugins, and a summary of its outputs.\n\n" +
        "Default result: `{ modelApiVersion, dataVersion, data, plugins?, outputs: [{ key, " +
        "status, hasValue, tokensEstimate?, error? }] }`. Output `status` is ok, pending (no " +
        "final value yet) or error, with the error text. Data over about 6000 tokens comes as " +
        "`dataOutline` (keys, types, sizes); read parts of it with `transform`. A legacy block " +
        "(`legacy: true`) shows its outputs only.\n\n" +
        "Transform examples:\n" +
        "- `outputs.logs?.value` — one output value\n" +
        "- `data.settings` — one part of the data\n" +
        '- `plugins["counter"]` — one plugin\'s data\n' +
        "- `({ preset: outputs.preset?.value, qc: outputs.qc?.value })` — several outputs",
      inputSchema: z.object({
        projectId: z.string().describe("Project ID"),
        blockId: z.string().describe("Block ID"),
        transform: z
          .string()
          .optional()
          .describe(
            "JS expression evaluated server-side against the block. " +
              "Available variables: `data` (block data), `plugins` (plugin handle → plugin " +
              "data), `outputs` (raw outputs object). Omit for the default view.",
          ),
        transformTimeout: z
          .number()
          .optional()
          .default(DEFAULT_EXPRESSION_TIMEOUT)
          .describe(
            `Timeout in ms for transform evaluation (default ${DEFAULT_EXPRESSION_TIMEOUT}).`,
          ),
      }),
    },
    async ({ projectId, blockId, transform, transformTimeout }) => {
      return await ctx.withProject(projectId, async (project) => {
        const overview = await project.overview.getValue();
        const block = overview?.blocks.find((b) => b.id === blockId);
        const state = await project.getBlockState(blockId).getValue();
        ctx.rememberHandles(projectId, state.outputs);
        if (transform) {
          const legacy = isLegacy(modelApiVersionOf(block, state.blockStorage));
          const storage = readStorageView(state.blockStorage);
          try {
            const result = await safeEval(
              transform,
              {
                data: legacy ? undefined : storage.data,
                plugins: legacy
                  ? {}
                  : Object.fromEntries(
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
        return textResult(blockView(block, state));
      });
    },
  );

  server.registerTool(
    "set_block_data",
    {
      title: "Set Block Data",
      annotations: hints.destructive,
      description:
        "Write the whole data of a block (its configuration), or of one of its plugins with " +
        "`pluginId`. Read the data with get_block_state, change it, and send the whole object " +
        "back as `data`; or send `update`, an expression the server evaluates against the " +
        "current data. Not a patch: a write that leaves out a top-level key of the current data " +
        "is refused unless the key is named in `removeKeys`. A write equal to the current data " +
        "is skipped (`unchanged: true`). The write re-derives the block's args; the block's " +
        "results, and those of blocks below it, become stale until they run again.\n\n" +
        "Result: `{ ok, unchanged?, changes: [{ path, op, from?, to? }], moreChanges? }`, at " +
        "most 50 changed paths. Blocks on the legacy block API cannot be written.",
      inputSchema: setBlockDataInput,
    },
    async ({ projectId, ...input }) => {
      return await ctx.withProject(
        projectId,
        async (project) => await setBlockData(project, ctx.getAuthorMarker(), input),
      );
    },
  );
}
