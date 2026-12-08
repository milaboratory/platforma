import type {
  ImportFileHandle,
  LocalImportFileHandle,
  StorageEntry,
  StorageHandle,
} from "@milaboratories/pl-model-common";
import { asProjectId, getFilePathFromHandle } from "@milaboratories/pl-model-common";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import {
  clampRange,
  decodeContent,
  type FileBlobDriver,
  fileHandlesResult,
  type FileLsDriver,
  importHandlesIn,
  invalidNewImportHandles,
  listFilesResult,
  listLocalFolder,
  matchNames,
  pageEntries,
  PATTERN_TIME_BUDGET_MS,
  PatternError,
  parseBlobHandle,
  type ProjectHold,
  READ_CONTENT_CHARS,
  READ_MAX_BYTES,
  readFileResult,
} from "./files";
import {
  awaitImportsDone,
  collectImports,
  importsOf,
  MAX_IMPORT_ENTRIES,
  pendingUploadsOfProject,
  unfinishedImports,
} from "./imports";

/** The JSON of a tool result, or its error text prefixed with `ERROR: `. */
function out(result: { content: { text: string }[]; isError?: boolean }): any {
  const text = result.content[0].text;
  return result.isError ? `ERROR: ${text}` : JSON.parse(text);
}

function uploadHandle(localPath: string): LocalImportFileHandle {
  return `upload://upload/${encodeURIComponent(JSON.stringify({ localPath }))}` as LocalImportFileHandle;
}

function indexHandle(p: string): ImportFileHandle {
  return `index://index/${encodeURIComponent(JSON.stringify({ storageId: "lib", path: p }))}`;
}

const LOCAL: StorageEntry = {
  id: "local",
  name: "Local",
  handle: `local://local/${encodeURIComponent("/")}`,
  initialFullPath: "/home",
};
const REMOTE: StorageEntry = {
  id: "library",
  name: "Library",
  handle: "remote://library/x/1",
  initialFullPath: "",
};

type RemoteEntry = Awaited<
  ReturnType<FileLsDriver["listRemoteFilesWithFileStats"]>
>["entries"][number];

/** An ls driver over real local files and a fixed remote folder tree. */
function fakeLs(remote: Record<string, RemoteEntry[]> = {}, files: Record<string, Buffer> = {}) {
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

const noBlob: FileBlobDriver = {
  getLocalPath: () => {
    throw new Error("unused");
  },
  getContent: async () => {
    throw new Error("unused");
  },
};

const signal = new AbortController().signal;

let dir: string;
beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-files-"));
  for (const name of ["S1_R1.fastq.gz", "S1_R2.fastq.gz", "S2_R1.fastq.gz", "notes.txt"])
    await fs.writeFile(path.join(dir, name), name);
  await fs.mkdir(path.join(dir, "sub"));
  await fs.writeFile(path.join(dir, "big.txt"), "a".repeat(100_000));
  await fs.writeFile(path.join(dir, "bin.dat"), Buffer.from([1, 2, 0, 3]));
});
afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("pageEntries", () => {
  const entries = ["c", "a", "b", "d", "e"].map((name) => ({
    name,
    type: name === "d" ? ("dir" as const) : ("file" as const),
  }));

  test("sorts by name and pages", async () => {
    const first = await pageEntries(entries, { offset: 0, limit: 2 });
    expect(first.page.map((e) => e.name)).toEqual(["a", "b"]);
    expect(first).toMatchObject({ total: 5, hasMore: true, nextOffset: 2 });
    const last = await pageEntries(entries, { offset: 4, limit: 2 });
    expect(last.page.map((e) => e.name)).toEqual(["e"]);
    expect(last.hasMore).toBe(false);
    expect(last.nextOffset).toBeUndefined();
  });

  test("filters by pattern and type before paging", async () => {
    const page = await pageEntries(entries, {
      pattern: "^[a-c]$",
      type: "file",
      offset: 0,
      limit: 10,
    });
    expect(page.page.map((e) => e.name)).toEqual(["a", "b", "c"]);
    expect((await pageEntries(entries, { type: "dir", offset: 0, limit: 10 })).total).toBe(1);
  });

  test("an invalid pattern is reported", async () => {
    await expect(matchNames("(", ["a"])).rejects.toThrow(
      /^`pattern` is not a valid regular expression: SyntaxError/,
    );
  });

  test("a catastrophic pattern is stopped by the time budget", async () => {
    const names = ["a".repeat(30) + "!", "aaa"];
    const started = Date.now();
    const err = await matchNames("^(a+)+$", names).catch((e: unknown) => e);
    const elapsed = Date.now() - started;
    expect(err).toBeInstanceOf(PatternError);
    expect((err as PatternError).message).toMatch(/took longer than 500 ms to match 2 names/);
    expect(elapsed).toBeGreaterThanOrEqual(PATTERN_TIME_BUDGET_MS);
    expect(elapsed).toBeLessThan(PATTERN_TIME_BUDGET_MS + 1000);
  });
});

