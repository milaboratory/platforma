import { asBlockId } from "@milaboratories/pl-model-common";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { AuthorMarker } from "./types";
import type { SettleBlockState, SettleOverviewBlock, SettleProject } from "./settle";
import {
  awaitBlockSettled,
  clampWait,
  compareAuthor,
  pendingOutputKeys,
  progressReporter,
  upstreamOfMarker,
} from "./settle";
import type { WaitContext } from "./settle";

type Outputs = Record<
  string,
  { ok: true; value: unknown; stable: boolean } | { ok: false; errors: string[] }
>;

/** The block every test waits for. */
const B = asBlockId("b");

const stable = (value: unknown) => ({ ok: true as const, value, stable: true });
const pending = () => ({ ok: true as const, value: undefined, stable: false });
const failed = () => ({ ok: false as const, errors: ["boom"] });

/**
 * A project whose block `b` has a state that a test changes with `set`, the way a middle-layer
 * computable changes: every change gets a new uTag and wakes the waiters of `awaitChange`.
 */
function fakeProject(initial: {
  state: SettleBlockState;
  marker?: string;
  blocks?: SettleOverviewBlock[];
}) {
  let state = initial.state;
  let marker = initial.marker;
  let blocks: SettleOverviewBlock[] = initial.blocks ?? [
    { id: "b", calculationStatus: "NotCalculated", upstreams: [] },
  ];
  let version = 0;
  let waiters: (() => void)[] = [];
  let looks = 0;

  const project: SettleProject<SettleBlockState> = {
    overview: { getValue: async () => ({ blocks }) },
    getBlockState: () => ({
      getFullValue: async () => {
        looks++;
        return { value: state, uTag: String(version), unstableMarker: marker };
      },
      awaitChange: async (signal, uTag) => {
        if (uTag !== String(version)) return;
        await new Promise<void>((resolve, reject) => {
          const onAbort = () => reject(new DOMException("aborted", "AbortError"));
          signal?.addEventListener("abort", onAbort, { once: true });
          waiters.push(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
          });
        });
      },
    }),
  };

  return {
    project,
    looks: () => looks,
    set(change: { state?: SettleBlockState; marker?: string; blocks?: SettleOverviewBlock[] }) {
      if (change.state !== undefined) state = change.state;
      if ("marker" in change) marker = change.marker;
      if (change.blocks !== undefined) blocks = change.blocks;
      version++;
      const woken = waiters;
      waiters = [];
      for (const w of woken) w();
    },
  };
}

const ours: AuthorMarker = { authorId: "mcp", localVersion: 3 };

