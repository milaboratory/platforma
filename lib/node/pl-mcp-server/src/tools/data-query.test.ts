import type { PoolFrame } from "@milaboratories/pl-middle-layer";
import {
  asProjectId,
  createColumnFilteredId,
  createColumnValueIds,
  createGlobalPObjectId,
  createLocalPObjectId,
  PFrameDriverError,
  stringifyColumnDiscoveredId,
  type ColumnUniversalId,
  type PColumnIdAndSpec,
  type PColumnSpec,
  type PObjectId,
  type PTableColumnSpec,
  type PTableVector,
  type TableRange,
  type UniqueValuesRequest,
} from "@milaboratories/pl-model-common";
import { asPFrameHandle, asPTableHandle } from "./ids";
import { describe, expect, test } from "vitest";
import {
  blockOutputsResult,
  columnValuesResult,
  type DataQueryDriver,
  listColumnsResult,
  poolColumnValuesResult,
  type PoolFrameProject,
  QUERY_MAX_ROWS,
  queryTableResult,
} from "./data-query";
import { NAMED_OUTPUT_ERRORS_CHARS, OUTPUT_ERROR_CHARS } from "./tokens";

/** The JSON of a tool result, or its error text prefixed with `ERROR: `. */
function out(result: { content: { text: string }[]; isError?: boolean }): any {
  const text = result.content[0].text;
  return result.isError ? `ERROR: ${text}` : JSON.parse(text);
}

const FRAME = asPFrameHandle("f".repeat(64));
const TABLE = asPTableHandle("a".repeat(64));

function column(
  id: PObjectId,
  name: string,
  valueType: PColumnSpec["valueType"],
  annotations: Record<string, string> = {},
): PColumnIdAndSpec {
  return {
    columnId: id,
    spec: {
      kind: "PColumn",
      name,
      valueType,
      annotations,
      axesSpec: [
        { name: "sampleId", type: "String", annotations: { "pl7.app/label": "Sample" } },
        { name: "chain", type: "String" },
      ],
    },
  };
}

const C1 = createGlobalPObjectId("block1", "sequence");
const C2 = createLocalPObjectId(["frame"], "readCount");
const C3 = createGlobalPObjectId("block1", "geneHit");
/** A frame column id of an older block API: not a ColumnUniversalId. */
const LEGACY = `{"axisFilters":[[0,"s1"]],"id":${JSON.stringify(C1)}}` as PObjectId;
/** A frame lists every column id, rich ones too, as a `PObjectId`. */
const listedId = (id: string) => id as PObjectId;
/** Rich frame column ids, over a global leaf and over a local one. */
const FILTERED = listedId(createColumnFilteredId({ source: C3, axisFilters: [[1, "IGH"]] }));
const LOCAL_FILTERED = listedId(createColumnFilteredId({ source: C2, axisFilters: [[1, "IGH"]] }));
const extra = (i: number) => createLocalPObjectId(["extra"], `x${i}`);

const COLUMNS: PColumnIdAndSpec[] = [
  column(C1, "pl7.app/vdj/sequence", "String", { "pl7.app/label": "CDR3 aa" }),
  column(C2, "pl7.app/vdj/readCount", "Long", { "pl7.app/label": "Reads" }),
  column(C3, "pl7.app/vdj/geneHit", "String", {
    "pl7.app/label": "V gene",
    "pl7.app/isAnchor": "true",
  }),
  column(LEGACY, "pl7.app/vdj/sequence", "Long", { "pl7.app/label": "CDR3 aa, sample s1" }),
  ...Array.from({ length: 150 }, (_, i) => column(extra(i), `extra${i}`, "Double")),
];

/** A string vector; `null` items are NA. */
function strings(values: (string | null)[]): PTableVector {
  const isNA = new Uint8Array(Math.ceil(values.length / 8));
  values.forEach((v, i) => {
    if (v === null) isNA[Math.floor(i / 8)] |= 1 << (7 - (i % 8));
  });
  return { type: "String", data: values.map((v) => v ?? ""), isNA };
}

const TABLE_SPEC: PTableColumnSpec[] = [
  { type: "axis", id: { name: "row", type: "Int" }, spec: { name: "row", type: "Int" } },
  {
    type: "column",
    id: C1,
    spec: COLUMNS[0].spec,
  },
];

