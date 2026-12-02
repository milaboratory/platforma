import type { ProjectHolder } from "@milaboratories/pl-middle-layer";
import type { PTableHandle, ProjectId } from "@milaboratories/pl-model-common";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  AgentTables,
  projectHoldsWithTables,
  type HeldTable,
  type TableAdded,
} from "./agent-tables";
import type { Hold, HoldSource, KeptHoldRelease } from "./project-holds";

const P1 = "p1" as ProjectId;
const P2 = "p2" as ProjectId;
const IDLE_MS = 1_000;

function handle(n: number): PTableHandle {
  return n.toString(16).padStart(64, "0") as PTableHandle;
}

/** A table that counts its resets; `changed` is what `isChanged` says. */
class FakeTable implements HeldTable {
  resets = 0;
  changed = false;
  /** Called on every reset, before it is counted. */
  onReset = () => {};
  resetState(): void {
    this.onReset();
    this.resets++;
  }
  isChanged(): boolean {
    return this.changed;
  }
}

/** The answer of an add that kept its table. */
function added(result: TableAdded): Extract<TableAdded, { type: "added" }> {
  if (result.type !== "added") throw new Error(`The table was not kept: ${result.type}`);
  return result;
}

describe("AgentTables", () => {
  let tables: AgentTables;
  let made: FakeTable[];

  function table(): FakeTable {
    const t = new FakeTable();
    made.push(t);
    return t;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    made = [];
    tables = new AgentTables({ idleMs: IDLE_MS, maxTables: 3 });
  });

  afterEach(() => {
    // No leak: every table given to the registry was given back exactly once.
    tables.releaseAll();
    for (const t of made) expect(t.resets).toBe(1);
    vi.useRealTimers();
  });

  test("a table is found for reads, with its project", () => {
    tables.add(P1, handle(1), table());
    expect(tables.use(handle(1))).toEqual({ type: "live", projectId: P1, stale: false });
    expect(tables.use(handle(2))).toEqual({ type: "unknown" });
    expect(tables.expiresInSec).toBe(1);
  });

  test("says it is stale once what it was built from changed", () => {
    const t = table();
    tables.add(P1, handle(1), t);
    t.changed = true;
    expect(tables.use(handle(1))).toMatchObject({ type: "live", stale: true });
  });

  test("expires after the idle time; every read starts the idle time again", async () => {
    const t = table();
    tables.add(P1, handle(1), t);
    await vi.advanceTimersByTimeAsync(IDLE_MS * 0.8);
    tables.use(handle(1));
    await vi.advanceTimersByTimeAsync(IDLE_MS * 0.8);
    tables.beginRead(handle(1))();
    await vi.advanceTimersByTimeAsync(IDLE_MS * 0.8);
    expect(t.resets).toBe(0);
    await vi.advanceTimersByTimeAsync(IDLE_MS * 0.3);
    expect(t.resets).toBe(1);
    expect(tables.use(handle(1))).toEqual({ type: "gone", reason: "expired" });
  });

  test("drop gives the table back once; dropping again or an unknown handle says false", () => {
    const t = table();
    tables.add(P1, handle(1), t);
    expect(tables.drop(handle(1))).toBe(true);
    expect(t.resets).toBe(1);
    expect(tables.drop(handle(1))).toBe(false);
    expect(tables.drop(handle(9))).toBe(false);
    expect(tables.use(handle(1))).toEqual({ type: "gone", reason: "dropped" });
  });

  test("over the cap, the least recently used goes and is named", () => {
    const first = table();
    tables.add(P1, handle(1), first);
    tables.add(P1, handle(2), table());
    tables.add(P1, handle(3), table());
    tables.use(handle(1));
    expect(tables.add(P1, handle(4), table())).toMatchObject({
      type: "added",
      evicted: [handle(2)],
    });
    expect(tables.size).toBe(3);
    expect(first.resets).toBe(0);
    expect(tables.use(handle(2))).toEqual({ type: "gone", reason: "evicted" });
  });

  test("a table being read is not evicted; once the read ends, the cap is kept again", () => {
    const read = table();
    tables.add(P1, handle(1), read);
    const endRead = tables.beginRead(handle(1));
    tables.add(P1, handle(2), table());
    tables.add(P1, handle(3), table());
    // handle(1) is the least recently used, but it is being read: the next one goes.
    expect(tables.add(P1, handle(4), table())).toMatchObject({
      type: "added",
      evicted: [handle(2)],
    });
    // Only tables being read stay: the cap is passed while the read lasts.
    const reads = [handle(3), handle(4)].map((h) => tables.beginRead(h));
    expect(tables.add(P1, handle(5), table())).toMatchObject({ type: "added", evicted: [] });
    expect(tables.size).toBe(4);
    expect(read.resets).toBe(0);
    for (const end of reads) end();
    // handle(3) was read last; handle(5), built before that and not read since, is older.
    expect(tables.size).toBe(3);
    expect(tables.use(handle(5))).toEqual({ type: "gone", reason: "evicted" });
    // The read ended last counts as the latest use.
    endRead();
    endRead();
    expect(tables.use(handle(1))).toMatchObject({ type: "live", projectId: P1 });
    expect(read.resets).toBe(0);
  });

  test("a table being read does not expire; its idle time starts when the read ends", async () => {
    const t = table();
    tables.add(P1, handle(1), t);
    const endRead = tables.beginRead(handle(1));
    await vi.advanceTimersByTimeAsync(IDLE_MS * 3);
    expect(t.resets).toBe(0);
    endRead();
    await vi.advanceTimersByTimeAsync(IDLE_MS * 0.8);
    expect(tables.use(handle(1))).toMatchObject({ type: "live" });
    await vi.advanceTimersByTimeAsync(IDLE_MS * 1.1);
    expect(tables.use(handle(1))).toEqual({ type: "gone", reason: "expired" });
  });

  test("a table dropped while it is read goes at once; the read's end does nothing", () => {
    const t = table();
    tables.add(P1, handle(1), t);
    const endRead = tables.beginRead(handle(1));
    expect(tables.drop(handle(1))).toBe(true);
    expect(t.resets).toBe(1);
    tables.add(P1, handle(1), table());
    endRead();
    expect(tables.use(handle(1))).toMatchObject({ type: "live" });
    // A read of a handle that is not open holds nothing.
    tables.beginRead(handle(9))();
  });

  test("the tables of a project go with it", () => {
    tables.add(P1, handle(1), table());
    tables.add(P2, handle(2), table());
    tables.releaseProject(P1);
    expect(tables.use(handle(1))).toEqual({ type: "gone", reason: "released" });
    expect(tables.use(handle(2))).toMatchObject({ type: "live", projectId: P2 });
  });

  test("the same table built twice for a project is one entry; the newer build replaces the older", () => {
    const first = table();
    const second = table();
    tables.add(P1, handle(1), first);
    first.changed = true;
    expect(tables.use(handle(1))).toMatchObject({ type: "live", stale: true });
    // The newer reference is in place before the older one is given back.
    let staleAtReset: unknown;
    first.onReset = () => (staleAtReset = tables.lookUp(handle(1)));
    tables.add(P1, handle(1), second);
    expect(staleAtReset).toEqual({ type: "live", projectId: P1, stale: false });
    expect(first.resets).toBe(1);
    expect(second.resets).toBe(0);
    expect(tables.size).toBe(1);
    // The fresh build says whether the table is stale.
    expect(tables.use(handle(1))).toEqual({ type: "live", projectId: P1, stale: false });
  });

  test("a claim given back releases the table only when it is the last, and leaves no reason", () => {
    const first = table();
    const second = table();
    const firstAdd = added(tables.add(P1, handle(1), first));
    const secondAdd = added(tables.add(P1, handle(1), second));
    secondAdd.abandon();
    expect(tables.use(handle(1))).toMatchObject({ type: "live", projectId: P1 });
    expect(second.resets).toBe(0);
    // A claim is given back once, however often its call says so.
    secondAdd.abandon();
    expect(tables.use(handle(1))).toMatchObject({ type: "live", projectId: P1 });
    firstAdd.abandon();
    expect(second.resets).toBe(1);
    expect(tables.use(handle(1))).toEqual({ type: "unknown" });
    firstAdd.abandon();
    expect(tables.size).toBe(0);
  });

  test("a call that gives its claim back after its entry went leaves a rebuilt table open", () => {
    // Call A adds the table, and waits for its rows; meanwhile the table is evicted, and call B
    // builds the same handle again and answers it. Then A is cancelled.
    const fromA = table();
    const callA = added(tables.add(P1, handle(1), fromA));
    tables.add(P1, handle(2), table());
    tables.add(P1, handle(3), table());
    tables.add(P1, handle(4), table());
    expect(tables.use(handle(1))).toEqual({ type: "gone", reason: "evicted" });
    expect(fromA.resets).toBe(1);
    const fromB = table();
    tables.add(P1, handle(1), fromB);

    callA.abandon();

    expect(tables.use(handle(1))).toEqual({ type: "live", projectId: P1, stale: false });
    expect(fromB.resets).toBe(0);
  });

  test("drop releases a table outright, whatever its claims", () => {
    tables.add(P1, handle(1), table());
    tables.add(P1, handle(1), table());
    expect(tables.drop(handle(1))).toBe(true);
    expect(tables.use(handle(1))).toEqual({ type: "gone", reason: "dropped" });
  });

  test("a table of a call that started before releaseAll is given back, not kept", () => {
    const generation = tables.generation;
    tables.releaseAll();
    const late = table();
    expect(tables.add(P1, handle(1), late, generation)).toEqual({ type: "reset" });
    expect(late.resets).toBe(1);
    expect(tables.size).toBe(0);
    expect(tables.add(P1, handle(1), table(), tables.generation)).toMatchObject({
      type: "added",
      evicted: [],
    });
    expect(tables.use(handle(1))).toMatchObject({ type: "live" });
  });

  test("tells whether a table is open over a project", () => {
    tables.add(P1, handle(1), table());
    expect(tables.isOpenIn(handle(1), P1)).toBe(true);
    expect(tables.isOpenIn(handle(1), P2)).toBe(false);
    expect(tables.isOpenIn(handle(2), P1)).toBe(false);
  });

  test("a table two projects built stays until both let it go", () => {
    const a = table();
    const b = table();
    tables.add(P1, handle(1), a);
    tables.add(P2, handle(1), b);
    tables.releaseProject(P1);
    expect(a.resets).toBe(1);
    expect(tables.use(handle(1))).toMatchObject({ type: "live", projectId: P2 });
    tables.releaseProject(P2);
    expect(tables.use(handle(1))).toEqual({ type: "gone", reason: "released" });
  });

  test("a handle built again after it went is live again", () => {
    tables.add(P1, handle(1), table());
    tables.drop(handle(1));
    tables.add(P1, handle(1), table());
    expect(tables.use(handle(1))).toMatchObject({ type: "live" });
  });

  test("release all gives every table back", () => {
    tables.add(P1, handle(1), table());
    tables.add(P2, handle(2), table());
    tables.releaseAll();
    expect(tables.size).toBe(0);
    expect(tables.use(handle(2))).toEqual({ type: "gone", reason: "reset" });
  });

  test("remembers a bounded number of gone handles", () => {
    const small = new AgentTables({ idleMs: IDLE_MS, maxTables: 3, maxForgotten: 2 });
    for (let i = 1; i <= 3; i++) {
      small.add(P1, handle(i), table());
      small.drop(handle(i));
    }
    expect(small.use(handle(1))).toEqual({ type: "unknown" });
    expect(small.use(handle(3))).toEqual({ type: "gone", reason: "dropped" });
  });
});

