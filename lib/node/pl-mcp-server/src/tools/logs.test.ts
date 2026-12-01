import { describe, expect, test } from "vitest";
import { collectLogHandles, logKey } from "./logs";

const READY = (name: string) => `log+ready://log/${name}`;
const LIVE = (name: string) => `log+live://log/${name}`;

describe("collectLogHandles", () => {
  test("finds logs per sample, a log as the value, and logs at any depth", () => {
    const entries = collectLogHandles({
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
    const entries = collectLogHandles({
      align: { ok: true, value: { data: [{ key: ["s1"], value: READY("a") }] } },
      assemble: { ok: true, value: { data: [{ key: ["s1"], value: READY("b") }] } },
    });
    expect(entries.map(logKey)).toEqual(["align/s1", "assemble/s1"]);
  });

  test("passes over failed outputs, data that is not an array and entries that are null", () => {
    const entries = collectLogHandles({
      failed: { ok: false, errors: ["boom"] },
      notArray: { ok: true, value: { data: "text" } },
      nullEntries: { ok: true, value: { data: [null, 7, { key: "s1", value: READY("x") }] } },
      empty: { ok: true, value: null },
      nothing: null,
    });
    // An entry whose key is not an array is still read, by its place.
    expect(entries.map(logKey)).toEqual(["nullEntries/data/2/value"]);
  });
});
