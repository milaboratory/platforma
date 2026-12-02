import type {
  ProjectId,
  ProjectTemplateExportOutcome,
  TemplateExportProblem,
} from "@milaboratories/pl-middle-layer";
import { parseIndexHandle, parseUploadHandle } from "@milaboratories/pl-middle-layer";
import {
  type ImportFileHandle,
  isImportFileHandleIndex,
  isImportFileHandleUpload,
} from "@milaboratories/pl-model-common";
import { importHandlesIn } from "./files";
import { errorResult, textResult } from "./types";

/** What `export_project_template` uses of the middle layer and the server. */
export type ExportProjectTemplateDeps = {
  resolveProject: (projectId: ProjectId) => Promise<{ id: ProjectId }>;
  exportProjectAsTemplate: (projectId: ProjectId) => Promise<ProjectTemplateExportOutcome>;
};

/**
 * One import file handle the exported params hold: the block, where in its params, the handle as
 * the file has it, and the file it names. A handle names a file of the computer that made it
 * (`localPath`) or a file in a storage (`storage`, an id list_files takes, and `storagePath`).
 */
export type TemplateFileHandle = {
  blockId: string;
  /** Where in the block's params: `inputHandle`, `files[2].handle`. */
  paramsPath: string;
  handle: ImportFileHandle;
} & ({ localPath: string } | { storage: string; storagePath: string } | { error: string });

/** The file a handle names, decoded by the drivers' own parsers. */
function fileOf(
  handle: ImportFileHandle,
): { localPath: string } | { storage: string; storagePath: string } | { error: string } {
  try {
    if (isImportFileHandleUpload(handle)) return { localPath: parseUploadHandle(handle).localPath };
    if (isImportFileHandleIndex(handle)) {
      const { storageId, path } = parseIndexHandle(handle);
      return { storage: storageId, storagePath: path };
    }
  } catch {
    // reported below
  }
  return { error: "The handle does not parse." };
}

/** Every import file handle in the params of the exported blocks, in block order. */
export function templateFileHandles(
  blocks: readonly { id: string; params: Record<string, unknown> }[],
): TemplateFileHandle[] {
  return blocks.flatMap((block) =>
    importHandlesIn(block.params).map(({ path, handle }): TemplateFileHandle => ({
      blockId: block.id,
      paramsPath: path,
      handle,
      ...fileOf(handle),
    })),
  );
}

/** One line of a refusal: the block by label and id, and what stands in its way. */
function problemLine(problem: TemplateExportProblem): string {
  return `- ${JSON.stringify(problem.blockLabel)} (${problem.blockId}): ${problem.error}`;
}

/**
 * `export_project_template`: the project as the `template-v1` YAML the application's "Export
 * Project as Template…" writes, with the import file handles its params hold; or, when any block
 * cannot be written, every such block and why, and nothing exported.
 */
export async function exportProjectTemplate(deps: ExportProjectTemplateDeps, projectId: ProjectId) {
  const entry = await deps.resolveProject(projectId);
  const outcome = await deps.exportProjectAsTemplate(entry.id);
  if (!outcome.ok) {
    const n = outcome.problems.length;
    return errorResult(
      `Nothing was exported: ${n} block${n === 1 ? "" : "s"} of project ${projectId} cannot be ` +
        `written to a template.\n${outcome.problems.map(problemLine).join("\n")}`,
      "Each line names a block and the reason. A block whose version cannot be written to a " +
        "template, or that declares no kind, needs a newer version: update_block, then export " +
        "again. A block that cannot give its params may need its data fixed (get_block_state).",
    );
  }
  return textResult(
    { yaml: outcome.yaml, fileHandles: templateFileHandles(outcome.document.blocks) },
    {
      hint:
        "The template is over the size of one result. The application's Export Project as " +
        "Template… writes the same file.",
    },
  );
}
