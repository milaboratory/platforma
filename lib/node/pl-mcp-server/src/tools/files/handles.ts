import type {
  ImportFileHandle,
  LocalImportFileHandle,
  StorageEntry,
} from "@milaboratories/pl-model-common";
import { getFilePathFromHandle, isImportFileHandleUpload } from "@milaboratories/pl-model-common";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { isPlainObject, trimChars } from "@milaboratories/helpers";
import { childPath, elementPath, namedPath } from "@milaboratories/pl-middle-layer";
import { errorMessage, refusal, type Refusal } from "../errors";
import { isImportHandle } from "../imports";
import { refusalResult, textResult } from "../results";
import { type FileLsDriver, findStorage, localPath, storageKind, unknownStorage } from "./storages";

/** The most files one `get_file_handles` call makes handles for. */
export const MAX_HANDLES = 200;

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
