import type { PoolColumn, PoolTable } from "@milaboratories/pl-middle-layer";
import {
  asBlockId,
  createGlobalPObjectId,
  type AxisSpec,
  type PColumnSpec,
  type PObjectId,
  type PTableColumnSpec,
  type PTableDefV2,
  type ProjectId,
} from "@milaboratories/pl-model-common";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { AgentTables } from "../agent-tables";
import {
  createTableResult,
  goneTableResult,
  createTableDefinition,
  tableFilterInput,
  tableSortInput,
  TableRequestError,
  type PoolTableComputable,
  type TableDriver,
  type TableProject,
  type TableRequest,
} from "./agent-tables";
import { queryTableResult, type DataQueryDriver } from "./data-query";
import { asPTableHandle } from "./ids";

/** The JSON of a tool result, or its error text prefixed with `ERROR: `. */
function out(result: { content: { text: string }[]; isError?: boolean }): any {
  const text = result.content[0].text;
  return result.isError ? `ERROR: ${text}` : JSON.parse(text);
}

const PROJECT = "p1" as ProjectId;
const HANDLE = asPTableHandle("b".repeat(64));

const SAMPLE: AxisSpec = { name: "sample", type: "String" };
const CLONE: AxisSpec = { name: "clone", type: "Long" };

function column(blockId: string, name: string, axes: AxisSpec[], label?: string): PoolColumn {
  const spec: PColumnSpec = {
    kind: "PColumn",
    name,
    valueType: "Double",
    axesSpec: axes,
    ...(label !== undefined ? { annotations: { "pl7.app/label": label } } : {}),
  };
  return {
    columnId: createGlobalPObjectId(blockId, name),
    ref: { __isRef: true, blockId, name },
    producedBy: asBlockId(blockId),
    spec,
  };
}

const READS = column("qc", "reads", [SAMPLE], "Reads");
const QUALITY = column("qc", "quality", [SAMPLE], "Quality");
const COUNT = column("clones", "count", [SAMPLE, CLONE], "Count");
const OTHER = column("other", "other", [{ name: "sample", type: "String", domain: { d: "x" } }]);
const POOL = [READS, QUALITY, COUNT, OTHER];

/** A request over pool columns given whole. */
type Request = Omit<TableRequest, "columns" | "secondary"> & {
  columns: PoolColumn[];
  secondary?: PoolColumn[];
};

function define(request: Request) {
  return createTableDefinition(
    {
      ...request,
      columns: request.columns.map((c) => c.columnId),
      secondary: request.secondary?.map((c) => c.columnId),
    },
    POOL,
  );
}

function refusal(request: Request) {
  try {
    define(request);
  } catch (err) {
    if (err instanceof TableRequestError) return `${err.message} | ${err.hint}`;
    throw err;
  }
  throw new Error("Expected the request to be refused");
}

const colEntry = (c: PoolColumn) => ({ entry: { type: "column", column: c.columnId } });

