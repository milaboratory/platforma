import type { PoolColumn, PoolTable } from "@milaboratories/pl-middle-layer";
import {
  asBlockId,
  createColumnDiscoveredId,
  createGlobalPObjectId,
  type AxisSpec,
  type ColumnUniversalId,
  type PColumnSpec,
  type PTableColumnSpec,
  type PTableDefV2,
  type ProjectId,
} from "@milaboratories/pl-model-common";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { AgentTables } from "../agent-tables";
import {
  createTableDef,
  createTableResult,
  tableFilterInput,
  tableSortInput,
  TableRequestError,
  type PoolTableComputable,
  type TableColumnLookup,
  type TableDriver,
  type TableProject,
  type TableRequest,
} from "./agent-tables";
import { queryTableResult, type DataQueryDriver } from "./data-query";
import { asPTableHandle, columnIdInput } from "./ids";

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
    exportName: name,
    producedBy: asBlockId(blockId),
    spec,
  };
}

const READS = column("qc", "reads", [SAMPLE], "Reads");
const QUALITY = column("qc", "quality", [SAMPLE], "Quality");
const COUNT = column("clones", "count", [SAMPLE, CLONE], "Count");
const OTHER = column("other", "other", [{ name: "sample", type: "String", domain: { d: "x" } }]);
const POOL = [READS, QUALITY, COUNT, OTHER];

// A column of a second block with the same spec as READS: the pool listing leaves it out.
const HIDDEN = column("qc2", "reads", [SAMPLE], "Reads");

// `description` is over `donor`, which a linker column maps to `sample`; the discovered id of
// `description` reached through the linker joins onto columns over `sample`.
const DONOR: AxisSpec = { name: "donor", type: "String" };
const LINK = column("meta", "link", [SAMPLE, DONOR]);
const DESCRIPTION = column("meta", "description", [DONOR], "Description");
const DISCOVERED: PoolColumn = {
  columnId: createColumnDiscoveredId({
    column: DESCRIPTION.columnId,
    path: [{ type: "linker", column: LINK.columnId }],
  }),
  exportName: "description",
  path: [LINK.columnId],
  producedBy: DESCRIPTION.producedBy,
  spec: DESCRIPTION.spec,
};

// `regionName` is over `region`, reached from `name` through two linkers: name -> group, then
// group -> region. Each linker join projects out the side it joins on, so the rows of its
// discovered id are over `name`, not over `region`.
const NAME: AxisSpec = { name: "name", type: "String" };
const GROUP: AxisSpec = { name: "group", type: "String" };
const REGION: AxisSpec = { name: "region", type: "String" };
const VALUE = column("t", "value", [NAME], "Value");
const NAME_GROUP = column("t", "nameGroup", [NAME, GROUP]);
const GROUP_REGION = column("t", "groupRegion", [GROUP, REGION]);
const REGION_NAME = column("t", "regionName", [REGION], "Region name");
const REGION_SIZE = column("t", "regionSize", [REGION], "Region size");
const REGION_BY_NAME: PoolColumn = {
  columnId: createColumnDiscoveredId({
    column: REGION_NAME.columnId,
    path: [
      { type: "linker", column: NAME_GROUP.columnId },
      { type: "linker", column: GROUP_REGION.columnId },
    ],
  }),
  exportName: "regionName",
  path: [NAME_GROUP.columnId, GROUP_REGION.columnId],
  producedBy: REGION_NAME.producedBy,
  spec: REGION_NAME.spec,
};

/** Every column the fake project finds by id, those the listing leaves out included. */
const BY_ID = [
  ...POOL,
  HIDDEN,
  LINK,
  DESCRIPTION,
  DISCOVERED,
  VALUE,
  NAME_GROUP,
  GROUP_REGION,
  REGION_NAME,
  REGION_SIZE,
  REGION_BY_NAME,
];
const lookUp = (id: ColumnUniversalId) => BY_ID.find((c) => c.columnId === id);

/** A request over pool columns given whole. */
type Request = Omit<TableRequest, "columns" | "secondary"> & {
  columns: PoolColumn[];
  secondary?: PoolColumn[];
};

/** The definition `create_table` builds for `request`. */
function defineByIds(request: TableRequest, find: TableColumnLookup = lookUp) {
  return createTableDef(request, find);
}

