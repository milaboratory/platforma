import { isProjectInUseError } from "@milaboratories/pl-middle-layer";
import { z } from "zod";
import { projectIdInput } from "./ids";
import type { ToolContext, ToolRegistrar } from "./types";
import { errorResult, hints, textResult } from "./types";

export function registerProjectTools(server: ToolRegistrar, ctx: ToolContext): void {
  server.registerTool(
    "list_projects",
    {
      title: "List Projects",
      annotations: hints.read,
      description: "List all projects with their IDs, labels, and creation and modification times",
    },
    async () => {
      const ml = ctx.requireMl();
      await ml.projectList.refreshState();
      const projects = await ml.projectList.awaitStableValue();
      return textResult(
        projects.map((p) => ({
          projectId: p.id,
          label: p.meta.label,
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
      description: "Create a new, empty project and return its ID.",
      inputSchema: z.object({ label: z.string().describe("Project name") }),
    },
    async ({ label }) => {
      const projectId = await ctx.requireMl().createProject({ label });
      await ctx.callbacks.onProjectCreated?.(projectId);
      return textResult({ projectId });
    },
  );

  server.registerTool(
    "delete_project",
    {
      title: "Delete Project",
      annotations: hints.destructive,
      description:
        "Delete a project permanently, with all its blocks and results. Refused while the project " +
        "is in use by another agent or by the user in the application.",
      inputSchema: z.object({ projectId: projectIdInput.describe("Project ID") }),
    },
    async ({ projectId }) => {
      const entry = await ctx.resolveProject(projectId);
      try {
        // This server's own holds, kept or of calls still running, end with the delete: a deleted
        // project is not snapshotted. Anyone else's hold, loading ones included, refuses it.
        await ctx.requireMl().deleteProject(entry.id, {
          refuseIfHeldBy: (holder) => holder !== ctx.projectHolder,
        });
      } catch (e: unknown) {
        if (!isProjectInUseError(e)) throw e;
        return errorResult(
          `Project ${projectId} was not deleted: it is still in use by another agent or by the ` +
            "user in the application.",
        );
      }
      await ctx.callbacks.onProjectDeleted?.(projectId);
      return textResult({ ok: true });
    },
  );
}