describe("list_files", () => {
  test("lists a local folder with a regexp, sizes on the page only", async () => {
    const page = await listLocalFolder(dir, {
      pattern: "_R1\\.fastq\\.gz$",
      offset: 0,
      limit: 1,
    });
    expect(page.total).toBe(2);
    expect(page.entries).toEqual([
      { name: "S1_R1.fastq.gz", type: "file", path: path.join(dir, "S1_R1.fastq.gz"), size: 14 },
    ]);
    expect(page).toMatchObject({ hasMore: true, nextOffset: 1 });
  });

  test("folders carry no size", async () => {
    const page = await listLocalFolder(dir, { type: "dir", offset: 0, limit: 10 });
    expect(page.entries).toEqual([{ name: "sub", type: "dir", path: path.join(dir, "sub") }]);
  });

  // Root reads a folder without permissions: there is nothing to refuse it.
  test.skipIf(process.getuid?.() === 0)(
    "a link whose target cannot be read is listed with the error, under any type",
    async () => {
      const own = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-files-locked-"));
      const locked = path.join(own, "locked");
      await fs.mkdir(locked);
      await fs.writeFile(path.join(locked, "inside.txt"), "x");
      await fs.writeFile(path.join(own, "plain.txt"), "plain");
      await fs.symlink(path.join(locked, "inside.txt"), path.join(own, "to-locked"));
      await fs.symlink(path.join(own, "missing.txt"), path.join(own, "dangling"));
      await fs.symlink(path.join(own, "plain.txt", "below"), path.join(own, "through-a-file"));
      await fs.chmod(locked, 0o000);
      try {
        const all = await listLocalFolder(own, { offset: 0, limit: 10 });
        expect(all.entries).toEqual([
          { name: "locked", type: "dir", path: locked },
          { name: "plain.txt", type: "file", path: path.join(own, "plain.txt"), size: 5 },
          {
            name: "to-locked",
            type: "link",
            path: path.join(own, "to-locked"),
            error: expect.stringMatching(/^EACCES: /),
          },
        ]);
        const files = await listLocalFolder(own, { type: "file", offset: 0, limit: 10 });
        expect(files.entries.map((e) => e.name)).toEqual(["plain.txt", "to-locked"]);
      } finally {
        await fs.chmod(locked, 0o700);
        await fs.rm(own, { recursive: true, force: true });
      }
    },
  );

  // Root reads a folder without permissions: there is nothing to refuse it.
  test.skipIf(process.getuid?.() === 0)(
    "a file whose size cannot be read is listed with the error",
    async () => {
      const own = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-files-unsearchable-"));
      const shut = path.join(own, "shut");
      await fs.mkdir(shut);
      await fs.writeFile(path.join(shut, "inside.txt"), "x");
      // Read without search: the names and types list, a `stat` of an entry fails.
      await fs.chmod(shut, 0o400);
      try {
        const page = await listLocalFolder(shut, { offset: 0, limit: 10 });
        expect(page.entries).toEqual([
          {
            name: "inside.txt",
            type: "file",
            path: path.join(shut, "inside.txt"),
            error: expect.stringMatching(/^EACCES: /),
          },
        ]);
      } finally {
        await fs.chmod(shut, 0o700);
        await fs.rm(own, { recursive: true, force: true });
      }
    },
  );

  test("no arguments: the storages", async () => {
    const { ls } = fakeLs();
    expect(out(await listFilesResult(ls, {}))).toEqual({
      storages: [
        { id: "local", name: "Local", kind: "local", initialPath: "/home" },
        { id: "library", name: "Library", kind: "remote", initialPath: "" },
      ],
    });
  });

  test("a local storage path; `path` alone is this computer", async () => {
    const { ls } = fakeLs();
    const byStorage = out(await listFilesResult(ls, { storage: "local", path: dir, limit: 3 }));
    expect(byStorage).toMatchObject({ storage: "local", path: dir, total: 7, hasMore: true });
    expect(byStorage.entries).toHaveLength(3);
    const byPath = out(await listFilesResult(ls, { path: dir, pattern: "^notes" }));
    expect(byPath.entries.map((e: { name: string }) => e.name)).toEqual(["notes.txt"]);
  });

  test("the page size is capped at 500", async () => {
    const remote = {
      big: Array.from({ length: 700 }, (_, i): RemoteEntry => ({
        type: "file",
        name: `f${String(i).padStart(3, "0")}`,
        fullPath: `big/f${i}`,
        handle: indexHandle(`big/f${i}`),
        size: i,
      })),
    };
    const { ls } = fakeLs(remote);
    const page = out(await listFilesResult(ls, { storage: "library", path: "big", limit: 10_000 }));
    expect(page.entries).toHaveLength(500);
    expect(page).toMatchObject({ total: 700, hasMore: true, nextOffset: 500 });
    expect(page.entries[1]).toEqual({ name: "f001", type: "file", path: "big/f1", size: 1 });
    expect(page.entries[0].handle).toBeUndefined();
  });

  test("unknown storage and invalid pattern are errors", async () => {
    const { ls } = fakeLs();
    expect(out(await listFilesResult(ls, { storage: "nope", path: "" }))).toMatch(
      /^ERROR: \[storage-not-found\] No storage "nope"/,
    );
    expect(out(await listFilesResult(ls, { path: dir, pattern: "(" }))).toMatch(
      /^ERROR: \[invalid-arguments\] `pattern` is not a valid regular expression/,
    );
  });

  test("a pattern that takes too long is an error result, not a blocked server", async () => {
    const name = "a".repeat(30) + "!";
    const { ls } = fakeLs({
      slow: [{ type: "file", name, fullPath: `slow/${name}`, handle: indexHandle(name), size: 1 }],
    });
    const slow = out(
      await listFilesResult(ls, { storage: "library", path: "slow", pattern: "^(a+)+$" }),
    );
    expect(slow).toMatch(
      /^ERROR: \[invalid-arguments\] `pattern` took longer than 500 ms to match 1 name\./,
    );
    expect(slow).toContain("Simplify it");
  });
});