function define(request: Request) {
  return defineByIds({
    ...request,
    columns: request.columns.map((c) => c.columnId),
    secondary: request.secondary?.map((c) => c.columnId),
  });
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

describe("the definition of a table", () => {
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
              input: { type: "axisRef", value: { name: "sample" } },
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
          expression: { type: "axisRef", value: { name: "clone" } },
          ascending: true,
          nullsFirst: true,
        },
      ],
    });
  });

  test("a PlRef object and an escaped id find their column", () => {
    const plRef = columnIdInput.parse({ __isRef: true, blockId: "qc", name: "reads" });
    const escaped = columnIdInput.parse(JSON.stringify(QUALITY.columnId));
    const filter = tableFilterInput.parse({
      type: "isNA",
      column: { column: { __isRef: true, blockId: "qc", name: "quality" } },
    });
    const sort = tableSortInput.parse([{ column: JSON.stringify(READS.columnId) }]);
    const { columns, def } = defineByIds({ columns: [plRef, escaped], filter, sort });
    expect(columns).toEqual([READS, QUALITY]);
    expect(def.query).toMatchObject({
      type: "sort",
      sortBy: [{ expression: { type: "columnRef", value: READS.columnId } }],
      input: {
        type: "filter",
        predicate: { type: "isNull", input: { type: "columnRef", value: QUALITY.columnId } },
      },
    });
  });

  test("a discovered id builds its entry by id and refers to it in filter and sort", () => {
    const id = DISCOVERED.columnId;
    const { def, columns } = define({
      columns: [READS],
      secondary: [DISCOVERED],
      filter: { type: "patternEquals", column: { column: id }, value: "x" },
      sort: [{ column: id }],
    });
    expect(columns).toEqual([READS, DISCOVERED]);
    expect(def.query).toEqual({
      type: "sort",
      input: {
        type: "filter",
        input: {
          type: "outerJoin",
          primary: { entry: { type: "innerJoin", entries: [colEntry(READS)] } },
          secondary: [colEntry(DISCOVERED)],
        },
        predicate: {
          type: "stringEquals",
          input: { type: "columnRef", value: id },
          value: "x",
          caseInsensitive: false,
        },
      },
      sortBy: [
        { expression: { type: "columnRef", value: id }, ascending: true, nullsFirst: false },
      ],
    });
  });

  test("refuses unknown, missing and repeated columns, saying what to do", () => {
    const unknown = createGlobalPObjectId("nope", "x");
    expect(() => defineByIds({ columns: [unknown] })).toThrow(/No column .*nope/);
    expect(refusal({ columns: [{ ...READS, columnId: unknown }] })).toMatch(
      /list_pool_columns again/,
    );
    expect(refusal({ columns: [] })).toMatch(/`columns` is empty/);
    expect(refusal({ columns: [READS], secondary: [READS] })).toMatch(/named twice/);
  });

  test("refuses references to columns outside the table; an axis is a selector for the engine", () => {
    expect(
      refusal({ columns: [READS], filter: { type: "isNA", column: { column: QUALITY.columnId } } }),
    ).toMatch(/is not in the table.*\| Add the column to `secondary`/);
    const { def } = define({
      columns: [READS],
      sort: [{ axis: "sample", domain: { d: "x" }, contextDomain: { side: "b" } }],
    });
    expect(def.query).toMatchObject({
      sortBy: [
        {
          expression: {
            type: "axisRef",
            value: { name: "sample", domain: { d: "x" }, contextDomain: { side: "b" } },
          },
        },
      ],
    });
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
    const c = READS.columnId;
    const ok = tableFilterInput.safeParse({
      type: "or",
      filters: [
        { type: "patternMatchesRegularExpression", column: { axis: "sample" }, value: "^s" },
        { type: "equal", column: { column: c }, x: 1 },
      ],
    });
    expect(ok.success).toBe(true);
    expect(tableFilterInput.safeParse({ type: "topN", column: { column: c }, n: 3 }).success).toBe(
      false,
    );
    expect(tableFilterInput.safeParse({ type: "and", filters: [] }).success).toBe(false);
    expect(
      tableFilterInput.safeParse({
        type: "patternMatchesRegularExpression",
        column: { column: c },
        value: "(",
      }).success,
    ).toBe(false);
    expect(tableSortInput.safeParse([{ column: c, ascending: false }]).success).toBe(true);
    expect(tableSortInput.safeParse([{ index: 1 }]).success).toBe(false);
  });

  test("refuse a column reference that is not a column id", () => {
    const filter = tableFilterInput.safeParse({ type: "isNA", column: { column: "reads" } });
    expect(filter.error?.message).toMatch(/not a column id/);
    expect(tableSortInput.safeParse([{ column: "reads" }]).success).toBe(false);
  });
});

