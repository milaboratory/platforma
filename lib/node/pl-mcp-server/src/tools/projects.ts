import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ToolContext } from "./types";
import { hints, textResult } from "./types";

export function registerProjectTools(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    "list_projects",
    {
      title: "List Projects",
      annotations: hints.read,
      description: "List all projects with their IDs, labels, and status",
    },
    async () => {
      const ml = ctx.requireMl();
      await ml.projectList.refreshState();
      const projects = await ml.projectList.awaitStableValue();
      return textResult(
        projects.map((p) => ({
          projectId: p.id,
          label: p.meta.label,
          opened: p.opened,
          created: p.created.toISOString(),
          lastModified: p.lastModified.toISOString(),
        })),
      );
    },
  );

  server.registerTool(
    "create_project",
    {
      title: "Create Project",
      annotations: hints.additive,
      description:
        "Create a new, empty project and return its ID. Call open_project before adding blocks to it.",
      inputSchema: z.object({ label: z.string().describe("Project name") }),
    },
    async ({ label }) => {
      const projectId = await ctx.requireMl().createProject({ label });
      await ctx.callbacks.onProjectCreated?.(projectId);
      return textResult({ projectId });
    },
  );

  server.registerTool(
    "open_project",
    {
      title: "Open Project",
      annotations: hints.idempotent,
      description: "Open a project for editing. Required before working with blocks.",
      inputSchema: z.object({
        projectId: z.string().describe("Project ID from list_projects or create_project"),
        activate: z
          .boolean()
          .optional()
          .default(true)
          .describe(
            "Switch the application window to this project (default true). " +
              "Pass false to work on the project without changing what the user sees.",
          ),
      }),
    },
    async ({ projectId, activate }) => {
      const entry = await ctx.resolveProject(projectId);
      await ctx.requireMl().openProject(entry.id);
      await ctx.callbacks.onProjectOpened?.(projectId, { activate });
      return textResult({ ok: true });
    },
  );

  server.registerTool(
    "close_project",
    {
      title: "Close Project",
      annotations: hints.idempotent,
      description:
        "Close an opened project, releasing its resources in the application. Nothing is deleted.",
      inputSchema: z.object({ projectId: z.string().describe("Project ID") }),
    },
    async ({ projectId }) => {
      const entry = await ctx.resolveProject(projectId);
      await ctx.requireMl().closeProject(entry.id);
      await ctx.callbacks.onProjectClosed?.(projectId);
      return textResult({ ok: true });
    },
  );

  server.registerTool(
    "delete_project",
    {
      title: "Delete Project",
      annotations: hints.destructive,
      description: "Delete a project permanently. The project must be closed first.",
      inputSchema: z.object({ projectId: z.string().describe("Project ID") }),
    },
    async ({ projectId }) => {
      const entry = await ctx.resolveProject(projectId);
      await ctx.requireMl().deleteProject(entry.id);
      await ctx.callbacks.onProjectDeleted?.(projectId);
      return textResult({ ok: true });
    },
  );
}
