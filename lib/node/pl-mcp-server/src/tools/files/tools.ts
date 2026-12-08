import { z } from "zod";
import type { Tool } from "../define";
import { defineTool } from "../define";
import { projectIdInput } from "../ids";
import { LIST_PAGE, pagingArgs } from "../paging";
import { transformArgs } from "../sandbox";
import type { ProjectMiddleLayer, ToolContext } from "../context";
import { hints } from "../hints";
import { readSignal } from "../read-signal";
import { fileHandlesResult, MAX_HANDLES } from "./handles";
import { listFilesResult, PATTERN_TIME_BUDGET_MS } from "./listing";
import {
  READ_DEFAULT_BYTES,
  READ_MAX_BYTES,
  READ_MAX_TRANSFORM_BYTES,
  readFileResult,
} from "./reading";
import type { FileDrivers } from "./storages";

/** The file drivers of a middle layer. */
function driversOf(ml: ProjectMiddleLayer): FileDrivers {
  const kit = ml.internalDriverKit;
  return { ls: kit.lsDriver, blob: kit.blobDriver };
}

export function fileTools(ctx: ToolContext): Tool[] {
  // The drivers of the middle layer the server has now: for files that are not of a project.
  const drivers = () => driversOf(ctx.requireMl());

  return [
    defineTool({
      name: "list_files",
      title: "List Files",
      hints: hints.read,
      description:
        "List the storages files can be taken from, or the entries of a folder in one. With no " +
        "arguments: the storages, `[{ id, name, kind: local|remote, initialPath }]` (local: " +
        "this computer; remote: data libraries of the server). With `storage` (an id) and " +
        "`path`: the folder's entries `{ name, type: file|dir, path, size? }`, sorted by name, " +
        "a page at a time (`total`, `hasMore`, `nextOffset`). An entry that cannot be read " +
        "carries `error`: a symbolic link whose target cannot be read is `type: link` (listed " +
        "whatever `type` asks for), a file whose size cannot be read has no `size`. " +
        "`path` alone lists a folder of " +
        "this computer. Listing gives no handles: get_file_handles makes them for the files " +
        "you pick, and that is how files are given to a block.",
      input: z.object({
        storage: z
          .string()
          .optional()
          .describe("Storage id (or name) from the storage list. Omit for this computer."),
        path: z
          .string()
          .optional()
          .describe(
            "Folder to list. Local: absolute, or relative to the storage's root; omitted, the " +
              "storage's initial folder. Remote: the folder's path in the storage, '' for its top.",
          ),
        pattern: z
          .string()
          .optional()
          .describe(
            "JavaScript regular expression the entry name must match (tested anywhere in the " +
              "name: anchor it with ^…$ for the whole name), e.g. `^S\\d+_R[12]\\.fastq\\.gz$`. " +
              `Matching one folder may take at most ${PATTERN_TIME_BUDGET_MS} ms.`,
          ),
        type: z.enum(["file", "dir"]).optional().describe("Only files, or only folders."),
        ...pagingArgs("entries", LIST_PAGE),
      }),
      handler: async (input) => listFilesResult(drivers().ls, input),
    }),
    defineTool({
      name: "get_file_handles",
      title: "Get File Handles",
      hints: hints.read,
      description:
        "Make import handles for files: this is how files are given to a block. Put a handle " +
        "where the block takes a file: into its params with set_block_params when its kind " +
        "takes the file there, otherwise into its data with set_block_data. When the block " +
        "uses the file (its pre-run, which follows every change of the data, or its run), a " +
        "file of this computer is uploaded to the server, a file of a data library is used " +
        "where it is. get_block_state shows the progress under `imports`; await_block_done " +
        "with waitForImports waits for it.\n\n" +
        "`paths`: absolute paths of files of this computer, or with `storage`, paths in that " +
        "storage (as list_files gives them). Result: `{ handles: [{ path, handle, size? }], " +
        `errors?: [{ path, error }] }\`, in the order asked. At most ${MAX_HANDLES} files per ` +
        "call. Copy handles as they are; a local file's handle stops working when the file " +
        "changes.",
      input: z.object({
        paths: z.array(z.string()).describe("File paths."),
        storage: z
          .string()
          .optional()
          .describe("Storage id (or name) the paths are in. Omit for this computer."),
      }),
      handler: async (input) => fileHandlesResult(drivers().ls, input),
    }),
    defineTool({
      name: "read_file",
      title: "Read File",
      hints: hints.read,
      description:
        "Read a part of a file: a local file (`path`), an upload:// import handle, or a blob " +
        "handle from a block's outputs (blob+local://, blob+remote://). Reads " +
        `\`length\` bytes from \`offset\` (default ${READ_DEFAULT_BYTES}, at most ` +
        `${READ_MAX_BYTES}); a range past the end is cut to it. Result: \`{ size, offset, ` +
        "bytesRead, eof, nextOffset?, encoding: utf-8|binary, text? , base64? }`: text when the " +
        "bytes are UTF-8, otherwise only their count (base64 with `base64: true`). Text keeps " +
        "whole characters: a range that starts inside one starts after it (`offset` says where) " +
        "and one that ends inside one stops before it (`nextOffset`). With `base64: true` the " +
        "range is returned as it is. With " +
        "`transform` the server reads up to 4 MiB and returns only the expression's value. " +
        "index:// handles (files of a data library) cannot be read here: read the block's " +
        "output blob instead.",
      input: z.object({
        path: z.string().optional().describe("Absolute path of a local file."),
        handle: z
          .string()
          .optional()
          .describe("An upload:// import handle, or a blob handle from a block's outputs."),
        projectId: projectIdInput
          .optional()
          .describe("With a blob handle (required): the project whose block outputs gave it."),
        offset: z.number().optional().describe("Byte to start at (default 0)."),
        length: z
          .number()
          .optional()
          .describe(
            `Bytes to read (default ${READ_DEFAULT_BYTES}; at most ${READ_MAX_BYTES}, or ` +
              `${READ_MAX_TRANSFORM_BYTES} with \`transform\`).`,
          ),
        base64: z
          .boolean()
          .optional()
          .describe("Return binary content as base64 (default false: its byte count only)."),
        ...transformArgs(
          "JS expression evaluated in the server against the content: `text` (UTF-8 content, " +
            "or undefined), `base64` (binary content, or undefined), `size`, `offset`, " +
            "`bytesRead`, `eof`. Example: `text.split('\\n').slice(0, 3)` for the first lines.",
        ),
      }),
      handler: async (input, call) =>
        readFileResult(
          drivers,
          input,
          readSignal(call?.mcpReq.signal),
          // A blob is read with the drivers of the middle layer its project is of.
          (projectId, read) => ctx.withProject(projectId, (_project, ml) => read(driversOf(ml))),
        ),
    }),
  ];
}
