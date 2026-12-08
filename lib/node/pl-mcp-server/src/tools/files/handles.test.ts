import * as fs from "node:fs/promises";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { fakeLs, indexHandle, out, sampleFolder, uploadHandle } from "../../test/files";
import { fileHandlesResult, importHandlesIn, invalidNewImportHandles } from "./handles";

let dir: string;
beforeAll(async () => {
  dir = await sampleFolder();
});
afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true });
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