describe("get_file_handles", () => {
  test("local files get handles; folders, relative and missing paths get errors", async () => {
    const { ls } = fakeLs();
    const file = path.join(dir, "notes.txt");
    const result = out(
      await fileHandlesResult(ls, {
        paths: [file, path.join(dir, "sub"), "relative.txt", path.join(dir, "missing")],
      }),
    );
    expect(result.handles).toEqual([{ path: file, handle: uploadHandle(file), size: 9 }]);
    expect(result.errors.map((e: { error: string }) => e.error)).toEqual([
      "Not a file.",
      "Not an absolute path.",
      expect.stringContaining("ENOENT"),
    ]);
  });

  test("remote files: one listing per folder, matched by path", async () => {
    const a = indexHandle("runs/a.fastq");
    const { ls, listed } = fakeLs({
      runs: [
        { type: "file", name: "a.fastq", fullPath: "runs/a.fastq", handle: a, size: 5 },
        { type: "dir", name: "sub", fullPath: "runs/sub", size: 0 },
      ],
    });
    const result = out(
      await fileHandlesResult(ls, {
        storage: "library",
        paths: ["runs/a.fastq", "/runs/a.fastq", "runs/sub", "runs/none"],
      }),
    );
    expect(listed).toEqual(["runs"]);
    expect(result.handles).toEqual([
      { path: "runs/a.fastq", handle: a, size: 5 },
      { path: "/runs/a.fastq", handle: a, size: 5 },
    ]);
    expect(result.errors).toEqual([
      { path: "runs/sub", error: "Not a file." },
      { path: "runs/none", error: "No such file in the storage." },
    ]);
  });

  test("at most 200 paths per call", async () => {
    const { ls } = fakeLs();
    const many = Array.from({ length: 201 }, (_, i) => `/x/${i}`);
    expect(out(await fileHandlesResult(ls, { paths: many }))).toMatch(/at most 200 per call/);
  });
});