describe("createTableDefinition", () => {
  test("joins the columns inner by default, as createPTableDefV3 does", () => {
    expect(define({ columns: [READS, COUNT] }).def).toEqual({
      query: { type: "innerJoin", entries: [colEntry(READS), colEntry(COUNT)] },
    });
    expect(define({ columns: [READS], join: "full" }).def.query.type).toBe("fullJoin");
  });

  test("outer-joins secondary columns onto the primary join", () => {
    expect(define({ columns: [COUNT], secondary: [READS] }).def).toEqual({
      query: {
        type: "outerJoin",
        primary: { entry: { type: "innerJoin", entries: [colEntry(COUNT)] } },
        secondary: [colEntry(READS)],
      },
    });
  });

  test("a filter becomes a predicate over column and axis references", () => {
    const { def } = define({
      columns: [READS, QUALITY],
      filter: {
        type: "and",
        filters: [
          { type: "greaterThan", column: { column: READS.columnId }, x: 10 },
          { type: "not", filter: { type: "inSet", column: { axis: "sample" }, value: ["s1"] } },
          {
            type: "lessThanColumn",
            column: { column: QUALITY.columnId },
            rhs: { column: READS.columnId },
          },
        ],
      },
    });
    expect(def.query).toEqual({
      type: "filter",
      input: { type: "innerJoin", entries: [colEntry(READS), colEntry(QUALITY)] },
      predicate: {
        type: "and",
        input: [
          {
            type: "numericComparison",
            operand: "gt",
            left: { type: "columnRef", value: READS.columnId },
            right: { type: "constant", value: 10 },
          },
          {
            type: "not",
            input: {
              type: "isIn",
              input: { type: "axisRef", value: { name: "sample", type: "String" } },
              set: ["s1"],
              negate: false,
            },
          },
          {
            type: "numericComparison",
            operand: "lt",
            left: { type: "columnRef", value: QUALITY.columnId },
            right: { type: "columnRef", value: READS.columnId },
          },
        ],
      },
    });
  });

  test("sort keys come last, ascending and missing values last by default", () => {
    const { def } = define({
      columns: [COUNT],
      sort: [
        { column: COUNT.columnId, ascending: false },
        { axis: "clone", nullsFirst: true },
      ],
    });
    expect(def.query).toEqual({
      type: "sort",
      input: { type: "innerJoin", entries: [colEntry(COUNT)] },
      sortBy: [
        {
          expression: { type: "columnRef", value: COUNT.columnId },
          ascending: false,
          nullsFirst: false,
        },
        {
          expression: { type: "axisRef", value: { name: "clone", type: "Long" } },
          ascending: true,
          nullsFirst: true,
        },
      ],
    });
  });

  test("an id written with other spacing or key order finds its column", () => {
    const respaced = JSON.stringify({ name: "reads", blockId: "qc", __isRef: true }, null, 1);
    const { columns } = createTableDefinition({ columns: [respaced as PObjectId] }, POOL);
    expect(columns).toEqual([READS]);
  });

  test("refuses unknown, missing and repeated columns, saying what to do", () => {
    const unknown = createGlobalPObjectId("nope", "x");
    expect(() => createTableDefinition({ columns: [unknown] }, POOL)).toThrow(/No column .*nope/);
    expect(refusal({ columns: [] })).toMatch(/`columns` is empty/);
    expect(refusal({ columns: [READS], secondary: [READS] })).toMatch(/named twice/);
  });

  test("refuses columns that share no axis, naming the axes that differ", () => {
    expect(refusal({ columns: [READS, OTHER] })).toMatch(
      /share no axis .* sample \(String\) and sample \(String, domain \{"d":"x"\}\).*\| Columns join on their common axes/,
    );
    expect(refusal({ columns: [COUNT], secondary: [OTHER] })).toMatch(
      /Secondary columns .*other.* share no axis with the primary/,
    );
    // Columns connected through a third one join.
    expect(() => define({ columns: [READS, COUNT, QUALITY] })).not.toThrow();
  });

  test("refuses references outside the table and unknown or ambiguous axes", () => {
    expect(
      refusal({ columns: [READS], filter: { type: "isNA", column: { column: QUALITY.columnId } } }),
    ).toMatch(/is not in the table.*\| Add the column to `secondary`/);
    expect(refusal({ columns: [READS], sort: [{ axis: "clone" }] })).toMatch(
      /no axis "clone".*Its axes: sample \(String\)/,
    );
    const twoSamples = column("x", "y", [
      SAMPLE,
      { name: "sample", type: "String", domain: { d: "x" } },
    ]);
    const pool = [...POOL, twoSamples];
    const ambiguous = () =>
      createTableDefinition({ columns: [twoSamples.columnId], sort: [{ axis: "sample" }] }, pool);
    expect(ambiguous).toThrow(/2 axes "sample"/);
    expect(() =>
      createTableDefinition(
        { columns: [twoSamples.columnId], sort: [{ axis: "sample", domain: { d: "x" } }] },
        pool,
      ),
    ).not.toThrow();
  });

  test("refuses a filter over the size limit", () => {
    const leaf = { type: "isNA" as const, column: { column: READS.columnId } };
    expect(
      refusal({
        columns: [READS],
        filter: { type: "or", filters: Array.from({ length: 300 }, () => leaf) },
      }),
    ).toMatch(/301 nodes/);
  });
});

