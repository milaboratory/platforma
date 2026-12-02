import type { PTableHandle, ProjectId } from "@milaboratories/pl-model-common";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { AgentTables, type HeldTable } from "./agent-tables";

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
  resetState(): void {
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
    tables.touch(handle(1));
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
    expect(tables.add(P1, handle(4), table())).toEqual([handle(2)]);
    expect(tables.size).toBe(3);
    expect(first.resets).toBe(0);
    expect(tables.use(handle(2))).toEqual({ type: "gone", reason: "evicted" });
  });

  test("the tables of a project go with it", () => {
    tables.add(P1, handle(1), table());
    tables.add(P2, handle(2), table());
    tables.releaseProject(P1);
    expect(tables.use(handle(1))).toEqual({ type: "gone", reason: "released" });
    expect(tables.use(handle(2))).toMatchObject({ type: "live", projectId: P2 });
  });

  test("the same table built twice for a project is one entry; the second reference goes at once", () => {
    const first = table();
    const second = table();
    tables.add(P1, handle(1), first);
    tables.add(P1, handle(1), second);
    expect(second.resets).toBe(1);
    expect(first.resets).toBe(0);
    expect(tables.size).toBe(1);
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
