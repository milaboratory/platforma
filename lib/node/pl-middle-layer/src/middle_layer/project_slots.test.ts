import { describe, expect, test } from "vitest";
import type { ProjectId } from "../model/project_model";
import type { SlotProject } from "./project_holds";
import { ProjectSlots } from "./project_holds";

/**
 * The hold bookkeeping of {@link ProjectSlots} on projects that are plain objects, so every
 * interleaving is set up exactly. What a real project does under it is covered against a backend
 * in `project_handles.test.ts`.
 */

const ID = "p1" as ProjectId;

class FakeProject implements SlotProject {
  destroyed = false;
  snapshots = 0;
  constructor(readonly serial: number) {}
  async destroy(): Promise<void> {
    await Promise.resolve();
    this.destroyed = true;
  }
  snapshotOnClose(): Promise<void> {
    this.snapshots++;
    return Promise.resolve();
  }
}

type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void; reject: (e: Error) => void };

function deferred<T>(): Deferred<T> {
  let resolve: (v: T) => void = () => {};
  let reject: (e: Error) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Slots whose loads finish when the test says so. */
function setup() {
  const loads: Deferred<void>[] = [];
  const projects: FakeProject[] = [];
  const goneCallbacks: ((p: FakeProject) => void)[] = [];
  const published: ProjectId[][] = [];
  const slots = new ProjectSlots<FakeProject>({
    load: async (_id, onGone) => {
      const gate = deferred<void>();
      loads.push(gate);
      await gate.promise;
      const project = new FakeProject(projects.length);
      projects.push(project);
      goneCallbacks.push(onGone);
      return project;
    },
    trackSnapshotWrite: () => {},
    publish: (open) => published.push(open),
    logger: { info: () => {}, warn: () => {} },
  });
  return { slots, loads, projects, goneCallbacks, published };
}

/** Lets every pending callback run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

describe("ProjectSlots", () => {
  test("concurrent acquires share one load and one project", async () => {
    const { slots, loads, projects } = setup();
    const acquires = [slots.acquire(ID, "a"), slots.acquire(ID, "b"), slots.acquire(ID, "c")];
    await settle();
    expect(loads).toHaveLength(1);
    loads[0].resolve();
    const handles = await Promise.all(acquires);
    expect(projects).toHaveLength(1);
    expect(new Set(handles.map((h) => h.project)).size).toBe(1);
    expect(slots.holders(ID).sort()).toEqual(["a", "b", "c"]);
  });

  test("the project is destroyed only when the last hold is released", async () => {
    const { slots, loads, projects, published } = setup();
    const acquiring = Promise.all([slots.acquire(ID, "a"), slots.acquire(ID, "b")]);
    await settle();
    loads[0].resolve();
    const [a, b] = await acquiring;
    expect(published.at(-1)).toEqual([ID]);

    await a.release();
    expect(projects[0].destroyed).toBe(false);
    expect(slots.get(ID)).toBe(projects[0]);

    await b.release();
    expect(projects[0].destroyed).toBe(true);
    expect(projects[0].snapshots).toBe(1);
    expect(slots.get(ID)).toBeUndefined();
    expect(published.at(-1)).toEqual([]);
  });

  test("a second release does nothing, and an ended handle has no project", async () => {
    const { slots, loads } = setup();
    const acquiring = Promise.all([slots.acquire(ID, "a"), slots.acquire(ID, "b")]);
    await settle();
    loads[0].resolve();
    const [a] = await acquiring;
    await a.release();
    await a.release();
    expect(slots.holders(ID)).toEqual(["b"]);
    expect(a.ended).toBe(true);
    expect(a.signal.reason).toBe("released");
    expect(() => a.project).toThrow(/has ended/);
  });

  test("an acquire right after the last release waits for the destroy and loads anew", async () => {
    const { slots, loads, projects } = setup();
    const first = slots.acquire(ID, "a");
    await settle();
    loads[0].resolve();
    const a = await first;
    const destroyed = a.release();
    expect(slots.get(ID)).toBeUndefined();
    const second = slots.acquire(ID, "b");
    await destroyed;
    await settle();
    expect(projects[0].destroyed).toBe(true);
    expect(loads).toHaveLength(2);
    loads[1].resolve();
    const b = await second;
    expect(b.project).toBe(projects[1]);
  });

  test("a failed load rejects every waiter and leaves nothing behind", async () => {
    const { slots, loads } = setup();
    const acquires = [slots.acquire(ID, "a"), slots.acquire(ID, "b")];
    await settle();
    loads[0].reject(new Error("load failed"));
    for (const acquire of acquires) await expect(acquire).rejects.toThrow("load failed");
    expect(slots.holders(ID)).toEqual([]);
    const again = slots.acquire(ID, "c");
    await settle();
    expect(loads).toHaveLength(2);
    loads[1].resolve();
    await again;
  });

  test("eviction ends every hold with its reason and destroys the project", async () => {
    const { slots, loads, projects } = setup();
    const acquiring = Promise.all([slots.acquire(ID, "a"), slots.acquire(ID, "b")]);
    await settle();
    loads[0].resolve();
    const [a, b] = await acquiring;
    await slots.evict(ID, "deleted");
    expect(a.signal.reason).toBe("deleted");
    expect(b.signal.reason).toBe("deleted");
    expect(projects[0].destroyed).toBe(true);
    // Nothing is written for a project that no longer exists.
    expect(projects[0].snapshots).toBe(0);
    await a.release();
  });

  test("eviction during the load rejects the waiters and destroys what the load produced", async () => {
    const { slots, loads, projects } = setup();
    const acquire = slots.acquire(ID, "a");
    await settle();
    const evicted = slots.evict(ID, "deleted");
    loads[0].resolve();
    await expect(acquire).rejects.toThrow(/not found/);
    await evicted;
    expect(projects[0].destroyed).toBe(true);
    expect(slots.get(ID)).toBeUndefined();
  });

  test("the project's own report that it was deleted evicts it", async () => {
    const { slots, loads, projects, goneCallbacks } = setup();
    const acquire = slots.acquire(ID, "a");
    await settle();
    loads[0].resolve();
    const a = await acquire;
    goneCallbacks[0](projects[0]);
    await settle();
    expect(a.signal.reason).toBe("deleted");
    expect(projects[0].destroyed).toBe(true);
  });

  test("after closeAll every hold has ended and acquires are refused", async () => {
    const { slots, loads, projects } = setup();
    const acquire = slots.acquire(ID, "a");
    await settle();
    loads[0].resolve();
    const a = await acquire;
    await slots.closeAll();
    expect(a.signal.reason).toBe("closed");
    expect(projects[0].destroyed).toBe(true);
    await expect(slots.acquire(ID, "b")).rejects.toThrow("Middle layer is closed");
  });
});
