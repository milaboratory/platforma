import { describe, expect, test } from "vitest";
import type { LegacyHold } from "./legacy_project_holds";
import { LegacyProjectHolds } from "./legacy_project_holds";

/**
 * The legacy open/close bookkeeping on holds that are plain objects, so every interleaving is set
 * up exactly. The real holds under it are covered against a backend in `project_handles.test.ts`.
 */

class FakeHold implements LegacyHold {
  private readonly controller = new AbortController();
  readonly signal = this.controller.signal;
  releases = 0;
  get ended(): boolean {
    return this.signal.aborted;
  }
  async release(): Promise<void> {
    this.releases++;
    this.controller.abort("released");
  }
  /** The hold taken from its holder, as a delete does. */
  end(): void {
    this.controller.abort("deleted");
  }
}

/** Holds whose acquires finish when the test says so. */
function setup() {
  const acquires: { resolve: () => void; reject: (e: Error) => void; hold: FakeHold }[] = [];
  const logs: string[] = [];
  const holds = new LegacyProjectHolds<string, FakeHold>(
    (_id) =>
      new Promise<FakeHold>((resolve, reject) => {
        const hold = new FakeHold();
        acquires.push({ resolve: () => resolve(hold), reject, hold });
      }),
    (msg) => logs.push(msg),
  );
  return { holds, acquires, logs };
}

/** Lets every pending callback run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

describe("LegacyProjectHolds", () => {
  test("a close while the open is still loading waits for it and releases its hold", async () => {
    const s = setup();
    const opening = s.holds.open("p");
    await settle();
    const closing = s.holds.close("p");
    await settle();
    expect(s.acquires).toHaveLength(1);

    s.acquires[0].resolve();
    await opening;
    await closing;

    expect(s.acquires[0].hold.releases).toBe(1);
    expect(s.holds.has("p")).toBe(false);
    expect(s.logs).toEqual([]);
  });

  test("open, close, open while loading: the last open holds the project", async () => {
    const s = setup();
    const calls = [s.holds.open("p"), s.holds.close("p"), s.holds.open("p")];
    await settle();
    s.acquires[0].resolve();
    await settle();
    expect(s.acquires).toHaveLength(2);
    s.acquires[1].resolve();
    await Promise.all(calls);

    expect(s.acquires[0].hold.releases).toBe(1);
    expect(s.acquires[1].hold.releases).toBe(0);
    expect(s.holds.has("p")).toBe(true);
  });

  test("two opens take one hold, and one close releases it", async () => {
    const s = setup();
    const opens = [s.holds.open("p"), s.holds.open("p")];
    await settle();
    s.acquires[0].resolve();
    await Promise.all(opens);
    expect(s.acquires).toHaveLength(1);

    await s.holds.close("p");
    expect(s.acquires[0].hold.releases).toBe(1);
    expect(s.holds.has("p")).toBe(false);
  });

  test("a failed open rejects, and a close after it has nothing to release", async () => {
    const s = setup();
    const opening = s.holds.open("p");
    const closing = s.holds.close("p");
    await settle();
    s.acquires[0].reject(new Error("not found"));

    await expect(opening).rejects.toThrow("not found");
    await closing;
    expect(s.logs).toEqual(["closeProject: project p is not held by openProject"]);
  });

  test("a hold taken from its holder is forgotten, and the next open takes a new one", async () => {
    const s = setup();
    const opening = s.holds.open("p");
    await settle();
    s.acquires[0].resolve();
    await opening;
    s.acquires[0].hold.end();
    expect(s.holds.has("p")).toBe(false);

    const again = s.holds.open("p");
    await settle();
    s.acquires[1].resolve();
    await again;
    expect(s.holds.has("p")).toBe(true);
  });

  test("projects do not wait for each other", async () => {
    const s = setup();
    const first = s.holds.open("a");
    const second = s.holds.open("b");
    await settle();
    expect(s.acquires).toHaveLength(2);
    s.acquires[1].resolve();
    await second;
    expect(s.holds.has("b")).toBe(true);
    s.acquires[0].resolve();
    await first;
  });
});
