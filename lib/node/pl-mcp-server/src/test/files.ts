import type {
  ImportFileHandle,
  LocalImportFileHandle,
  StorageEntry,
  StorageHandle,
} from "@milaboratories/pl-model-common";
import { getFilePathFromHandle } from "@milaboratories/pl-model-common";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import type { FileBlobDriver, FileLsDriver } from "../tools/files/storages";

/** The JSON of a tool result, or its error text prefixed with `ERROR: `. */
export function out(result: { content: { text: string }[]; isError?: boolean }): any {
  const text = result.content[0].text;
  return result.isError ? `ERROR: ${text}` : JSON.parse(text);
}

export function uploadHandle(localPath: string): LocalImportFileHandle {
  return `upload://upload/${encodeURIComponent(JSON.stringify({ localPath }))}` as LocalImportFileHandle;
}

export function indexHandle(p: string): ImportFileHandle {
  return `index://index/${encodeURIComponent(JSON.stringify({ storageId: "lib", path: p }))}`;
}

export const LOCAL: StorageEntry = {
  id: "local",
  name: "Local",
  handle: `local://local/${encodeURIComponent("/")}`,
  initialFullPath: "/home",
};
export const REMOTE: StorageEntry = {
  id: "library",
  name: "Library",
  handle: "remote://library/x/1",
  initialFullPath: "",
};

export type RemoteEntry = Awaited<
  ReturnType<FileLsDriver["listRemoteFilesWithFileStats"]>
>["entries"][number];

/** An ls driver over real local files and a fixed remote folder tree. */
export function fakeLs(
  remote: Record<string, RemoteEntry[]> = {},
  files: Record<string, Buffer> = {},
) {
  const listed: string[] = [];
  const ls: FileLsDriver = {
    getStorageList: async () => [LOCAL, REMOTE],
    getLocalFileHandle: async (p) => uploadHandle(p),
    getLocalFileSize: async (h) => {
      const file = files[h];
      if (file === undefined) throw new Error("File has changed since the handle was created.");
      return file.length;
    },
    getLocalFileContent: async (h, range) => {
      // A handle made for a path names a file on disk.
      const file = files[h] ?? (await fs.readFile(getFilePathFromHandle(h)));
      const from = range?.offset ?? 0;
      return new Uint8Array(file.subarray(from, from + (range?.length ?? file.length)));
    },
    listRemoteFilesWithFileStats: async (_storage: StorageHandle, dir: string) => {
      listed.push(dir);
      return { entries: remote[dir] ?? [] };
    },
  };
  return { ls, listed };
}

export const noBlob: FileBlobDriver = {
  getLocalPath: () => {
    throw new Error("unused");
  },
  getContent: async () => {
    throw new Error("unused");
  },
};

/**
 * A new temporary folder with the files the file tests read: four small named files, a folder
 * `sub`, `big.txt` (100 000 characters) and `bin.dat` (binary). The caller removes it.
 */
export async function sampleFolder(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-files-"));
  for (const name of ["S1_R1.fastq.gz", "S1_R2.fastq.gz", "S2_R1.fastq.gz", "notes.txt"])
    await fs.writeFile(path.join(dir, name), name);
  await fs.mkdir(path.join(dir, "sub"));
  await fs.writeFile(path.join(dir, "big.txt"), "a".repeat(100_000));
  await fs.writeFile(path.join(dir, "bin.dat"), Buffer.from([1, 2, 0, 3]));
  return dir;
}
