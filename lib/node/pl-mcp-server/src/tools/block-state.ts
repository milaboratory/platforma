import { isDeepStrictEqual } from "node:util";
import {
  asBlockId,
  type BlockCodeFeatureFlags,
  type BlockId,
} from "@milaboratories/pl-model-common";
import type { BlockReadiness, BlockStateOverview } from "@milaboratories/pl-middle-layer";
import { z } from "zod";
import { isPlainObject } from "@milaboratories/helpers";
import { projectIdInput, blockIdInput, pluginHandleInput } from "./ids";
import type { AuthorMarker, ToolContext, ToolRegistrar } from "./types";
import {
  blockView,
  diffValues,
  missingTopLevelKeys,
  pluginOf,
  readStorageView,
} from "./block-storage";
import { clip, outputsView } from "./tokens";
import {
  blockStatus,
  buildReadiness,
  findBlock,
  type Readiness,
  type ReadinessOverviewBlock,
} from "./readiness";
import {
  awaitBlockSettled,
  clampWait,
  pendingOutputKeys,
  progressReporter,
  type SettleBlockState,
  type SettleProject,
  type WaitContext,
} from "./settle";
import { importsOf } from "./imports";
import { expressionTimeoutText, safeEval } from "./sandbox";
import { invalidHandlesResult, invalidNewImportHandles, type FileLsDriver } from "./files";
import { page, pagingArgs } from "./paging";
import { blockApiGuardResult, unsupportedBlockApiResult } from "./block-api";
import { errorResult, hints, RESULT_CHAR_LIMIT, textResult, transformFailedResult } from "./types";
import { jsonChars } from "./value-outline";

export { blockStatus, type BlockStatus } from "./readiness";

/** How many blocks get_project_overview returns when the caller does not say. */
export const OVERVIEW_DEFAULT_LIMIT = 50;
/** The most blocks one get_project_overview call returns. */
export const OVERVIEW_MAX_LIMIT = 200;

/** The most characters of an output or exports error the project overview carries per block. */
const OVERVIEW_ERROR_CHARS = 300;

/** Default timeout of a `transform` or `update` expression, in milliseconds. */
export const DEFAULT_EXPRESSION_TIMEOUT = 5000;

/** The default wait of a write for the block's outputs to settle, in milliseconds. */
export const WRITE_WAIT_DEFAULT_MS = 30_000;
/** The shortest wait a write may ask for. */
export const WRITE_WAIT_MIN_MS = 1_000;
/** The longest wait a write may ask for: for clients whose request timeout is longer than the common 60 s. */
export const WRITE_WAIT_MAX_MS = 120_000;

/** What {@link writeBlockData} needs of a project; a `Project` of the middle layer has it. */
export type BlockDataProject = {
  overview: {
    getValue(): Promise<
      | {
          blocks: { id: string; featureFlags: BlockCodeFeatureFlags | undefined }[];
        }
      | undefined
    >;
  };
  getBlockState(blockId: BlockId): { getValue(): Promise<{ blockStorage: unknown }> };
  mutateBlockStorage(
    blockId: BlockId,
    payload: { operation: string; value: unknown },
    author?: AuthorMarker,
  ): Promise<void>;
};

const setBlockDataInput = z.object({
  projectId: projectIdInput.describe("Project ID"),
  blockId: blockIdInput.describe("Block ID"),
  pluginId: pluginHandleInput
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
        "get_block_state returned, changed. Not a patch: it replaces the stored value whole, " +
        "so a change made in between by someone else (the user in the application) is " +
        "overwritten. To change some fields of the current value, send `update` instead. " +
        "Give `data` or `update`, not both.",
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
    .describe(expressionTimeoutText("the `update` expression", DEFAULT_EXPRESSION_TIMEOUT)),
  wait: z
    .boolean()
    .optional()
    .describe(
      "Wait for the block's outputs to settle on the new data before answering (default true).",
    ),
  timeout: z
    .number()
    .optional()
    .describe(
      `The longest wait in ms (default ${WRITE_WAIT_DEFAULT_MS}, at most ${WRITE_WAIT_MAX_MS}).`,
    ),
});