describe("the filter and sort inputs", () => {
  test("take FilterSpec trees and refuse what a query cannot express", () => {
    const ok = tableFilterInput.safeParse({
      type: "or",
      filters: [
        { type: "patternMatchesRegularExpression", column: { axis: "sample" }, value: "^s" },
        { type: "equal", column: { column: "c" }, x: 1 },
      ],
    });
    expect(ok.success).toBe(true);
    expect(
      tableFilterInput.safeParse({ type: "topN", column: { column: "c" }, n: 3 }).success,
    ).toBe(false);
    expect(tableFilterInput.safeParse({ type: "and", filters: [] }).success).toBe(false);
    expect(
      tableFilterInput.safeParse({
        type: "patternMatchesRegularExpression",
        column: { column: "c" },
        value: "(",
      }).success,
    ).toBe(false);
    expect(tableSortInput.safeParse([{ column: "c", ascending: false }]).success).toBe(true);
    expect(tableSortInput.safeParse([{ index: 1 }]).success).toBe(false);
  });
});

// create_table

/** A project whose pool is {@link POOL} and whose tables are what `build` says. */
function fakeProject(
  build: () => Promise<PoolTable> = async () => ({ type: "ok", handle: HANDLE }),
) {
  const built: { def: PTableDefV2<PObjectId>; computable: FakeComputable }[] = [];
  class FakeComputable implements PoolTableComputable {
    resets = 0;
    getValue = build;
    resetState(): void {
      this.resets++;
    }
    isChanged(): boolean {
      return false;
    }
  }
  const project: TableProject = {
    getPoolColumns: () => ({ getValue: async () => ({ columns: POOL, isComplete: true }) }),
    createPoolTable: (def) => {
      const computable = new FakeComputable();
      built.push({ def, computable });
      return computable;
    },
  };
  return { project, built };
}

const SPEC: PTableColumnSpec[] = [
  { type: "axis", id: { name: "sample", type: "String" }, spec: SAMPLE },
  { type: "column", id: READS.columnId, spec: READS.spec },
];

function fakeDriver(shape: (signal?: AbortSignal) => Promise<number>): TableDriver {
  return {
    getSpec: async () => SPEC,
    getShape: async (_h, signal) => ({ columns: 2, rows: await shape(signal) }),
  };
}

/** A row count that never comes, until the signal aborts. */
function never(signal?: AbortSignal): Promise<number> {
  return new Promise((_resolve, reject) => {
    if (signal?.aborted) reject(new Error("aborted"));
    signal?.addEventListener("abort", () => reject(new Error("aborted")));
  });
}