describe("projectHoldsWithTables", () => {
  const HOLDER = "mcp:test" as ProjectHolder;
  const HOLD_IDLE_MS = 100;

  /** A middle layer whose holds end when given back, or when `end` is called. */
  class Source implements HoldSource<ProjectId> {
    readonly controllers: AbortController[] = [];
    async acquireProject(id: ProjectId): Promise<Hold<ProjectId>> {
      const controller = new AbortController();
      this.controllers.push(controller);
      return {
        project: id,
        signal: controller.signal,
        get ended() {
          return controller.signal.aborted;
        },
        release: async () => controller.abort(),
      };
    }
  }

  let tables: AgentTables;
  let made: FakeTable[];
  let released: [ProjectId, KeptHoldRelease][];
  let ended: ProjectId[];

  function holdsAndTables() {
    return projectHoldsWithTables<ProjectId>(tables, {
      holder: HOLDER,
      idleMs: HOLD_IDLE_MS,
      onRelease: (id, reason) => released.push([id, reason]),
      onEnded: (id) => ended.push(id),
    });
  }

  function table(): FakeTable {
    const t = new FakeTable();
    made.push(t);
    return t;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    tables = new AgentTables({ idleMs: 60_000, maxTables: 3 });
    made = [];
    released = [];
    ended = [];
  });

  afterEach(() => {
    tables.releaseAll();
    for (const t of made) expect(t.resets).toBe(1);
    vi.useRealTimers();
  });

  test("a project's tables stay while a call on it runs past the idle time, and go with the hold it keeps", async () => {
    const source = new Source();
    const holds = holdsAndTables();
    await holds.use(source, P1, async () => {
      tables.add(P1, handle(1), table());
    });
    let finish = () => {};
    const running = holds.use(
      source,
      P1,
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    // The hold the first call kept is given back while the second one runs.
    await vi.advanceTimersByTimeAsync(HOLD_IDLE_MS * 2);
    expect(released).toEqual([[P1, "idle"]]);
    expect(tables.use(handle(1))).toMatchObject({ type: "live", projectId: P1 });

    finish();
    await running;
    expect(tables.use(handle(1))).toMatchObject({ type: "live" });
    await vi.advanceTimersByTimeAsync(HOLD_IDLE_MS * 2);
    expect(released).toEqual([
      [P1, "idle"],
      [P1, "idle"],
    ]);
    expect(tables.use(handle(1))).toEqual({ type: "gone", reason: "released" });
  });

  test("with no call running, the tables go with the hold; a project ended takes its tables", async () => {
    const source = new Source();
    const holds = holdsAndTables();
    await holds.use(source, P1, async () => {
      tables.add(P1, handle(1), table());
    });
    await holds.use(source, P2, async () => {
      tables.add(P2, handle(2), table());
    });
    await vi.advanceTimersByTimeAsync(HOLD_IDLE_MS / 2);
    // The middle layer ends the hold kept on P2 (the project was deleted).
    source.controllers[1].abort();
    expect(ended).toEqual([P2]);
    expect(tables.use(handle(2))).toEqual({ type: "gone", reason: "released" });

    await vi.advanceTimersByTimeAsync(HOLD_IDLE_MS);
    expect(tables.use(handle(1))).toEqual({ type: "gone", reason: "released" });
  });
});
