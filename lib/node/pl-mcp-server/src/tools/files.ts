import type {
  ImportFileHandle,
  LocalBlobHandle,
  LocalImportFileHandle,
  ProjectId,
  RemoteBlobHandle,
  StorageEntry,
  StorageHandle,
  TableRange,
} from "@milaboratories/pl-model-common";
import {
  getFilePathFromHandle,
  isImportFileHandleIndex,
  isImportFileHandleUpload,
} from "@milaboratories/pl-model-common";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { z } from "zod";
import { clamp, isPlainObject, trimChars } from "@milaboratories/helpers";
import { childPath, elementPath, namedPath } from "@milaboratories/pl-middle-layer";
import type { Tool } from "./define";
import { defineTool } from "./define";
import { errorMessage, isFsError, refusal, type Refusal } from "./errors";
import { projectIdInput } from "./ids";
import { isImportHandle } from "./imports";
import { LIST_PAGE, pageWindow, pagingArgs } from "./paging";
import { safeEval, SandboxError, TIMEOUT, transformArgs } from "./sandbox";
import type { ToolContext } from "./types";
import {
  type ErrorResult,
  hints,
  readSignal,
  refusalResult,
  RESULT_CHAR_LIMIT,
  textResult,
  transformFailedResult,
} from "./types";

/** The most files one `get_file_handles` call makes handles for. */
export const MAX_HANDLES = 200;
/** Bytes `read_file` reads by default. */
export const READ_DEFAULT_BYTES = 16_384;
/** The most bytes `read_file` returns. */
export const READ_MAX_BYTES = 65_536;
/** The most bytes `read_file` reads for a `transform`. */
export const READ_MAX_TRANSFORM_BYTES = 4 * 1024 * 1024;
/** How long matching `pattern` against the names of one folder may take, in milliseconds. */
export const PATTERN_TIME_BUDGET_MS = 500;

/** What the file tools use of the middle layer's ls driver (`InternalLsDriver`). */
export type FileLsDriver = {
  getStorageList(): Promise<StorageEntry[]>;
  getLocalFileHandle(localPath: string): Promise<LocalImportFileHandle>;
  getLocalFileSize(file: LocalImportFileHandle): Promise<number>;
  getLocalFileContent(file: LocalImportFileHandle, range?: TableRange): Promise<Uint8Array>;
  listRemoteFilesWithFileStats(
    storage: StorageHandle,
    fullPath: string,
  ): Promise<{
    entries: (
      | { type: "dir"; name: string; fullPath: string; size: number }
      | { type: "file"; name: string; fullPath: string; handle: ImportFileHandle; size: number }
    )[];
  }>;
};

/** What `read_file` uses of the middle layer's blob driver (`DownloadDriver`). */
export type FileBlobDriver = {
  getLocalPath(handle: LocalBlobHandle): string;
  getContent(
    handle: LocalBlobHandle | RemoteBlobHandle,
    options: { range?: { from: number; to: number }; signal?: AbortSignal },
  ): Promise<Uint8Array>;
};

// ---------------------------------------------------------------------------------------------
// Handles parsed from strings: the only place their brands are put on.
// ---------------------------------------------------------------------------------------------

const LOCAL_BLOB_RE = /^blob\+local:\/\/download\/.*#.*$/;
const REMOTE_BLOB_RE = /^blob\+remote:\/\/download\/.+\/(\d+)#.*$/;

/** A blob handle of a block output, with the size a remote one carries. */
export type ParsedBlobHandle =
  | { kind: "local"; handle: LocalBlobHandle }
  | { kind: "remote"; handle: RemoteBlobHandle; size: number };