/** What checks the import handles a write adds: the middle layer's ls driver. */
export type ImportHandleChecker = Pick<FileLsDriver, "getLocalFileSize">;

/** Input of the `set_block_data` tool. */
export type SetBlockDataInput = z.infer<typeof setBlockDataInput>;

/**
 * The third way to give the new value of a write, next to `data` and `update`: a function of the
 * current value and the raw storage it was read from. It refuses, or gives the new value.
 */
export type ComputeNext = (
  current: unknown,
  rawStorage: unknown,
) => Promise<WriteRefused | { kind: "next"; next: unknown }>;

/** What {@link writeBlockData} writes: the tool's input, or a {@link ComputeNext} in place of `data`. */
export type WriteInput = Omit<SetBlockDataInput, "projectId" | "wait" | "timeout"> & {
  computeNext?: ComputeNext;
};

/** The arguments of {@link writeBlockData}. */
export type WriteBlockDataArgs = {
  project: BlockDataProject;
  /** The author marker the write carries. */
  author: AuthorMarker;
  input: WriteInput;
  /**
   * When given, the import handles the new value adds must check out (see
   * {@link invalidNewImportHandles}).
   */
  importHandles?: ImportHandleChecker;
};

/** What {@link writeBlockData} did. */
export type WriteOutcome =
  | WriteRefused
  | { kind: "written"; unchanged: boolean; changes: ReturnType<typeof diffValues> };

/** A write that was refused: nothing was written; `result` is the tool's error result. */
export type WriteRefused = { kind: "refused"; result: ReturnType<typeof errorResult> };

/**
 * The `set_block_data` tool on one project: {@link writeBlockData}, then the wait for the block's
 * outputs to settle on the new data ({@link settleAfterChange}). Once the value is written the
 * result is `ok`, whatever the wait finds.
 */
export async function writeAndSettle(
  project: BlockDataProject & ChangeProject,
  author: AuthorMarker,
  input: Omit<SetBlockDataInput, "projectId">,
  importHandles?: ImportHandleChecker,
  call?: WaitContext,
) {
  const { wait, timeout, ...write } = input;
  const outcome = await writeBlockData({ project, author, input: write, importHandles });
  if (outcome.kind === "refused") return outcome.result;
  return textResult({
    ok: true,
    ...writeSummary(outcome),
    ...(await settleAfterChange(project, input.blockId, {
      wait: wait ?? true,
      timeoutMs: clampWait(timeout, WRITE_WAIT_DEFAULT_MS, WRITE_WAIT_MIN_MS, WRITE_WAIT_MAX_MS),
      call,
      notePrerun: true,
    })),
  });
}

/** The `unchanged` and `changes` part of the result of a write. */
function writeSummary(outcome: Extract<WriteOutcome, { kind: "written" }>) {
  return outcome.unchanged ? { unchanged: true, changes: [] } : outcome.changes;
}

/**
 * Writes a block's data, or one plugin's data, whole. The steps:
 *
 * 1. the block must be in the project;
 * 2. the current value is read from the block's storage; a plugin must be one the block registers;
 * 3. the new value is `data`, the value of `update` evaluated against the current one, or the
 *    value `computeNext` gives;
 * 4. guards: a plain-object value stays a plain object; no top-level key of the current value is
 *    dropped unless it is named in `removeKeys` (not asked of `computeNext`, which decides what
 *    its value keeps);
 * 5. with `importHandles`, the import handles of the new value that the current one does not have
 *    must check out (see {@link invalidNewImportHandles});
 * 6. a value equal to the current one is not written: `unchanged: true`;
 * 7. one `mutateBlockStorage`: `update-block-data`, or `update-plugin-data` with `pluginId`.
 *
 * Writes of this server to one block run one at a time with the other changes of the block
 * ({@link oneAtATime}), so each reads what the one before it wrote. A write from elsewhere
 * (the application, another server) between the read of step 2 and the write of step 7 is
 * overwritten: the last writer wins.
 *
 * Returns whether the value was written and its changed paths, or the error result of a refusal
 * (nothing is written then).
 */