describe("createTableResult", () => {
  let tables: AgentTables;

  beforeEach(() => {
    tables = new AgentTables({ idleMs: 180_000, maxTables: 1 });
  });

  afterEach(() => {
    tables.releaseAll();
  });

  test("builds the table, keeps it and answers its handle, rows and columns", async () => {
    const { project, built } = fakeProject();
    const result = out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [READS.columnId] },
        {
          driver: fakeDriver(async () => 7),
          tables,
        },
      ),
    );
    expect(result).toEqual({
      pTableHandle: HANDLE,
      rows: 7,
      expiresInSec: 180,
      columns: [
        { index: 0, type: "axis", name: "sample" },
        { index: 1, type: "column", name: "reads", label: "Reads", columnId: READS.columnId },
      ],
    });
    expect(built).toHaveLength(1);
    expect(tables.use(HANDLE)).toMatchObject({ type: "live", projectId: PROJECT });
    tables.releaseAll();
    expect(built[0].computable.resets).toBe(1);
  });

  test("answers without the row count when counting takes too long", async () => {
    const { project } = fakeProject();
    const result = out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [READS.columnId] },
        {
          driver: fakeDriver(never),
          tables,
          rowsTimeoutMs: 10,
        },
      ),
    );
    expect(result).toMatchObject({ pTableHandle: HANDLE, rows: null });
    expect(result.note).toMatch(/took too long.*query_table/);
    expect(tables.size).toBe(1);
  });

  test("a cancelled call drops the table it built", async () => {
    const { project, built } = fakeProject();
    const abort = new AbortController();
    const pending = createTableResult(
      project,
      PROJECT,
      { columns: [READS.columnId] },
      { driver: fakeDriver(never), tables },
      abort.signal,
    );
    abort.abort();
    expect(out(await pending)).toMatch(/cancelled/);
    expect(tables.size).toBe(0);
    expect(built[0].computable.resets).toBe(1);
  });

  test("names the columns the middle layer refused, with what to do, and keeps nothing", async () => {
    const { project, built } = fakeProject(async () => ({
      type: "refused",
      refused: [
        { columnId: READS.columnId, issue: "notReady" },
        { columnId: COUNT.columnId, issue: "noData" },
      ],
    }));
    const result = out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [READS.columnId, COUNT.columnId] },
        { driver: fakeDriver(async () => 1), tables },
        undefined,
        (id) => `Block ${id.toUpperCase()}`,
      ),
    );
    expect(result).toMatch(/No table was built/);
    expect(result).toMatch(/Reads .*still being calculated by block Block QC/);
    expect(result).toMatch(/Count .*has no data; block Block CLONES has not run/);
    expect(result).toMatch(/await_block_done.*run_block/s);
    expect(built[0].computable.resets).toBe(1);
    expect(tables.size).toBe(0);
  });

  test("a table the engine refuses is given back, with its error", async () => {
    const { project, built } = fakeProject(async () => {
      throw new Error("axes are incompatible");
    });
    const result = out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [READS.columnId] },
        {
          driver: fakeDriver(async () => 1),
          tables,
        },
      ),
    );
    expect(result).toMatch(/could not be built: axes are incompatible/);
    expect(built[0].computable.resets).toBe(1);
  });

  test("a request refused before building builds nothing", async () => {
    const { project, built } = fakeProject();
    const result = out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [READS.columnId, OTHER.columnId] },
        {
          driver: fakeDriver(async () => 1),
          tables,
        },
      ),
    );
    expect(result).toMatch(/share no axis/);
    expect(built).toEqual([]);
  });

  test("names the tables the cap dropped", async () => {
    const other = asPTableHandle("c".repeat(64));
    const { project } = fakeProject(async () => ({ type: "ok", handle: other }));
    const first = fakeProject();
    await createTableResult(
      first.project,
      PROJECT,
      { columns: [READS.columnId] },
      {
        driver: fakeDriver(async () => 1),
        tables,
      },
    );
    const result = out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [QUALITY.columnId] },
        {
          driver: fakeDriver(async () => 1),
          tables,
        },
      ),
    );
    expect(result.evicted).toEqual([HANDLE]);
    expect(result.evictedNote).toMatch(/least recently used/);
    expect(first.built[0].computable.resets).toBe(1);
    expect(out(goneTableResult(HANDLE, "evicted"))).toMatch(/to make room.*create_table again/s);
  });
});

describe("query_table on a table of the agent's own", () => {
  const driver: DataQueryDriver = {
    getSpec: async () => SPEC,
    getShape: async () => ({ columns: 2, rows: 1 }),
    getData: async () => [
      { type: "String", data: ["s1"], isNA: new Uint8Array(1) },
      { type: "Double", data: new Float64Array([3]), isNA: new Uint8Array(1) },
    ],
    listColumns: async () => [],
    getColumnSpec: async () => null,
    getUniqueValues: async () => {
      throw new Error("not used");
    },
  };
  const input = {
    pTableHandle: HANDLE,
    offset: 0,
    limit: 10,
    maxLimit: 10,
    transformTimeout: 1000,
  };

  test("says when the table is stale, and only then", async () => {
    const stale = out(await queryTableResult(driver, input, undefined, { stale: true }));
    expect(stale).toMatchObject({ stale: true, rows: [["s1", 3]] });
    expect(stale.staleNote).toMatch(/create_table again/);
    const fresh = out(await queryTableResult(driver, input, undefined, { stale: false }));
    expect(fresh.stale).toBeUndefined();
  });

  test("points to create_table for the column indices", async () => {
    const result = out(
      await queryTableResult(driver, { ...input, columns: [5] }, undefined, { stale: false }),
    );
    expect(result).toMatch(/create_table listed the table's columns/);
  });

  test("a read of a table that went says why and to build it again", () => {
    expect(out(goneTableResult(HANDLE, "expired"))).toMatch(
      /expired: nobody read it for 180 s.*create_table again/s,
    );
  });
});