/** Parses a block-output blob handle (`blob+local://` or `blob+remote://`); else `undefined`. */
export function parseBlobHandle(s: string): ParsedBlobHandle | undefined {
  if (LOCAL_BLOB_RE.test(s)) return { kind: "local", handle: s as LocalBlobHandle };
  const remote = REMOTE_BLOB_RE.exec(s);
  if (remote !== null)
    return { kind: "remote", handle: s as RemoteBlobHandle, size: Number(remote[1]) };
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// Storages
// ---------------------------------------------------------------------------------------------

/** Whether a storage is on this computer (`local://` handle) or a remote data library. */
export function storageKind(entry: StorageEntry): "local" | "remote" {
  return entry.handle.startsWith("local://") ? "local" : "remote";
}

/** The root folder of a local storage, from its handle (`local://<id>/<encoded root>`). */
export function localStorageRoot(entry: StorageEntry): string {
  return decodeURIComponent(entry.handle.slice(entry.handle.lastIndexOf("/") + 1));
}

/** Finds a storage by its id, then by its name. */
export function findStorage(storages: StorageEntry[], ref: string): StorageEntry | undefined {
  return storages.find((s) => s.id === ref) ?? storages.find((s) => s.name === ref);
}

function unknownStorage(ref: string, storages: StorageEntry[]) {
  return refusalResult(
    "storage-not-found",
    `No storage "${ref}".`,
    `Storages: ${storages.map((s) => s.id).join(", ") || "none"}. list_files with no arguments lists them.`,
  );
}

/** A path of a local storage made absolute: a relative one is under the storage's root. */
function localPath(entry: StorageEntry | undefined, p: string): string {
  if (path.isAbsolute(p)) return p;
  return path.join(entry === undefined ? "/" : localStorageRoot(entry), p);
}

// ---------------------------------------------------------------------------------------------
// list_files
// ---------------------------------------------------------------------------------------------

/**
 * One entry of a folder. A symbolic link whose target cannot be read (no permission, an I/O error)
 * is a `link` with the `error`; a file whose size cannot be read has the `error` and no size.
 */
export type ListedEntry = {
  name: string;
  type: "file" | "dir" | "link";
  path: string;
  size?: number;
  error?: string;
};

/** A page of a folder's entries. */
export type ListPage = {
  total: number;
  offset: number;
  entries: ListedEntry[];
  hasMore: boolean;
  nextOffset?: number;
};

/** Options of {@link pageEntries}. */
export type PageOptions = {
  /** A regular expression the name must match, tested in the sandbox ({@link matchNames}). */
  pattern?: string;
  type?: "file" | "dir";
  offset: number;
  limit: number;
};

/** A `pattern` of `list_files` that does not parse, or takes too long to match. */
export class PatternError extends Error {
  constructor(
    message: string,
    readonly hint: string,
  ) {
    super(message);
    this.name = "PatternError";
  }
}

/**
 * The indices of the names `pattern` matches. The caller's regular expression runs in the
 * sandbox, all names in one evaluation under `budgetMs`: a pattern that backtracks
 * catastrophically is stopped there instead of blocking the server. Throws a
 * {@link PatternError} when the pattern does not parse or runs out of time.
 */
export async function matchNames(
  pattern: string,
  names: string[],
  budgetMs: number = PATTERN_TIME_BUDGET_MS,
): Promise<number[]> {
  try {
    const hits = await safeEval(
      "(() => { const re = new RegExp(pattern); const hits = []; " +
        "for (let i = 0; i < names.length; i++) if (re.test(names[i])) hits.push(i); " +
        "return hits; })()",
      { pattern, names },
      budgetMs,
    );
    return hits as number[];
  } catch (e: unknown) {
    if (e instanceof SandboxError && e.errorClass === TIMEOUT)
      throw new PatternError(
        `\`pattern\` took longer than ${budgetMs} ms to match ${names.length} ` +
          `${names.length === 1 ? "name" : "names"}.`,
        "Simplify it: avoid nested repetition such as `(a+)+`, or anchor it with ^…$.",
      );
    if (e instanceof SandboxError && e.errorClass === "SyntaxError")
      throw new PatternError(
        `\`pattern\` is not a valid regular expression: ${e.message}`,
        "Give a JavaScript regular expression, e.g. `^S\\d+_R[12]\\.fastq\\.gz$`.",
      );
    throw e;
  }
}

/**
 * Filters entries by `type` and `pattern` (tested against the name), sorts them by name and
 * returns the page `[offset, offset + limit)`. A `link` (a link whose target could not be read,
 * so whose type is not known) passes any `type`.
 */
export async function pageEntries<E extends { name: string; type: "file" | "dir" | "link" }>(
  entries: E[],
  options: PageOptions,
): Promise<{ total: number; page: E[]; hasMore: boolean; nextOffset?: number }> {
  let matching = entries.filter(
    (e) => options.type === undefined || e.type === options.type || e.type === "link",
  );
  if (options.pattern !== undefined) {
    const candidates = matching;
    const hits = await matchNames(
      options.pattern,
      candidates.map((e) => e.name),
    );
    matching = hits.map((i) => candidates[i]);
  }
  matching.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const page = matching.slice(options.offset, options.offset + options.limit);
  const end = options.offset + page.length;
  const hasMore = end < matching.length;
  return { total: matching.length, page, hasMore, ...(hasMore ? { nextOffset: end } : {}) };
}

/**
 * Lists a local folder. Every entry's type comes from the folder listing (a symbolic link from a
 * `stat` of its target); sizes are read with one `stat` per file of the returned page only, so a
 * large folder costs one listing, not one `stat` per entry.
 */
export async function listLocalFolder(dir: string, options: PageOptions): Promise<ListPage> {
  const dirents = await fsp.readdir(dir, { withFileTypes: true });
  const entries: ListedEntry[] = [];
  for (const d of dirents) {
    const full = path.join(dir, d.name);
    let type: "file" | "dir" | undefined;
    if (d.isFile()) type = "file";
    else if (d.isDirectory()) type = "dir";
    else if (d.isSymbolicLink()) {
      try {
        const st = await fsp.stat(full);
        type = st.isFile() ? "file" : st.isDirectory() ? "dir" : undefined;
      } catch (e: unknown) {
        // A dangling link (its target, or a folder on the way to it, is missing or is no
        // folder, or its path is too long), or one that loops, lists as nothing; a target that
        // cannot be read lists as a link with the error. An error of no file system is the
        // listing's.
        if (!isFsError(e)) throw e;
        if (!isFsError(e, "ENOENT", "ENOTDIR", "ENAMETOOLONG", "ELOOP"))
          entries.push({ name: d.name, type: "link", path: full, error: errorMessage(e) });
        type = undefined;
      }
    }
    if (type !== undefined) entries.push({ name: d.name, type, path: full });
  }
  const { total, page, hasMore, nextOffset } = await pageEntries(entries, options);
  const withSizes = await Promise.all(
    page.map(async (e): Promise<ListedEntry> => {
      if (e.type !== "file") return e;
      try {
        return { ...e, size: (await fsp.stat(e.path)).size };
      } catch (error: unknown) {
        // A file removed since the folder was read lists without its size; one whose size cannot
        // be read, with the error.
        if (!isFsError(error)) throw error;
        return isFsError(error, "ENOENT") ? e : { ...e, error: errorMessage(error) };
      }
    }),
  );
  return {
    total,
    offset: options.offset,
    entries: withSizes,
    hasMore,
    ...(nextOffset !== undefined ? { nextOffset } : {}),
  };
}

/** Lists a folder of a remote storage; the listing gives sizes. */
export async function listRemoteFolder(
  ls: FileLsDriver,
  storage: StorageEntry,
  dir: string,
  options: PageOptions,
): Promise<ListPage> {
  const listing = await ls.listRemoteFilesWithFileStats(storage.handle, dir);
  const entries = listing.entries.map((e): ListedEntry => ({
    name: e.name,
    type: e.type,
    path: e.fullPath,
    ...(e.type === "file" ? { size: e.size } : {}),
  }));
  const { total, page, hasMore, nextOffset } = await pageEntries(entries, options);
  return {
    total,
    offset: options.offset,
    entries: page,
    hasMore,
    ...(nextOffset !== undefined ? { nextOffset } : {}),
  };
}

// ---------------------------------------------------------------------------------------------
// get_file_handles
// ---------------------------------------------------------------------------------------------

/** The handle of one file, or why there is none. */
export type HandleResult =
  | { path: string; handle: ImportFileHandle; size?: number }
  | { path: string; error: string };

/** Makes the import handle of a local file; a folder or a relative path gets an error. */
export async function localFileHandle(ls: FileLsDriver, p: string): Promise<HandleResult> {
  if (!path.isAbsolute(p)) return { path: p, error: "Not an absolute path." };
  try {
    const st = await fsp.stat(p);
    if (!st.isFile()) return { path: p, error: "Not a file." };
    return { path: p, handle: await ls.getLocalFileHandle(p), size: st.size };
  } catch (e: unknown) {
    return { path: p, error: errorMessage(e) };
  }
}

/**
 * The `index://` handles of files of a remote storage. A handle carries what the storage's
 * listing gives, so the folder of each file is listed (once per folder) and the file looked up in
 * it by its full path.
 */
export async function remoteFileHandles(
  ls: FileLsDriver,
  storage: StorageEntry,
  paths: string[],
): Promise<HandleResult[]> {
  const folderOf = (p: string) => {
    const trimmed = trimChars(p, ["/"]);
    const slash = trimmed.lastIndexOf("/");
    return slash < 0 ? "" : trimmed.slice(0, slash);
  };
  const listings = new Map<
    string,
    Promise<Awaited<ReturnType<FileLsDriver["listRemoteFilesWithFileStats"]>>>
  >();
  return await Promise.all(
    paths.map(async (p): Promise<HandleResult> => {
      const folder = folderOf(p);
      let listing = listings.get(folder);
      if (listing === undefined) {
        listing = ls.listRemoteFilesWithFileStats(storage.handle, folder);
        listings.set(folder, listing);
      }
      try {
        const { entries } = await listing;
        const entry = entries.find(
          (e) => e.fullPath === p || trimChars(e.fullPath, ["/"]) === trimChars(p, ["/"]),
        );
        if (entry === undefined) return { path: p, error: "No such file in the storage." };
        if (entry.type !== "file") return { path: p, error: "Not a file." };
        return { path: p, handle: entry.handle, size: entry.size };
      } catch (e: unknown) {
        return { path: p, error: errorMessage(e) };
      }
    }),
  );
}

// ---------------------------------------------------------------------------------------------
// read_file
// ---------------------------------------------------------------------------------------------

/** A range clamped to a size: `[from, to)`, empty at or past the end. */
export function clampRange(
  offset: number,
  length: number,
  size: number,
): { from: number; to: number } {
  const from = clamp(offset, 0, size);
  return { from, to: clamp(from + length, from, size) };
}

/** The most bytes of one UTF-8 character: the shortest read, so that text always advances. */
export const UTF8_MAX_BYTES = 4;

function isUtf8Continuation(b: number): boolean {
  return (b & 0xc0) === 0x80;
}

/** Decoded content: text when it is UTF-8 without NUL bytes, otherwise binary. */
export type Decoded =
  | { encoding: "utf-8"; text: string; skippedBytes: number; usedBytes: number }
  | { encoding: "binary"; usedBytes: number };

/**
 * Decodes `bytes`, a range of a file, as text of whole characters:
 * - `skipLead` (the range does not start the file): up to 3 leading continuation bytes, the tail
 *   of a character begun before the range, are skipped (`skippedBytes`);
 * - unless `atEnd` (the range ends the file), an incomplete character at the end is left for the
 *   next read: `usedBytes` stops before it.
 *
 * Content that is not UTF-8, or holds NUL bytes, is binary: all the bytes, none skipped.
 */
export function decodeContent(
  bytes: Uint8Array,
  options: { skipLead?: boolean; atEnd?: boolean } = {},
): Decoded {
  let start = 0;
  if (options.skipLead === true)
    while (start < UTF8_MAX_BYTES - 1 && start < bytes.length && isUtf8Continuation(bytes[start]))
      start++;
  const part = bytes.subarray(start);
  if (part.includes(0)) return { encoding: "binary", usedBytes: bytes.length };
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(part, {
      stream: options.atEnd !== true,
    });
    return {
      encoding: "utf-8",
      text,
      skippedBytes: start,
      usedBytes: Buffer.byteLength(text, "utf8"),
    };
  } catch {
    return { encoding: "binary", usedBytes: bytes.length };
  }
}

