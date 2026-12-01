import { describe, expect, test } from "vitest";
import type { ProjectId } from "../model/project_model";
import type { SlotProject } from "./project_holds";
import {
  asProjectHolder,
  isProjectInUseError,
  ProjectInUseError,
  ProjectSlots,
} from "./project_holds";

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
function setup(
  options: {
    /** Runs at the end of a load, before it returns the project. */
    beforeLoaded?: (project: FakeProject, onGone: (p: FakeProject) => void) => void;
    /** What the project list says after a failed load. */
    deleted?: () => boolean;
  } = {},
) {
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
      options.beforeLoaded?.(project, onGone);
      return project;
    },
    isDeleted: async () => options.deleted?.() ?? false,
    trackSnapshotWrite: () => {},
    publish: (open) => published.push(open),
    logger: { info: () => {}, warn: () => {} },
  });
  return { slots, loads, projects, goneCallbacks, published };
}

/** Opens the project with one hold per label. */
async function opened(s: ReturnType<typeof setup>, ...holders: string[]) {
  const acquiring = Promise.all(holders.map((h) => s.slots.acquire(ID, asProjectHolder(h))));
  await settle();
  s.loads.at(-1)?.resolve();
  return await acquiring;
}

/** Lets every pending callback run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

describe("ProjectSlots", () => {
  test("concurrent acquires share one load and one project", async () => {
    const { slots, loads, projects } = setup();
    const acquires = [
      slots.acquire(ID, asProjectHolder("a")),
      slots.acquire(ID, asProjectHolder("b")),
      slots.acquire(ID, asProjectHolder("c")),
    ];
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
    const acquiring = Promise.all([
      slots.acquire(ID, asProjectHolder("a")),
      slots.acquire(ID, asProjectHolder("b")),
    ]);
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
    const acquiring = Promise.all([
      slots.acquire(ID, asProjectHolder("a")),
      slots.acquire(ID, asProjectHolder("b")),
    ]);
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
    const first = slots.acquire(ID, asProjectHolder("a"));
    await settle();
    loads[0].resolve();
    const a = await first;
    const destroyed = a.release();
    expect(slots.get(ID)).toBeUndefined();
    const second = slots.acquire(ID, asProjectHolder("b"));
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
    const acquires = [
      slots.acquire(ID, asProjectHolder("a")),
      slots.acquire(ID, asProjectHolder("b")),
    ];
    await settle();
    loads[0].reject(new Error("load failed"));
    for (const acquire of acquires) await expect(acquire).rejects.toThrow("load failed");
    expect(slots.holders(ID)).toEqual([]);
    const again = slots.acquire(ID, asProjectHolder("c"));
    await settle();
    expect(loads).toHaveLength(2);
    loads[1].resolve();
    await again;
  });

  test("eviction ends every hold with its reason and destroys the project", async () => {
    const { slots, loads, projects } = setup();
    const acquiring = Promise.all([
      slots.acquire(ID, asProjectHolder("a")),
      slots.acquire(ID, asProjectHolder("b")),
    ]);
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
    const acquire = slots.acquire(ID, asProjectHolder("a"));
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
    const acquire = slots.acquire(ID, asProjectHolder("a"));
    await settle();
    loads[0].resolve();
    const a = await acquire;
    goneCallbacks[0](projects[0]);
    await settle();
    expect(a.signal.reason).toBe("deleted");
    expect(projects[0].destroyed).toBe(true);
  });

  test("a release while another acquire waits for the same load leaves the project loaded", async () => {
    const { slots, loads, projects } = setup();
    const first = slots.acquire(ID, asProjectHolder("a")).then(async (a) => {
      await a.release();
      return a;
    });
    const second = slots.acquire(ID, asProjectHolder("b"));
    await settle();
    loads[0].resolve();
    const [a, b] = await Promise.all([first, second]);
    expect(a.ended).toBe(true);
    expect(b.ended).toBe(false);
    expect(b.project).toBe(projects[0]);
    expect(projects[0].destroyed).toBe(false);
    expect(slots.holders(ID)).toEqual(["b"]);
    await b.release();
    expect(projects[0].destroyed).toBe(true);
  });

  test("the project's report that it was deleted, during its load, rejects the waiters", async () => {
    const { slots, loads, projects } = setup({
      beforeLoaded: (project, onGone) => onGone(project),
    });
    const acquires = [
      slots.acquire(ID, asProjectHolder("a")),
      slots.acquire(ID, asProjectHolder("b")),
    ];
    await settle();
    loads[0].resolve();
    for (const acquire of acquires) await expect(acquire).rejects.toThrow(/not found/);
    await settle();
    expect(projects[0].destroyed).toBe(true);
    expect(projects[0].snapshots).toBe(0);
    expect(slots.get(ID)).toBeUndefined();
    expect(slots.holders(ID)).toEqual([]);
  });

  test("a load that fails because the project was deleted meanwhile says not found", async () => {
    let deleted = false;
    const { slots, loads } = setup({ deleted: () => deleted });
    const acquire = slots.acquire(ID, asProjectHolder("a"));
    await settle();
    deleted = true;
    loads[0].reject(new Error("resource 0x1 not found on the backend"));
    await expect(acquire).rejects.toThrow(`Project ${ID} not found in the project list.`);

    // A project still listed fails with what the load said.
    deleted = false;
    const again = slots.acquire(ID, asProjectHolder("b"));
    await settle();
    loads[1].reject(new Error("connection lost"));
    await expect(again).rejects.toThrow("connection lost");
  });

  test("holders counts acquires still loading the project", async () => {
    const { slots, loads } = setup();
    const a = slots.acquire(ID, asProjectHolder("a"));
    const b = slots.acquire(ID, asProjectHolder("b"));
    expect(slots.holders(ID).sort()).toEqual(["a", "b"]);
    await settle();
    loads[0].resolve();
    await Promise.all([a, b]);
    expect(slots.holders(ID).sort()).toEqual(["a", "b"]);
  });

  test("a refused delete removes nothing and leaves an acquire in flight alone", async () => {
    const { slots, loads, projects } = setup();
    const loading = slots.acquire(ID, asProjectHolder("desktop"));
    await settle();
    let removed = false;
    const refused = slots.delete(
      ID,
      async () => {
        removed = true;
      },
      (holder) => holder !== "mcp:me",
    );
    await expect(refused).rejects.toBeInstanceOf(ProjectInUseError);
    await expect(refused).rejects.toMatchObject({ holders: ["desktop"] });
    expect(isProjectInUseError(await refused.catch((e: unknown) => e))).toBe(true);
    expect(removed).toBe(false);

    loads[0].resolve();
    const handle = await loading;
    expect(handle.ended).toBe(false);
    expect(handle.project).toBe(projects[0]);
  });

  test("a delete is not refused by the holds it allows, and ends them with deleted", async () => {
    const s = setup();
    const [mine] = await opened(s, "mcp:me");
    await s.slots.delete(
      ID,
      async () => {},
      (holder) => holder !== "mcp:me",
    );
    expect(mine.signal.reason).toBe("deleted");
    expect(s.projects[0].destroyed).toBe(true);
    expect(s.projects[0].snapshots).toBe(0);
  });

  test("an acquire during a delete waits for it, and then finds the project gone", async () => {
    let deleted = false;
    const s = setup({ deleted: () => deleted });
    const [held] = await opened(s, "mcp:me");
    const write = deferred<void>();
    const deleting = s.slots.delete(ID, async () => {
      await write.promise;
      deleted = true;
    });
    await settle();
    const late = s.slots.acquire(ID, asProjectHolder("desktop"));
    await settle();
    // Held back: no load, no hold on the project being deleted.
    expect(s.loads).toHaveLength(1);
    expect(held.ended).toBe(false);

    write.resolve();
    await deleting;
    expect(held.signal.reason).toBe("deleted");
    await settle();
    s.loads[1].reject(new Error("resource gone"));
    await expect(late).rejects.toThrow(/not found/);
  });

  test("a delete whose write fails leaves the project and its holds as they were", async () => {
    const s = setup();
    const [held] = await opened(s, "a");
    await expect(
      s.slots.delete(ID, async () => {
        throw new Error("write failed");
      }),
    ).rejects.toThrow("write failed");
    expect(held.ended).toBe(false);
    expect(s.slots.get(ID)).toBe(s.projects[0]);
    const second = await s.slots.acquire(ID, asProjectHolder("b"));
    expect(second.project).toBe(s.projects[0]);
  });

  test("closeAll waits for a load in flight and destroys what it produced", async () => {
    const { slots, loads, projects } = setup();
    const acquire = slots.acquire(ID, asProjectHolder("a"));
    acquire.catch(() => {});
    await settle();
    let closed = false;
    const closing = slots.closeAll().then(() => {
      closed = true;
    });
    await settle();
    expect(closed).toBe(false);

    loads[0].resolve();
    await closing;
    expect(projects[0].destroyed).toBe(true);
    await expect(acquire).rejects.toThrow("Middle layer is closed");
  });

  test("after closeAll every hold has ended and acquires are refused", async () => {
    const { slots, loads, projects } = setup();
    const acquire = slots.acquire(ID, asProjectHolder("a"));
    await settle();
    loads[0].resolve();
    const a = await acquire;
    await slots.closeAll();
    expect(a.signal.reason).toBe("closed");
    expect(projects[0].destroyed).toBe(true);
    await expect(slots.acquire(ID, asProjectHolder("b"))).rejects.toThrow("Middle layer is closed");
  });
});