export async function writeBlockData({
  project,
  author,
  input,
  importHandles,
}: WriteBlockDataArgs): Promise<WriteOutcome> {
  return await oneAtATime(project, input.blockId, () =>
    writeNow(project, author, input, importHandles),
  );
}

/** The changes of this server in progress, per project and block. */
const blockQueues = new WeakMap<object, Map<BlockId, Promise<void>>>();

/**
 * Runs `fn`, a change of one block of the project (its data, its block pack, its removal), after
 * the changes of that block this server started before it. Changes of the block list need
 * no queue here: the middle layer runs the project's transactions one at a time.
 */
export async function oneAtATime<T>(
  project: object,
  blockId: BlockId,
  fn: () => Promise<T>,
): Promise<T> {
  let queues = blockQueues.get(project);
  if (queues === undefined) {
    queues = new Map();
    blockQueues.set(project, queues);
  }
  const run = (queues.get(blockId) ?? Promise.resolve()).then(fn);
  const tail = run.then(
    () => {},
    () => {},
  );
  queues.set(blockId, tail);
  try {
    return await run;
  } finally {
    if (queues.get(blockId) === tail) queues.delete(blockId);
  }
}

async function writeNow(
  project: BlockDataProject,
  author: AuthorMarker,
  input: WriteInput,
  importHandles: ImportHandleChecker | undefined,
): Promise<WriteOutcome> {
  const { blockId, pluginId, data, update, computeNext } = input;
  const ways = [data, update, computeNext].filter((way) => way !== undefined).length;
  if (ways !== 1)
    return refuse(
      errorResult(
        "Give either `data` or `update`. Nothing was changed.",
        "`data` is the whole new value; `update` is an expression computing it from the current " +
          "one.",
      ),
    );

  const overview = await project.overview.getValue();
  if (!overview)
    return refuse(errorResult("Project overview not available yet. Nothing was changed."));
  const block = overview.blocks.find((b) => b.id === blockId);
  if (!block)
    return refuse(
      errorResult(
        `Block ${blockId} not found. Nothing was changed.`,
        "Use get_project_overview to list the block IDs of the project.",
      ),
    );
  // Before the write is planned: a block on block API 1 keeps its data in another shape, and a
  // guard of the plan would refuse it for that first.
  const otherApi = blockApiGuardResult(block);
  if (otherApi) return refuse(otherApi);

  const state = await project.getBlockState(blockId).getValue();
  const planned = await planWrite(state.blockStorage, input, importHandles);
  if (planned.kind !== "write") return planned;
  const { current, next } = planned;
  if (isDeepStrictEqual(current, next))
    return { kind: "written", unchanged: true, changes: { changes: [] } };

  const payload =
    pluginId !== undefined
      ? { operation: "update-plugin-data", pluginId, value: next }
      : { operation: "update-block-data", value: next };
  try {
    await project.mutateBlockStorage(blockId, payload, author);
  } catch (e: unknown) {
    const unsupported = unsupportedBlockApiResult(e);
    if (unsupported) return refuse(unsupported);
    throw e;
  }
  return { kind: "written", unchanged: false, changes: diffValues(current, next) };
}

/** A refused write with `result` as the tool's error result. */
export function refuse(result: ReturnType<typeof errorResult>): WriteRefused {
  return { kind: "refused", result };
}

/**
 * Steps 2–5 of {@link writeBlockData} on the block's storage: the current value, the new one and
 * the guards between them, the check of new import handles included.
 */
