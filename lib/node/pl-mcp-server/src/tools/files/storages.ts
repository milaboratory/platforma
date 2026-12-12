import type {
  ImportFileHandle,
  LocalBlobHandle,
  LocalImportFileHandle,
  RemoteBlobHandle,
  StorageEntry,
  StorageHandle,
  TableRange,
} from "@milaboratories/pl-model-common";
import * as path from "node:path";
import { refusalResult } from "../results";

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

/** The drivers the file tools use, of one middle layer. */
export type FileDrivers = { ls: FileLsDriver; blob: FileBlobDriver };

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

/** The refusal of a call naming a storage there is not. */
export function unknownStorage(ref: string, storages: StorageEntry[]) {
  return refusalResult(
    "storage-not-found",
    `No storage "${ref}".`,
    `Storages: ${storages.map((s) => s.id).join(", ") || "none"}. list_files with no arguments lists them.`,
  );
}

/** A path of a local storage made absolute: a relative one is under the storage's root. */
export function localPath(entry: StorageEntry | undefined, p: string): string {
  if (path.isAbsolute(p)) return p;
  return path.join(entry === undefined ? "/" : localStorageRoot(entry), p);
}