/** Characters of a `read_file` result the content may take; the rest is for the other fields. */
export const READ_CONTENT_CHARS = RESULT_CHAR_LIMIT - 1000;

/**
 * Cuts decoded content so that the result stays under the result size limit: text to the
 * characters whose JSON fits in {@link READ_CONTENT_CHARS}, base64 to the bytes whose encoding
 * fits. `usedBytes` then counts the bytes kept, so `nextOffset` continues after them.
 */
export function fitToResult(decoded: Decoded, base64: boolean): Decoded {
  if (decoded.encoding === "binary") {
    if (!base64) return decoded;
    const maxBytes = Math.floor(READ_CONTENT_CHARS / 4) * 3;
    return decoded.usedBytes <= maxBytes ? decoded : { encoding: "binary", usedBytes: maxBytes };
  }
  if (JSON.stringify(decoded.text).length <= READ_CONTENT_CHARS) return decoded;
  // The longest prefix whose JSON fits; a cut never splits a surrogate pair.
  let lo = 0;
  let hi = decoded.text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (JSON.stringify(decoded.text.slice(0, mid)).length <= READ_CONTENT_CHARS) lo = mid;
    else hi = mid - 1;
  }
  let cut = lo;
  const code = decoded.text.charCodeAt(cut - 1);
  if (cut > 0 && code >= 0xd800 && code <= 0xdbff) cut--;
  const text = decoded.text.slice(0, cut);
  return { ...decoded, text, usedBytes: Buffer.byteLength(text, "utf8") };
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