async function planWrite(
  rawStorage: unknown,
  input: WriteInput,
  importHandles: ImportHandleChecker | undefined,
): Promise<WriteRefused | { kind: "write"; current: unknown; next: unknown }> {
  const { blockId, pluginId, data, update, computeNext, removeKeys, updateTimeout } = input;
  const storage = readStorageView(rawStorage);
  let current: unknown;
  if (pluginId !== undefined) {
    const plugin = pluginOf(storage, pluginId);
    if (plugin === undefined) {
      const known = Object.keys(storage.plugins);
      return refuse(
        errorResult(
          `Block ${blockId} has no plugin "${pluginId}". Nothing was changed.`,
          known.length > 0
            ? `Its plugins: ${known.join(", ")}.`
            : "The block has no plugins: omit pluginId to write the block's own data.",
        ),
      );
    }
    current = plugin.data;
  } else {
    current = storage.data;
  }

  let next: unknown;
  if (computeNext !== undefined) {
    const computed = await computeNext(current, rawStorage);
    if (computed.kind === "refused") return computed;
    next = computed.next;
  } else if (update !== undefined) {
    try {
      next = await safeEval(update, { data: current }, updateTimeout ?? DEFAULT_EXPRESSION_TIMEOUT);
    } catch (e: unknown) {
      return refuse(
        transformFailedResult(
          e,
          "Nothing was changed. The expression gets the current data as `data` and must return " +
            "the whole new data, e.g. `({ ...data, key: 1 })`.",
        ),
      );
    }
    if (next === undefined || next === null)
      return refuse(
        errorResult(
          "The `update` expression returned no value. Nothing was changed.",
          "Return the whole new data, e.g. `({ ...data, key: 1 })`.",
        ),
      );
  } else {
    next = data;
  }

  if (isPlainObject(current) && !isPlainObject(next))
    return refuse(
      errorResult(
        "The current data is an object; the new data must be an object too. Nothing was changed.",
        "Read the data with get_block_state, change it and write the whole object back.",
      ),
    );

  const allowed = new Set(removeKeys ?? []);
  const dropped =
    computeNext !== undefined
      ? []
      : missingTopLevelKeys(current, next).filter((k) => !allowed.has(k));
  if (dropped.length > 0)
    return refuse(
      errorResult(
        `The new data leaves out top-level keys of the current data: ${dropped.join(", ")}. ` +
          "Nothing was changed.",
        "Send the whole object: read it with get_block_state, change it and write all of it " +
          "back. To remove keys on purpose, name them in `removeKeys`.",
      ),
    );

  // A value equal to the current one has no new handles: nothing is checked.
  if (importHandles !== undefined) {
    const invalid = await invalidNewImportHandles(importHandles, current, next);
    if (invalid.length > 0) return refuse(invalidHandlesResult(invalid));
  }

  return { kind: "write", current, next };
}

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

/** What {@link readinessOf} reads of a project; a middle-layer `Project` has it. */
export type ReadinessProject = {
  overview: { getValue(): Promise<{ blocks: ReadinessOverviewBlock[] } | undefined> };
  getBlockReadiness(blockId: BlockId): { getValue(): Promise<BlockReadiness | undefined> };
};

/**
 * The readiness of a block (see {@link Readiness}): the block's overview entry, those of the blocks
 * above, and what its model makes of its current data. `undefined` when the project has no such
 * block. A model that cannot be run leaves out what only the model says.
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
 * What the block's model makes of its current data; `undefined` when the model cannot be run. The
 * model runs on the first ask and again only after the project changed.
 */
async function modelReadinessOf(
  project: Pick<ReadinessProject, "getBlockReadiness">,
  blockId: BlockId,
): Promise<BlockReadiness | undefined> {
  try {
    return await project.getBlockReadiness(blockId).getValue();
  } catch {
    return undefined;
  }
}

/** Options of {@link settleAfterChange}. */
export type SettleAfterChangeOptions = {
  /** Wait for the outputs to settle; otherwise look once. */
  wait: boolean;
  timeoutMs: number;
  /** The tool call: its abort signal ends the wait, its progress token asks for progress. */
  call?: WaitContext;
  /** Say when the pre-run outputs show an earlier configuration (after a write). */
  notePrerun: boolean;
};

/** What {@link settleAfterChange} reads of a project; a middle-layer `Project` has it. */
export type ChangeProject = SettleProject<SettleBlockState> & ReadinessProject;

/**
 * What a tool that changed a block adds to its result: whether the block's outputs settled on the
 * change (after waiting up to `timeoutMs`), how long it waited, the readiness and an output
 * summary; unsettled, what the outputs wait for.
 *
 * It never throws: the change is made by then, and an error result would have the agent make it
 * again (a second block, a second write). A failure to read the block afterwards comes back as
 * `settled: false` with `settleError`.
 */
