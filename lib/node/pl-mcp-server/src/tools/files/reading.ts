import type {
  LocalBlobHandle,
  LocalImportFileHandle,
  ProjectId,
  RemoteBlobHandle,
} from "@milaboratories/pl-model-common";
import { isImportFileHandleIndex } from "@milaboratories/pl-model-common";
import {
  isLocalBlobHandle,
  isRemoteBlobHandle,
  remoteBlobHandleSize,
} from "@milaboratories/pl-middle-layer";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { clamp } from "@milaboratories/helpers";
import { errorMessage } from "../errors";
import { isImportHandle } from "../imports";
import { safeEval } from "../sandbox";
import { type ErrorResult, refusalResult, textResult, transformFailedResult } from "../results";
import { decodeContent, fitToResult, UTF8_MAX_BYTES } from "./decoding";
import type { FileBlobDriver, FileDrivers, FileLsDriver } from "./storages";

/** Bytes `read_file` reads by default. */
export const READ_DEFAULT_BYTES = 16_384;
/** The most bytes `read_file` returns. */
export const READ_MAX_BYTES = 65_536;
/** The most bytes `read_file` reads for a `transform`. */
export const READ_MAX_TRANSFORM_BYTES = 4 * 1024 * 1024;

/** A blob handle of a block output, with the size a remote one carries. */
export type ParsedBlobHandle =
  | { kind: "local"; handle: LocalBlobHandle }
  | { kind: "remote"; handle: RemoteBlobHandle; size: number };

/** Parses a block-output blob handle (`blob+local://` or `blob+remote://`); else `undefined`. */
export function parseBlobHandle(s: string): ParsedBlobHandle | undefined {
  if (isLocalBlobHandle(s)) return { kind: "local", handle: s };
  if (isRemoteBlobHandle(s)) return { kind: "remote", handle: s, size: remoteBlobHandleSize(s) };
  return undefined;
}

/** A range clamped to a size: `[from, to)`, empty at or past the end. */
export function clampRange(
  offset: number,
  length: number,
  size: number,
): { from: number; to: number } {
  const from = clamp(offset, 0, size);
  return { from, to: clamp(from + length, from, size) };
}

/** What a source of `read_file` reads: its size, and a range of its bytes. */
type ReadSource = {
  kind: "local" | "upload" | "blob";
  size: number;
  read(range: { from: number; to: number }): Promise<Uint8Array>;
};

/**
 * Reads ranges of a local file through the ls driver, by its import handle. The driver takes no
 * signal, so the wait for a read ends when `signal` aborts; the read itself goes on and closes its
 * file.
 */
function localSource(
  ls: FileLsDriver,
  kind: "local" | "upload",
  handle: LocalImportFileHandle,
  size: number,
  signal: AbortSignal,
): ReadSource {
  return {
    kind,
    size,
    read: (range) =>
      raceAbort(
        () => ls.getLocalFileContent(handle, { offset: range.from, length: range.to - range.from }),
        signal,
      ),
  };
}

/**
 * The result of `start()`, or a rejection with the reason of `signal` when it aborts first. An
 * aborted signal does not start the work; a work that fails after the abort fails unobserved.
 */