// create_table

/**
 * A project whose pool columns, found by id, are {@link BY_ID}, and whose tables are what `build`
 * says. It has no listing of the pool: create_table looks each column up by its id.
 */
function fakeProject(
  build: () => Promise<PoolTable> = async () => ({ type: "ok", handle: HANDLE }),
) {
  const built: { def: PTableDefV2<ColumnUniversalId>; computable: FakeComputable }[] = [];
  const lookedUp: ColumnUniversalId[][] = [];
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
    getPoolColumnsById: (ids) => {
      lookedUp.push([...ids]);
      return { getValue: async () => ids.map(lookUp) };
    },
    createPoolTable: (def) => {
      const computable = new FakeComputable();
      built.push({ def, computable });
      return computable;
    },
  };
  return { project, built, lookedUp };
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
    expect(tables.use(HANDLE)).toMatchObject({ projectId: PROJECT });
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

  test("a cancelled call says so", async () => {
    const { project } = fakeProject();
    const abort = new AbortController();
    const pending = createTableResult(
      project,
      PROJECT,
      { columns: [READS.columnId] },
      { driver: fakeDriver(never), tables },
      abort.signal,
    );
    abort.abort();
    expect(out(await pending)).toMatch(/^ERROR: \[cancelled\] /);
  });

  test("a column hidden by dedup is used by its id", async () => {
    const { project, built } = fakeProject();
    const result = out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [HIDDEN.columnId] },
        { driver: fakeDriver(async () => 1), tables },
      ),
    );
    expect(result.pTableHandle).toBe(HANDLE);
    expect(built[0].def.query).toEqual({ type: "innerJoin", entries: [colEntry(HIDDEN)] });
  });

  test("names the columns the middle layer refused, with what to do, and keeps nothing", async () => {
    const { project, built } = fakeProject(async () => ({
      type: "refused",
      refused: [
        { columnId: DISCOVERED.columnId, issue: "notReady" },
        { columnId: COUNT.columnId, issue: "noData" },
      ],
    }));
    const result = out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [READS.columnId, COUNT.columnId], secondary: [DISCOVERED.columnId] },
        { driver: fakeDriver(async () => 1), tables },
        undefined,
        (id) => `Block ${id.toUpperCase()}`,
      ),
    );
    expect(result).toMatch(/^ERROR: \[columns-unreadable\] No table was built/);
    expect(result).toMatch(
      /Description .*__isDiscovered.*still being calculated by block Block META/,
    );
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
    expect(result).toMatch(
      /^ERROR: \[table-build-failed\] .*could not be built: axes are incompatible/,
    );
    expect(built[0].computable.resets).toBe(1);
  });

  test("a filter or sort builds the table once, its axes named by selectors", async () => {
    const { project, built } = fakeProject();
    const request = { columns: [DISCOVERED.columnId], sort: [{ axis: "sample" }] };
    const result = out(
      await createTableResult(project, PROJECT, request, {
        driver: fakeDriver(async () => 3),
        tables,
      }),
    );
    expect(result).toMatchObject({ pTableHandle: HANDLE, rows: 3 });
    expect(built.map((b) => b.def.query)).toEqual([
      {
        type: "sort",
        input: { type: "innerJoin", entries: [colEntry(DISCOVERED)] },
        sortBy: [
          {
            expression: { type: "axisRef", value: { name: "sample" } },
            ascending: true,
            nullsFirst: false,
          },
        ],
      },
    ]);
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
    getUniqueValues: async () => {
      throw new Error("not used");
    },
  };
  const input = {
    pTableHandle: HANDLE,
    offset: 0,
    limit: 10,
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
    expect(result).toMatch(/^ERROR: \[column-not-found\] /);
    expect(result).toMatch(/create_table listed the table's columns/);
  });
});