export async function settleAfterChange(
  project: ChangeProject,
  blockId: BlockId,
  options: SettleAfterChangeOptions,
): Promise<
  Awaited<ReturnType<typeof settleNow>> | { settled: false; settleError: string; note: string }
> {
  try {
    return await settleNow(project, blockId, options);
  } catch (e: unknown) {
    return {
      settled: false,
      settleError: e instanceof Error ? e.message : String(e),
      note:
        "The change was made; reading the block afterwards failed. Do not repeat the change: " +
        "get_block_state shows the block.",
    };
  }
}

async function settleNow(
  project: ChangeProject,
  blockId: BlockId,
  options: SettleAfterChangeOptions,
) {
  const settle = await awaitBlockSettled(project, blockId, {
    timeoutMs: options.wait ? options.timeoutMs : 0,
    signal: options.call?.mcpReq.signal,
    waitForRun: false,
    onProgress: options.wait
      ? progressReporter(options.call, "Waiting for the block's outputs to settle")
      : undefined,
  });
  const readiness = await readinessOf(project, blockId);
  const imports = importsOf(settle.state.outputs);
  const notes: string[] = [];
  if (options.notePrerun && readiness?.prerun !== undefined && readiness.prerun !== "staged")
    notes.push(
      `The pre-run does not run on this data (prerun: ${readiness.prerun}), so the pre-run ` +
        "outputs still show the previous configuration.",
    );
  if (!settle.settled && settle.stoppedBy === "upstream-not-run" && settle.waitingOn !== undefined)
    notes.push(
      `The outputs wait for block ${settle.waitingOn} above, which has not run; they compute ` +
        "after it runs: run_block on this block starts it with the other stale blocks above.",
    );
  else if (!settle.settled && settle.waitingOn !== undefined)
    notes.push(
      `The outputs wait for block ${settle.waitingOn} above, which is running; ` +
        "await_block_done on it waits for it.",
    );
  else if (!settle.settled && options.wait)
    notes.push("The outputs are still computing; get_block_state shows them when they settle.");
  return {
    settled: settle.settled,
    waitedMs: settle.waitedMs,
    ...(settle.settled
      ? {}
      : {
          pendingOutputs: settle.pendingOutputs,
          ...(settle.waitingOn !== undefined
            ? { waitingOn: settle.waitingOn, waitingOnStatus: settle.waitingOnStatus }
            : {}),
          runningUpstreams: settle.runningUpstreams,
        }),
    readiness,
    ...outputsView(settle.state.outputs),
    ...(imports !== undefined ? { imports } : {}),
    ...(notes.length > 0 ? { note: notes.join(" ") } : {}),
  };
}

/** What {@link projectOverview} reads of a block of the project overview. */
export type OverviewBlock = ReadinessOverviewBlock &
  Pick<
    BlockStateOverview,
    "subtitle" | "inputsValid" | "outputsError" | "exportsError" | "downstreams"
  >;

/** What {@link projectOverview} reads of a project; a middle-layer `Project` has it. */
export type OverviewProject = {
  overview: {
    getValue(): Promise<{ meta: { label: string }; blocks: OverviewBlock[] } | undefined>;
  };
  getBlockReadiness: ReadinessProject["getBlockReadiness"];
};

/** The note of an overview whose readiness messages were cut to fit the result. */
const READINESS_CLIPPED_NOTE =
  `Readiness messages are cut at ${OVERVIEW_ERROR_CHARS} characters to fit the result; ` +
  "get_block_state on a block gives them whole.";

/**
 * The result of get_project_overview: the project's blocks in order, or those of `blockIds`, one
 * page of them, each with its status, its readiness (as {@link readinessOf} gives it) and the
 * blocks it depends on. When the page is over {@link RESULT_CHAR_LIMIT} characters, the readiness
 * messages are cut at {@link OVERVIEW_ERROR_CHARS} characters, so every block keeps its fields.
 */