// ---------------------------------------------------------------------------------------------
// Import handles written into block data
// ---------------------------------------------------------------------------------------------

/** One import handle in a value, with its JSON path. */
export type FoundHandle = { path: string; handle: ImportFileHandle };

/** Every import handle in `value`, with its path (`a.b[2]`, `(root)` for the value itself). */
export function importHandlesIn(value: unknown): FoundHandle[] {
  const found: FoundHandle[] = [];
  const walk = (v: unknown, p: string) => {
    if (isImportHandle(v)) found.push({ path: namedPath(p), handle: v });
    else if (Array.isArray(v)) v.forEach((item, i) => walk(item, elementPath(p, i)));
    else if (isPlainObject(v))
      for (const [k, item] of Object.entries(v)) walk(item, childPath(p, k));
  };
  walk(value, "");
  return found;
}

/** A handle a write would store that does not check out. */
export type InvalidHandle = { path: string; error: string };

/**
 * Checks the import handles `next` carries that `current` does not: an `upload://` handle must be
 * signed by this computer and name a file that exists unchanged since the handle was made; an
 * `index://` handle must parse. Handles already stored are not checked: their file may have
 * changed since, and that must not keep the rest of the data from being written.
 */
export async function invalidNewImportHandles(
  ls: Pick<FileLsDriver, "getLocalFileSize">,
  current: unknown,
  next: unknown,
): Promise<InvalidHandle[]> {
  const stored = new Set(importHandlesIn(current).map((h) => h.handle));
  const fresh = importHandlesIn(next).filter((h) => !stored.has(h.handle));
  const unique = [...new Set(fresh.map((h) => h.handle))];
  const problems = new Map(
    await Promise.all(unique.map(async (h) => [h, await handleProblem(ls, h)] as const)),
  );
  return fresh.flatMap(({ path: p, handle }) => {
    const error = problems.get(handle);
    return error === undefined ? [] : [{ path: p, error }];
  });
}

