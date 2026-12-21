import type { ProjectHolder, ProjectId } from "@milaboratories/pl-middle-layer";
import { ProjectInUseError } from "@milaboratories/pl-middle-layer";
import { describe, expect, test, vi } from "vitest";
import type { Hold, HoldSource } from "../project-holds";
import { ProjectHolds } from "../project-holds";
import type { CreateProjectDeps } from "./projects";
import { createProject, deleteProject } from "./projects";
import { refusalCodeOf } from "../test/refusal-code";

const P1 = "p1" as ProjectId;
const HOLDER = "mcp:test" as ProjectHolder;

type FakeProject = { id: ProjectId };

/**
 * A middle layer that knows who holds each project and deletes the way the real one does: refused
 * when `refuseIfHeldBy` says yes to any holder, the holds ended otherwise.
 */
class FakeMl implements HoldSource<FakeProject> {
  private readonly holds = new Set<{
    id: ProjectId;
    holder: ProjectHolder;
    controller: AbortController;
  }>();
  readonly deleted: ProjectId[] = [];

  async acquireProject(id: ProjectId, holder: ProjectHolder): Promise<Hold<FakeProject>> {
    const entry = { id, holder, controller: new AbortController() };
    this.holds.add(entry);
    return {
      project: { id },
      signal: entry.controller.signal,
      get ended() {
        return entry.controller.signal.aborted;
      },
      release: async () => {
        this.holds.delete(entry);
        entry.controller.abort();
      },
    };
  }

  async deleteProject(id: ProjectId, ops: { refuseIfHeldBy: (holder: ProjectHolder) => boolean }) {
    const holders = [...this.holds].filter((h) => h.id === id).map((h) => h.holder);
    const refused = holders.filter(ops.refuseIfHeldBy);
    if (refused.length > 0) throw new ProjectInUseError(id, refused);
    for (const h of [...this.holds].filter((h) => h.id === id)) {
      this.holds.delete(h);
      h.controller.abort();
    }
    this.deleted.push(id);
  }
}

function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** One server: its holds and its delete. */
function server(ml: FakeMl) {
  const holds = new ProjectHolds<FakeProject>({ holder: HOLDER, idleMs: 60_000 });
  const remove = () =>
    deleteProject(
      {
        resolveProject: async (id) => ({ id: id as ProjectId }),
        deleteProject: (id, ops) => ml.deleteProject(id, ops),
        projectHolder: HOLDER,
        callsInFlight: (id) => holds.callsInFlight(id),
      },
      P1,
    );
  return { holds, remove };
}

type Result = { content: { text: string }[]; isError?: boolean };

describe("delete_project", () => {
  test("is refused while another call of this server works on the project", async () => {
    const ml = new FakeMl();
    const { holds, remove } = server(ml);
    const gate = deferred();
    // Agent A waits for a block; agent B, through the same server, deletes the project.
    const waiting = holds.use(ml, P1, () => gate.promise);
    await Promise.resolve();

    const refused: Result = await remove();
    expect(refusalCodeOf(refused)).toBe("project-in-use");
    expect(refused.content[0].text).toContain("still in use by another agent");
    expect(ml.deleted).toEqual([]);

    gate.resolve();
    await waiting;
    // Only the hold kept after the call is left: it ends with the delete.
    const done: Result = await remove();
    expect(done.isError).toBeUndefined();
    expect(ml.deleted).toEqual([P1]);
  });

  test("is refused while a call of this server is still getting its hold", async () => {
    const ml = new FakeMl();
    const { holds, remove } = server(ml);
    const slow: HoldSource<FakeProject> = {
      acquireProject: (id, holder) =>
        new Promise((resolve) => setTimeout(() => resolve(ml.acquireProject(id, holder)), 20)),
    };
    const call = holds.use(slow, P1, async () => {});
    const refused: Result = await remove();
    expect(refusalCodeOf(refused)).toBe("project-in-use");
    await call;
  });

  test("is refused while anyone else holds the project", async () => {
    const ml = new FakeMl();
    const { remove } = server(ml);
    await ml.acquireProject(P1, "desktop" as ProjectHolder);
    const refused: Result = await remove();
    expect(refusalCodeOf(refused)).toBe("project-in-use");
    expect(ml.deleted).toEqual([]);
  });
});

describe("create_project", () => {
  test("creates the project, then tells the application, and answers its id", async () => {
    const order: string[] = [];
    const deps: CreateProjectDeps = {
      createProject: async ({ label }) => {
        order.push(`create ${label}`);
        return P1;
      },
      onProjectCreated: async (projectId) => {
        order.push(`created ${projectId}`);
      },
    };
    const result = await createProject(deps, "Mine");
    expect(JSON.parse(result.content[0].text)).toEqual({ projectId: P1 });
    expect(order).toEqual(["create Mine", "created p1"]);
  });

  test("a create that fails tells the application nothing", async () => {
    const onProjectCreated = vi.fn<NonNullable<CreateProjectDeps["onProjectCreated"]>>();
    const deps: CreateProjectDeps = {
      createProject: async () => {
        throw new Error("backend is down");
      },
      onProjectCreated,
    };
    await expect(createProject(deps, "Mine")).rejects.toThrow("backend is down");
    expect(onProjectCreated).not.toHaveBeenCalled();
  });
});
