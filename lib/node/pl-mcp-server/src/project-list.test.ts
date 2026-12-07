import { describe, expect, test } from "vitest";
import type { ProjectList } from "./project-list";
import type { ProjectId } from "@milaboratories/pl-model-common";
import { findListedProject } from "./project-list";

/** A project list that has `cached` until refreshed, `fresh` after; counts the refreshes. */
function list(cached: string[], fresh: string[] = cached) {
  let current = cached;
  let refreshes = 0;
  const projects: ProjectList<{ id: string }> = {
    awaitStableValue: async () => current.map((id) => ({ id })),
    refreshState: async () => {
      refreshes++;
      current = fresh;
    },
  };
  return { projects, refreshes: () => refreshes };
}

describe("findListedProject", () => {
  test("a project in the list is found without asking the backend", async () => {
    const { projects, refreshes } = list(["a", "b"]);
    expect(await findListedProject(projects, "b" as ProjectId)).toEqual({ id: "b" });
    expect(refreshes()).toBe(0);
  });

  test("a project not in the list yet is looked for again in a fresh list", async () => {
    const { projects, refreshes } = list(["a"], ["a", "new"]);
    expect(await findListedProject(projects, "new" as ProjectId)).toEqual({ id: "new" });
    expect(refreshes()).toBe(1);
  });

  test("a project in neither list is not found", async () => {
    const { projects, refreshes } = list(["a"]);
    expect(await findListedProject(projects, "gone" as ProjectId)).toBeUndefined();
    expect(refreshes()).toBe(1);
  });
});
