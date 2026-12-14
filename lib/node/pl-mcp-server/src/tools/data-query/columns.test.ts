import type { PoolFrame } from "@milaboratories/pl-middle-layer";
import {
  asProjectId,
  createColumnFilteredId,
  createColumnValueIds,
  stringifyColumnDiscoveredId,
  type ColumnUniversalId,
  type PColumnIdAndSpec,
} from "@milaboratories/pl-model-common";
import { describe, expect, test } from "vitest";
import { asPFrameHandle } from "../ids";
import {
  C1,
  C2,
  C3,
  column,
  COLUMNS,
  extra,
  fakeDriver,
  FILTERED,
  FRAME,
  LEGACY,
  LOCAL_FILTERED,
  out,
} from "../../test/data-query";
import {
  columnValuesResult,
  listColumnsResult,
  poolColumnValuesResult,
  type PoolFrameProject,
} from "./columns";

describe("list_columns", () => {
  test("pages: 100 by default, with the next offset", async () => {
    const { driver } = fakeDriver();
    const page = out(await listColumnsResult(driver, FRAME, {}));
    expect(page).toMatchObject({ total: 154, offset: 0, hasMore: true, nextOffset: 100 });
    expect(page.columns).toHaveLength(100);
    const last = out(await listColumnsResult(driver, FRAME, { offset: 151, limit: 10 }));
    expect(last.columns.map((c: { columnId: string }) => c.columnId)).toEqual([
      extra(147),
      extra(148),
      extra(149),
    ]);
    expect(last.hasMore).toBe(false);
  });

  test("brief by default; full adds specs", async () => {
    const { driver } = fakeDriver();
    const brief = out(await listColumnsResult(driver, FRAME, { limit: 1 }));
    expect(brief.columns[0]).toEqual({
      columnId: C1,
      name: "pl7.app/vdj/sequence",
      valueType: "String",
      label: "CDR3 aa",
      axes: ["sampleId", "chain"],
    });
    const full = out(await listColumnsResult(driver, FRAME, { limit: 1, detail: "full" }));
    expect(full.columns[0].annotations).toEqual({ "pl7.app/label": "CDR3 aa" });
    expect(full.columns[0].axes[0]).toEqual({ name: "sampleId", type: "String", label: "Sample" });
  });

  test("filters by name or label, value type and annotations, in the server", async () => {
    const { driver } = fakeDriver();
    const byLabel = out(await listColumnsResult(driver, FRAME, { name: "v GENE" }));
    expect(byLabel).toMatchObject({ total: 1, inFrame: 154 });
    expect(byLabel.columns[0].columnId).toBe(C3);
    const strings = out(await listColumnsResult(driver, FRAME, { valueType: "String" }));
    expect(strings.total).toBe(2);
    const anchors = out(
      await listColumnsResult(driver, FRAME, { annotations: { "pl7.app/isAnchor": "true" } }),
    );
    expect(anchors.columns.map((c: { columnId: string }) => c.columnId)).toEqual([C3]);
  });

  test("an unknown handle says how to get a fresh one", async () => {
    const { driver } = fakeDriver();
    expect(out(await listColumnsResult(driver, asPFrameHandle("0".repeat(64)), {}))).toMatch(
      /get_block_outputs/,
    );
  });
});