function raceAbort<T>(start: () => Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  const work = start();
  work.catch(() => {});
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

/** The error a `read_file` of an `index://` handle gets. */
export const INDEX_HANDLE_ERROR =
  "An index:// handle names a file in a remote data library; MCP cannot read it from here.";
export const INDEX_HANDLE_HINT =
  "Give the handle to the block (set_block_params when its kind takes the file in its params, " +
  "set_block_data otherwise) and read what the block makes of it: blocks that read such a file " +
  "in their pre-run give its content, or a part of it, as an output blob " +
  "(a blob+remote:// or blob+local:// handle in get_block_state outputs); read_file reads that " +
  "handle.";

/** Resolves what `read_file` was given to a source; an error result when it cannot be read. */
async function resolveSource(
  ls: FileLsDriver,
  blob: FileBlobDriver,
  input: { path?: string; handle?: string },
  signal: AbortSignal,
): Promise<ReadSource | ErrorResult> {
  if (input.path !== undefined) {
    const p = input.path;
    if (!path.isAbsolute(p)) return refusalResult("invalid-path", `Not an absolute path: ${p}`);
    const st = await fsp.stat(p);
    if (!st.isFile()) return refusalResult("invalid-path", `Not a file: ${p}`);
    return localSource(ls, "local", await ls.getLocalFileHandle(p), st.size, signal);
  }
  const handle = input.handle ?? "";
  if (isImportHandle(handle)) {
    if (isImportFileHandleIndex(handle))
      return refusalResult("invalid-handle", INDEX_HANDLE_ERROR, INDEX_HANDLE_HINT);
    const upload = handle as LocalImportFileHandle;
    return localSource(ls, "upload", upload, await ls.getLocalFileSize(upload), signal);
  }
  const parsed = parseBlobHandle(handle);
  if (parsed !== undefined) {
    const size =
      parsed.kind === "remote"
        ? parsed.size
        : (await fsp.stat(blob.getLocalPath(parsed.handle))).size;
    return {
      kind: "blob",
      size,
      read: (range) => blob.getContent(parsed.handle, { range, signal }),
    };
  }
  return refusalResult(
    "invalid-handle",
    "Not a handle read_file reads.",
    "Give `path` (an absolute local path), an upload:// import handle (get_file_handles), or a " +
      "blob+local:// / blob+remote:// handle from a block's outputs.",
  );
}

/** Input of `read_file`. */
export type ReadFileInput = {
  path?: string;
  handle?: string;
  /** The project whose block outputs gave a blob `handle`. */
  projectId?: ProjectId;
  offset?: number;
  length?: number;
  base64?: boolean;
  transform?: string;
  transformTimeout?: number;
};

/**
 * Runs `read` holding the project `projectId` (the server's `withProject`), with the drivers of
 * the middle layer the project is of: the ones that downloaded the project's blobs.
 */
export type ProjectHold = <T>(
  projectId: ProjectId,
  read: (drivers: FileDrivers) => Promise<T>,
) => Promise<T>;

/**
 * A bounded read of a file (`read_file`). A blob handle is read inside `holdProject` on the
 * project that gave it: while that project is held, it is not unloaded, so the block's downloaded
 * file keeps its owner and is not deleted from the cache between two pages of a read, and with
 * the drivers the hold gives; any other read takes `drivers()`.
 */
export async function readFileResult(
  drivers: () => FileDrivers,
  input: ReadFileInput,
  signal: AbortSignal,
  holdProject?: ProjectHold,
): Promise<ReturnType<typeof textResult> | ErrorResult> {
  if ((input.path === undefined) === (input.handle === undefined))
    return refusalResult("invalid-arguments", "Give either `path` or `handle`.");
  const isBlob = input.handle !== undefined && parseBlobHandle(input.handle) !== undefined;
  if (isBlob && holdProject !== undefined) {
    if (input.projectId === undefined)
      return refusalResult(
        "invalid-arguments",
        "A blob handle is read with `projectId`: the project whose block outputs gave it.",
      );
    return await holdProject(input.projectId, (held) => readFileResult(() => held, input, signal));
  }

  const { ls, blob } = drivers();
  let source: ReadSource | ErrorResult;
  try {
    source = await resolveSource(ls, blob, input, signal);
  } catch (e: unknown) {
    return refusalResult(
      "read-failed",
      `Cannot read ${input.path ?? "the handle"}: ${errorMessage(e)}`,
      input.path === undefined
        ? "A handle of a local file stops working when the file changes; make a new one " +
            "with get_file_handles. A blob handle comes from get_block_state outputs."
        : undefined,
    );
  }
  if ("isError" in source) return source;

  const max = input.transform !== undefined ? READ_MAX_TRANSFORM_BYTES : READ_MAX_BYTES;
  // A text read takes at least one whole character; a base64 read returns bytes as they are.
  const min = input.base64 === true ? 1 : UTF8_MAX_BYTES;
  const length = clamp(Math.floor(input.length ?? READ_DEFAULT_BYTES), min, max);
  const range = clampRange(Math.floor(input.offset ?? 0), length, source.size);
  let bytes: Uint8Array;
  try {
    bytes = range.to > range.from ? await source.read(range) : new Uint8Array(0);
  } catch (e: unknown) {
    return refusalResult(
      signal.aborted ? "read-stopped" : "read-failed",
      `Read failed: ${errorMessage(e)}`,
      signal.aborted
        ? "The read took too long or was cancelled: try again, or read a smaller range."
        : undefined,
    );
  }
  // A base64 read returns the bytes of the range as they are: text only when they are whole
  // characters.
  let decoded =
    input.base64 === true
      ? decodeContent(bytes, { atEnd: true })
      : decodeContent(bytes, { skipLead: range.from > 0, atEnd: range.to >= source.size });
  if (input.transform === undefined) decoded = fitToResult(decoded, input.base64 === true);
  const skipped = decoded.encoding === "utf-8" ? decoded.skippedBytes : 0;
  const used = decoded.usedBytes;
  bytes = bytes.subarray(skipped, skipped + used);
  const start = range.from + skipped;
  const end = start + used;
  const meta = {
    source: source.kind,
    size: source.size,
    offset: start,
    bytesRead: used,
    eof: end >= source.size,
    ...(end < source.size ? { nextOffset: end } : {}),
    encoding: decoded.encoding,
  };
  const base64 = decoded.encoding === "binary" ? Buffer.from(bytes).toString("base64") : undefined;

  if (input.transform !== undefined) {
    try {
      const result = await safeEval(
        input.transform,
        {
          text: decoded.encoding === "utf-8" ? decoded.text : undefined,
          base64,
          size: meta.size,
          offset: meta.offset,
          bytesRead: meta.bytesRead,
          eof: meta.eof,
        },
        input.transformTimeout,
      );
      return textResult({ ...meta, result });
    } catch (e: unknown) {
      return transformFailedResult(
        e,
        "Check the expression. Available variables: text, base64, size, offset, bytesRead, eof.",
      );
    }
  }
  if (decoded.encoding === "utf-8") return textResult({ ...meta, text: decoded.text });
  return textResult(input.base64 === true ? { ...meta, base64 } : meta);
}
