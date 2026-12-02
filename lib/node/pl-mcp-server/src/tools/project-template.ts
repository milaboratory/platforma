import { createHash } from "node:crypto";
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
import { errorResult, RESULT_CHAR_LIMIT, textResult } from "./types";
import { jsonChars } from "./value-outline";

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
 * Room in one answer of `export_project_template` that its YAML piece leaves for file handles:
 * the handles take it, and whatever a short last piece leaves besides.
 */
const TEMPLATE_HANDLES_ROOM = 20_000;

/** Where an answer of `export_project_template` starts: in the YAML, and in the file handles. */
export type TemplatePiece = { offset?: number; fileHandlesOffset?: number };

/**
 * Where the piece of `text` from `start` ends, so that its JSON string, quotes aside, has at most
 * `room` characters: after the last line break in it, unless that would halve it. A character
 * outside the BMP is never cut in two.
 */
export function templatePieceEnd(text: string, start: number, room: number): number {
  let end = start;
  let used = 0;
  while (end < text.length) {
    const width = (text.codePointAt(end) ?? 0) > 0xffff ? 2 : 1;
    const cost = jsonChars(text.slice(end, end + width)) - 2;
    if (used + cost > room) break;
    used += cost;
    end += width;
  }
  if (end === text.length) return end;
  const lineEnd = text.lastIndexOf("\n", end - 1) + 1;
  return lineEnd - start > (end - start) / 2 ? lineEnd : end;
}

/**
 * `export_project_template`: the project as the `template-v1` YAML the application's "Export
 * Project as Template…" writes, with the import file handles its params hold; or, when any block
 * cannot be written, every such block and why, and nothing exported.
 *
 * Every answer fits one result: it carries the piece of the YAML from `offset` and the file
 * handles from `fileHandlesOffset`, each with where the next piece starts while more remain, and
 * the SHA-256 of the whole YAML. Each call exports the project anew; the digest tells the caller
 * whether the pieces it has are of one file.
 */
export async function exportProjectTemplate(
  deps: ExportProjectTemplateDeps,
  projectId: ProjectId,
  piece: TemplatePiece = {},
) {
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
  const { yaml } = outcome;
  const handles = templateFileHandles(outcome.document.blocks);
  const offset = piece.offset ?? 0;
  const handlesOffset = piece.fileHandlesOffset ?? 0;
  if (offset < 0 || offset > yaml.length)
    return errorResult(
      `offset ${offset} is outside the template, which has ${yaml.length} characters.`,
      "Start at 0 (or leave offset out) and pass the nextOffset of each answer.",
    );
  if (handlesOffset < 0 || handlesOffset > handles.length)
    return errorResult(
      `fileHandlesOffset ${handlesOffset} is outside the file handles, of which there are ` +
        `${handles.length}.`,
      "Start at 0 (or leave fileHandlesOffset out) and pass the nextFileHandlesOffset of each answer.",
    );

  const sha256 = createHash("sha256").update(yaml).digest("hex");
  // The answer with its numbers at their longest and nothing in it yet.
  const envelope = jsonChars({
    sha256,
    totalLength: yaml.length,
    yaml: "",
    nextOffset: yaml.length,
    fileHandlesTotal: handles.length,
    fileHandles: [],
    nextFileHandlesOffset: handles.length,
  });
  const end = templatePieceEnd(yaml, offset, RESULT_CHAR_LIMIT - envelope - TEMPLATE_HANDLES_ROOM);
  const yamlPiece = yaml.slice(offset, end);
  let room = RESULT_CHAR_LIMIT - envelope - (jsonChars(yamlPiece) - 2);
  // At least one handle, so the caller always gets on; one handle is far under the room kept.
  let handlesEnd = handlesOffset;
  while (handlesEnd < handles.length) {
    const cost = jsonChars(handles[handlesEnd]) + (handlesEnd > handlesOffset ? 1 : 0);
    if (handlesEnd > handlesOffset && cost > room) break;
    room -= cost;
    handlesEnd++;
  }

  return textResult({
    sha256,
    totalLength: yaml.length,
    yaml: yamlPiece,
    ...(end < yaml.length ? { nextOffset: end } : {}),
    fileHandlesTotal: handles.length,
    fileHandles: handles.slice(handlesOffset, handlesEnd),
    ...(handlesEnd < handles.length ? { nextFileHandlesOffset: handlesEnd } : {}),
  });
}