describe("get_column_values", () => {
  test("values of a column, NA dropped, overflow reported, default limit 100, signal passed", async () => {
    const { driver, calls } = fakeDriver();
    const signal = new AbortController().signal;
    const r = out(await columnValuesResult(driver, { pFrameHandle: FRAME, columnId: C3 }, signal));
    expect(r).toEqual({
      columnId: C3,
      valueType: "String",
      count: 2,
      overflow: true,
      naDropped: 1,
      values: ["IGHV1", "IGHV3"],
      valueIds: createColumnValueIds({ column: C3, values: ["IGHV1", "IGHV3"] }),
    });
    expect(calls.unique[0].request).toEqual({
      columnId: C3,
      filters: [],
      limit: 100,
    });
    expect(calls.unique[0].signal).toBe(signal);
  });

  test("an axis by name, with search as a case-insensitive filter on it; limit clamped", async () => {
    const { driver, calls } = fakeDriver();
    const r = out(
      await columnValuesResult(driver, {
        pFrameHandle: FRAME,
        columnId: C1,
        axis: "sampleId",
        search: "s1",
        limit: 50_000,
      }),
    );
    expect(r.axis).toBe("sampleId");
    expect(r).not.toHaveProperty("valueIds");
    expect(calls.unique[0].request).toEqual({
      columnId: C1,
      axis: { name: "sampleId", type: "String" },
      filters: [
        {
          type: "bySingleColumnV2",
          column: { type: "axis", id: { name: "sampleId", type: "String" } },
          predicate: { operator: "StringIContains", substring: "s1" },
        },
      ],
      limit: 10_000,
    });
  });

  test("an axis by index; a search on a column filters the column", async () => {
    const { driver, calls } = fakeDriver();
    await columnValuesResult(driver, { pFrameHandle: FRAME, columnId: C3, axis: 1 });
    expect(calls.unique[0].request.axis).toEqual({ name: "chain", type: "String" });
    await columnValuesResult(driver, {
      pFrameHandle: FRAME,
      columnId: C3,
      search: "V3",
    });
    expect(calls.unique[1].request.filters[0].column).toEqual({ type: "column", id: C3 });
  });

  test("errors: unknown column, unknown axis, search on numbers, stale handle", async () => {
    const { driver, calls } = fakeDriver();
    expect(
      out(await columnValuesResult(driver, { pFrameHandle: FRAME, columnId: "nope" })),
    ).toMatch(/not in PFrame.*list_columns.*list again/s);
    expect(
      out(
        await columnValuesResult(driver, {
          pFrameHandle: FRAME,
          columnId: C1,
          axis: "x",
        }),
      ),
    ).toMatch(/no axis "x".*0: sampleId, 1: chain/s);
    expect(
      out(
        await columnValuesResult(driver, {
          pFrameHandle: FRAME,
          columnId: C2,
          search: "1",
        }),
      ),
    ).toMatch(/string values; these are Long/);
    expect(
      out(
        await columnValuesResult(driver, {
          pFrameHandle: asPFrameHandle("0".repeat(64)),
          columnId: C1,
        }),
      ),
    ).toMatch(/get_block_outputs/);
    expect(calls.unique).toHaveLength(0);
  });
});

describe("get_column_values: column ids", () => {
  test("an id written another way finds the frame column; the answer gives it as listed", async () => {
    const { driver, calls } = fakeDriver();
    const spaced = JSON.stringify(JSON.parse(C2), null, 1);
    const r = out(await columnValuesResult(driver, { pFrameHandle: FRAME, columnId: spaced }));
    expect(r.columnId).toBe(C2);
    expect(calls.unique[0].request.columnId).toBe(C2);
    const escaped = JSON.stringify(C3);
    expect(
      out(await columnValuesResult(driver, { pFrameHandle: FRAME, columnId: escaped })).columnId,
    ).toBe(C3);
  });

  test("a legacy frame id is found as listed and its values get no valueIds", async () => {
    const { driver, calls } = fakeDriver();
    const r = out(await columnValuesResult(driver, { pFrameHandle: FRAME, columnId: LEGACY }));
    expect(r).toMatchObject({ columnId: LEGACY, values: ["IGHV1", "IGHV3"] });
    expect(r).not.toHaveProperty("valueIds");
    expect(calls.unique[0].request.columnId).toBe(LEGACY);
  });

  test("number values are named by their decimal text", async () => {
    const { driver } = fakeDriver();
    driver.getUniqueValues = async () => ({
      values: { type: "Long", data: BigInt64Array.from([7n, 12n]) },
      overflow: false,
    });
    const r = out(await columnValuesResult(driver, { pFrameHandle: FRAME, columnId: C1 }));
    expect(r.valueIds).toEqual(createColumnValueIds({ column: C1, values: ["7", "12"] }));
  });

  test("a Long past the safe integer range is its exact text, and so is its id", async () => {
    const { driver } = fakeDriver();
    driver.getUniqueValues = async () => ({
      values: { type: "Long", data: BigInt64Array.from([9007199254740993n, 7n]) },
      overflow: false,
    });
    const r = out(await columnValuesResult(driver, { pFrameHandle: FRAME, columnId: C1 }));
    expect(r.values).toEqual(["9007199254740993", 7]);
    expect(r.valueIds).toEqual(
      createColumnValueIds({ column: C1, values: ["9007199254740993", "7"] }),
    );
  });

  test("a column local to the block that made the frame gets no valueIds", async () => {
    const { driver } = fakeDriver();
    const r = out(await columnValuesResult(driver, { pFrameHandle: FRAME, columnId: C2 }));
    expect(r).toMatchObject({ columnId: C2, values: ["IGHV1", "IGHV3"] });
    expect(r).not.toHaveProperty("valueIds");
  });

  test("a rich id gets no valueIds, over a block's export or a local leaf", async () => {
    // Block workflows resolve leaf ids only: a value of a filtered column could not be used.
    const { driver } = fakeDriver();
    driver.listColumns = async () => [
      ...COLUMNS,
      column(FILTERED, "pl7.app/vdj/geneHit", "String"),
      column(LOCAL_FILTERED, "pl7.app/vdj/readCount", "Long"),
    ];
    for (const columnId of [FILTERED, LOCAL_FILTERED]) {
      const r = out(await columnValuesResult(driver, { pFrameHandle: FRAME, columnId }));
      expect(r).toMatchObject({ columnId, values: ["IGHV1", "IGHV3"] });
      expect(r).not.toHaveProperty("valueIds");
    }
  });
});

