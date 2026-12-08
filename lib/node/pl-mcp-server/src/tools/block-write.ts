import { isDeepStrictEqual } from "node:util";
import type { BlockCodeFeatureFlags, BlockId } from "@milaboratories/pl-model-common";
import type { BlockPackSpecAny, Project } from "@milaboratories/pl-middle-layer";
import type { PluginHandle } from "@platforma-sdk/model";
import { isPlainObject } from "@milaboratories/helpers";
import { errorMessage, refusal, type Refusal } from "./errors";
import { type RefusedChange, refusedChange } from "./change";
import type { AuthorMarker } from "./context";
import { diffValues, missingTopLevelKeys, pluginOf, readStorageView } from "./block-storage";
import { outputsView } from "./tokens";
import { readinessOf, type ReadinessProject } from "./readiness";
import { overviewNotReady } from "./block-lookup";
import {
  awaitBlockSettled,
  progressReporter,
  type SettleBlockState,
  type SettleProject,
  type WaitContext,
} from "./settle";
import { importsOf } from "./imports";
import { safeEval } from "./sandbox";
import { invalidHandles, invalidNewImportHandles } from "./files/handles";
import { type FileLsDriver } from "./files/storages";
import { blockApiGuard, SUPPORTED_BLOCK_API, unsupportedBlockApi } from "./block-api";
import { transformFailed } from "./results";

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

/** What checks the import handles a write adds: the middle layer's ls driver. */
export type ImportHandleChecker = Pick<FileLsDriver, "getLocalFileSize">;

