import type { ProjectHolder } from "@milaboratories/pl-middle-layer";
import type { PTableHandle, ProjectId } from "@milaboratories/pl-model-common";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { AgentTables, projectHoldsWithTables, type HeldTable } from "./agent-table-registry";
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
    expect(tables.use(handle(1))).toEqual({ projectId: P1, stale: false });
    expect(tables.use(handle(2))).toBeUndefined();
    expect(tables.expiresInSec).toBe(1);
  });

  test("says it is stale once what it was built from changed", () => {
    const t = table();
    tables.add(P1, handle(1), t);
    t.changed = true;
    expect(tables.use(handle(1))).toMatchObject({ stale: true });
  });

  test("expires after the idle time; every read starts the idle time again", async () => {
    const t = table();
    tables.add(P1, handle(1), t);
    await vi.advanceTimersByTimeAsync(IDLE_MS * 0.8);
    tables.use(handle(1));
    await vi.advanceTimersByTimeAsync(IDLE_MS * 0.8);
    expect(t.resets).toBe(0);
    await vi.advanceTimersByTimeAsync(IDLE_MS * 0.3);
    expect(t.resets).toBe(1);
    expect(tables.use(handle(1))).toBeUndefined();
  });

  test("drop gives the table back once; dropping again or an unknown handle says false", () => {
    const t = table();
    tables.add(P1, handle(1), t);
    expect(tables.drop(handle(1))).toBe(true);
    expect(t.resets).toBe(1);
    expect(tables.drop(handle(1))).toBe(false);
    expect(tables.drop(handle(9))).toBe(false);
    expect(tables.use(handle(1))).toBeUndefined();
  });

  test("over the cap, the least recently used goes and is named", () => {
    const first = table();
    tables.add(P1, handle(1), first);
    tables.add(P1, handle(2), table());
    tables.add(P1, handle(3), table());
    tables.use(handle(1));
    expect(tables.add(P1, handle(4), table())).toEqual([handle(2)]);
    expect(tables.size).toBe(3);
    expect(first.resets).toBe(0);
    expect(tables.use(handle(2))).toBeUndefined();
  });

  test("the tables of a project go with it", () => {
    tables.add(P1, handle(1), table());
    tables.add(P2, handle(2), table());
    tables.releaseProject(P1);
    expect(tables.use(handle(1))).toBeUndefined();
    expect(tables.use(handle(2))).toMatchObject({ projectId: P2 });
  });

  test("the same table built again is one entry; the newer build replaces the older", () => {
    const first = table();
    const second = table();
    tables.add(P1, handle(1), first);
    first.changed = true;
    expect(tables.use(handle(1))).toMatchObject({ stale: true });
    // The newer reference is in place before the older one is given back.
    let atReset: unknown;
    first.onReset = () => (atReset = tables.size);
    expect(tables.add(P2, handle(1), second)).toEqual([]);
    expect(atReset).toBe(1);
    expect(first.resets).toBe(1);
    expect(second.resets).toBe(0);
    // The fresh build says whether the table is stale, and whose it is.
    expect(tables.use(handle(1))).toEqual({ projectId: P2, stale: false });
  });

  test("a handle built again after it went is open again", () => {
    tables.add(P1, handle(1), table());
    tables.drop(handle(1));
    tables.add(P1, handle(1), table());
    expect(tables.use(handle(1))).toMatchObject({ projectId: P1 });
  });

  test("release all gives every table back", () => {
    tables.add(P1, handle(1), table());
    tables.add(P2, handle(2), table());
    tables.releaseAll();
    expect(tables.size).toBe(0);
    expect(tables.use(handle(2))).toBeUndefined();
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
    expect(tables.use(handle(1))).toMatchObject({ projectId: P1 });

    finish();
    await running;
    expect(tables.use(handle(1))).toMatchObject({ projectId: P1 });
    await vi.advanceTimersByTimeAsync(HOLD_IDLE_MS * 2);
    expect(released).toEqual([
      [P1, "idle"],
      [P1, "idle"],
    ]);
    expect(tables.use(handle(1))).toBeUndefined();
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
    expect(tables.use(handle(2))).toBeUndefined();

    await vi.advanceTimersByTimeAsync(HOLD_IDLE_MS);
    expect(tables.use(handle(1))).toBeUndefined();
  });
});