/**
 * What is wrong with an import handle a write would store; `undefined` when it checks out (see
 * {@link invalidNewImportHandles}).
 */
export async function handleProblem(
  ls: Pick<FileLsDriver, "getLocalFileSize">,
  handle: ImportFileHandle,
): Promise<string | undefined> {
  if (isImportFileHandleUpload(handle)) {
    try {
      await ls.getLocalFileSize(handle as LocalImportFileHandle);
      return undefined;
    } catch (e: unknown) {
      return errorMessage(e);
    }
  }
  try {
    getFilePathFromHandle(handle);
    return undefined;
  } catch {
    return "The index:// handle does not parse.";
  }
}

/** The most invalid handles a refusal names. */
const MAX_INVALID_NAMED = 10;

/** The refusal of a write that carries invalid new import handles. */
export function invalidHandles(invalid: InvalidHandle[]): Refusal {
  const named = invalid
    .slice(0, MAX_INVALID_NAMED)
    .map((h) => `${h.path}: ${h.error}`)
    .join("; ");
  const more =
    invalid.length > MAX_INVALID_NAMED ? ` (and ${invalid.length - MAX_INVALID_NAMED} more)` : "";
  return refusal(
    "invalid-import-handles",
    `The new data has ${invalid.length} import handle(s) that do not check out: ${named}${more}. ` +
      "Nothing was changed.",
    "Make the handles with get_file_handles and copy them as they are. A handle of a local file " +
      "stops checking out when the file is changed, moved or deleted: make a new one.",
  );
}

