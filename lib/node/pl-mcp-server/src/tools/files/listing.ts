import type { StorageEntry } from "@milaboratories/pl-model-common";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { errorMessage, isFsError } from "../errors";
import { LIST_PAGE, pageWindow } from "../paging";
import { refusalResult, textResult } from "../results";
import { safeEval, SandboxError, TIMEOUT } from "../sandbox";
import { type FileLsDriver, findStorage, localPath, storageKind, unknownStorage } from "./storages";

/** How long matching `pattern` against the names of one folder may take, in milliseconds. */
export const PATTERN_TIME_BUDGET_MS = 500;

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
