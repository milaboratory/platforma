import { describe, expect, test, vi } from "vitest";
import {
  awaitImportsDone,
  collectImports,
  importsOf,
  MAX_IMPORT_ENTRIES,
  pendingUploadsOfProject,
  unfinishedImports,
} from "./imports";
import { uploadHandle } from "../test/files";

describe("import progress in outputs", () => {
  const progress = (done: boolean, extra: Record<string, unknown> = {}) => ({
    done,
    isUpload: true,
    ...extra,
  });
  const h1 = uploadHandle("/data/one.fastq");
  const h2 = uploadHandle("/data/two.fastq");

  test("found as the value, in a record keyed by handle, and in [handle, progress] pairs", () => {
    const entries = collectImports({
      single: { ok: true, value: progress(true) },
      byHandle: {
        ok: true,
        value: {
          [h1]: progress(false, { status: { progress: 0.5, bytesProcessed: 50, bytesTotal: 100 } }),
          [h2]: progress(false),
        },
      },
      pairs: { ok: true, value: [[h1, progress(false, { lastError: "timeout" })]] },
      nested: { ok: true, value: { samples: { s1: { progress: progress(true) } } } },
      failed: { ok: false, errors: [{ message: "boom" }] },
    });
    expect(entries.map((e) => [e.output, e.path, e.file, e.state])).toEqual([
      ["single", "(value)", undefined, "done"],
      ["byHandle", `[${JSON.stringify(h1)}]`, "one.fastq", "inProgress"],
      ["byHandle", `[${JSON.stringify(h2)}]`, "two.fastq", "notStarted"],
      ["pairs", "[0][1]", "one.fastq", "failed"],
      ["nested", '["samples"]["s1"]["progress"]', undefined, "done"],
    ]);
  });

  test("summary: counts, bytes, foreign uploads, pending entries failed first", () => {
    const summary = importsOf({
      a: {
        ok: true,
        value: [
          progress(true, { status: { progress: 1, bytesProcessed: 10, bytesTotal: 10 } }),
          progress(false, { status: { progress: 0.1, bytesProcessed: 1, bytesTotal: 10 } }),
          progress(false, { isUploadSignMatch: false }),
          progress(false, { lastError: "x" }),
        ],
      },
    });
    expect(summary).toMatchObject({
      total: 4,
      done: 1,
      inProgress: 1,
      notStarted: 0,
      failed: 1,
      foreign: 1,
      bytesProcessed: 11,
      bytesTotal: 20,
    });
    expect(summary?.pending?.map((e) => e.state)).toEqual(["failed", "inProgress", "foreign"]);
    expect(unfinishedImports(summary)).toBe(2);
    expect(importsOf({ a: { ok: true, value: { x: 1 } } })).toBeUndefined();
  });

  test("at most 20 pending entries", () => {
    const summary = importsOf({
      a: { ok: true, value: Array.from({ length: 25 }, () => progress(false)) },
    });
    expect(summary?.pending).toHaveLength(MAX_IMPORT_ENTRIES);
    expect(summary?.morePending).toBe(5);
  });

  test("a project's pending uploads count every block, uploads in progress or not started only", async () => {
    const states: Record<string, { outputs?: unknown }> = {
      // A block that never ran: its pre-run started the upload.
      prerun: {
        outputs: {
          h: {
            ok: true,
            value: progress(false, { status: { progress: 0.1, bytesProcessed: 10 } }),
          },
        },
      },
      running: { outputs: { h: { ok: true, value: progress(false) } } },
      other: {
        outputs: {
          done: { ok: true, value: progress(true, { status: { bytesProcessed: 5 } }) },
          failed: { ok: true, value: progress(false, { lastError: "denied" }) },
          foreign: { ok: true, value: progress(false, { isUploadSignMatch: false }) },
          library: { ok: true, value: { done: false, isUpload: false } },
        },
      },
    };
    const read: string[] = [];
    const pending = await pendingUploadsOfProject({
      overview: {
        getValue: async () => ({ blocks: [{ id: "prerun" }, { id: "running" }, { id: "other" }] }),
      },
      getBlockState: (id) => ({
        getValue: async () => {
          read.push(id);
          return states[id];
        },
      }),
    });
    expect(pending).toEqual({ count: 2, bytesProcessed: 15 });
    expect(read).toEqual(["prerun", "running", "other"]);
  });

  test("awaitImportsDone waits for the state to show them done", async () => {
    const values = [
      { outputs: { h: { ok: true, value: progress(false) } } },
      { outputs: { h: { ok: true, value: progress(true) } } },
    ];
    let i = 0;
    const wait = await awaitImportsDone(
      {
        getFullValue: async () => ({ value: values[Math.min(i, 1)], uTag: String(i) }),
        awaitChange: async () => {
          i++;
        },
      },
      { timeoutMs: 5_000 },
    );
    expect(wait.done).toBe(true);
    expect(wait.imports).toMatchObject({ total: 1, done: 1 });
  });

  test("awaitImportsDone runs out of time with what is left", async () => {
    const wait = await awaitImportsDone(
      {
        getFullValue: async () => ({
          value: { outputs: { h: { ok: true, value: progress(false) } } },
          uTag: "1",
        }),
        awaitChange: (s?: AbortSignal) =>
          new Promise<void>((_, reject) =>
            s?.addEventListener("abort", () => reject(new Error("aborted"))),
          ),
      },
      { timeoutMs: 50 },
    );
    expect(wait).toMatchObject({ done: false, aborted: false });
    expect(wait.imports?.notStarted).toBe(1);
  });

  test("awaitImportsDone looks again every 5 s without a change, and ends on the request's abort", async () => {
    vi.useFakeTimers();
    try {
      const looks: number[] = [];
      const controller = new AbortController();
      const pending = awaitImportsDone(
        {
          getFullValue: async () => ({
            value: { outputs: { h: { ok: true, value: progress(false) } } },
            uTag: "1",
          }),
          // A state that never changes: only a wake-up or the abort ends a wait.
          awaitChange: (s?: AbortSignal) =>
            new Promise<void>((_, reject) =>
              s?.addEventListener("abort", () => reject(new Error("aborted"))),
            ),
        },
        {
          timeoutMs: 60_000,
          signal: controller.signal,
          onProgress: (elapsedMs) => looks.push(elapsedMs),
        },
      );
      await vi.advanceTimersByTimeAsync(12_000);
      expect(looks).toEqual([0, 5_000, 10_000]);
      controller.abort();
      await vi.advanceTimersByTimeAsync(0);
      const wait = await pending;
      expect(wait).toMatchObject({ done: false, aborted: true, waitedMs: 12_000 });
    } finally {
      vi.useRealTimers();
    }
  });
});
