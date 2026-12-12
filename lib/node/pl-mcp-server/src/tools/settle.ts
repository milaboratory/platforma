import { asBlockId, type BlockId } from "@milaboratories/pl-model-common";
import { clamp } from "@milaboratories/helpers";
import { delay } from "es-toolkit";
import { z } from "zod";

/** What {@link awaitBlockSettled} reads of a block state. */
export type SettleBlockState = {
  outputs?: Record<string, unknown> | undefined;
};

/** What {@link awaitBlockSettled} reads of a block of the project overview. */
export type SettleOverviewBlock = {
  id: string;
  calculationStatus: string;
  upstreams: string[];
};

/** The block state computable as {@link awaitBlockSettled} uses it; a middle-layer `Computable`. */
export type SettleStateComputable<S extends SettleBlockState> = {
  getFullValue(): Promise<{ value: S; uTag: string; unstableMarker?: string | undefined }>;
  awaitChange(abortSignal?: AbortSignal, uTag?: string): Promise<void>;
};

/** What {@link awaitBlockSettled} needs of a project; a `Project` of the middle layer has it. */
export type SettleProject<S extends SettleBlockState> = {
  overview: { getValue(): Promise<{ blocks: SettleOverviewBlock[] } | undefined> };
  getBlockState(blockId: BlockId): SettleStateComputable<S>;
};

/** Options of {@link awaitBlockSettled}. */
export type SettleOptions = {
  /** The longest the wait takes. */
  timeoutMs: number;
  /** Ends the wait early: the request was cancelled. */
  signal?: AbortSignal;
  /**
   * Wait for the block's run as well: a running block is not settled, and a block that is not
   * calculated or is in limbo ends the wait (`stoppedBy`).
   */
  waitForRun: boolean;
  /**
   * Called on every look at the block, for progress notifications: at least every
   * {@link WAKE_INTERVAL_MS}, also while the block does not change.
   */
  onProgress?: (elapsedMs: number, timeoutMs: number) => void;
};

/** How {@link awaitBlockSettled} ended. */
export type SettleResult<S extends SettleBlockState> = {
  /** Every output of the block is computed or failed (and with `waitForRun`, the run is over). */
  settled: boolean;
  /**
   * Why the wait ended unsettled: out of time, the request was cancelled, the outputs wait for an
   * upstream block that is running or that has not run (not calculated, or in limbo), named by
   * `waitingOn`, or (with `waitForRun`) the block is not calculated or is in limbo. `block-gone`:
   * the block was removed while waiting.
   */
  stoppedBy?:
    | "timeout"
    | "aborted"
    | "upstream-running"
    | "upstream-not-run"
    | "not-calculated"
    | "limbo"
    | "block-gone";
  waitedMs: number;
  /** The block's calculation status when the wait ended. */
  calculationStatus: string | undefined;
  /** The last block state read. */
  state: S;
  /** The outputs that have no final value yet. */
  pendingOutputs: string[];
  /**
   * The upstream block the pending outputs wait for, when the block state names it and that
   * block is running or has not run (see `waitingOnStatus`).
   */
  waitingOn?: BlockId;
  /** The calculation status of the `waitingOn` block. */
  waitingOnStatus?: string;
  /** The blocks above that are running. */
  runningUpstreams: BlockId[];
};

/** The shortest time one look at the block takes, so a computable that changes all the time does not spin. */
const MIN_ITERATION_MS = 100;

/**
 * The longest one look at the block waits for a change before looking again: a wait on a block
 * that does not change still wakes on schedule, so its progress notifications go out.
 */
export const WAKE_INTERVAL_MS = 5000;

/**
 * Waits until every output of a block is either computed (stable) or failed. Only the outputs of
 * this block count: the block state's own `stable` flag also waits for the titles of every other
 * block of the project.
 *
 * Returns early, unsettled, when the pending outputs wait for an upstream block that is running
 * or has not run: the block state is marked `prod_not_locked:<id>` or `no_data:<id>:<export>` and
 * block `<id>` is running (the outputs settle only after it finishes, which may take longer than
 * any wait here), or is not calculated or in limbo (they settle only after somebody runs it).
 * (With `waitForRun` and the block itself running, the wait goes on: the run includes the
 * upstream.)
 */
export async function awaitBlockSettled<S extends SettleBlockState>(
  project: SettleProject<S>,
  blockId: BlockId,
  options: SettleOptions,
): Promise<SettleResult<S>> {
  const start = Date.now();
  return await withDeadline(options.timeoutMs, options.signal, (signal) =>
    settleLoop(project, blockId, options, start, signal),
  );
}

/**
 * Runs `wait` with a signal that fires when `signal` (the request's) does or `timeoutMs` runs
 * out, whichever comes first.
 */
