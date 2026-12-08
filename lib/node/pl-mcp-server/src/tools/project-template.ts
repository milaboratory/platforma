import { writeFile } from "node:fs/promises";
import { errorMessage, isFsError } from "./errors";
import * as path from "node:path";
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
import { type FileLsDriver } from "./files/storages";
import { handleProblem, importHandlesIn } from "./files/handles";
import { type PageBounds, page } from "./paging";
import { refusalResult, textResult } from "./results";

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

/** What {@link unresolvedTemplateFileHandles} uses of the middle layer's ls driver. */
export type TemplateFileChecker = Pick<FileLsDriver, "getLocalFileSize" | "getStorageList">;

/**
 * The file handles of `handles` that do not resolve here, each with why: a handle that does not
 * parse; a handle of a local file that was not made on this computer, or whose file is gone or
 * changed since it was made; a handle of a storage this connection does not have. In the order of
 * `handles`.
 */
export async function unresolvedTemplateFileHandles(
  ls: TemplateFileChecker,
  handles: readonly TemplateFileHandle[],
): Promise<{ handle: TemplateFileHandle; error: string }[]> {
  if (handles.length === 0) return [];
  let storages: Promise<Set<string>> | undefined;
  const storageIds = () =>
    (storages ??= ls.getStorageList().then((list) => new Set(list.map((s) => s.id))));
  const problemOf = async (h: TemplateFileHandle): Promise<string | undefined> => {
    if ("error" in h) return h.error;
    if ("storage" in h)
      return (await storageIds()).has(h.storage)
        ? undefined
        : `No storage "${h.storage}" on this connection.`;
    return await handleProblem(ls, h.handle);
  };
  // One check per handle, however many params hold it.
  const unique = [...new Map(handles.map((h) => [h.handle, h])).values()];
  const problems = new Map(
    await Promise.all(unique.map(async (h) => [h.handle, await problemOf(h)] as const)),
  );
  return handles.flatMap((handle) => {
    const error = problems.get(handle.handle);
    return error === undefined ? [] : [{ handle, error }];
  });
}

/** One line of a refusal: the block by label and id, and what stands in its way. */
function problemLine(problem: TemplateExportProblem): string {
  return `- ${JSON.stringify(problem.blockLabel)} (${problem.blockId}): ${problem.error}`;
}

/**
 * The file handles one `export_project_template` answer lists: each carries its block, its path in
 * the params and the file it names, so fewer fit than in a list of small items.
 */
export const TEMPLATE_HANDLES_PAGE: PageBounds = { defaultLimit: 50, maxLimit: 100 };

/** Input of {@link exportProjectTemplate}. */
export type ExportProjectTemplateInput = {
  projectId: ProjectId;
  /** Absolute path of a new file to write the YAML to; left out, nothing is written. */
  savePath?: string;
  offset?: number;
  limit?: number;
};

/**
 * `export_project_template`: writes the project, as the `template-v1` YAML the application's
 * "Export Project as Template…" writes, to `savePath`, a new file (one that exists is never
 * overwritten), and lists a page of the import file handles its params hold. When any block
 * cannot be written, nothing is written and the refusal names every such block and why. Each call
 * exports anew; a call without `savePath` only lists the handles.
 */
export async function exportProjectTemplate(
  deps: ExportProjectTemplateDeps,
  input: ExportProjectTemplateInput,
) {
  const { projectId, savePath } = input;
  if (savePath !== undefined && !path.isAbsolute(savePath))
    return refusalResult(
      "invalid-path",
      `Not an absolute path: ${savePath}. Nothing was exported.`,
    );
  const entry = await deps.resolveProject(projectId);
  const outcome = await deps.exportProjectAsTemplate(entry.id);
  if (!outcome.ok) {
    const n = outcome.problems.length;
    return refusalResult(
      "template-blocks-refused",
      `Nothing was exported: ${n} block${n === 1 ? "" : "s"} of project ${projectId} cannot be ` +
        `written to a template.\n${outcome.problems.map(problemLine).join("\n")}`,
      "Each line names a block and the reason. A block whose version cannot be written to a " +
        "template, or that declares no kind, needs a newer version: update_block, then export " +
        "again. A block that cannot give its params may need its data fixed (get_block_state).",
    );
  }
  const { yaml } = outcome;
  if (savePath !== undefined) {
    try {
      await writeFile(savePath, yaml, { flag: "wx" });
    } catch (e: unknown) {
      // The file system's refusals; anything else is a failure nobody expected.
      if (!isFsError(e)) throw e;
      return refusalResult(
        "write-failed",
        `Could not write the template: ${errorMessage(e)}`,
        "Check that the folder exists and is writable and that no file exists at the path; a " +
          "file is never overwritten.",
      );
    }
  }
  const handles = templateFileHandles(outcome.document.blocks);
  const { items, total, ...paging } = page(handles, input, TEMPLATE_HANDLES_PAGE);
  return textResult(
    {
      ...(savePath !== undefined ? { path: savePath, bytes: Buffer.byteLength(yaml, "utf8") } : {}),
      fileHandlesTotal: total,
      ...paging,
      fileHandles: items,
    },
    {
      // The file is written: a call again with the same path is refused, the file being there.
      keep: ["path", "bytes", "fileHandlesTotal", "offset", "hasMore"],
      hint:
        "The file is written (`path`). Ask for fewer file handles: a smaller `limit` with " +
        "`offset` to page, without `savePath`, which would export again.",
    },
  );
}
