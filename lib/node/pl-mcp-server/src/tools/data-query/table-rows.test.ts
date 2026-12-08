import type { PTableVector } from "@milaboratories/pl-model-common";
import { describe, expect, test } from "vitest";
import { C1, fakeDriver, out, TABLE } from "../../test/data-query";
import { QUERY_MAX_ROWS, queryTableResult } from "./table-rows";

describe("query_table", () => {
  const base = {
    pTableHandle: TABLE,
    offset: 0,
    limit: 50,
    transformTimeout: 5000,
  };

  test("total rows, hasMore and the next offset", async () => {
    const { driver } = fakeDriver({ rows: 120 });
    const r = out(await queryTableResult(driver, { ...base, offset: 100 }));
    expect(r).toMatchObject({ offset: 100, rowCount: 20, totalRows: 120, hasMore: false });
    // Headers name a column by its id, as a block or a table refers to it; an axis has none.
    expect(r.columns[1]).toMatchObject({ index: 1, type: "column", columnId: C1 });
    expect(r.columns[0]).not.toHaveProperty("columnId");
    const first = out(await queryTableResult(driver, base));
    expect(first).toMatchObject({ rowCount: 50, totalRows: 120, hasMore: true, nextOffset: 50 });
  });

  test("the row cap is 10000 whatever limit says", async () => {
    const { driver, calls } = fakeDriver();
    const r = out(await queryTableResult(driver, { ...base, columns: [0], limit: 50_000 }));
    expect(calls.getData[0].range).toEqual({ offset: 0, length: QUERY_MAX_ROWS });
    // 10000 rows are over the result size limit: the answer is their outline.
    expect(r.resultTooLarge).toBe(true);
    const counted = out(
      await queryTableResult(driver, {
        ...base,
        columns: [0],
        limit: 50_000,
        transform: "({ rowCount, totalRows })",
      }),
    );
    expect(counted).toEqual({ rowCount: QUERY_MAX_ROWS, totalRows: 25_000 });
  });

  test("an offset past the end reads nothing", async () => {
    const { driver, calls } = fakeDriver({ rows: 10 });
    const r = out(await queryTableResult(driver, { ...base, offset: 50 }));
    expect(r).toMatchObject({ rowCount: 0, totalRows: 10, hasMore: false, rows: [] });
    expect(calls.getData).toHaveLength(0);
  });

  test("a failed read is an error result with a next step", async () => {
    const { driver } = fakeDriver({ failGetData: true });
    const r = out(await queryTableResult(driver, base));
    expect(r).toMatch(
      /^ERROR: \[read-failed\] Reading rows 0 to 50 of columns \[0, 1\] failed: engine exploded/,
    );
    expect(r).toContain("Hint:");
  });

  test("a slow shape read ends when the request is aborted", async () => {
    const { driver, calls } = fakeDriver({ hangShape: true });
    const controller = new AbortController();
    const pending = queryTableResult(driver, base, controller.signal);
    setTimeout(() => controller.abort(new Error("cancelled")), 10);
    const r = out(await pending);
    expect(r).toMatch(/^ERROR: \[read-stopped\] Reading the size of the table failed: cancelled/);
    expect(r).toContain("took too long or was cancelled");
    expect(calls.getData).toHaveLength(0);
  });

  test("column indices out of range are refused before reading", async () => {
    const { driver, calls } = fakeDriver();
    expect(out(await queryTableResult(driver, { ...base, columns: [0, 5] }))).toMatch(
      /^ERROR: \[column-not-found\] No columns 5: the table has columns 0 to 1/,
    );
    expect(calls.getData).toHaveLength(0);
  });

  test("a binary column gives each value's size, with a note, instead of failing the call", async () => {
    const { driver } = fakeDriver({ rows: 3 });
    const bytes: PTableVector = {
      type: "Bytes",
      data: [new Uint8Array(4), null, new Uint8Array(10)],
    };
    driver.getData = async (_h, columns) =>
      columns.map((c): PTableVector =>
        c === 1 ? bytes : { type: "Int", data: Int32Array.of(0, 1, 2) },
      );
    const r = out(await queryTableResult(driver, base));
    expect(r.rows).toEqual([
      [0, { bytes: 4 }],
      [1, null],
      [2, { bytes: 10 }],
    ]);
    expect(r.note).toContain("Columns 1 hold binary values");
  });

  test("an empty `columns` is refused: there would be no next page to read", async () => {
    const { driver, calls } = fakeDriver();
    expect(out(await queryTableResult(driver, { ...base, columns: [] }))).toMatch(
      /^ERROR: \[invalid-arguments\] `columns` is empty/,
    );
    expect(calls.getData).toHaveLength(0);
  });

  test("transform sees totalRows", async () => {
    const { driver } = fakeDriver({ rows: 7 });
    expect(
      out(await queryTableResult(driver, { ...base, transform: "totalRows - rowCount" })),
    ).toBe(0);
  });
});