/** A fake PFrame driver over {@link COLUMNS} and a table of `rows` rows. */
function fakeDriver(options: { rows?: number; failGetData?: boolean; hangShape?: boolean } = {}) {
  const rows = options.rows ?? 25_000;
  const calls = {
    unique: [] as { request: UniqueValuesRequest; signal?: AbortSignal }[],
    getData: [] as { columns: number[]; range: TableRange | undefined }[],
  };
  const unknownHandle = () => new PFrameDriverError("Invalid PFrame handle");
  const driver: DataQueryDriver = {
    listColumns: async (h) => {
      if (h !== FRAME) throw unknownHandle();
      return COLUMNS;
    },
    getUniqueValues: async (_h, request, signal) => {
      calls.unique.push({ request, signal });
      return { values: strings(["IGHV1", null, "IGHV3"]), overflow: true };
    },
    getSpec: async (h) => {
      if (h !== TABLE) throw new PFrameDriverError("Invalid PTable handle");
      return TABLE_SPEC;
    },
    getShape: async (_h, signal) => {
      if (!options.hangShape) return { columns: 2, rows };
      // A shape read that only ends when its signal aborts.
      return await new Promise((_, reject) => {
        if (signal?.aborted) reject(signal.reason);
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    },
    getData: async (_h, columns, range) => {
      calls.getData.push({ columns, range });
      if (options.failGetData) throw new Error("engine exploded");
      const length = range?.length ?? rows;
      return columns.map((): PTableVector => ({
        type: "Int",
        data: Int32Array.from({ length }, (_, i) => (range?.offset ?? 0) + i),
      }));
    },
  };
  return { driver, calls };
}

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
    expect(waiting).toMatch(/^ERROR: The values cannot be read\.\n.*still being calculated/);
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
    expect(r).toMatch(/^ERROR: CDR3 is not a column id of the result pool/);
    expect(asked).toEqual([]);
  });
});

