import { test, expect } from "vitest";
import { withMcpServer } from "./with-mcp";
import { parseResult } from "./tool-call";

test("create and list projects", { timeout: 30_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    // Initially empty
    const emptyList = parseResult(
      await client.callTool({ name: "list_projects", arguments: {} }),
    ) as { projects: unknown[]; total: number; hasMore: boolean };
    expect(emptyList).toEqual({ projects: [], total: 0, offset: 0, hasMore: false });

    // Create a project
    const created = parseResult(
      await client.callTool({ name: "create_project", arguments: { label: "Test Project" } }),
    ) as { projectId: string };
    expect(created.projectId).toBeDefined();

    // List should contain the project
    const list = (
      parseResult(await client.callTool({ name: "list_projects", arguments: {} })) as {
        projects: { projectId: string; label: string }[];
      }
    ).projects;
    expect(list).toHaveLength(1);
    expect(list[0].projectId).toBe(created.projectId);
    expect(list[0].label).toBe("Test Project");
    // Whether a project is loaded is nobody's business but the application's.
    expect(list[0]).not.toHaveProperty("opened");
  });
});

test("delete project", { timeout: 30_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const { projectId } = parseResult(
      await client.callTool({ name: "create_project", arguments: { label: "To Delete" } }),
    ) as { projectId: string };

    // Delete
    const deleteResult = parseResult(
      await client.callTool({ name: "delete_project", arguments: { projectId } }),
    ) as { ok: boolean };
    expect(deleteResult.ok).toBe(true);

    // Verify it's gone
    const list = (
      parseResult(await client.callTool({ name: "list_projects", arguments: {} })) as {
        projects: unknown[];
      }
    ).projects;
    expect(list).toHaveLength(0);
  });
});

test("full lifecycle: create, work, delete", { timeout: 30_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    // Create two projects
    const { projectId: id1 } = parseResult(
      await client.callTool({ name: "create_project", arguments: { label: "Project A" } }),
    ) as { projectId: string };
    const { projectId: id2 } = parseResult(
      await client.callTool({ name: "create_project", arguments: { label: "Project B" } }),
    ) as { projectId: string };

    const list = (
      parseResult(await client.callTool({ name: "list_projects", arguments: {} })) as {
        projects: unknown[];
      }
    ).projects;
    expect(list).toHaveLength(2);

    // Work on both
    for (const projectId of [id1, id2])
      parseResult(
        await client.callTool({ name: "get_project_overview", arguments: { projectId } }),
      );

    // Delete the first
    parseResult(await client.callTool({ name: "delete_project", arguments: { projectId: id1 } }));

    // Only second remains
    const remaining = (
      parseResult(await client.callTool({ name: "list_projects", arguments: {} })) as {
        projects: { projectId: string }[];
      }
    ).projects;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].projectId).toBe(id2);

    // Delete the second
    parseResult(await client.callTool({ name: "delete_project", arguments: { projectId: id2 } }));

    const empty = (
      parseResult(await client.callTool({ name: "list_projects", arguments: {} })) as {
        projects: unknown[];
      }
    ).projects;
    expect(empty).toHaveLength(0);
  });
});

test("tools are listed", { timeout: 30_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toContain("list_projects");
    expect(names).toContain("create_project");
    expect(names).toContain("delete_project");
    expect(names).not.toContain("open_project");
    expect(names).not.toContain("close_project");
  });
});

test("list_projects pages and narrows by label", { timeout: 30_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const labels = ["Alpha one", "Beta", "Alpha two"];
    for (const label of labels)
      parseResult(await client.callTool({ name: "create_project", arguments: { label } }));

    type Listing = {
      projects: { projectId: string; label: string }[];
      total: number;
      offset: number;
      hasMore: boolean;
    };
    const list = async (args: Record<string, unknown>) =>
      parseResult(await client.callTool({ name: "list_projects", arguments: args })) as Listing;

    const first = await list({ limit: 2 });
    expect(first).toMatchObject({ total: 3, offset: 0, hasMore: true });
    expect(first.projects).toHaveLength(2);
    const second = await list({ limit: 2, offset: 2 });
    expect(second).toMatchObject({ total: 3, offset: 2, hasMore: false });
    expect(second.projects).toHaveLength(1);
    // The pages together hold every project once.
    expect(new Set([...first.projects, ...second.projects].map((p) => p.label))).toEqual(
      new Set(labels),
    );

    const alpha = await list({ nameContains: "alpha" });
    expect(alpha.total).toBe(2);
    expect(alpha.projects.map((p) => p.label).sort()).toEqual(["Alpha one", "Alpha two"]);

    // An integer limit above the largest page is taken as the largest; one below the least is refused.
    const large = await client.callTool({ name: "list_projects", arguments: { limit: 501 } });
    expect(large.isError).not.toBe(true);
    const largePage = parseResult(large) as Listing;
    expect(largePage).toMatchObject({ total: 3, offset: 0, hasMore: false });
    expect(largePage.projects).toHaveLength(largePage.total);
    expect(
      (await client.callTool({ name: "list_projects", arguments: { limit: 0 } })).isError,
    ).toBe(true);
  });
});
