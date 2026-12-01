import { asBlockId, type BlockId } from "@milaboratories/pl-model-common";
import type { AuthorMarker } from "./types";

/** What {@link awaitBlockSettled} reads of a block state. */
export type SettleBlockState = {
  author?: AuthorMarker | undefined;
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
   * The marker of a write to wait for: outputs count only once the block state carries it. A state
   * carrying a later write (of this server or anybody else) ends the expectation: `superseded`.
   * Leave it out when nothing was written (a skipped write, a new block).
   */
  expectAuthor?: AuthorMarker;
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
  /** A later write replaced the one the wait was for; the outputs are those of the later one. */
  superseded?: true;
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
  if (spent < MIN_ITERATION_MS && !signal.aborted) await sleep(MIN_ITERATION_MS - spent, signal);
}

async function settleLoop<S extends SettleBlockState>(
  project: SettleProject<S>,
  blockId: BlockId,
  options: SettleOptions,
  start: number,
  signal: AbortSignal,
): Promise<SettleResult<S>> {
  const computable = project.getBlockState(blockId);
  let expectAuthor = options.expectAuthor;
  let superseded = false;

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
      ...(superseded ? { superseded: true as const } : {}),
    });

    if (overview !== undefined && block === undefined) return result(false, "block-gone");

    if (expectAuthor !== undefined) {
      const seen = compareAuthor(full.value.author, expectAuthor);
      if (seen === "later") {
        superseded = true;
        expectAuthor = undefined;
      }
    }
    const authorSeen =
      expectAuthor === undefined || compareAuthor(full.value.author, expectAuthor) === "same";

    if (options.waitForRun && status === "NotCalculated") return result(false, "not-calculated");
    if (options.waitForRun && status === "Limbo") return result(false, "limbo");
    const runPending = options.waitForRun && status === "Running";

    if (
      authorSeen &&
      !runPending &&
      full.value.outputs !== undefined &&
      pendingOutputs.length === 0
    )
      return result(true);

    if (authorSeen && !runPending && pendingOutputs.length > 0 && upstreamHalt !== undefined)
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

/**
 * How the author marker of a block state compares to the marker of an expected write: the same
 * write, an `earlier` one (the state has not caught up yet, or nobody marked it), or a `later` one
 * (a later write of the same writer, or a write of another writer).
 */
export function compareAuthor(
  actual: AuthorMarker | undefined,
  expected: AuthorMarker,
): "same" | "earlier" | "later" {
  if (actual === undefined) return "earlier";
  if (actual.authorId !== expected.authorId) return "later";
  if (actual.localVersion < expected.localVersion) return "earlier";
  return actual.localVersion === expected.localVersion ? "same" : "later";
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
  });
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
 * Returns a progress callback for {@link SettleOptions.onProgress} that sends a progress
 * notification at most every {@link PROGRESS_INTERVAL_MS}, when the request asked for progress
 * (carries a `progressToken`); `undefined` otherwise. Progress counts milliseconds waited; a
 * call with no more time waited than the last one sent sends nothing, so the progress a client
 * sees only grows. `message` is the default text; a call may give its own (a later phase of the
 * same wait).
 */
export function progressReporter(
  ctx: WaitContext | undefined,
  message: string,
): ((elapsedMs: number, timeoutMs: number, phase?: string) => void) | undefined {
  const token = ctx?.mcpReq._meta?.progressToken;
  if (ctx === undefined || token === undefined) return undefined;
  let lastSent = 0;
  return (elapsedMs, timeoutMs, phase) => {
    if (elapsedMs - lastSent < PROGRESS_INTERVAL_MS) return;
    lastSent = elapsedMs;
    ctx.mcpReq
      .notify({
        method: "notifications/progress",
        params: {
          progressToken: token,
          progress: elapsedMs,
          total: timeoutMs,
          message: phase ?? message,
        },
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
  return Math.min(max, Math.max(min, Math.round(requested)));
}
