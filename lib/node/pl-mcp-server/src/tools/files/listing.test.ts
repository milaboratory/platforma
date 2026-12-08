import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { fakeLs, indexHandle, out, type RemoteEntry, sampleFolder } from "../../test/files";
import {
  listFilesResult,
  listLocalFolder,
  matchNames,
  pageEntries,
  PATTERN_TIME_BUDGET_MS,
  PatternError,
} from "./listing";

let dir: string;
beforeAll(async () => {
  dir = await sampleFolder();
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