/** What {@link writeBlockData} writes: the input of set_block_data without the project and the wait. */
export type WriteInput = {
  blockId: BlockId;
  pluginId?: PluginHandle;
  data?: unknown;
  update?: string;
  removeKeys?: string[];
  updateTimeout?: number;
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
  | RefusedChange
  | { kind: "written"; unchanged: boolean; changes: ReturnType<typeof diffValues> };

/**
 * Writes a block's data, or one plugin's data, whole. The steps:
 *
 * 1. the block must be in the project;
 * 2. the current value is read from the block's storage; a plugin must be one the block registers;
 * 3. the new value is `data`, or the value of `update` evaluated against the current one;
 * 4. guards: a plain-object value stays a plain object; no top-level key of the current value is
 *    dropped unless it is named in `removeKeys`;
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
  const { blockId, pluginId, data, update } = input;
  if ((data === undefined) === (update === undefined))
    return refusedChange(
      refusal(
        "invalid-arguments",
        "Give either `data` or `update`. Nothing was changed.",
        "`data` is the whole new value; `update` is an expression computing it from the current " +
          "one.",
      ),
    );

  // Before the write is planned: a block on block API 1 keeps its data in another shape, and a
  // guard of the plan would refuse it for that first.
  const notWritable = await unwritableBlock(project, blockId);
  if (notWritable) return notWritable;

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
    const unsupported = unsupportedBlockApi(e);
    if (unsupported) return refusedChange(unsupported);
    throw e;
  }
  return { kind: "written", unchanged: false, changes: diffValues(current, next) };
}

/**
 * Why block `blockId` of the project cannot be written, or nothing: the block must be in the
 * project's overview and on the current block API.
 */
export async function unwritableBlock(
  project: Pick<BlockDataProject, "overview">,
  blockId: BlockId,
): Promise<RefusedChange | undefined> {
  const overview = await project.overview.getValue();
  if (!overview) return refusedChange(overviewNotReady(true));
  const block = overview.blocks.find((b) => b.id === blockId);
  if (!block)
    return refusedChange(
      refusal(
        "block-not-found",
        `Block ${blockId} not found. Nothing was changed.`,
        "Use get_project_overview to list the block IDs of the project.",
      ),
    );
  const otherApi = blockApiGuard(block);
  return otherApi ? refusedChange(otherApi) : undefined;
}

/**
 * Steps 2–5 of {@link writeBlockData} on the block's storage: the current value, the new one and
 * the guards between them, the check of new import handles included.
 */
async function planWrite(
  rawStorage: unknown,
  input: WriteInput,
  importHandles: ImportHandleChecker | undefined,
): Promise<RefusedChange | { kind: "write"; current: unknown; next: unknown }> {
  const { blockId, pluginId, data, update, removeKeys, updateTimeout } = input;
  const storage = readStorageView(rawStorage);
  let current: unknown;
  if (pluginId !== undefined) {
    const plugin = pluginOf(storage, pluginId);
    if (plugin === undefined) {
      const known = Object.keys(storage.plugins);
      return refusedChange(
        refusal(
          "plugin-not-found",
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
  if (update !== undefined) {
    try {
      next = await safeEval(update, { data: current }, updateTimeout);
    } catch (e: unknown) {
      return refusedChange(
        transformFailed(
          e,
          "Nothing was changed. The expression gets the current data as `data` and must return " +
            "the whole new data, e.g. `({ ...data, key: 1 })`.",
        ),
      );
    }
    if (next === undefined || next === null)
      return refusedChange(
        refusal(
          "expression-no-value",
          "The `update` expression returned no value. Nothing was changed.",
          "Return the whole new data, e.g. `({ ...data, key: 1 })`.",
        ),
      );
  } else {
    next = data;
  }

  if (isPlainObject(current) && !isPlainObject(next))
    return refusedChange(
      refusal(
        "data-not-object",
        "The current data is an object; the new data must be an object too. Nothing was changed.",
        "Read the data with get_block_state, change it and write the whole object back.",
      ),
    );

  const allowed = new Set(removeKeys ?? []);
  const dropped = missingTopLevelKeys(current, next).filter((k) => !allowed.has(k));
  if (dropped.length > 0)
    return refusedChange(
      refusal(
        "data-drops-keys",
        `The new data leaves out top-level keys of the current data: ${dropped.join(", ")}. ` +
          "Nothing was changed.",
        "Send the whole object: read it with get_block_state, change it and write all of it " +
          "back. To remove keys on purpose, name them in `removeKeys`.",
      ),
    );

  // A value equal to the current one has no new handles: nothing is checked.
  if (importHandles !== undefined) {
    const invalid = await invalidNewImportHandles(importHandles, current, next);
    if (invalid.length > 0) return refusedChange(invalidHandles(invalid));
  }

  return { kind: "write", current, next };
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
      settleError: errorMessage(e),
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

/** What {@link applyBlockPack} needs of a project; a middle-layer `Project` has it. */
export type BlockPackProject = Pick<Project, "updateBlockPack">;

/**
 * The one way this server moves a block to another block pack (`update_block`, `update_blocks`):
 * in the block's turn among this server's changes of it ({@link oneAtATime}), asking the middle layer for a pack on the
 * current block API. Answers the refusal of the shared block API guard when the pack is refused
 * for its block API (nothing is changed), `undefined` when the block was moved; any other failure
 * is thrown.
 *
 * `beforeWrite` runs when the block's turn starts, right before the write: what it throws is
 * thrown here and nothing is changed. A caller that waited for its turn checks there whether it
 * still wants the write.
 */
export async function applyBlockPack(
  project: BlockPackProject,
  blockId: BlockId,
  spec: BlockPackSpecAny,
  options: { resetArgs: boolean; author: AuthorMarker; beforeWrite?: () => void },
): Promise<Refusal | undefined> {
  try {
    await oneAtATime(project, blockId, async () => {
      options.beforeWrite?.();
      await project.updateBlockPack(blockId, spec, options.resetArgs, options.author, {
        requireModelAPIVersion: SUPPORTED_BLOCK_API,
      });
    });
  } catch (e: unknown) {
    const unsupported = unsupportedBlockApi(e);
    if (unsupported) return unsupported;
    throw e;
  }
  return undefined;
}