describe("read_file", () => {
  test("reads 16384 bytes by default, with the next offset", async () => {
    const { ls } = fakeLs();
    const r = out(await readFileResult(ls, noBlob, { path: path.join(dir, "big.txt") }, signal));
    expect(r).toMatchObject({
      source: "local",
      size: 100_000,
      offset: 0,
      bytesRead: 16_384,
      eof: false,
      nextOffset: 16_384,
      encoding: "utf-8",
    });
    expect(r.text).toHaveLength(16_384);
  });

  test("a range past the end is cut to it: eof, no error", async () => {
    const { ls } = fakeLs();
    const file = path.join(dir, "notes.txt");
    expect(
      out(await readFileResult(ls, noBlob, { path: file, offset: 5, length: 100 }, signal)),
    ).toEqual({
      source: "local",
      size: 9,
      offset: 5,
      bytesRead: 4,
      eof: true,
      encoding: "utf-8",
      text: ".txt",
    });
    const past = out(await readFileResult(ls, noBlob, { path: file, offset: 50 }, signal));
    expect(past).toMatchObject({ offset: 9, bytesRead: 0, eof: true, text: "" });
  });

  test("the length is capped, and the text cut to fit the result", async () => {
    const { ls } = fakeLs();
    const r = out(
      await readFileResult(
        ls,
        noBlob,
        { path: path.join(dir, "big.txt"), length: 1_000_000 },
        signal,
      ),
    );
    expect(r.bytesRead).toBeLessThanOrEqual(READ_MAX_BYTES);
    expect(r.bytesRead).toBe(READ_CONTENT_CHARS - 2);
    expect(r.nextOffset).toBe(r.bytesRead);
  });

  test("a transform reads up to 4 MiB and returns its value only", async () => {
    const { ls } = fakeLs();
    const r = out(
      await readFileResult(
        ls,
        noBlob,
        { path: path.join(dir, "big.txt"), length: 1_000_000, transform: "text.length" },
        signal,
      ),
    );
    expect(r).toMatchObject({ bytesRead: 100_000, eof: true, result: 100_000 });
    expect(r.text).toBeUndefined();
  });

  test("binary content: byte count, base64 on request", async () => {
    const { ls } = fakeLs();
    const file = path.join(dir, "bin.dat");
    const plain = out(await readFileResult(ls, noBlob, { path: file }, signal));
    expect(plain).toMatchObject({ encoding: "binary", bytesRead: 4 });
    expect(plain.base64).toBeUndefined();
    const b64 = out(await readFileResult(ls, noBlob, { path: file, base64: true }, signal));
    expect(Buffer.from(b64.base64, "base64")).toEqual(Buffer.from([1, 2, 0, 3]));
  });

  test("leading bytes of a file are never dropped", async () => {
    const h = uploadHandle("/data/u.bin");
    const { ls } = fakeLs({}, { [h]: Buffer.from([0x80, 0x41]) });
    const text = out(await readFileResult(ls, noBlob, { handle: h }, signal));
    expect(text).toEqual({
      source: "upload",
      size: 2,
      offset: 0,
      bytesRead: 2,
      eof: true,
      encoding: "binary",
    });
    const b64 = out(await readFileResult(ls, noBlob, { handle: h, base64: true }, signal));
    expect(b64).toMatchObject({ offset: 0, bytesRead: 2, eof: true, encoding: "binary" });
    expect(Buffer.from(b64.base64, "base64")).toEqual(Buffer.from([0x80, 0x41]));
  });

  test("a base64 read starts exactly at its offset, inside a character or not", async () => {
    const h = uploadHandle("/data/u.txt");
    const { ls } = fakeLs({}, { [h]: Buffer.from("aé z") }); // 61 c3 a9 20 7a
    const r = out(await readFileResult(ls, noBlob, { handle: h, offset: 2, base64: true }, signal));
    expect(r).toMatchObject({ offset: 2, bytesRead: 3, eof: true, encoding: "binary" });
    expect(Buffer.from(r.base64, "base64")).toEqual(Buffer.from([0xa9, 0x20, 0x7a]));
  });

  test("a base64 read takes the length it asks for, down to 1 byte", async () => {
    const h = uploadHandle("/data/u.bin");
    const { ls } = fakeLs({}, { [h]: Buffer.from([0x80, 0x81, 0x82, 0x83, 0x84, 0x85]) });
    const r = out(
      await readFileResult(ls, noBlob, { handle: h, offset: 2, length: 1, base64: true }, signal),
    );
    expect(r).toMatchObject({ offset: 2, bytesRead: 1, nextOffset: 3, encoding: "binary" });
    expect(Buffer.from(r.base64, "base64")).toEqual(Buffer.from([0x82]));
  });

  test("text reads of the shortest length walk the file to its end in whole characters", async () => {
    const h = uploadHandle("/data/u.txt");
    const content = Buffer.from("aé z😀!");
    const { ls } = fakeLs({}, { [h]: content });
    const seen: { offset: number; text: string }[] = [];
    let offset: number | undefined = 0;
    while (offset !== undefined) {
      const r = out(await readFileResult(ls, noBlob, { handle: h, offset, length: 1 }, signal));
      expect(r.encoding).toBe("utf-8");
      expect(r.nextOffset === undefined || r.nextOffset > offset).toBe(true);
      seen.push({ offset: r.offset, text: r.text });
      offset = r.nextOffset;
    }
    expect(seen.map((s) => s.text).join("")).toBe("aé z😀!");
    // A length of 1 reads 4 bytes, the longest character; one cut at the end is left for the next.
    expect(seen.map((s) => s.offset)).toEqual([0, 4, 5, 9]);
  });

  test("a read that starts inside a character reports where it really started", async () => {
    const h = uploadHandle("/data/u.txt");
    const { ls } = fakeLs({}, { [h]: Buffer.from("aé z") });
    const r = out(await readFileResult(ls, noBlob, { handle: h, offset: 2, length: 1 }, signal));
    expect(r).toMatchObject({ offset: 3, bytesRead: 2, text: " z", eof: true });
  });

  test("an upload:// handle is read through the ls driver", async () => {
    const h = uploadHandle("/data/a.csv");
    const { ls } = fakeLs({}, { [h]: Buffer.from("a,b\n1,2\n") });
    const r = out(await readFileResult(ls, noBlob, { handle: h, offset: 4 }, signal));
    expect(r).toMatchObject({ source: "upload", size: 8, offset: 4, text: "1,2\n", eof: true });
    const changed = uploadHandle("/data/changed.csv");
    expect(out(await readFileResult(ls, noBlob, { handle: changed }, signal))).toMatch(
      /^ERROR: \[read-failed\] Cannot read the handle: File has changed/,
    );
  });

  test("a local read that never ends returns once the signal aborts", async () => {
    const h = uploadHandle("/mnt/hung/a.csv");
    const { ls } = fakeLs({}, { [h]: Buffer.from("a,b\n") });
    let asked = false;
    ls.getLocalFileContent = () => {
      asked = true;
      return new Promise<Uint8Array>(() => {});
    };
    const controller = new AbortController();
    const pending = readFileResult(ls, noBlob, { handle: h }, controller.signal);
    await vi.waitFor(() => expect(asked).toBe(true));
    controller.abort();
    const r = out(await pending);
    expect(r).toMatch(/^ERROR: \[read-stopped\] Read failed: /);
    expect(r).toContain("took too long or was cancelled");
  });

  test("a local read is not started once the signal has aborted", async () => {
    const h = uploadHandle("/mnt/slow/a.csv");
    const { ls } = fakeLs({}, { [h]: Buffer.from("a,b\n") });
    const controller = new AbortController();
    ls.getLocalFileSize = async () => {
      controller.abort();
      return 4;
    };
    let asked = false;
    ls.getLocalFileContent = async () => {
      asked = true;
      return new Uint8Array(0);
    };
    const r = out(await readFileResult(ls, noBlob, { handle: h }, controller.signal));
    expect(r).toMatch(/^ERROR: \[read-stopped\] Read failed: /);
    expect(r).toContain("took too long or was cancelled");
    expect(asked).toBe(false);
  });

  test("a cancel while the handle resolves leaves no unhandled rejection", async () => {
    const h = uploadHandle("/mnt/gone/b.csv");
    const { ls } = fakeLs({}, { [h]: Buffer.from("a,b\n") });
    const controller = new AbortController();
    ls.getLocalFileSize = async () => {
      controller.abort();
      return 4;
    };
    ls.getLocalFileContent = async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      throw new Error("disk gone");
    };
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const r = out(await readFileResult(ls, noBlob, { handle: h }, controller.signal));
      expect(r).toMatch(/^ERROR: \[read-stopped\] Read failed: /);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  test("an index:// handle is refused with the way to its content", async () => {
    const { ls } = fakeLs();
    const r = out(await readFileResult(ls, noBlob, { handle: indexHandle("x") }, signal));
    expect(r).toMatch(/^ERROR: \[invalid-handle\] An index:\/\/ handle/);
    expect(r).toContain("pre-run");
  });

  test("a remote blob is read in a range clamped to the size in its handle", async () => {
    const asked: { from: number; to: number }[] = [];
    const blob: FileBlobDriver = {
      getLocalPath: () => "",
      getContent: async (_h, { range }) => {
        if (range === undefined) throw new Error("no range");
        asked.push(range);
        return new Uint8Array(range.to - range.from).fill(65);
      },
    };
    const { ls } = fakeLs();
    const handle = "blob+remote://download/PlBlob/1/42/sig/10#signature";
    const r = out(await readFileResult(ls, blob, { handle, offset: 6, length: 100 }, signal));
    expect(asked).toEqual([{ from: 6, to: 10 }]);
    expect(r).toMatchObject({ source: "blob", size: 10, bytesRead: 4, eof: true, text: "AAAA" });
    // Past the end: the driver is not asked at all (a remote blob answers 416 there).
    out(await readFileResult(ls, blob, { handle, offset: 10 }, signal));
    expect(asked).toHaveLength(1);
  });

  test("a local blob's size comes from its file", async () => {
    const file = path.join(dir, "notes.txt");
    const blob: FileBlobDriver = {
      getLocalPath: () => file,
      getContent: async (_h, { range }) =>
        new Uint8Array(Buffer.from("notes.txt").subarray(range?.from, range?.to)),
    };
    const { ls } = fakeLs();
    const r = out(
      await readFileResult(ls, blob, { handle: "blob+local://download/x#sig" }, signal),
    );
    expect(r).toMatchObject({ source: "blob", size: 9, text: "notes.txt" });
  });

  test("a blob is read holding the project that gave it; a path or an upload is not", async () => {
    const holds: string[] = [];
    let holding = false;
    const hold: ProjectHold = async (projectId, read) => {
      holds.push(projectId);
      holding = true;
      try {
        return await read();
      } finally {
        holding = false;
      }
    };
    const blob: FileBlobDriver = {
      getLocalPath: () => "",
      getContent: async (_h, { range }) => {
        // The whole read, every range of it, happens inside the hold.
        if (!holding) throw new Error("read outside the hold");
        return new Uint8Array((range?.to ?? 0) - (range?.from ?? 0)).fill(66);
      },
    };
    const { ls } = fakeLs();
    const handle = "blob+remote://download/PlBlob/1/42/sig/10#signature";

    const projectId = asProjectId("p1");
    const r = out(await readFileResult(ls, blob, { handle, projectId, length: 4 }, signal, hold));
    expect(r).toMatchObject({ source: "blob", bytesRead: 4, text: "BBBB" });
    out(await readFileResult(ls, noBlob, { path: path.join(dir, "notes.txt") }, signal, hold));
    expect(holds).toEqual([projectId]);
    expect(out(await readFileResult(ls, blob, { handle }, signal, hold))).toMatch(
      /^ERROR: \[invalid-arguments\] A blob handle is read with `projectId`/,
    );
  });

  test("other strings and both or neither of path and handle are errors", async () => {
    const { ls } = fakeLs();
    expect(out(await readFileResult(ls, noBlob, { handle: "nope" }, signal))).toMatch(
      /^ERROR: \[invalid-handle\] Not a handle/,
    );
    expect(out(await readFileResult(ls, noBlob, {}, signal))).toMatch(
      /^ERROR: \[invalid-arguments\] Give either/,
    );
  });
});

describe("decoding", () => {
  test("a character cut by the range end is left for the next read, unless the file ends there", () => {
    const bytes = Buffer.from("aé z").subarray(0, 2); // 61 c3
    expect(decodeContent(bytes)).toEqual({
      encoding: "utf-8",
      text: "a",
      skippedBytes: 0,
      usedBytes: 1,
    });
    expect(decodeContent(bytes, { atEnd: true })).toEqual({ encoding: "binary", usedBytes: 2 });
  });

  test("a range that starts inside a character starts after it", () => {
    const bytes = Buffer.from("é z"); // c3 a9 20 7a
    expect(decodeContent(bytes.subarray(1), { skipLead: true, atEnd: true })).toEqual({
      encoding: "utf-8",
      text: " z",
      skippedBytes: 1,
      usedBytes: 2,
    });
    const emoji = Buffer.from("😀x"); // f0 9f 98 80 78
    expect(decodeContent(emoji.subarray(1), { skipLead: true })).toMatchObject({
      text: "x",
      skippedBytes: 3,
    });
    // At the start of the file nothing is skipped: not UTF-8, so binary.
    expect(decodeContent(Buffer.from([0x80, 0x41]))).toEqual({ encoding: "binary", usedBytes: 2 });
  });

  test("NUL bytes or invalid UTF-8 make it binary", () => {
    expect(decodeContent(Buffer.from([0x61, 0])).encoding).toBe("binary");
    expect(decodeContent(Buffer.from([0xff, 0xfe, 0x61]))).toEqual({
      encoding: "binary",
      usedBytes: 3,
    });
    // An invalid sequence inside the range: binary, all of it.
    expect(decodeContent(Buffer.from([0x61, 0xc3, 0x41]))).toEqual({
      encoding: "binary",
      usedBytes: 3,
    });
    // ed a0 80 is a surrogate, not a character.
    expect(decodeContent(Buffer.from([0x61, 0xed, 0xa0, 0x80])).encoding).toBe("binary");
  });

  test("ranges and blob handles", () => {
    expect(clampRange(5, 10, 8)).toEqual({ from: 5, to: 8 });
    expect(clampRange(20, 10, 8)).toEqual({ from: 8, to: 8 });
    expect(parseBlobHandle("blob+remote://download/T/1/2/s/123#x")).toMatchObject({
      kind: "remote",
      size: 123,
    });
    expect(parseBlobHandle("blob+local://download/p#x")?.kind).toBe("local");
    expect(parseBlobHandle("upload://upload/x")).toBeUndefined();
  });
});

describe("import handles in written data", () => {
  const good = uploadHandle("/data/good.fastq");
  const changed = uploadHandle("/data/changed.fastq");
  const ls = { getLocalFileSize: fakeLs({}, { [good]: Buffer.from("x") }).ls.getLocalFileSize };

  test("are found with their JSON paths", () => {
    expect(
      importHandlesIn({ a: [good], "b c": { d: indexHandle("x") }, e: "upload:/no" }).map(
        (h) => h.path,
      ),
    ).toEqual(["a[0]", '["b c"].d']);
  });

  test("only new handles are checked: a stored handle with a changed file passes", async () => {
    const current = { files: [changed] };
    expect(await invalidNewImportHandles(ls, current, { files: [changed, good] })).toEqual([]);
  });

  test("a new handle whose file changed, or a broken index handle, is reported by path", async () => {
    const invalid = await invalidNewImportHandles(
      ls,
      { files: [] },
      { files: [good, changed], lib: "index://index/%7Bnot-json" },
    );
    expect(invalid).toEqual([
      { path: "files[1]", error: "File has changed since the handle was created." },
      { path: "lib", error: "The index:// handle does not parse." },
    ]);
  });
});

describe("import progress in outputs", () => {
  const progress = (done: boolean, extra: Record<string, unknown> = {}) => ({
    done,
    isUpload: true,
    ...extra,
  });
  const h1 = uploadHandle("/data/one.fastq");
  const h2 = uploadHandle("/data/two.fastq");

  test("found as the value, in a record keyed by handle, and in [handle, progress] pairs", () => {
    const entries = collectImports({
      single: { ok: true, value: progress(true) },
      byHandle: {
        ok: true,
        value: {
          [h1]: progress(false, { status: { progress: 0.5, bytesProcessed: 50, bytesTotal: 100 } }),
          [h2]: progress(false),
        },
      },
      pairs: { ok: true, value: [[h1, progress(false, { lastError: "timeout" })]] },
      nested: { ok: true, value: { samples: { s1: { progress: progress(true) } } } },
      failed: { ok: false, errors: [{ message: "boom" }] },
    });
    expect(entries.map((e) => [e.output, e.path, e.file, e.state])).toEqual([
      ["single", "(value)", undefined, "done"],
      ["byHandle", `[${JSON.stringify(h1)}]`, "one.fastq", "inProgress"],
      ["byHandle", `[${JSON.stringify(h2)}]`, "two.fastq", "notStarted"],
      ["pairs", "[0][1]", "one.fastq", "failed"],
      ["nested", '["samples"]["s1"]["progress"]', undefined, "done"],
    ]);
  });

  test("summary: counts, bytes, foreign uploads, pending entries failed first", () => {
    const summary = importsOf({
      a: {
        ok: true,
        value: [
          progress(true, { status: { progress: 1, bytesProcessed: 10, bytesTotal: 10 } }),
          progress(false, { status: { progress: 0.1, bytesProcessed: 1, bytesTotal: 10 } }),
          progress(false, { isUploadSignMatch: false }),
          progress(false, { lastError: "x" }),
        ],
      },
    });
    expect(summary).toMatchObject({
      total: 4,
      done: 1,
      inProgress: 1,
      notStarted: 0,
      failed: 1,
      foreign: 1,
      bytesProcessed: 11,
      bytesTotal: 20,
    });
    expect(summary?.pending?.map((e) => e.state)).toEqual(["failed", "inProgress", "foreign"]);
    expect(unfinishedImports(summary)).toBe(2);
    expect(importsOf({ a: { ok: true, value: { x: 1 } } })).toBeUndefined();
  });

  test("at most 20 pending entries", () => {
    const summary = importsOf({
      a: { ok: true, value: Array.from({ length: 25 }, () => progress(false)) },
    });
    expect(summary?.pending).toHaveLength(MAX_IMPORT_ENTRIES);
    expect(summary?.morePending).toBe(5);
  });

  test("a project's pending uploads count every block, uploads in progress or not started only", async () => {
    const states: Record<string, { outputs?: unknown }> = {
      // A block that never ran: its pre-run started the upload.
      prerun: {
        outputs: {
          h: {
            ok: true,
            value: progress(false, { status: { progress: 0.1, bytesProcessed: 10 } }),
          },
        },
      },
      running: { outputs: { h: { ok: true, value: progress(false) } } },
      other: {
        outputs: {
          done: { ok: true, value: progress(true, { status: { bytesProcessed: 5 } }) },
          failed: { ok: true, value: progress(false, { lastError: "denied" }) },
          foreign: { ok: true, value: progress(false, { isUploadSignMatch: false }) },
          library: { ok: true, value: { done: false, isUpload: false } },
        },
      },
    };
    const read: string[] = [];
    const pending = await pendingUploadsOfProject({
      overview: {
        getValue: async () => ({ blocks: [{ id: "prerun" }, { id: "running" }, { id: "other" }] }),
      },
      getBlockState: (id) => ({
        getValue: async () => {
          read.push(id);
          return states[id];
        },
      }),
    });
    expect(pending).toEqual({ count: 2, bytesProcessed: 15 });
    expect(read).toEqual(["prerun", "running", "other"]);
  });

  test("awaitImportsDone waits for the state to show them done", async () => {
    const values = [
      { outputs: { h: { ok: true, value: progress(false) } } },
      { outputs: { h: { ok: true, value: progress(true) } } },
    ];
    let i = 0;
    const wait = await awaitImportsDone(
      {
        getFullValue: async () => ({ value: values[Math.min(i, 1)], uTag: String(i) }),
        awaitChange: async () => {
          i++;
        },
      },
      { timeoutMs: 5_000 },
    );
    expect(wait.done).toBe(true);
    expect(wait.imports).toMatchObject({ total: 1, done: 1 });
  });

  test("awaitImportsDone runs out of time with what is left", async () => {
    const wait = await awaitImportsDone(
      {
        getFullValue: async () => ({
          value: { outputs: { h: { ok: true, value: progress(false) } } },
          uTag: "1",
        }),
        awaitChange: (s?: AbortSignal) =>
          new Promise<void>((_, reject) =>
            s?.addEventListener("abort", () => reject(new Error("aborted"))),
          ),
      },
      { timeoutMs: 50 },
    );
    expect(wait).toMatchObject({ done: false, aborted: false });
    expect(wait.imports?.notStarted).toBe(1);
  });

  test("awaitImportsDone looks again every 5 s without a change, and ends on the request's abort", async () => {
    vi.useFakeTimers();
    try {
      const looks: number[] = [];
      const controller = new AbortController();
      const pending = awaitImportsDone(
        {
          getFullValue: async () => ({
            value: { outputs: { h: { ok: true, value: progress(false) } } },
            uTag: "1",
          }),
          // A state that never changes: only a wake-up or the abort ends a wait.
          awaitChange: (s?: AbortSignal) =>
            new Promise<void>((_, reject) =>
              s?.addEventListener("abort", () => reject(new Error("aborted"))),
            ),
        },
        {
          timeoutMs: 60_000,
          signal: controller.signal,
          onProgress: (elapsedMs) => looks.push(elapsedMs),
        },
      );
      await vi.advanceTimersByTimeAsync(12_000);
      expect(looks).toEqual([0, 5_000, 10_000]);
      controller.abort();
      await vi.advanceTimersByTimeAsync(0);
      const wait = await pending;
      expect(wait).toMatchObject({ done: false, aborted: true, waitedMs: 12_000 });
    } finally {
      vi.useRealTimers();
    }
  });
});
