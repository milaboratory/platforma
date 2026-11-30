import { test, expect } from "vitest";
import { withMcpServer } from "./with-mcp";
import { parseResult } from "./tool-call";

test("create and list projects", { timeout: 30_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    // Initially empty
    const emptyList = parseResult(
      await client.callTool({ name: "list_projects", arguments: {} }),
    ) as unknown[];
    expect(emptyList).toEqual([]);

    // Create a project
    const created = parseResult(
      await client.callTool({ name: "create_project", arguments: { label: "Test Project" } }),
    ) as { projectId: string };
    expect(created.projectId).toBeDefined();

    // List should contain the project
    const list = parseResult(await client.callTool({ name: "list_projects", arguments: {} })) as {
      projectId: string;
      label: string;
    }[];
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
    const list = parseResult(
      await client.callTool({ name: "list_projects", arguments: {} }),
    ) as unknown[];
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

    const list = parseResult(
      await client.callTool({ name: "list_projects", arguments: {} }),
    ) as unknown[];
    expect(list).toHaveLength(2);

    // Work on both
    for (const projectId of [id1, id2])
      parseResult(
        await client.callTool({ name: "get_project_overview", arguments: { projectId } }),
      );

    // Delete the first
    parseResult(await client.callTool({ name: "delete_project", arguments: { projectId: id1 } }));

    // Only second remains
    const remaining = parseResult(
      await client.callTool({ name: "list_projects", arguments: {} }),
    ) as { projectId: string }[];
    expect(remaining).toHaveLength(1);
    expect(remaining[0].projectId).toBe(id2);

    // Delete the second
    parseResult(await client.callTool({ name: "delete_project", arguments: { projectId: id2 } }));

    const empty = parseResult(
      await client.callTool({ name: "list_projects", arguments: {} }),
    ) as unknown[];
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
