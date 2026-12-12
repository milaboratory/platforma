import { asProjectId } from "@milaboratories/pl-model-common";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { fakeLs, indexHandle, noBlob, out, sampleFolder, uploadHandle } from "../../test/files";
import type { FileBlobDriver, FileDrivers } from "./storages";
import {
  clampRange,
  parseBlobHandle,
  type ProjectHold,
  READ_MAX_BYTES,
  readFileResult,
} from "./reading";
import { READ_CONTENT_CHARS } from "./decoding";

const signal = new AbortController().signal;

let dir: string;
beforeAll(async () => {
  dir = await sampleFolder();
});
afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("read_file", () => {
  test("reads 16384 bytes by default, with the next offset", async () => {
    const { ls } = fakeLs();
    const r = out(
      await readFileResult(
        () => ({ ls, blob: noBlob }),
        { path: path.join(dir, "big.txt") },
        signal,
      ),
    );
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
      out(
        await readFileResult(
          () => ({ ls, blob: noBlob }),
          { path: file, offset: 5, length: 100 },
          signal,
        ),
      ),
    ).toEqual({
      source: "local",
      size: 9,
      offset: 5,
      bytesRead: 4,
      eof: true,
      encoding: "utf-8",
      text: ".txt",
    });
    const past = out(
      await readFileResult(() => ({ ls, blob: noBlob }), { path: file, offset: 50 }, signal),
    );
    expect(past).toMatchObject({ offset: 9, bytesRead: 0, eof: true, text: "" });
  });

  test("the length is capped, and the text cut to fit the result", async () => {
    const { ls } = fakeLs();
    const r = out(
      await readFileResult(
        () => ({ ls, blob: noBlob }),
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
        () => ({ ls, blob: noBlob }),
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
    const plain = out(await readFileResult(() => ({ ls, blob: noBlob }), { path: file }, signal));
    expect(plain).toMatchObject({ encoding: "binary", bytesRead: 4 });
    expect(plain.base64).toBeUndefined();
    const b64 = out(
      await readFileResult(() => ({ ls, blob: noBlob }), { path: file, base64: true }, signal),
    );
    expect(Buffer.from(b64.base64, "base64")).toEqual(Buffer.from([1, 2, 0, 3]));
  });

  test("leading bytes of a file are never dropped", async () => {
    const h = uploadHandle("/data/u.bin");
    const { ls } = fakeLs({}, { [h]: Buffer.from([0x80, 0x41]) });
    const text = out(await readFileResult(() => ({ ls, blob: noBlob }), { handle: h }, signal));
    expect(text).toEqual({
      source: "upload",
      size: 2,
      offset: 0,
      bytesRead: 2,
      eof: true,
      encoding: "binary",
    });
    const b64 = out(
      await readFileResult(() => ({ ls, blob: noBlob }), { handle: h, base64: true }, signal),
    );
    expect(b64).toMatchObject({ offset: 0, bytesRead: 2, eof: true, encoding: "binary" });
    expect(Buffer.from(b64.base64, "base64")).toEqual(Buffer.from([0x80, 0x41]));
  });

  test("a base64 read starts exactly at its offset, inside a character or not", async () => {
    const h = uploadHandle("/data/u.txt");
    const { ls } = fakeLs({}, { [h]: Buffer.from("aé z") }); // 61 c3 a9 20 7a
    const r = out(
      await readFileResult(
        () => ({ ls, blob: noBlob }),
        { handle: h, offset: 2, base64: true },
        signal,
      ),
    );
    expect(r).toMatchObject({ offset: 2, bytesRead: 3, eof: true, encoding: "binary" });
    expect(Buffer.from(r.base64, "base64")).toEqual(Buffer.from([0xa9, 0x20, 0x7a]));
  });

  test("a base64 read takes the length it asks for, down to 1 byte", async () => {
    const h = uploadHandle("/data/u.bin");
    const { ls } = fakeLs({}, { [h]: Buffer.from([0x80, 0x81, 0x82, 0x83, 0x84, 0x85]) });
    const r = out(
      await readFileResult(
        () => ({ ls, blob: noBlob }),
        { handle: h, offset: 2, length: 1, base64: true },
        signal,
      ),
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
      const r = out(
        await readFileResult(
          () => ({ ls, blob: noBlob }),
          { handle: h, offset, length: 1 },
          signal,
        ),
      );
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
    const r = out(
      await readFileResult(
        () => ({ ls, blob: noBlob }),
        { handle: h, offset: 2, length: 1 },
        signal,
      ),
    );
    expect(r).toMatchObject({ offset: 3, bytesRead: 2, text: " z", eof: true });
  });

  test("an upload:// handle is read through the ls driver", async () => {
    const h = uploadHandle("/data/a.csv");
    const { ls } = fakeLs({}, { [h]: Buffer.from("a,b\n1,2\n") });
    const r = out(
      await readFileResult(() => ({ ls, blob: noBlob }), { handle: h, offset: 4 }, signal),
    );
    expect(r).toMatchObject({ source: "upload", size: 8, offset: 4, text: "1,2\n", eof: true });
    const changed = uploadHandle("/data/changed.csv");
    expect(
      out(await readFileResult(() => ({ ls, blob: noBlob }), { handle: changed }, signal)),
    ).toMatch(/^ERROR: \[read-failed\] Cannot read the handle: File has changed/);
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
    const pending = readFileResult(() => ({ ls, blob: noBlob }), { handle: h }, controller.signal);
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
    const r = out(
      await readFileResult(() => ({ ls, blob: noBlob }), { handle: h }, controller.signal),
    );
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
      const r = out(
        await readFileResult(() => ({ ls, blob: noBlob }), { handle: h }, controller.signal),
      );
      expect(r).toMatch(/^ERROR: \[read-stopped\] Read failed: /);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  test("an index:// handle is refused with the way to its content", async () => {
    const { ls } = fakeLs();
    const r = out(
      await readFileResult(() => ({ ls, blob: noBlob }), { handle: indexHandle("x") }, signal),
    );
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
    const r = out(
      await readFileResult(() => ({ ls, blob }), { handle, offset: 6, length: 100 }, signal),
    );
    expect(asked).toEqual([{ from: 6, to: 10 }]);
    expect(r).toMatchObject({ source: "blob", size: 10, bytesRead: 4, eof: true, text: "AAAA" });
    // Past the end: the driver is not asked at all (a remote blob answers 416 there).
    out(await readFileResult(() => ({ ls, blob }), { handle, offset: 10 }, signal));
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
      await readFileResult(() => ({ ls, blob }), { handle: "blob+local://download/x#sig" }, signal),
    );
    expect(r).toMatchObject({ source: "blob", size: 9, text: "notes.txt" });
  });

  test("a blob is read holding the project that gave it, with its drivers; a path is not", async () => {
    const holds: string[] = [];
    let holding = false;
    const blob: FileBlobDriver = {
      getLocalPath: () => "",
      getContent: async (_h, { range }) => {
        // The whole read, every range of it, happens inside the hold.
        if (!holding) throw new Error("read outside the hold");
        return new Uint8Array((range?.to ?? 0) - (range?.from ?? 0)).fill(66);
      },
    };
    const { ls } = fakeLs();
    const hold: ProjectHold = async (projectId, read) => {
      holds.push(projectId);
      holding = true;
      try {
        return await read({ ls, blob });
      } finally {
        holding = false;
      }
    };
    // A held read takes the drivers of the hold, never the server's.
    const notTaken = (): FileDrivers => {
      throw new Error("the server's drivers were taken");
    };
    const handle = "blob+remote://download/PlBlob/1/42/sig/10#signature";

    const projectId = asProjectId("p1");
    const r = out(await readFileResult(notTaken, { handle, projectId, length: 4 }, signal, hold));
    expect(r).toMatchObject({ source: "blob", bytesRead: 4, text: "BBBB" });
    const file = path.join(dir, "notes.txt");
    out(await readFileResult(() => ({ ls, blob: noBlob }), { path: file }, signal, hold));
    expect(holds).toEqual([projectId]);
    expect(out(await readFileResult(notTaken, { handle }, signal, hold))).toMatch(
      /^ERROR: \[invalid-arguments\] A blob handle is read with `projectId`/,
    );
  });

  test("other strings and both or neither of path and handle are errors", async () => {
    const { ls } = fakeLs();
    expect(
      out(await readFileResult(() => ({ ls, blob: noBlob }), { handle: "nope" }, signal)),
    ).toMatch(/^ERROR: \[invalid-handle\] Not a handle/);
    expect(out(await readFileResult(() => ({ ls, blob: noBlob }), {}, signal))).toMatch(
      /^ERROR: \[invalid-arguments\] Give either/,
    );
  });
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
