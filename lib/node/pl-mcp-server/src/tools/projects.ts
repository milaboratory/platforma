import { isProjectInUseError } from "@milaboratories/pl-middle-layer";
import { z } from "zod";
import { projectIdInput } from "./ids";
import type { ToolContext, ToolRegistrar } from "./types";
import { errorResult, hints, textResult } from "./types";
import { page, pagingArgs } from "./paging";
import {
  exportProjectTemplate,
  TEMPLATE_HANDLES_DEFAULT,
  TEMPLATE_HANDLES_MAX,
} from "./project-template";

/** How many projects list_projects returns when the caller does not say. */
export const LIST_PROJECTS_DEFAULT_LIMIT = 100;
/** The most projects one list_projects call returns. */
export const LIST_PROJECTS_MAX_LIMIT = 500;

export function registerProjectTools(server: ToolRegistrar, ctx: ToolContext): void {
  server.registerTool(
    "list_projects",
    {
      title: "List Projects",
      annotations: hints.read,
      description:
        "List projects with their IDs, labels, and creation and modification times, " +
        `${LIST_PROJECTS_DEFAULT_LIMIT} at a time. Result: \`{ projects, total, offset, hasMore }\`; ` +
        "page with `offset` and `limit`, or narrow with `nameContains`.",
      inputSchema: z.object({
        ...pagingArgs("projects", LIST_PROJECTS_DEFAULT_LIMIT, LIST_PROJECTS_MAX_LIMIT),
        nameContains: z
          .string()
          .optional()
          .describe("Only projects whose label contains this text (case-insensitive)."),
      }),
    },
    async ({ limit, offset, nameContains }) => {
      const ml = ctx.requireMl();
      await ml.projectList.refreshState();
      const projects = await ml.projectList.awaitStableValue();
      const needle = nameContains?.toLowerCase();
      const matching =
        needle === undefined
          ? projects
          : projects.filter((p) => p.meta.label.toLowerCase().includes(needle));
      const { items, ...paging } = page(matching, offset, limit ?? LIST_PROJECTS_DEFAULT_LIMIT);
      return textResult(
        {
          projects: items.map((p) => ({
            projectId: p.id,
            label: p.meta.label,
            created: p.created.toISOString(),
            lastModified: p.lastModified.toISOString(),
          })),
          ...paging,
        },
        {
          hint:
            "Ask for fewer projects: a smaller `limit` with `offset` to page, or `nameContains` " +
            "to narrow by label.",
        },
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
        // project is not snapshotted. Anyone else's hold refuses it.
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

  server.registerTool(
    "export_project_template",
    {
      title: "Export Project Template",
      annotations: hints.additive,
      description:
        "Export a project as a template file, to hand it over or reproduce it elsewhere: writes " +
        "the `template-v1` YAML the application's Export Project as Template… writes, unchanged, " +
        "to `savePath`, a new file (an existing one is never overwritten), so the application's " +
        "import reads it. All or nothing: when any block cannot be written, nothing is written " +
        "and the error names every such block (id, label, reason). read_file reads the file.\n\n" +
        "Returns `{ path, bytes, fileHandlesTotal, offset, hasMore, fileHandles }`: a page of the " +
        "file handles the params hold, each with `blockId`, `paramsPath`, `handle`, and the file " +
        "it names (`localPath`, or `storage` and `storagePath`). Page on without `savePath`. " +
        "Handles work only on the desktop that made them; on another, replace each with a handle " +
        "of the file there (get_file_handles).",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        savePath: z
          .string()
          .optional()
          .describe("Absolute path of the new file to write. Omit to list the file handles only."),
        ...pagingArgs("file handles", TEMPLATE_HANDLES_DEFAULT, TEMPLATE_HANDLES_MAX),
      }),
    },
    async (input) => {
      const ml = ctx.requireMl();
      return await exportProjectTemplate(
        {
          resolveProject: (id) => ctx.resolveProject(id),
          exportProjectAsTemplate: (id) => ml.exportProjectAsTemplate(id),
        },
        input,
      );
    },
  );
}
