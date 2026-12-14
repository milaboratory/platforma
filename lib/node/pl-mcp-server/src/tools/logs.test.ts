import { asBlockId, asProjectId, type LogsDriver } from "@milaboratories/pl-model-common";
import { describe, expect, test, vi } from "vitest";
import type { BlockLogsProject } from "./logs";
import { blockLogsResult, collectLogHandles, cutNote, logKey, MAX_NODES, readLogs } from "./logs";
import { refusalCodeOf } from "../test/refusal-code";

const READY = (name: string) => `log+ready://log/${name}`;
const LIVE = (name: string) => `log+live://log/${name}`;

describe("collectLogHandles", () => {
  test("finds logs per sample, a log as the value, and logs at any depth", () => {
    const { entries } = collectLogHandles({
      perSample: {
        ok: true,
        value: {
          data: [
            { key: ["s1"], value: READY("a") },
            { key: ["s2", 1], value: LIVE("b") },
          ],
        },
      },
      single: { ok: true, value: READY("c") },
      nested: { ok: true, value: { runs: [{ log: LIVE("d") }] } },
    });
    expect(entries.map((e) => [logKey(e), e.handle])).toEqual([
      ["perSample/s1", READY("a")],
      ["perSample/s2/1", LIVE("b")],
      ["single", READY("c")],
      ["nested/runs/0/log", LIVE("d")],
    ]);
  });

  test("logs of one sample in two outputs keep apart", () => {
    const { entries } = collectLogHandles({
      align: { ok: true, value: { data: [{ key: ["s1"], value: READY("a") }] } },
      assemble: { ok: true, value: { data: [{ key: ["s1"], value: READY("b") }] } },
    });
    expect(entries.map(logKey)).toEqual(["align/s1", "assemble/s1"]);
  });

  test("passes over failed outputs, data that is not an array and entries that are null", () => {
    const { entries } = collectLogHandles({
      failed: { ok: false, errors: ["boom"] },
      notArray: { ok: true, value: { data: "text" } },
      nullEntries: { ok: true, value: { data: [null, 7, { key: "s1", value: READY("x") }] } },
      empty: { ok: true, value: null },
      nothing: null,
    });
    // An entry whose key is not an array is still read, by its place.
    expect(entries.map(logKey)).toEqual(["nullEntries/data/2/value"]);
  });

  test("each output has its own budget; numbers are not counted", () => {
    const { entries, cutOutputs } = collectLogHandles({
      counts: { ok: true, value: Array.from({ length: MAX_NODES }, (_, i) => i) },
      log: { ok: true, value: { data: [{ key: ["s1"], value: READY("a") }] } },
    });
    expect(entries.map(logKey)).toEqual(["log/s1"]);
    expect(cutOutputs).toEqual([]);
  });

  test("an output whose walk stops at the limit is named", () => {
    const { entries, cutOutputs } = collectLogHandles({
      rows: { ok: true, value: Array.from({ length: MAX_NODES }, () => ({ n: 1 })) },
      log: { ok: true, value: READY("a") },
    });
    expect(entries.map(logKey)).toEqual(["log"]);
    expect(cutOutputs).toEqual(["rows"]);
    expect(cutNote(cutOutputs)).toBe(
      "Output rows is too large or too deep to search whole: some of its logs may be missed.",
    );
  });
});

describe("readLogs", () => {
  test("gives each log by its key; a log that cannot be read is in readErrors, not a log", async () => {
    const { entries } = collectLogHandles({
      logs: {
        ok: true,
        value: {
          data: [
            { key: ["s1"], value: READY("a") },
            { key: ["s2"], value: READY("b") },
            { key: ["s3"], value: LIVE("c") },
          ],
        },
      },
    });
    const read = await readLogs(
      {
        lastLines: async (handle) => {
          if (handle === READY("b"))
            throw new Error("log read failed", { cause: new Error("stream closed") });
          if (handle === LIVE("c")) return { shouldUpdateHandle: true };
          return {
            shouldUpdateHandle: false,
            live: false,
            data: new TextEncoder().encode("line 1\nline 2"),
            size: 13,
            newOffset: 13,
          };
        },
      },
      entries,
      10,
    );
    expect(read).toEqual({
      logs: {
        "logs/s1": "line 1\nline 2",
        "logs/s3": "[log handle stale — block may still be running, retry later]",
      },
      readErrors: { "logs/s2": "log read failed: stream closed" },
    });
  });
});

describe("blockLogsResult", () => {
  /** A project of block `b` whose outputs are `outputs`. */
  function logsProject(outputs: Record<string, unknown> | undefined): BlockLogsProject {
    return {
      overview: { getValue: async () => ({ blocks: [{ id: "b" }] }) },
      getBlockState: () => ({ getValue: async () => ({ outputs }) }),
    };
  }
  const input = { blockId: asBlockId("b"), lines: 10 };
  const driver: Pick<LogsDriver, "lastLines"> = {
    lastLines: async () => ({ shouldUpdateHandle: true }),
  };

  test("a block without outputs is refused with no-outputs; no log is read", async () => {
    const logDriver = vi.fn(() => driver);
    const result = await blockLogsResult(
      logsProject(undefined),
      asProjectId("p"),
      input,
      logDriver,
    );
    expect(refusalCodeOf(result)).toBe("no-outputs");
    expect(logDriver).not.toHaveBeenCalled();
  });

  test("outputs without a log handle are refused with no-logs; no log is read", async () => {
    const logDriver = vi.fn(() => driver);
    const result = await blockLogsResult(
      logsProject({ table: { ok: true, value: { rows: 3 } } }),
      asProjectId("p"),
      input,
      logDriver,
    );
    expect(refusalCodeOf(result)).toBe("no-logs");
    expect(logDriver).not.toHaveBeenCalled();
  });
});