export async function projectOverview(
  project: OverviewProject,
  input: { blockIds?: readonly BlockId[]; limit?: number; offset?: number },
) {
  const overview = await project.overview.getValue();
  if (!overview) return errorResult("Project overview not available yet.");
  const { blockIds } = input;
  const wanted = blockIds === undefined ? undefined : new Set<string>(blockIds);
  const selected =
    wanted === undefined ? overview.blocks : overview.blocks.filter((b) => wanted.has(b.id));
  const known = new Set(overview.blocks.map((b) => b.id));
  const notFound = (blockIds ?? []).filter((id) => !known.has(id));
  const { items, total, ...paging } = page(
    selected,
    input.offset,
    input.limit ?? OVERVIEW_DEFAULT_LIMIT,
  );
  const readiness = await Promise.all(
    items.map(async (b) =>
      buildReadiness(b, overview.blocks, await modelReadinessOf(project, asBlockId(b.id))),
    ),
  );
  const result = (clipAt?: number) => ({
    label: overview.meta.label,
    totalBlocks: total,
    ...paging,
    ...(notFound.length > 0 ? { notFound } : {}),
    ...(clipAt !== undefined ? { readinessClipped: true, note: READINESS_CLIPPED_NOTE } : {}),
    blocks: items.map((b, i) => ({
      id: b.id,
      title: b.title ?? b.label,
      subtitle: b.subtitle,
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
      readiness: clipAt === undefined ? readiness[i] : clipReadiness(readiness[i], clipAt),
      upstreams: b.upstreams,
      downstreams: b.downstreams,
    })),
  });
  const whole = result();
  return textResult(jsonChars(whole) <= RESULT_CHAR_LIMIT ? whole : result(OVERVIEW_ERROR_CHARS), {
    hint:
      "Ask for fewer blocks: a smaller `limit` with `offset` to page, or `blockIds` for " +
      "the blocks you need.",
  });
}

/** `readiness` with each of its messages cut at `max` characters. */
function clipReadiness(readiness: Readiness, max: number): Readiness {
  return {
    ...readiness,
    blockers: readiness.blockers.map((b) => ({ ...b, message: clip(b.message, max) })),
    warnings: readiness.warnings.map((w) => clip(w, max)),
    ...(readiness.prerunReason !== undefined
      ? { prerunReason: clip(readiness.prerunReason, max) }
      : {}),
  };
}