describe("awaitBlockSettled", () => {
  test("settles at once when every output is computed or failed", async () => {
    const { project } = fakeProject({
      state: { author: ours, outputs: { a: stable(1), b: failed() } },
    });
    const result = await awaitBlockSettled(project, B, {
      timeoutMs: 1000,
      expectAuthor: ours,
      waitForRun: false,
    });
    expect(result).toMatchObject({ settled: true, pendingOutputs: [], runningUpstreams: [] });
    expect(result.superseded).toBeUndefined();
  });

  test("waits for the write it expects, then for the outputs", async () => {
    const fake = fakeProject({
      state: { author: { authorId: "mcp", localVersion: 2 }, outputs: { a: stable(1) } },
    });
    const wait = awaitBlockSettled(fake.project, B, {
      timeoutMs: 5000,
      expectAuthor: ours,
      waitForRun: false,
    });
    await delay(50);
    fake.set({ state: { author: ours, outputs: { a: pending() } } });
    await delay(150);
    fake.set({ state: { author: ours, outputs: { a: stable(2) } } });
    const result = await wait;
    expect(result.settled).toBe(true);
    expect(result.state.outputs).toEqual({ a: stable(2) });
  });

  test("without an expected write (a skipped write, a new block) any author will do", async () => {
    const { project } = fakeProject({
      state: { author: { authorId: "desktop", localVersion: 9 }, outputs: { a: stable(1) } },
    });
    const result = await awaitBlockSettled(project, B, { timeoutMs: 1000, waitForRun: false });
    expect(result.settled).toBe(true);
  });

  test("a later write supersedes the expected one", async () => {
    const { project } = fakeProject({
      state: { author: { authorId: "mcp", localVersion: 4 }, outputs: { a: stable(1) } },
    });
    const result = await awaitBlockSettled(project, B, {
      timeoutMs: 1000,
      expectAuthor: ours,
      waitForRun: false,
    });
    expect(result).toMatchObject({ settled: true, superseded: true });
  });

  test.each([["prod_not_locked:up"], ["no_data:up:main"]])(
    "returns early when the outputs wait for a running upstream (%s)",
    async (marker) => {
      const { project } = fakeProject({
        state: { author: ours, outputs: { a: pending() } },
        marker,
        blocks: [
          { id: "up", calculationStatus: "Running", upstreams: [] },
          { id: "b", calculationStatus: "NotCalculated", upstreams: ["up"] },
        ],
      });
      const started = Date.now();
      const result = await awaitBlockSettled(project, B, {
        timeoutMs: 10_000,
        expectAuthor: ours,
        waitForRun: false,
      });
      expect(Date.now() - started).toBeLessThan(1000);
      expect(result).toMatchObject({
        settled: false,
        stoppedBy: "upstream-running",
        waitingOn: "up",
        pendingOutputs: ["a"],
        runningUpstreams: ["up"],
      });
    },
  );

  test("does not return early for a marker naming a block that is done", async () => {
    const { project } = fakeProject({
      state: { outputs: { a: pending() } },
      marker: "prod_not_locked:up",
      blocks: [
        { id: "up", calculationStatus: "Done", upstreams: [] },
        { id: "b", calculationStatus: "NotCalculated", upstreams: ["up"] },
      ],
    });
    const result = await awaitBlockSettled(project, B, { timeoutMs: 300, waitForRun: false });
    expect(result).toEqual({
      settled: false,
      stoppedBy: "timeout",
      waitedMs: expect.any(Number),
      calculationStatus: "NotCalculated",
      state: { outputs: { a: pending() } },
      pendingOutputs: ["a"],
      runningUpstreams: [],
    });
    expect(result.waitedMs).toBeGreaterThanOrEqual(250);
  });

  test.each([
    ["prod_not_locked:up", "NotCalculated"],
    ["no_data:up:main", "NotCalculated"],
    ["prod_not_locked:up", "Limbo"],
  ])(
    "returns early when the outputs wait for an upstream that has not run (%s, %s)",
    async (marker, status) => {
      const { project } = fakeProject({
        state: { author: ours, outputs: { a: pending() } },
        marker,
        blocks: [
          { id: "up", calculationStatus: status, upstreams: [] },
          { id: "b", calculationStatus: "NotCalculated", upstreams: ["up"] },
        ],
      });
      const started = Date.now();
      const result = await awaitBlockSettled(project, B, {
        timeoutMs: 10_000,
        expectAuthor: ours,
        waitForRun: false,
      });
      expect(Date.now() - started).toBeLessThan(1000);
      expect(result).toMatchObject({
        settled: false,
        stoppedBy: "upstream-not-run",
        waitingOn: "up",
        waitingOnStatus: status,
        pendingOutputs: ["a"],
        runningUpstreams: [],
      });
    },
  );

  test("stops on the request's abort signal", async () => {
    const { project } = fakeProject({ state: { outputs: { a: pending() } } });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 100);
    const started = Date.now();
    const result = await awaitBlockSettled(project, B, {
      timeoutMs: 10_000,
      signal: controller.signal,
      waitForRun: false,
    });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(result).toMatchObject({ settled: false, stoppedBy: "aborted" });
  });

  test("does not spin on a state that never changes", async () => {
    const fake = fakeProject({ state: { outputs: { a: pending() } } });
    await awaitBlockSettled(fake.project, B, { timeoutMs: 300, waitForRun: false });
    expect(fake.looks()).toBeLessThanOrEqual(3);
  });

  test("with waitForRun, a running block is not settled until its run is over", async () => {
    const fake = fakeProject({
      state: { outputs: { a: stable(1) } },
      blocks: [{ id: "b", calculationStatus: "Running", upstreams: [] }],
    });
    const wait = awaitBlockSettled(fake.project, B, { timeoutMs: 5000, waitForRun: true });
    await delay(150);
    fake.set({ blocks: [{ id: "b", calculationStatus: "Done", upstreams: [] }] });
    const result = await wait;
    expect(result).toMatchObject({ settled: true, calculationStatus: "Done" });
    expect(result.waitedMs).toBeGreaterThanOrEqual(100);
  });

  test("with waitForRun, a running block waits for its upstream instead of returning early", async () => {
    const { project } = fakeProject({
      state: { outputs: { a: pending() } },
      marker: "prod_not_locked:up",
      blocks: [
        { id: "up", calculationStatus: "Running", upstreams: [] },
        { id: "b", calculationStatus: "Running", upstreams: ["up"] },
      ],
    });
    const result = await awaitBlockSettled(project, B, { timeoutMs: 300, waitForRun: true });
    expect(result).toMatchObject({
      settled: false,
      stoppedBy: "timeout",
      waitingOn: "up",
      runningUpstreams: ["up"],
    });
  });

  test.each([
    ["NotCalculated", "not-calculated"],
    ["Limbo", "limbo"],
  ])("with waitForRun, a block %s ends the wait", async (status, stoppedBy) => {
    const { project } = fakeProject({
      state: { outputs: {} },
      blocks: [{ id: "b", calculationStatus: status, upstreams: [] }],
    });
    const result = await awaitBlockSettled(project, B, { timeoutMs: 5000, waitForRun: true });
    expect(result).toMatchObject({ settled: false, stoppedBy });
  });

  test("a block removed while waiting ends the wait", async () => {
    const { project } = fakeProject({ state: { outputs: { a: pending() } }, blocks: [] });
    const result = await awaitBlockSettled(project, B, { timeoutMs: 5000, waitForRun: false });
    expect(result).toMatchObject({ settled: false, stoppedBy: "block-gone" });
  });

  test("reports progress while it waits", async () => {
    const { project } = fakeProject({ state: { outputs: { a: pending() } } });
    const calls: number[] = [];
    await awaitBlockSettled(project, B, {
      timeoutMs: 300,
      waitForRun: false,
      onProgress: (elapsed) => calls.push(elapsed),
    });
    expect(calls.length).toBeGreaterThan(0);
  });
});

