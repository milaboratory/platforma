import type {
  ProjectHolder,
  ProjectId,
  ProjectListEntry,
  TemplateListEntry,
} from "@milaboratories/pl-middle-layer";
import { isProjectInUseError } from "@milaboratories/pl-middle-layer";
import { z } from "zod";
import { asTemplateId } from "@milaboratories/pl-model-common";
import type { Tool } from "./define";
import { defineTool } from "./define";
import { requireCallback } from "./errors";
import { projectIdInput } from "./ids";
import type { ToolContext } from "./context";
import { hints } from "./hints";
import { refusalResult, textResult } from "./results";
import { LIST_PAGE, page, pagingArgs } from "./paging";
import { exportProjectTemplate, TEMPLATE_HANDLES_PAGE } from "./project-template";
import {
  createdBlocks,
  createProjectFromTemplate,
  templateListPage,
} from "./project-from-template";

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
    refusalResult(
      "project-in-use",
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

/** A list the middle layer keeps: read again, then given once it is stable. */
export type FreshList<T> = {
  refreshState(): Promise<void>;
  awaitStableValue(): Promise<T[]>;
};

/** One page of the projects (list_projects), those whose label contains `nameContains`. */
export async function listProjectsResult(
  projectList: FreshList<ProjectListEntry>,
  input: { nameContains?: string; limit?: number; offset?: number },
) {
  const { nameContains, ...paging } = input;
  await projectList.refreshState();
  const projects = await projectList.awaitStableValue();
  const needle = nameContains?.toLowerCase();
  const matching =
    needle === undefined
      ? projects
      : projects.filter((p) => p.meta.label.toLowerCase().includes(needle));
  const { items, ...listed } = page(matching, paging, LIST_PAGE);
  return textResult(
    {
      projects: items.map((p) => ({
        projectId: p.id,
        label: p.meta.label,
        created: p.created.toISOString(),
        lastModified: p.lastModified.toISOString(),
      })),
      ...listed,
    },
    {
      hint:
        "Ask for fewer projects: a smaller `limit` with `offset` to page, or `nameContains` " +
        "to narrow by label.",
    },
  );
}

/** What create_project needs: the middle layer's create and the application's callback. */
export type CreateProjectDeps = {
  createProject: (meta: { label: string }) => Promise<ProjectId>;
  onProjectCreated?: (projectId: ProjectId) => void | Promise<void>;
};

/** Creates an empty project (create_project) and tells the application of it. */
export async function createProject(deps: CreateProjectDeps, label: string) {
  const projectId = await deps.createProject({ label });
  await deps.onProjectCreated?.(projectId);
  return textResult({ projectId });
}

/** One page of the stored templates (list_templates), read again first. */
export async function listTemplatesResult(
  templateList: FreshList<TemplateListEntry>,
  input: { nameContains?: string; limit?: number; offset?: number },
) {
  await templateList.refreshState();
  return textResult(templateListPage(await templateList.awaitStableValue(), input), {
    hint:
      "Ask for fewer templates: a smaller `limit` with `offset` to page, or `nameContains` " +
      "to narrow by label.",
  });
}

export function projectTools(ctx: ToolContext): Tool[] {
  return [
    defineTool({
      name: "list_projects",
      title: "List Projects",
      hints: hints.read,
      description:
        "List projects with their IDs, labels, and creation and modification times, " +
        `${LIST_PAGE.defaultLimit} at a time. Result: \`{ projects, total, offset, hasMore }\`; ` +
        "page with `offset` and `limit`, or narrow with `nameContains`.",
      input: z.object({
        ...pagingArgs("projects", LIST_PAGE),
        nameContains: z
          .string()
          .optional()
          .describe("Only projects whose label contains this text (case-insensitive)."),
      }),
      handler: async (input) => await listProjectsResult(ctx.requireMl().projectList, input),
    }),
    defineTool({
      name: "create_project",
      title: "Create Project",
      hints: hints.additive,
      description: "Create a new, empty project and return its ID.",
      input: z.object({ label: z.string().describe("Project name") }),
      handler: async ({ label }) =>
        await createProject(
          {
            createProject: (meta) => ctx.requireMl().createProject(meta),
            onProjectCreated: ctx.callbacks.onProjectCreated,
          },
          label,
        ),
    }),
    defineTool({
      name: "list_templates",
      title: "List Templates",
      hints: hints.read,
      description:
        "List the project templates stored in the application (its template list: templates " +
        "saved from projects, imported from files, or copied from shares), " +
        `${LIST_PAGE.defaultLimit} at a time. Result: \`{ templates: [{ templateId, label, ` +
        "description?, blockCount, created, sourceProjectLabel?, sender? }], total, offset, " +
        "hasMore }`; page with `offset` and `limit`, or narrow with `nameContains`. " +
        "create_project_from_template takes a `templateId`.",
      input: z.object({
        ...pagingArgs("templates", LIST_PAGE),
        nameContains: z
          .string()
          .optional()
          .describe("Only templates whose label contains this text (case-insensitive)."),
      }),
      handler: async (input) => await listTemplatesResult(ctx.requireMl().templateList, input),
    }),
    defineTool({
      name: "create_project_from_template",
      title: "Create Project from Template",
      hints: hints.additive,
      description:
        "Create a project from a template, as the application's Create Project from Template " +
        "does: every block the template lists, in its order, each configured from the " +
        "template's params, with the references between them. The template is a file " +
        "(`templatePath`: the `template-v1` YAML export_project_template and the application's " +
        "Export Project as Template… write) or a template of the application's list " +
        "(`templateId` from list_templates). Each block is the newest stable block implementing " +
        "its kind (with `allowUnstable`, pre-release ones too), unless the template pins a " +
        "version or names a folder. All or nothing: when any block cannot be created, no " +
        "project is left and the error names every such entry (id, kind, reason).\n\n" +
        "Result: `{ projectId, label, blocks: [{ blockId, entryId, kind, label, blockPack, " +
        "readiness }], unresolvedFileHandlesTotal?, unresolvedFileHandles?, blocksError?, " +
        "unresolvedFileHandlesError?, announceError?, note? }`. `entryId` " +
        "is the block's id in the template; `readiness` as get_block_state gives it. " +
        "`unresolvedFileHandles` lists the import file handles of the params that do not " +
        "resolve here (`blockId`, `paramsPath`, the file they name, `error`): files of the " +
        "computer that made the template, or of a storage this connection lacks; replace them " +
        "with handles of files here (get_file_handles, set_block_params). Once the project is " +
        "created the result has its `projectId`: a read after the create that fails comes back " +
        "as `blocksError` (and `blocks` with their ids only) or `unresolvedFileHandlesError`, " +
        "with a `note`; the project exists, do not create it again.",
      input: z.object({
        templatePath: z
          .string()
          .optional()
          .describe("Absolute path of a template file. Give this or `templateId`."),
        templateId: z
          .string()
          .transform(asTemplateId)
          .optional()
          .describe("A template of the application's list, from list_templates."),
        label: z
          .string()
          .optional()
          .describe(
            "Project name (default: the template's label, or the file's name when it has none).",
          ),
        allowUnstable: z
          .boolean()
          .optional()
          .describe("Also consider blocks not published to the stable channel (default false)."),
      }),
      handler: async (input) => {
        const blockPackProvider = requireCallback(
          ctx.callbacks,
          "templateBlockPackProvider",
          "Creating a project from a template",
          "The blocks of a template come from the registries of the desktop application. " +
            "create_project and add_block build a project block by block.",
        );
        const ml = ctx.requireMl();
        const author = ctx.getAuthorMarker();
        return await createProjectFromTemplate(
          {
            listTemplates: async () => {
              await ml.templateList.refreshState();
              return await ml.templateList.awaitStableValue();
            },
            templateDocument: async (id) => (await ml.getTemplateData(id)).document,
            blockPackProvider,
            createProjectFromTemplateDocument: (document, label, provider, options) =>
              ml.createProjectFromTemplateDocument(document, label, provider, {
                ...options,
                author,
              }),
            createProjectFromTemplate: (id, label, provider, options) =>
              ml.createProjectFromTemplate(id, label, provider, { ...options, author }),
            onProjectCreated: ctx.callbacks.onProjectCreated,
            // Read under a hold of this server, as any call on the project, in the middle layer
            // the project was created in.
            createdBlocks: (projectId, entries) =>
              ctx.withProject(projectId, (project) => createdBlocks(project, entries), ml),
            files: ml.internalDriverKit.lsDriver,
          },
          input,
        );
      },
    }),
    defineTool({
      name: "delete_project",
      title: "Delete Project",
      hints: hints.destructive,
      description:
        "Delete a project permanently, with all its blocks and results. Refused while the project " +
        "is in use by another agent (another call working on it, through this server or " +
        "another) or by the user in the application.",
      input: z.object({ projectId: projectIdInput.describe("Project ID") }),
      handler: async ({ projectId }) => {
        const ml = ctx.requireMl();
        return await deleteProject(
          {
            resolveProject: (id) => ctx.resolveProject(id, ml),
            deleteProject: (id, ops) => ml.deleteProject(id, ops),
            projectHolder: ctx.projectHolder,
            callsInFlight: (id) => ctx.callsInFlight(id),
            onDeleted: ctx.callbacks.onProjectDeleted,
          },
          projectId,
        );
      },
    }),
    defineTool({
      name: "export_project_template",
      title: "Export Project Template",
      hints: hints.additive,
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
      input: z.object({
        projectId: projectIdInput.describe("Project ID"),
        savePath: z
          .string()
          .optional()
          .describe("Absolute path of the new file to write. Omit to list the file handles only."),
        ...pagingArgs("file handles", TEMPLATE_HANDLES_PAGE),
      }),
      handler: async (input) => {
        const ml = ctx.requireMl();
        return await exportProjectTemplate(
          {
            resolveProject: (id) => ctx.resolveProject(id, ml),
            exportProjectAsTemplate: (id) => ml.exportProjectAsTemplate(id),
          },
          input,
        );
      },
    }),
  ];
}