// ---------------------------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------------------------

/** Input of `list_files`. */
export type ListFilesInput = {
  storage?: string;
  path?: string;
  pattern?: string;
  type?: "file" | "dir";
  offset?: number;
  limit?: number;
};

/** The storages, or a page of a folder's entries (`list_files`). */
export async function listFilesResult(ls: FileLsDriver, input: ListFilesInput) {
  const { storage, path: dir, pattern, type } = input;
  const storages = await ls.getStorageList();
  if (storage === undefined && dir === undefined)
    return textResult({
      storages: storages.map((s) => ({
        id: s.id,
        name: s.name,
        kind: storageKind(s),
        initialPath: s.initialFullPath,
      })),
    });

  const options: PageOptions = {
    pattern: pattern === undefined || pattern === "" ? undefined : pattern,
    type,
    ...pageWindow(input, LIST_PAGE),
  };

  const entry = storage === undefined ? undefined : findStorage(storages, storage);
  if (storage !== undefined && entry === undefined) return unknownStorage(storage, storages);
  try {
    if (entry !== undefined && storageKind(entry) === "remote") {
      const folder = dir ?? "";
      return textResult({
        storage: entry.id,
        path: folder,
        ...(await listRemoteFolder(ls, entry, folder, options)),
      });
    }
    const folder = localPath(entry, dir ?? entry?.initialFullPath ?? "/");
    return textResult({
      ...(entry !== undefined ? { storage: entry.id } : {}),
      path: folder,
      ...(await listLocalFolder(folder, options)),
    });
  } catch (e: unknown) {
    if (e instanceof PatternError) return refusalResult("invalid-arguments", e.message, e.hint);
    return refusalResult(
      "read-failed",
      `Cannot list ${dir ?? "the folder"}: ${errorMessage(e)}`,
      "Check the path with list_files on its parent folder.",
    );
  }
}

/** Import handles for files (`get_file_handles`). */
export async function fileHandlesResult(
  ls: FileLsDriver,
  input: { paths: string[]; storage?: string },
) {
  const { paths, storage } = input;
  if (paths.length === 0) return refusalResult("invalid-arguments", "`paths` is empty.");
  if (paths.length > MAX_HANDLES)
    return refusalResult(
      "invalid-arguments",
      `${paths.length} paths; at most ${MAX_HANDLES} per call.`,
      "Split the paths over several calls.",
    );
  let results: HandleResult[];
  if (storage === undefined) {
    results = await Promise.all(paths.map((p) => localFileHandle(ls, p)));
  } else {
    const storages = await ls.getStorageList();
    const entry = findStorage(storages, storage);
    if (entry === undefined) return unknownStorage(storage, storages);
    results =
      storageKind(entry) === "remote"
        ? await remoteFileHandles(ls, entry, paths)
        : await Promise.all(paths.map((p) => localFileHandle(ls, localPath(entry, p))));
  }
  const handles = results.filter((r) => "handle" in r);
  const errors = results.filter((r) => "error" in r);
  return textResult({ handles, ...(errors.length > 0 ? { errors } : {}) });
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

/** Runs `read` holding the project `projectId` (the server's `withProject`). */
export type ProjectHold = <T>(projectId: ProjectId, read: () => Promise<T>) => Promise<T>;

/**
 * A bounded read of a file (`read_file`). A blob handle is read inside `holdProject` on the
 * project that gave it: while that project is held, it is not unloaded, so the block's downloaded
 * file keeps its owner and is not deleted from the cache between two pages of a read.
 */
export async function readFileResult(
  ls: FileLsDriver,
  blob: FileBlobDriver,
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
    return await holdProject(input.projectId, () => readFileResult(ls, blob, input, signal));
  }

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

export function fileTools(ctx: ToolContext): Tool[] {
  const drivers = () => {
    const kit = ctx.requireMl().internalDriverKit;
    const ls: FileLsDriver = kit.lsDriver;
    const blob: FileBlobDriver = kit.blobDriver;
    return { ls, blob };
  };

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
          drivers().ls,
          drivers().blob,
          input,
          readSignal(call?.mcpReq.signal),
          (projectId, read) => ctx.withProject(projectId, () => read()),
        ),
    }),
  ];
}