export async function withDeadline<T>(
  timeoutMs: number,
  signal: AbortSignal | undefined,
  wait: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const deadline = new AbortController();
  const deadlineTimer = setTimeout(() => deadline.abort(), Math.max(0, timeoutMs));
  try {
    return await wait(signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal);
  } finally {
    clearTimeout(deadlineTimer);
  }
}

/**
 * One wait of a waiting loop for a computable to change from `uTag`: it ends on the change, on
 * `signal`, or after {@link WAKE_INTERVAL_MS} without a change (so the loop looks again and sends
 * its progress), and not before {@link MIN_ITERATION_MS} after `iterationStart` (so a computable
 * that changes all the time does not spin).
 */
export async function awaitChangeOrWake(
  computable: { awaitChange(abortSignal?: AbortSignal, uTag?: string): Promise<void> },
  uTag: string,
  signal: AbortSignal,
  iterationStart: number,
): Promise<void> {
  const wake = new AbortController();
  const wakeTimer = setTimeout(() => wake.abort(), WAKE_INTERVAL_MS);
  try {
    await computable.awaitChange(AbortSignal.any([signal, wake.signal]), uTag);
  } catch {
    // the wait ended or the wake-up came; the next look decides
  } finally {
    clearTimeout(wakeTimer);
  }
  const spent = Date.now() - iterationStart;
  if (spent < MIN_ITERATION_MS && !signal.aborted)
    // An abort ends the pause early (`delay` rejects then); the next look sees the signal.
    await delay(MIN_ITERATION_MS - spent, { signal }).catch(() => {});
}

async function settleLoop<S extends SettleBlockState>(
  project: SettleProject<S>,
  blockId: BlockId,
  options: SettleOptions,
  start: number,
  signal: AbortSignal,
): Promise<SettleResult<S>> {
  const computable = project.getBlockState(blockId);

  for (;;) {
    const iterationStart = Date.now();
    const full = await computable.getFullValue();
    const overview = await project.overview.getValue();
    const blocks = overview?.blocks ?? [];
    const block = blocks.find((b) => b.id === blockId);
    const status = block?.calculationStatus;
    const running = new Set(
      blocks.filter((b) => b.calculationStatus === "Running").map((b) => b.id),
    );
    const pendingOutputs = pendingOutputKeys(full.value.outputs);
    const runningUpstreams = (block?.upstreams ?? [])
      .filter((id) => running.has(id))
      .map(asBlockId);
    const markerUpstream = upstreamOfMarker(full.unstableMarker);
    const markerStatus = blocks.find((b) => b.id === markerUpstream)?.calculationStatus;
    const upstreamHalt =
      markerStatus === "Running"
        ? "upstream-running"
        : markerStatus === "NotCalculated" || markerStatus === "Limbo"
          ? "upstream-not-run"
          : undefined;
    const waitingOn = upstreamHalt === undefined ? undefined : markerUpstream;

    const result = (
      settled: boolean,
      stoppedBy?: SettleResult<S>["stoppedBy"],
    ): SettleResult<S> => ({
      settled,
      ...(stoppedBy === undefined ? {} : { stoppedBy }),
      waitedMs: Date.now() - start,
      calculationStatus: status,
      state: full.value,
      pendingOutputs,
      ...(waitingOn !== undefined ? { waitingOn, waitingOnStatus: markerStatus } : {}),
      runningUpstreams,
    });

    if (overview !== undefined && block === undefined) return result(false, "block-gone");

    if (options.waitForRun && status === "NotCalculated") return result(false, "not-calculated");
    if (options.waitForRun && status === "Limbo") return result(false, "limbo");
    const runPending = options.waitForRun && status === "Running";

    if (!runPending && full.value.outputs !== undefined && pendingOutputs.length === 0)
      return result(true);

    if (!runPending && pendingOutputs.length > 0 && upstreamHalt !== undefined)
      return result(false, upstreamHalt);

    if (signal.aborted) return result(false, options.signal?.aborted ? "aborted" : "timeout");
    options.onProgress?.(Date.now() - start, options.timeoutMs);

    await awaitChangeOrWake(computable, full.uTag, signal, iterationStart);
  }
}

/** The keys of outputs that are computed but not final yet (`stable: false`). */
export function pendingOutputKeys(outputs: Record<string, unknown> | undefined): string[] {
  if (outputs === undefined) return [];
  return Object.entries(outputs)
    .filter(
      ([, o]) =>
        typeof o === "object" &&
        o !== null &&
        "ok" in o &&
        o.ok === true &&
        "stable" in o &&
        o.stable === false,
    )
    .map(([key]) => key);
}

/**
 * The upstream block an unstable marker of the result pool names: `prod_not_locked:<id>` (the
 * block's results are not final yet) or `no_data:<id>:<export>` (an export of it has no data yet).
 */
