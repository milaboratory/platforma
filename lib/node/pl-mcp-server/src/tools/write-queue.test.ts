import { asBlockId } from "@milaboratories/pl-model-common";
import { afterEach, describe, expect, test, vi } from "vitest";
import { QUEUED_TASK_TIMEOUT_MS, WriteQueue } from "./write-queue";

function deferred<T = void>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** A change that records when it starts and ends, and ends when the test says. */
function change(log: string[], name: string) {
  const gate = deferred();
  return {
    fn: async () => {
      log.push(`${name} start`);
      await gate.promise;
      log.push(`${name} end`);
      return name;
    },
    finish: () => gate.resolve(),
  };
}

const flush = () => new Promise((r) => setImmediate(r));

describe("WriteQueue", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test("changes of one block run one at a time, of two blocks side by side", async () => {
    const queue = new WriteQueue();
    const log: string[] = [];
    const a1 = change(log, "a1");
    const a2 = change(log, "a2");
    const b1 = change(log, "b1");
    const r1 = queue.run({ blockId: asBlockId("a") }, a1.fn);
    const r2 = queue.run({ blockId: asBlockId("a") }, a2.fn);
    const r3 = queue.run({ blockId: asBlockId("b") }, b1.fn);
    await flush();
    expect(log).toEqual(["a1 start", "b1 start"]);
    a1.finish();
    await flush();
    expect(log).toEqual(["a1 start", "b1 start", "a1 end", "a2 start"]);
    a2.finish();
    b1.finish();
    expect(await Promise.all([r1, r2, r3])).toEqual(["a1", "a2", "b1"]);
  });

  test("a change of the block list waits for every block, and every later change for it", async () => {
    const queue = new WriteQueue();
    const log: string[] = [];
    const a = change(log, "a");
    const b = change(log, "b");
    const reorder = change(log, "reorder");
    const after = change(log, "a-after");
    void queue.run({ blockId: asBlockId("a") }, a.fn);
    void queue.run({ blockId: asBlockId("b") }, b.fn);
    const r = queue.run("project", reorder.fn);
    void queue.run({ blockId: asBlockId("a") }, after.fn);
    await flush();
    expect(log).toEqual(["a start", "b start"]);
    a.finish();
    await flush();
    expect(log).not.toContain("reorder start");
    b.finish();
    await flush();
    expect(log.at(-1)).toBe("reorder start");
    reorder.finish();
    await r;
    await flush();
    expect(log.at(-1)).toBe("a-after start");
    after.finish();
  });

  test("a failed change does not stop the next one", async () => {
    const queue = new WriteQueue();
    await expect(
      queue.run({ blockId: asBlockId("a") }, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await queue.run({ blockId: asBlockId("a") }, async () => "next")).toBe("next");
  });

  test("a change stuck past the timeout lets the next one start", async () => {
    vi.useFakeTimers();
    const queue = new WriteQueue(1_000);
    const log: string[] = [];
    const stuck = change(log, "stuck");
    const next = change(log, "next");
    void queue.run({ blockId: asBlockId("a") }, stuck.fn);
    const r = queue.run({ blockId: asBlockId("a") }, next.fn);
    await vi.advanceTimersByTimeAsync(999);
    expect(log).toEqual(["stuck start"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(log).toEqual(["stuck start", "next start"]);
    next.finish();
    expect(await r).toBe("next");
    stuck.finish();
  });

  test("a change's turn starts when it starts, not when it is queued", async () => {
    vi.useFakeTimers();
    const queue = new WriteQueue();
    const minute = 60_000;
    expect(QUEUED_TASK_TIMEOUT_MS).toBe(5 * minute);
    const log: string[] = [];
    const first = change(log, "first");
    const second = change(log, "second");
    const third = change(log, "third");
    const r1 = queue.run({ blockId: asBlockId("a") }, first.fn);
    const r2 = queue.run({ blockId: asBlockId("a") }, second.fn);
    const r3 = queue.run({ blockId: asBlockId("a") }, third.fn);
    await vi.advanceTimersByTimeAsync(4 * minute);
    first.finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toEqual(["first start", "first end", "second start"]);
    // The second change has had four minutes of waiting; it still gets its full five-minute turn.
    await vi.advanceTimersByTimeAsync(5 * minute - 1);
    expect(log).toEqual(["first start", "first end", "second start"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(log).toEqual(["first start", "first end", "second start", "third start"]);
    second.finish();
    third.finish();
    expect(await Promise.all([r1, r2, r3])).toEqual(["first", "second", "third"]);
  });
});