export function registerBlockStateTools(server: ToolRegistrar, ctx: ToolContext): void {
  server.registerTool(
    "get_project_overview",
    {
      title: "Get Project Overview",
      annotations: hints.read,
      description:
        "Get the project's blocks in order, each with its status, its readiness and what it " +
        "depends on. " +
        "`status`: running, limbo (results from before an upstream changed: it failed, was " +
        "stopped or ran again), failed (the last run ended with errors in its outputs; " +
        "`outputsError` holds the error, get_block_state reads each output's), up-to-date, " +
        "ready (can run), blocked (cannot run: invalid inputs, an invalid upstream or a " +
        "missing reference; `readiness.blockers` says why). " +
        "`readiness`: `{ status, blockers: [{ kind, message, blockId? }], warnings, prerun, " +
        "prerunReason? }`, the same as get_block_state gives: why the block can or cannot run, " +
        "in the words of its own model, and whether its pre-run follows the current data.\n\n" +
        `Result: \`{ label, blocks, totalBlocks, offset, hasMore, notFound?, readinessClipped?, ` +
        `note? }\`: at most ${OVERVIEW_DEFAULT_LIMIT} blocks unless \`limit\` says otherwise; ` +
        "page with `offset`, or ask for some blocks by id with `blockIds`. When the blocks with " +
        `their whole readiness are too large for one result, readiness messages are cut at ` +
        `${OVERVIEW_ERROR_CHARS} characters and \`readinessClipped\` is true.`,
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockIds: z
          .array(blockIdInput)
          .optional()
          .describe(
            "Only these blocks, in project order; `notFound` lists the ids the project lacks.",
          ),
        ...pagingArgs("blocks", OVERVIEW_DEFAULT_LIMIT, OVERVIEW_MAX_LIMIT),
      }),
    },
    async ({ projectId, blockIds, limit, offset }) =>
      await ctx.withProject(projectId, (project) =>
        projectOverview(project, { blockIds, limit, offset }),
      ),
  );

  server.registerTool(
    "get_block_state",
    {
      title: "Get Block State",
      annotations: hints.read,
      description:
        "Get one block: its data (the configuration set_block_data writes), the data of its " +
        "plugins, and a summary of its outputs.\n\n" +
        "Default result: `{ dataVersion, data, plugins?, outputs: [{ key, " +
        "status, hasValue, tokensEstimate? }], outputsNote?, outputsSettled, readiness }`. " +
        "Output `status` is ok, pending (no final value yet) or error; `outputsNote` says how " +
        "to read an error. " +
        "`outputsSettled` is true when no output is pending. `readiness`: `{ status, blockers: " +
        "[{ kind, message, blockId? }], warnings, prerun, prerunReason? }`, why the block can or " +
        "cannot run, in the words of the block's own model (kind args), or a missing reference " +
        "or a block above that cannot run; `prerun` says whether the pre-run outputs follow the " +
        "current data (staged) or still show an earlier one. The options a block offers for " +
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
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID"),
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
          .describe(expressionTimeoutText("transform evaluation", DEFAULT_EXPRESSION_TIMEOUT)),
      }),
    },
    async ({ projectId, blockId, transform, transformTimeout }) => {
      return await ctx.withProject(projectId, async (project) => {
        const { error } = await findBlock(project, projectId, blockId);
        if (error) return error;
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
        "`pluginId`. For what a block's kind params describe, set_block_params is the way; " +
        "set_block_data is for what params do not cover: table filters, plot settings, plugin " +
        "data, blocks whose params are `{}` or that give none. " +
        "Read the data with get_block_state, change it, and send the whole object " +
        "back as `data` (it replaces the stored value, edits made since your read included); " +
        "or send `update`, an expression the server evaluates against the current data, " +
        "which is the way to edit some fields. Not a patch: a write that leaves out a top-level key of the current data " +
        "is refused unless the key is named in `removeKeys`. A write equal to the current data " +
        "is skipped (`unchanged: true`). Binary data reads as `{bytes: N}`, and a write stores " +
        "that stub as it is: change such data with `update`, which runs on the stored value. " +
        "The write re-derives the block's args; the block's results, and those of blocks " +
        "below it, become stale until they run again. Only blocks on the current block API can " +
        "be written.\n\n" +
        "By default the call then waits (up to `timeout`) for the block's outputs to settle on " +
        "the new data: the pre-run outputs (option lists, previews) recompute without run_block. " +
        "A wait that runs out is not an error: the write was made, and `settled: false` says " +
        "what is still pending.\n\n" +
        "Result: `{ ok, unchanged?, changes: [{ path, op, from?, to? }], moreChanges?, settled, " +
        "waitedMs, readiness, outputs, outputsNote?, note? }`: at most 50 changed paths; " +
        "`settled` false comes with `pendingOutputs`, `waitingOn` (a block above that is running " +
        "or has not run) and `runningUpstreams`, or with `settleError` when the block could not " +
        "be read after the write (the write was made: do not repeat it); `readiness` as " +
        "get_block_state gives it, the block's own messages " +
        "on what keeps it from running; `note` says when the pre-run outputs still show the " +
        "previous configuration.\n\n" +
        "Files are given to a block as import handles from get_file_handles: with " +
        "set_block_params when its kind takes the file in its params, otherwise written here " +
        "where the block's data takes a file. A handle the current data does not hold yet must " +
        "check out (a local file that exists unchanged since the handle was made), or the write " +
        "is refused; `imports` in the result and in get_block_state shows the upload progress.",
      inputSchema: setBlockDataInput,
    },
    async ({ projectId, ...input }, call) => {
      return await ctx.withProject(projectId, (project) =>
        writeAndSettle(
          project,
          ctx.getAuthorMarker(),
          input,
          ctx.requireMl().internalDriverKit.lsDriver,
          call,
        ),
      );
    },
  );
}
