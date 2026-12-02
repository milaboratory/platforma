import type { ProjectHolder, ProjectId } from "@milaboratories/pl-middle-layer";
import { isProjectInUseError } from "@milaboratories/pl-middle-layer";
import { z } from "zod";
import { projectIdInput } from "./ids";
import type { ToolContext, ToolRegistrar } from "./types";
import { errorResult, hints, textResult } from "./types";
import { page, pagingArgs } from "./paging";
import { exportProjectTemplate } from "./project-template";

/** How many projects list_projects returns when the caller does not say. */
export const LIST_PROJECTS_DEFAULT_LIMIT = 100;
/** The most projects one list_projects call returns. */
export const LIST_PROJECTS_MAX_LIMIT = 500;

/** What {@link deleteProject} needs: the middle layer's delete and this server's holds. */
export type DeleteProjectDeps = {
  resolveProject: (projectId: ProjectId) => Promise<{ id: ProjectId }>;
  deleteProject: (
    id: ProjectId,
    ops: { refuseIfHeldBy: (holder: ProjectHolder) => boolean },
  ) => Promise<void>;
  /** The holder of this server's holds. */
  projectHolder: ProjectHolder;
  /** How many calls of this server are in flight on the project (the delete is not one). */
  callsInFlight: (id: ProjectId) => number;
  onDeleted?: (projectId: ProjectId) => void | Promise<void>;
};

/**
 * Deletes a project, unless it is in use: by a holder that is not this server (an agent of
 * another server, the user in the application), or by another call of this server still running
 * on it (an agent of this server). This server's kept hold does not count: it ends with the
 * delete. The check of this server's calls is made inside the middle layer's check, where no
 * acquire comes in between, and once before it for a call that has not got its hold yet.
 */
export async function deleteProject(deps: DeleteProjectDeps, projectId: ProjectId) {
  const entry = await deps.resolveProject(projectId);
  const inUse = () =>
    errorResult(
      `Project ${projectId} was not deleted: it is still in use by another agent or by the ` +
        "user in the application.",
    );
  if (deps.callsInFlight(entry.id) > 0) return inUse();
  try {
    await deps.deleteProject(entry.id, {
      refuseIfHeldBy: (holder) => holder !== deps.projectHolder || deps.callsInFlight(entry.id) > 0,
    });
  } catch (e: unknown) {
    if (!isProjectInUseError(e)) throw e;
    return inUse();
  }
  await deps.onDeleted?.(projectId);
  return textResult({ ok: true });
}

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
        "is in use by another agent (another call working on it, through this server or " +
        "another) or by the user in the application.",
      inputSchema: z.object({ projectId: projectIdInput.describe("Project ID") }),
    },
    async ({ projectId }) => {
      const ml = ctx.requireMl();
      return await deleteProject(
        {
          resolveProject: (id) => ctx.resolveProject(id),
          deleteProject: (id, ops) => ml.deleteProject(id, ops),
          projectHolder: ctx.projectHolder,
          callsInFlight: (id) => ctx.callsInFlight(id),
          onDeleted: ctx.callbacks.onProjectDeleted,
        },
        projectId,
      );
    },
  );

  server.registerTool(
    "export_project_template",
    {
      title: "Export Project Template",
      annotations: hints.read,
      description:
        "Export a project as a template file, to hand it over or reproduce it elsewhere: the " +
        "`template-v1` YAML the application's Export Project as Template… writes, unchanged, so " +
        "the application's import reads it. All or nothing: when any block cannot be written, " +
        "nothing is exported and the error names every such block (id, label, reason).\n\n" +
        "Returns `{ sha256, totalLength, yaml, nextOffset?, fileHandlesTotal, fileHandles, " +
        "nextFileHandlesOffset? }`. A large template comes in pieces: while there is " +
        "`nextOffset`, call again with `offset: nextOffset`; the pieces joined are the file. " +
        "Each call exports anew, so if `sha256` changes, the project changed: start over. " +
        "`fileHandles` page the same way, with `fileHandlesOffset` (and `offset: totalLength` " +
        "once the YAML is done).\n\n" +
        "Each file handle the params hold: `blockId`, `paramsPath`, `handle`, and the file it " +
        "names (`localPath`, or `storage` and `storagePath`). Handles work only on the desktop " +
        "that made them; on another, replace each with a handle of the file there " +
        "(get_file_handles).",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        offset: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("Where the YAML piece starts, in characters (default 0): a `nextOffset`."),
        fileHandlesOffset: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("The first file handle to list (default 0): a `nextFileHandlesOffset`."),
      }),
    },
    async ({ projectId, offset, fileHandlesOffset }) => {
      const ml = ctx.requireMl();
      return await exportProjectTemplate(
        {
          resolveProject: (id) => ctx.resolveProject(id),
          exportProjectAsTemplate: (id) => ml.exportProjectAsTemplate(id),
        },
        projectId,
        { offset, fileHandlesOffset },
      );
    },
  );
}
