import type { ProjectHolder, ProjectId } from "@milaboratories/pl-middle-layer";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Hold, HoldSource, KeptHoldRelease } from "./project-holds";
import { ProjectHolds } from "./project-holds";

const P1 = "p1" as ProjectId;
const P2 = "p2" as ProjectId;
const HOLDER = "mcp:test" as ProjectHolder;
const IDLE_MS = 1_000;

type FakeProject = { id: ProjectId };

/** A middle layer that only counts holds. */
class FakeSource implements HoldSource<FakeProject> {
  readonly live = new Set<FakeHold>();
  acquired = 0;

  async acquireProject(id: ProjectId, holder: ProjectHolder): Promise<FakeHold> {
    expect(holder).toBe(HOLDER);
    this.acquired++;
    const hold = new FakeHold(this, { id });
    this.live.add(hold);
    return hold;
  }

  holds(id: ProjectId): number {
    return [...this.live].filter((h) => h.project.id === id).length;
  }
}

class FakeHold implements Hold<FakeProject> {
  private readonly controller = new AbortController();
  constructor(
    private readonly source: FakeSource,
    readonly project: FakeProject,
  ) {}
  get signal(): AbortSignal {
    return this.controller.signal;
  }
  get ended(): boolean {
    return this.controller.signal.aborted;
  }
  async release(): Promise<void> {
    this.end("released");
  }
  /** Ends the hold the way the middle layer does on a delete or a close. */
  end(reason: string): void {
    if (this.ended) return;
    this.source.live.delete(this);
    this.controller.abort(reason);
  }
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve = () => {};
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("ProjectHolds", () => {
  let source: FakeSource;
  let released: [ProjectId, KeptHoldRelease][];
  let holds: ProjectHolds<FakeProject>;

  beforeEach(() => {
    vi.useFakeTimers();
    source = new FakeSource();
    released = [];
    holds = new ProjectHolds<FakeProject>({
      holder: HOLDER,
      idleMs: IDLE_MS,
      onRelease: (id, reason) => released.push([id, reason]),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("every call holds the project while it runs, and one hold is kept after", async () => {
    const gates = [deferred(), deferred(), deferred()];
    const calls = gates.map((gate) =>
      holds.use(source, P1, async (project) => {
        await gate.promise;
        return project.id;
      }),
    );
    await vi.waitFor(() => expect(source.holds(P1)).toBe(3));

    // The first call to end leaves its hold as the kept one.
    gates[0].resolve();
    await calls[0];
    expect(source.holds(P1)).toBe(3);
    expect(holds.keptProjects).toEqual([P1]);

    // Later calls give theirs back.
    gates[1].resolve();
    await calls[1];
    expect(source.holds(P1)).toBe(2);

    gates[2].resolve();
    expect(await Promise.all(calls)).toEqual([P1, P1, P1]);
    expect(source.holds(P1)).toBe(1);
    expect(holds.keptProjects).toEqual([P1]);
  });

  test("the kept hold is released after the idle time, which every call restarts", async () => {
    await holds.use(source, P1, async () => {});
    await vi.advanceTimersByTimeAsync(IDLE_MS - 100);
    await holds.use(source, P1, async () => {});
    await vi.advanceTimersByTimeAsync(IDLE_MS - 100);
    expect(source.holds(P1)).toBe(1);

    await vi.advanceTimersByTimeAsync(200);
    expect(source.holds(P1)).toBe(0);
    expect(released).toEqual([[P1, "idle"]]);
  });

  test("a call running past the idle time keeps the project held", async () => {
    await holds.use(source, P1, async () => {});
    const gate = deferred();
    const long = holds.use(source, P1, () => gate.promise);
    await vi.waitFor(() => expect(source.holds(P1)).toBe(2));
    await vi.advanceTimersByTimeAsync(IDLE_MS * 3);
    expect(source.holds(P1)).toBe(1);

    gate.resolve();
    await long;
    expect(source.holds(P1)).toBe(1);
    expect(holds.keptProjects).toEqual([P1]);
  });

  test("releaseAll gives back every kept hold", async () => {
    await holds.use(source, P1, async () => {});
    await holds.use(source, P2, async () => {});
    expect(source.live.size).toBe(2);
    holds.releaseAll();
    expect(source.live.size).toBe(0);
    expect(holds.keptProjects).toEqual([]);
  });

  test("a call running across releaseAll gives its hold back when it ends", async () => {
    const gate = deferred();
    const running = holds.use(source, P1, () => gate.promise);
    await vi.waitFor(() => expect(source.holds(P1)).toBe(1));
    holds.releaseAll();
    expect(source.holds(P1)).toBe(1);

    gate.resolve();
    await running;
    expect(source.holds(P1)).toBe(0);
    expect(holds.keptProjects).toEqual([]);

    // Calls after it keep their hold again.
    await holds.use(source, P1, async () => {});
    expect(holds.keptProjects).toEqual([P1]);
  });

  test("a call whose acquire was in flight at releaseAll keeps nothing", async () => {
    const slow = deferred();
    const acquire = source.acquireProject.bind(source);
    source.acquireProject = async (id, holder) => {
      await slow.promise;
      return await acquire(id, holder);
    };
    const running = holds.use(source, P1, async () => {});
    holds.releaseAll();
    slow.resolve();
    await running;
    expect(source.live.size).toBe(0);
    expect(holds.keptProjects).toEqual([]);
  });

  test("a kept hold the middle layer ends is forgotten", async () => {
    await holds.use(source, P1, async () => {});
    for (const hold of source.live) hold.end("deleted");
    expect(holds.keptProjects).toEqual([]);
    await vi.advanceTimersByTimeAsync(IDLE_MS * 2);
    expect(released).toEqual([]);
  });

  test("a kept hold the middle layer ends is told about once; one the server gives back is not", async () => {
    const ended: ProjectId[] = [];
    holds = new ProjectHolds<FakeProject>({
      holder: HOLDER,
      idleMs: IDLE_MS,
      onEnded: (id) => ended.push(id),
    });
    await holds.use(source, P1, async () => {});
    await holds.use(source, P2, async () => {});
    for (const hold of source.live) if (hold.project.id === P1) hold.end("deleted");
    holds.releaseAll();
    expect(ended).toEqual([P1]);
  });

  test("a hold kept on another middle layer is given back, not reused", async () => {
    await holds.use(source, P1, async () => {});
    const other = new FakeSource();
    await holds.use(other, P1, async () => {});
    expect(source.holds(P1)).toBe(0);
    expect(other.holds(P1)).toBe(1);
  });

  test("a call whose hold ended during it keeps nothing", async () => {
    await holds.use(source, P1, async () => {
      for (const hold of source.live) hold.end("deleted");
    });
    expect(holds.keptProjects).toEqual([]);
    expect(source.live.size).toBe(0);
  });

  describe("while the project has pending work (Q-002)", () => {
    let pending: Map<ProjectId, number>;
    let bytes: Map<ProjectId, number>;
    let checks: ProjectId[];
    let kept: [ProjectId, string, number][];

    beforeEach(() => {
      pending = new Map();
      bytes = new Map();
      checks = [];
      kept = [];
      holds = new ProjectHolds<FakeProject>({
        holder: HOLDER,
        idleMs: IDLE_MS,
        onRelease: (id, reason) => released.push([id, reason]),
        pendingWork: async (id, project) => {
          expect(project.id).toBe(id);
          checks.push(id);
          const n = pending.get(id) ?? 0;
          if (n < 0) throw new Error("cannot tell");
          return { count: n, progress: bytes.get(id) ?? 0 };
        },
        onKeep: (id, reason, n) => kept.push([id, reason, n]),
      });
    });

    test("the hold is kept, idle time after idle time, until the work is done", async () => {
      pending.set(P1, 2);
      await holds.use(source, P1, async () => {});

      await vi.advanceTimersByTimeAsync(IDLE_MS);
      expect(source.holds(P1)).toBe(1);
      expect(kept).toEqual([[P1, "imports", 2]]);

      pending.set(P1, 1);
      await vi.advanceTimersByTimeAsync(IDLE_MS);
      expect(source.holds(P1)).toBe(1);
      expect(kept).toEqual([
        [P1, "imports", 2],
        [P1, "imports", 1],
      ]);

      pending.set(P1, 0);
      await vi.advanceTimersByTimeAsync(IDLE_MS);
      expect(source.holds(P1)).toBe(0);
      expect(released).toEqual([[P1, "idle"]]);
      expect(checks).toEqual([P1, P1, P1]);
    });

    test("work that does not move is let go after 5 idle times in a row, saying why", async () => {
      pending.set(P1, 2);
      await holds.use(source, P1, async () => {});
      // The first check has nothing to compare with; five more find the same work.
      await vi.advanceTimersByTimeAsync(IDLE_MS * 5);
      expect(source.holds(P1)).toBe(1);
      expect(kept).toHaveLength(5);
      await vi.advanceTimersByTimeAsync(IDLE_MS);
      expect(source.holds(P1)).toBe(0);
      expect(released).toEqual([[P1, "uploads-stalled"]]);
    });

    test("bytes moving keep the hold; a call starts the count again", async () => {
      pending.set(P1, 1);
      await holds.use(source, P1, async () => {});
      for (let i = 1; i <= 8; i++) {
        bytes.set(P1, i * 100);
        await vi.advanceTimersByTimeAsync(IDLE_MS);
      }
      expect(source.holds(P1)).toBe(1);

      // Stuck now: four idle times without progress, then a call, then four more.
      await vi.advanceTimersByTimeAsync(IDLE_MS * 4);
      await holds.use(source, P1, async () => {});
      await vi.advanceTimersByTimeAsync(IDLE_MS * 4);
      expect(source.holds(P1)).toBe(1);
      expect(released).toEqual([]);
    });

    test("a project with no pending work is released as before", async () => {
      await holds.use(source, P1, async () => {});
      await vi.advanceTimersByTimeAsync(IDLE_MS);
      expect(source.holds(P1)).toBe(0);
      expect(kept).toEqual([]);
      expect(released).toEqual([[P1, "idle"]]);
    });

    test("a check that fails releases the hold", async () => {
      pending.set(P1, -1);
      await holds.use(source, P1, async () => {});
      await vi.advanceTimersByTimeAsync(IDLE_MS);
      expect(source.holds(P1)).toBe(0);
      expect(released).toEqual([[P1, "idle"]]);
    });

    test("a call that ends during the check restarts the idle time; the check's answer is dropped", async () => {
      const gate = deferred();
      holds = new ProjectHolds<FakeProject>({
        holder: HOLDER,
        idleMs: IDLE_MS,
        onRelease: (id, reason) => released.push([id, reason]),
        pendingWork: async () => {
          await gate.promise;
          return { count: 0, progress: 0 };
        },
      });
      await holds.use(source, P1, async () => {});
      await vi.advanceTimersByTimeAsync(IDLE_MS);
      await holds.use(source, P1, async () => {});
      gate.resolve();
      await vi.advanceTimersByTimeAsync(0);
      expect(source.holds(P1)).toBe(1);
      expect(released).toEqual([]);
    });

    test("releaseAll during the check wins", async () => {
      const gate = deferred();
      holds = new ProjectHolds<FakeProject>({
        holder: HOLDER,
        idleMs: IDLE_MS,
        onRelease: (id, reason) => released.push([id, reason]),
        pendingWork: async () => {
          await gate.promise;
          return { count: 3, progress: 0 };
        },
        onKeep: (id, reason, n) => kept.push([id, reason, n]),
      });
      await holds.use(source, P1, async () => {});
      await vi.advanceTimersByTimeAsync(IDLE_MS);
      holds.releaseAll();
      gate.resolve();
      await vi.advanceTimersByTimeAsync(0);
      expect(source.holds(P1)).toBe(0);
      expect(kept).toEqual([]);
      expect(released).toEqual([[P1, "release-all"]]);
    });
  });

  describe("calls in flight", () => {
    test("are counted per project from before the acquire until the call ends", async () => {
      const gate = deferred();
      const call = holds.use(source, P1, () => gate.promise);
      expect(holds.callsInFlight(P1)).toBe(1);
      expect(holds.callsInFlight(P2)).toBe(0);
      const second = holds.use(source, P1, async () => {});
      expect(holds.callsInFlight(P1)).toBe(2);
      await second;
      expect(holds.callsInFlight(P1)).toBe(1);
      gate.resolve();
      await call;
      // The kept hold is no call.
      expect(holds.callsInFlight(P1)).toBe(0);
      expect(source.holds(P1)).toBe(1);
    });

    test("a call whose acquire fails is no longer counted", async () => {
      const failing: HoldSource<FakeProject> = {
        acquireProject: async () => {
          throw new Error("not found");
        },
      };
      await expect(holds.use(failing, P1, async () => {})).rejects.toThrow("not found");
      expect(holds.callsInFlight(P1)).toBe(0);
    });
  });
});
