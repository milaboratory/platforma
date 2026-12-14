import { describe, expect, test } from "vitest";
import { C1, fakeDriver, FRAME, out, TABLE } from "../../test/data-query";
import { blockOutputsResult, dedupeHandleSummaries } from "./block-outputs";
import type { DataQueryDriver } from "./driver";

describe("get_block_outputs", () => {
  const block = { calculationStatus: "Done", stale: false };
  const outputs = {
    frame: { ok: true, value: FRAME },
    table: { ok: true, value: { a: TABLE, b: TABLE } },
    broken: { ok: false, errors: [{ message: "upstream failed" }] },
    empty: { ok: true, value: undefined },
  };

  test("summaries carry column ids; failed and empty outputs carry their status", async () => {
    const { driver, calls } = fakeDriver();
    const r = out(await blockOutputsResult(outputs, driver, { block, maxColumns: 2 })).outputs;
    // Counting rows would build the whole join of a table: summaries do not.
    expect(calls.getShape).toBe(0);
    expect(r.table.a.rows).toBeUndefined();
    expect(r.table.a.columnCount).toBe(2);
    expect(r.frame.columns[0]).toMatchObject({ columnId: C1, name: "pl7.app/vdj/sequence" });
    expect(r.table.a.columns[1]).toMatchObject({ columnId: C1, index: 1 });
    expect(r.table.b).toEqual({ sameAs: "table.a" });
    expect(r.broken).toMatchObject({ status: "error" });
    expect(r.empty).toEqual({ status: "ok" });
  });

  test("`keys` picks outputs; unknown keys are an error naming the outputs", async () => {
    const { driver } = fakeDriver();
    const r = out(
      await blockOutputsResult(outputs, driver, { block, keys: ["broken"], maxColumns: 2 }),
    ).outputs;
    expect(Object.keys(r)).toEqual(["broken"]);
    expect(
      out(await blockOutputsResult(outputs, driver, { block, keys: ["nope"], maxColumns: 2 })),
    ).toMatch(/no outputs nope.*frame, table, broken, empty/s);
  });

  test("a value that is no handle stays as it is; a driver failure is the call's", async () => {
    const lookalike = "0".repeat(64);
    const { driver } = fakeDriver();
    expect(
      out(
        await blockOutputsResult({ data: { ok: true, value: lookalike } }, driver, {
          block,
          maxColumns: 2,
        }),
      ).outputs.data,
    ).toBe(lookalike);

    const failingSpec: DataQueryDriver = {
      ...driver,
      getSpec: async () => {
        throw new Error("driver crashed");
      },
    };
    await expect(
      blockOutputsResult({ data: { ok: true, value: lookalike } }, failingSpec, {
        block,
        maxColumns: 2,
      }),
    ).rejects.toThrow("driver crashed");
    const failingList: DataQueryDriver = {
      ...driver,
      listColumns: async () => {
        throw new Error("frame read crashed");
      },
    };
    await expect(
      blockOutputsResult({ data: { ok: true, value: lookalike } }, failingList, {
        block,
        maxColumns: 2,
      }),
    ).rejects.toThrow("frame read crashed");
  });

  test("keeps `__proto__` and `constructor` keys of an output's value", async () => {
    const { driver } = fakeDriver();
    const value: unknown = JSON.parse('{"__proto__": {"a": 1}, "constructor": 2}');
    const r = out(
      await blockOutputsResult({ data: { ok: true, value } }, driver, { block, maxColumns: 2 }),
    ).outputs;
    expect(Object.keys(r.data)).toEqual(["__proto__", "constructor"]);
    expect(JSON.stringify(r.data)).toBe('{"__proto__":{"a":1},"constructor":2}');
  });

  test("an output named in `keys` gives its error; unnamed, a note says how to read it", async () => {
    const { driver } = fakeDriver();
    const chain = `${"run failed in a step above\n".repeat(40)}caused by: out of memory`;
    const failed = { ok: false, errors: [{ message: chain }] };
    const named = out(
      await blockOutputsResult({ main: failed, other: failed }, driver, {
        block,
        keys: ["main"],
        maxColumns: 2,
      }),
    ).outputs;
    expect(named).toEqual({ main: { status: "error", error: chain } });
    const all = out(
      await blockOutputsResult({ main: failed, other: failed }, driver, { block, maxColumns: 2 }),
    ).outputs;
    expect(all.main.error).toBeUndefined();
    expect(all.main.note).toContain('keys: ["main"]');
  });

  test("the result says where the block's run stands, and when its results are stale", async () => {
    const { driver } = fakeDriver();
    const options = { maxColumns: 2 };
    expect(out(await blockOutputsResult(outputs, driver, { ...options, block }))).toMatchObject({
      calculationStatus: "Done",
      stale: false,
    });
    const stale = out(
      await blockOutputsResult(outputs, driver, {
        ...options,
        block: { calculationStatus: "Done", stale: true },
      }),
    );
    expect(stale).toMatchObject({ calculationStatus: "Done", stale: true });
    expect(stale.note).toContain("earlier configuration");
    // A block that has not run is stale by definition; there is nothing earlier to warn about.
    const notRun = out(
      await blockOutputsResult(outputs, driver, {
        ...options,
        block: { calculationStatus: "NotCalculated", stale: true },
      }),
    );
    expect(notRun.note).toBeUndefined();
  });
});

describe("dedupeHandleSummaries", () => {
  const table = (handle: string) => ({ _type: "PTable", handle, columns: [{ index: 0 }] });

  test("a repeated handle is given by the path to its first summary", () => {
    expect(
      dedupeHandleSummaries({
        main: { table: table("h1") },
        alsoMain: table("h1"),
        list: [table("h2"), table("h1"), table("h2")],
        plain: "h1",
      }),
    ).toEqual({
      main: { table: table("h1") },
      alsoMain: { sameAs: "main.table" },
      list: [table("h2"), { sameAs: "main.table" }, { sameAs: "list[0]" }],
      plain: "h1",
    });
  });

  test("two tables of one output, each repeated, stay told apart", () => {
    expect(
      dedupeHandleSummaries({
        "the tables": { counts: table("h1"), "per sample": [table("h2")] },
        again: [table("h2"), { nested: table("h1") }],
      }),
    ).toEqual({
      "the tables": { counts: table("h1"), "per sample": [table("h2")] },
      again: [
        { sameAs: '["the tables"]["per sample"][0]' },
        { nested: { sameAs: '["the tables"].counts' } },
      ],
    });
  });
});