export function upstreamOfMarker(marker: string | undefined): BlockId | undefined {
  if (marker === undefined) return undefined;
  const match = /^(?:prod_not_locked:(.+)|no_data:([^:]+):)/.exec(marker);
  const id = match?.[1] ?? match?.[2];
  return id === undefined ? undefined : asBlockId(id);
}

/** The context of a tool call, as far as a waiting tool uses it. */
export type WaitContext = {
  mcpReq: {
    signal: AbortSignal;
    _meta?: { progressToken?: string | number; [key: string]: unknown } | undefined;
    notify: (notification: {
      method: "notifications/progress";
      params: {
        progressToken: string | number;
        progress: number;
        total?: number;
        message?: string;
      };
    }) => Promise<void>;
  };
};

/** How often a waiting tool sends a progress notification. */
const PROGRESS_INTERVAL_MS = 5000;

/**
 * Returns a progress callback (for {@link SettleOptions.onProgress} and the like) that sends a
 * progress notification once the progress grew by at least `step` since the last one sent, when
 * the request asked for progress (carries a `progressToken`); `undefined` otherwise. By default
 * progress counts milliseconds waited, sent at most every {@link PROGRESS_INTERVAL_MS}; a count
 * of items takes a `step` of 1. The progress a client sees only grows. `message` is the default
 * text; a call may give its own (a later phase of the same wait).
 */
export function progressReporter(
  ctx: WaitContext | undefined,
  message: string,
  step: number = PROGRESS_INTERVAL_MS,
): ((progress: number, total: number, phase?: string) => void) | undefined {
  const token = ctx?.mcpReq._meta?.progressToken;
  if (ctx === undefined || token === undefined) return undefined;
  let lastSent = 0;
  return (progress, total, phase) => {
    if (progress - lastSent < step) return;
    lastSent = progress;
    ctx.mcpReq
      .notify({
        method: "notifications/progress",
        params: { progressToken: token, progress, total, message: phase ?? message },
      })
      .catch(() => {
        // the client went away; the wait ends on the abort signal
      });
  };
}

/** Clamps a wait the caller asked for to `[min, max]`; `fallback` when none was asked for. */
export function clampWait(
  requested: number | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (requested === undefined || !Number.isFinite(requested)) return fallback;
  return clamp(Math.round(requested), min, max);
}

/** The bounds of a wait a caller asks for, in milliseconds. */
export type WaitBounds = { defaultMs: number; minMs: number; maxMs: number };

/**
 * The wait of a change for the block's outputs to settle (add_block, set_block_data,
 * set_block_params). The longest is for clients whose request timeout is longer than the common
 * 60 s.
 */
export const WRITE_WAIT: WaitBounds = { defaultMs: 30_000, minMs: 1_000, maxMs: 120_000 };

/**
 * The wait for a block's run (await_block_done), and how long update_blocks goes on starting
 * blocks. The default is under the 60 s after which common MCP clients give up on a request; the
 * longest is for clients whose request timeout is that long.
 */
export const RUN_WAIT: WaitBounds = { defaultMs: 50_000, minMs: 1_000, maxMs: 600_000 };

/**
 * The `timeout` argument of a tool that waits: `what` (by default, the longest wait) in ms, within
 * `bounds`; a value out of them is taken as the nearest bound, as the description says.
 * {@link waitTimeout} reads it.
 */
export function timeoutArg(bounds: WaitBounds, what = "The longest wait in ms") {
  return z
    .number()
    .default(bounds.defaultMs)
    .describe(
      `${what} (default ${bounds.defaultMs}, from ${bounds.minMs} to ${bounds.maxMs}; a value out ` +
        "of that range is taken as the nearest bound).",
    );
}

/** The wait a `timeout` argument asks for, within `bounds` (see {@link clampWait}). */
export function waitTimeout(timeout: number | undefined, bounds: WaitBounds): number {
  return clampWait(timeout, bounds.defaultMs, bounds.minMs, bounds.maxMs);
}

/** The wait arguments of a change as a tool's input gives them. */
export type WriteWaitInput = { wait?: boolean; timeout?: number };

/**
 * The `wait` and `timeout` arguments of a tool that changes a block and then waits for `what` (the
 * block's outputs to settle) unless asked not to, or, when it does not wait by default, when asked
 * to. {@link writeWait} reads them.
 */
export function writeWaitArgs(waitsByDefault: boolean, what: string) {
  return {
    wait: z
      .boolean()
      .default(waitsByDefault)
      .describe(`Wait for ${what} before answering (default ${waitsByDefault}).`),
    timeout: timeoutArg(WRITE_WAIT),
  };
}

/** What the wait arguments of a change ask for (see {@link writeWaitArgs}). */
export function writeWait(
  input: WriteWaitInput,
  waitsByDefault: boolean,
): { wait: boolean; timeoutMs: number } {
  return { wait: input.wait ?? waitsByDefault, timeoutMs: waitTimeout(input.timeout, WRITE_WAIT) };
}
