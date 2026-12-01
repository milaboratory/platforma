import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { BlockCalculationStatus } from "@milaboratories/pl-middle-layer";
import { asProjectId } from "@milaboratories/pl-model-common";
import type { AwaitBlockState, AwaitInput, AwaitOverviewBlock, AwaitProject } from "./await";
import { awaitBlockDone } from "./await";
import { asBlockId } from "./ids";
import type { WaitContext } from "./settle";

/** A block of the overview, with neutral defaults. */
function overviewBlock(overrides: Partial<AwaitOverviewBlock> = {}): AwaitOverviewBlock {
  return {
    id: "b",
    title: "Block",
    label: "Block",
    calculationStatus: "NotCalculated",
    canRun: true,
    stale: true,
    outputErrors: false,
    missingReference: false,
    upstreams: [],
    ...overrides,
  };
}

/** Raw storage of a BlockModelV3 block. */
const storage = { __pl_a7f3e2b9__: "v1", __dataVersion: "v1", __data: { file: "x" } };

const upload = (done: boolean, bytesProcessed = 0) => ({
  ok: true,
  stable: true,
  value: { done, isUpload: true, status: { progress: done ? 1 : 0.5, bytesProcessed } },
});

/**
 * A project with one block `b`; a test changes its status and outputs with `set`, the way the
 * middle layer's computables change: every change wakes the waiters.
 */
function fakeProject(initial: {
  status: BlockCalculationStatus;
  outputs?: Record<string, unknown>;
  stale?: boolean;
}) {
  let block = overviewBlock({ calculationStatus: initial.status, stale: initial.stale ?? true });
  let state: AwaitBlockState = { blockStorage: storage, outputs: initial.outputs };
  let version = 0;
  let waiters: (() => void)[] = [];

  const project: AwaitProject = {
    overview: { getValue: async () => ({ blocks: [block] }) },
    getBlockState: () => ({
      getValue: async () => state,
      getFullValue: async () => ({ value: state, uTag: String(version) }),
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
    getBlockReadiness: () => ({ getValue: async () => undefined }),
  };

  return {
    project,
    set(change: {
      status?: BlockCalculationStatus;
      outputs?: Record<string, unknown>;
      stale?: boolean;
    }) {
      if (change.status !== undefined) block = { ...block, calculationStatus: change.status };
      if (change.stale !== undefined) block = { ...block, stale: change.stale };
      if (change.outputs !== undefined) state = { ...state, outputs: change.outputs };
      version++;
      const woken = waiters;
      waiters = [];
      for (const w of woken) w();
    },
  };
}

function input(overrides: Partial<AwaitInput> = {}): AwaitInput {
  return { projectId: asProjectId("p"), blockId: asBlockId("b"), timeout: 60_000, ...overrides };
}

type Result = { content: { text: string }[]; isError?: boolean };

function json(result: Result): Record<string, unknown> {
  expect(result.isError).toBeUndefined();
  return JSON.parse(result.content[0].text);
}

/** A tool call that asked for progress; `sent` collects what it was sent. */
function progressCall() {
  const sent: { progress: number; message?: string }[] = [];
  const call: WaitContext = {
    mcpReq: {
      signal: new AbortController().signal,
      _meta: { progressToken: "t" },
      notify: async ({ params }) => {
        sent.push({ progress: params.progress, message: params.message });
      },
    },
  };
  return { call, sent };
}

describe("await_block_done", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("a block that never ran answers at once without waitForImports", async () => {
    const { project } = fakeProject({ status: "NotCalculated", outputs: { h: upload(false) } });
    const result = json(await awaitBlockDone(project, input()));
    expect(result.status).toBe("NotCalculated");
    expect(result.imports).toMatchObject({ total: 1, done: 0 });
  });

  test("with waitForImports, a block that never ran waits for the uploads its pre-run started", async () => {
    const fake = fakeProject({ status: "NotCalculated", outputs: { h: upload(false) } });
    const answer = awaitBlockDone(fake.project, input({ waitForImports: true }));
    await vi.advanceTimersByTimeAsync(3_000);
    fake.set({ outputs: { h: upload(true, 10) } });
    const result = json(await answer);
    expect(result.status).toBe("NotCalculated");
    expect(result.imports).toMatchObject({ total: 1, done: 1 });
    expect(result.waitedMs).toBeGreaterThanOrEqual(3_000);
  });

  test("with waitForImports, uploads of a block that never ran that do not finish time out", async () => {
    const fake = fakeProject({ status: "NotCalculated", outputs: { h: upload(false) } });
    const answer = awaitBlockDone(fake.project, input({ waitForImports: true, timeout: 2_000 }));
    await vi.advanceTimersByTimeAsync(2_500);
    const result = json(await answer);
    expect(result).toMatchObject({ timedOut: true, status: "NotCalculated", settled: false });
    expect(result.hint).toContain("has not run");
  });

  test("progress only grows across the run and the uploads", async () => {
    const fake = fakeProject({
      status: "Running",
      outputs: { h: { ok: true, stable: false, value: undefined } },
    });
    const { call, sent } = progressCall();
    const answer = awaitBlockDone(fake.project, input({ waitForImports: true }), { call });
    await vi.advanceTimersByTimeAsync(12_000);
    fake.set({ status: "Done", stale: false, outputs: { h: upload(false, 5) } });
    await vi.advanceTimersByTimeAsync(12_000);
    fake.set({ outputs: { h: upload(true, 10) } });
    expect(json(await answer).status).toBe("Done");

    const values = sent.map((s) => s.progress);
    expect(values.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < values.length; i++) expect(values[i]).toBeGreaterThan(values[i - 1]);
    expect(sent[0].message).toBe("Waiting for the block to finish");
    expect(sent.at(-1)?.message).toBe("Waiting for the block's imports");
  });

  test("a block whose results are from an earlier configuration is Done and stale, with a note", async () => {
    const { project } = fakeProject({
      status: "Done",
      stale: true,
      outputs: { a: { ok: true, stable: true, value: 1 } },
    });
    const result = json(await awaitBlockDone(project, input()));
    expect(result).toMatchObject({ status: "Done", stale: true });
    expect(result.note).toContain("earlier configuration");
    expect(result.note).toContain("run_block");

    const transformed = json(
      await awaitBlockDone(project, input({ transform: "outputs.a.value" })),
    );
    expect(transformed).toMatchObject({ status: "Done", stale: true, result: 1 });
  });

  test("a block whose results follow its data is not stale", async () => {
    const { project } = fakeProject({
      status: "Done",
      stale: false,
      outputs: { a: { ok: true, stable: true, value: 1 } },
    });
    const result = json(await awaitBlockDone(project, input()));
    expect(result.stale).toBeUndefined();
    expect(result.note).toBeUndefined();
  });
});