describe("progress of a quiet wait", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test("a 50 s wait on a block that does not change sends progress every 5 s", async () => {
    vi.useFakeTimers();
    const { project } = fakeProject({ state: { outputs: { a: pending() } } });
    const notify = vi.fn(async () => {});
    const ctx: WaitContext = {
      mcpReq: { signal: new AbortController().signal, _meta: { progressToken: "t" }, notify },
    };
    const waiting = awaitBlockSettled(project, B, {
      timeoutMs: 50_000,
      waitForRun: false,
      onProgress: progressReporter(ctx, "Waiting"),
    });
    await vi.advanceTimersByTimeAsync(50_000);
    const result = await waiting;
    expect(result).toMatchObject({ settled: false, stoppedBy: "timeout" });
    // At 5, 10, ..., 45 s; the look at 50 s is the end of the wait.
    expect(notify.mock.calls.length).toBeGreaterThanOrEqual(9);
    expect(notify.mock.calls.length).toBeLessThanOrEqual(10);
  });
});

describe("progressReporter", () => {
  function call(progressToken: string | undefined) {
    const sent: unknown[] = [];
    const ctx: WaitContext = {
      mcpReq: {
        signal: new AbortController().signal,
        _meta: progressToken === undefined ? {} : { progressToken },
        notify: async (n) => {
          sent.push(n);
        },
      },
    };
    return { ctx, sent };
  }

  test("sends progress at most every 5 s when the request asked for it", () => {
    const { ctx, sent } = call("t1");
    const report = progressReporter(ctx, "Waiting");
    report?.(100, 50_000);
    report?.(5_100, 50_000);
    report?.(6_000, 50_000);
    report?.(10_200, 50_000);
    expect(sent).toEqual([
      {
        method: "notifications/progress",
        params: { progressToken: "t1", progress: 5_100, total: 50_000, message: "Waiting" },
      },
      {
        method: "notifications/progress",
        params: { progressToken: "t1", progress: 10_200, total: 50_000, message: "Waiting" },
      },
    ]);
  });

  test("sends nothing without a progress token", () => {
    expect(progressReporter(call(undefined).ctx, "Waiting")).toBeUndefined();
    expect(progressReporter(undefined, "Waiting")).toBeUndefined();
  });
});

describe("helpers", () => {
  test("pendingOutputKeys lists computed outputs that are not final", () => {
    const outputs: Outputs = { a: stable(1), b: pending(), c: failed() };
    expect(pendingOutputKeys(outputs)).toEqual(["b"]);
    expect(pendingOutputKeys(undefined)).toEqual([]);
  });

  test("upstreamOfMarker reads the block of the result pool's markers", () => {
    expect(upstreamOfMarker("prod_not_locked:abc")).toBe("abc");
    expect(upstreamOfMarker("no_data:abc:main")).toBe("abc");
    expect(upstreamOfMarker("staging_not_locked:abc")).toBeUndefined();
    expect(upstreamOfMarker(undefined)).toBeUndefined();
  });

  test("compareAuthor", () => {
    expect(compareAuthor(ours, ours)).toBe("same");
    expect(compareAuthor({ authorId: "mcp", localVersion: 2 }, ours)).toBe("earlier");
    expect(compareAuthor(undefined, ours)).toBe("earlier");
    expect(compareAuthor({ authorId: "mcp", localVersion: 4 }, ours)).toBe("later");
    expect(compareAuthor({ authorId: "desktop", localVersion: 1 }, ours)).toBe("later");
  });

  test("clampWait", () => {
    expect(clampWait(undefined, 30_000, 1000, 120_000)).toBe(30_000);
    expect(clampWait(10, 30_000, 1000, 120_000)).toBe(1000);
    expect(clampWait(1e9, 30_000, 1000, 120_000)).toBe(120_000);
    expect(clampWait(Number.NaN, 30_000, 1000, 120_000)).toBe(30_000);
  });
});

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