/**
 * A PFrame listing decoded from the JSON a driver gives back. The listing types its ids as
 * `PObjectId`, but a frame built over rich ids lists them as they are.
 */
function decodeListing(json: string): PColumnIdAndSpec[] {
  return JSON.parse(json);
}

describe("get_column_values: pool mode", () => {
  const PROJECT = asProjectId("project-1");

  /** A project whose pool frames are `frame`: built over {@link FRAME}, or refused. */
  function poolProject(frame: (ids: readonly ColumnUniversalId[]) => PoolFrame) {
    const asked: (readonly ColumnUniversalId[])[] = [];
    const counts = { resets: 0 };
    const project: PoolFrameProject = {
      createPoolFrame: (ids) => {
        asked.push(ids);
        return { getValue: async () => frame(ids), resetState: () => void counts.resets++ };
      },
    };
    return { project, asked, counts };
  }
  const built = (): PoolFrame => ({ type: "ok", handle: FRAME });

  test("reads the values of a pool column from a frame over it, released after", async () => {
    const { driver } = fakeDriver();
    const { project, asked, counts } = poolProject(built);
    const spaced = JSON.stringify(JSON.parse(C1), null, 1);
    const r = out(await poolColumnValuesResult(project, PROJECT, driver, { columnId: spaced }));
    expect(asked).toEqual([[C1]]);
    expect(r).toMatchObject({ columnId: C1, values: ["IGHV1", "IGHV3"] });
    expect(r.valueIds).toEqual(createColumnValueIds({ column: C1, values: ["IGHV1", "IGHV3"] }));
    expect(counts.resets).toBe(1);
  });

  test("a discovered column's values are read by its whole id, and get no valueIds", async () => {
    // Block workflows resolve leaf ids only: a value of a discovered column could not be used.
    const discovered = stringifyColumnDiscoveredId({
      column: C1,
      path: [{ type: "linker", column: C3 }],
    });
    const { driver } = fakeDriver();
    // The frame lists the column by the id it was built with, as the driver's JSON carries it.
    const { spec } = column(C1, "pl7.app/vdj/sequence", "String");
    driver.listColumns = async () =>
      decodeListing(JSON.stringify([{ columnId: discovered, spec }]));
    const { project } = poolProject(built);
    const r = out(await poolColumnValuesResult(project, PROJECT, driver, { columnId: discovered }));
    expect(r).toMatchObject({ columnId: discovered, values: ["IGHV1", "IGHV3"] });
    expect(r).not.toHaveProperty("valueIds");
  });

  test("a column not ready, or filtered, is refused, saying why; the frame is released", async () => {
    const { driver, calls } = fakeDriver();
    const notReady = poolProject((ids) => ({
      type: "refused",
      refused: ids.map((columnId) => ({ columnId, issue: "notReady" })),
    }));
    const waiting = out(
      await poolColumnValuesResult(notReady.project, PROJECT, driver, { columnId: C1 }),
    );
    expect(waiting).toMatch(
      /^ERROR: \[columns-unreadable\] The values cannot be read\.\n.*still being calculated/,
    );
    expect(waiting).toMatch(/await_block_done/);
    expect(notReady.counts.resets).toBe(1);

    const filtered = createColumnFilteredId({ source: C1, axisFilters: [[0, "s1"]] });
    const slicing = poolProject((ids) => ({
      type: "refused",
      refused: ids.map((columnId) => ({ columnId, issue: "filtered" })),
    }));
    const refused = out(
      await poolColumnValuesResult(slicing.project, PROJECT, driver, { columnId: filtered }),
    );
    expect(slicing.asked).toEqual([[filtered]]);
    expect(refused).toMatch(/filters an axis/);
    expect(refused).toMatch(/`source`/);
    expect(calls.unique).toEqual([]);
  });

  test("text that is not a column id is refused before a frame is built", async () => {
    const { driver } = fakeDriver();
    const { project, asked } = poolProject(built);
    const r = out(await poolColumnValuesResult(project, PROJECT, driver, { columnId: "CDR3" }));
    expect(r).toMatch(/^ERROR: \[column-not-found\] CDR3 is not a column id of the result pool/);
    expect(asked).toEqual([]);
  });
});