describe("query_table", () => {
  const base = {
    pTableHandle: TABLE,
    offset: 0,
    limit: 50,
    maxLimit: 1000,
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

  test("the row cap is 10000 whatever maxLimit says", async () => {
    const { driver, calls } = fakeDriver();
    const r = out(
      await queryTableResult(driver, { ...base, columns: [0], limit: 50_000, maxLimit: 50_000 }),
    );
    expect(calls.getData[0].range).toEqual({ offset: 0, length: QUERY_MAX_ROWS });
    // 10000 rows are over the result size limit: the answer is their outline.
    expect(r.resultTooLarge).toBe(true);
    const counted = out(
      await queryTableResult(driver, {
        ...base,
        columns: [0],
        limit: 50_000,
        maxLimit: 50_000,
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
    expect(r).toMatch(/^ERROR: Reading rows 0 to 50 of columns \[0, 1\] failed: engine exploded/);
    expect(r).toContain("Hint:");
  });

  test("a slow shape read ends when the request is aborted", async () => {
    const { driver, calls } = fakeDriver({ hangShape: true });
    const controller = new AbortController();
    const pending = queryTableResult(driver, base, controller.signal);
    setTimeout(() => controller.abort(new Error("cancelled")), 10);
    const r = out(await pending);
    expect(r).toMatch(/^ERROR: Reading the size of the table failed: cancelled/);
    expect(r).toContain("took too long or was cancelled");
    expect(calls.getData).toHaveLength(0);
  });

  test("column indices out of range are refused before reading", async () => {
    const { driver, calls } = fakeDriver();
    expect(out(await queryTableResult(driver, { ...base, columns: [0, 5] }))).toMatch(
      /No columns 5: the table has columns 0 to 1/,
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
      /^ERROR: `columns` is empty/,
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

describe("get_block_outputs", () => {
  const block = { calculationStatus: "Done", stale: false };
  const outputs = {
    frame: { ok: true, value: FRAME },
    table: { ok: true, value: { a: TABLE, b: TABLE } },
    broken: { ok: false, errors: [{ message: "upstream failed" }] },
    empty: { ok: true, value: undefined },
  };

  test("summaries carry column ids; failed and empty outputs carry their status", async () => {
    const { driver } = fakeDriver();
    const r = out(
      await blockOutputsResult(outputs, driver, { block, maxColumns: 2, resolveHandles: "full" }),
    ).outputs;
    expect(r.frame.columns[0]).toMatchObject({ columnId: C1, name: "pl7.app/vdj/sequence" });
    expect(r.table.a.columns[1]).toMatchObject({ columnId: C1, index: 1 });
    expect(r.table.b).toEqual({ sameAs: "table.a" });
    expect(r.broken).toEqual({ ok: false, status: "error", error: "upstream failed" });
    expect(r.empty).toEqual({ ok: true, status: "ok" });
  });

  test("`keys` picks outputs; unknown keys are an error naming the outputs", async () => {
    const { driver } = fakeDriver();
    const r = out(
      await blockOutputsResult(outputs, driver, {
        block,
        keys: ["broken"],
        maxColumns: 2,
        resolveHandles: "full",
      }),
    ).outputs;
    expect(Object.keys(r)).toEqual(["broken"]);
    expect(
      out(
        await blockOutputsResult(outputs, driver, {
          block,
          keys: ["nope"],
          maxColumns: 2,
          resolveHandles: "full",
        }),
      ),
    ).toMatch(/no outputs nope.*frame, table, broken, empty/s);
  });

  test("the table's size is read with the request's signal", async () => {
    const { driver } = fakeDriver();
    const signals: (AbortSignal | undefined)[] = [];
    const getShape = driver.getShape;
    driver.getShape = async (h, signal) => {
      signals.push(signal);
      return await getShape(h, signal);
    };
    const signal = new AbortController().signal;
    await blockOutputsResult(
      outputs,
      driver,
      { block, maxColumns: 2, resolveHandles: "full" },
      signal,
    );
    expect(signals.length).toBeGreaterThan(0);
    expect(signals.every((s) => s === signal)).toBe(true);
  });

  test("keeps `__proto__` and `constructor` keys of an output's value", async () => {
    const { driver } = fakeDriver();
    const value: unknown = JSON.parse('{"__proto__": {"a": 1}, "constructor": 2}');
    const r = out(
      await blockOutputsResult({ data: { ok: true, value } }, driver, {
        block,
        maxColumns: 2,
        resolveHandles: "full",
      }),
    ).outputs;
    expect(Object.keys(r.data)).toEqual(["__proto__", "constructor"]);
    expect(JSON.stringify(r.data)).toBe('{"__proto__":{"a":1},"constructor":2}');
  });

  test("an output named in `keys` gives its error whole; unnamed, it is cut short", async () => {
    const { driver } = fakeDriver();
    const chain = `${"run failed in a step above\n".repeat(40)}caused by: out of memory`;
    const failed = { ok: false, errors: [{ message: chain }] };
    const named = out(
      await blockOutputsResult({ main: failed, other: failed }, driver, {
        block,
        keys: ["main"],
        maxColumns: 2,
        resolveHandles: "full",
      }),
    ).outputs;
    expect(named).toEqual({ main: { ok: false, status: "error", error: chain } });
    const all = out(
      await blockOutputsResult({ main: failed, other: failed }, driver, {
        block,
        maxColumns: 2,
        resolveHandles: "full",
      }),
    ).outputs;
    expect(all.main.error).toHaveLength(OUTPUT_ERROR_CHARS);
    expect(all.main.error).not.toContain("out of memory");
  });

  test("named errors over the budget share it, each keeping its end", async () => {
    const { driver } = fakeDriver();
    const long = { ok: false, errors: [{ message: `${"x".repeat(30_000)} root cause` }] };
    const r = out(
      await blockOutputsResult({ a: long, b: long }, driver, {
        block,
        keys: ["a", "b"],
        maxColumns: 2,
        resolveHandles: "full",
      }),
    ).outputs;
    for (const key of ["a", "b"]) {
      expect(r[key].error).toHaveLength(NAMED_OUTPUT_ERRORS_CHARS / 2);
      expect(r[key].error.endsWith("x root cause")).toBe(true);
    }
  });

  test("`resolveHandles: none` leaves handles as they are", async () => {
    const { driver } = fakeDriver();
    const r = out(
      await blockOutputsResult(outputs, driver, { block, maxColumns: 2, resolveHandles: "none" }),
    ).outputs;
    expect(r.frame).toBe(FRAME);
    expect(r.table).toEqual({ a: TABLE, b: TABLE });
  });

  test("the result says where the block's run stands, and when its results are stale", async () => {
    const { driver } = fakeDriver();
    const options = { maxColumns: 2, resolveHandles: "none" as const };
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
