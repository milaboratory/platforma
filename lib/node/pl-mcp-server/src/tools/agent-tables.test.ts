import type { PoolColumn, PoolTable } from "@milaboratories/pl-middle-layer";
import {
  asBlockId,
  createColumnDiscoveredId,
  createGlobalPObjectId,
  getAxisId,
  PFrameDriverError,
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
  createTableJoin,
  createTableResult,
  filterAndSortTable,
  filtersOrSorts,
  goneTableResult,
  tableFilterInput,
  tableSortInput,
  TableRequestError,
  type PoolTableComputable,
  type TableColumnLookup,
  type TableDriver,
  type TableProject,
  type TableRequest,
} from "./agent-tables";
import {
  queryTableResult,
  queryTableToolResult,
  type DataQueryDriver,
  type QueryTableDeps,
} from "./data-query";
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

/** The spec of a join over columns whose rows are over their own axes: those axes, then them. */
function ownAxesSpec(columns: readonly PoolColumn[]): PTableColumnSpec[] {
  const axes = new Map<string, AxisSpec>();
  for (const c of columns) for (const a of c.spec.axesSpec) axes.set(JSON.stringify(a), a);
  return [
    ...[...axes.values()].map((spec): PTableColumnSpec => ({
      type: "axis",
      id: getAxisId(spec),
      spec,
    })),
    ...columns.map((c): PTableColumnSpec => ({ type: "column", id: c.columnId, spec: c.spec })),
  ];
}

/**
 * The definition `create_table` builds for `request`: its join, then, over the join's spec (by
 * default that of columns over their own axes), its filter and sort.
 */
function defineByIds(
  request: TableRequest,
  find: TableColumnLookup = lookUp,
  joinSpec?: PTableColumnSpec[],
) {
  const join = createTableJoin(request, find);
  if (!filtersOrSorts(request)) return join;
  return {
    columns: join.columns,
    def: filterAndSortTable(join, request, joinSpec ?? ownAxesSpec(join.columns)),
  };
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

  test("a column reached through a linker joins through the linker's axes", () => {
    expect(() => define({ columns: [READS], secondary: [DISCOVERED] })).not.toThrow();
    expect(() => define({ columns: [READS, DISCOVERED] })).not.toThrow();
    // The same column as a leaf has no axis in common with `reads`.
    expect(refusal({ columns: [READS], secondary: [DESCRIPTION] })).toMatch(
      /Secondary columns .*Description.* share no axis with the primary/,
    );
    // Nor does the discovered one with a column over `donor`: the linker join projects it out.
    expect(refusal({ columns: [DISCOVERED, DESCRIPTION] })).toMatch(/share no axis/);
  });

  test("a column reached through linkers joins on the axes its rows are over, not its spec's", () => {
    // Over `name` through two linkers.
    expect(() => define({ columns: [VALUE], secondary: [REGION_BY_NAME] })).not.toThrow();
    expect(() => define({ columns: [VALUE, REGION_BY_NAME] })).not.toThrow();
    // Not over `region`, though its spec and its second linker are.
    expect(refusal({ columns: [REGION_SIZE], secondary: [REGION_BY_NAME] })).toMatch(
      /Secondary columns .*Region name.* share no axis with the primary columns[\s\S]*rows of Region name .*, reached through linker columns, are over name \(String\)\./,
    );
    expect(refusal({ columns: [REGION_BY_NAME, REGION_SIZE] })).toMatch(
      /These columns share no axis .*Region name.*: Region size/,
    );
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
    const withTwo = (id: ColumnUniversalId) =>
      id === twoSamples.columnId ? twoSamples : lookUp(id);
    const ambiguous = () =>
      defineByIds({ columns: [twoSamples.columnId], sort: [{ axis: "sample" }] }, withTwo);
    expect(ambiguous).toThrow(/2 axes "sample"/);
    expect(() =>
      defineByIds(
        { columns: [twoSamples.columnId], sort: [{ axis: "sample", domain: { d: "x" } }] },
        withTwo,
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

  test("a cancelled call building a table another call answered leaves it open", async () => {
    const { project, built } = fakeProject();
    const request = { columns: [READS.columnId] };
    out(
      await createTableResult(project, PROJECT, request, {
        driver: fakeDriver(async () => 1),
        tables,
      }),
    );
    const abort = new AbortController();
    const pending = createTableResult(
      project,
      PROJECT,
      request,
      { driver: fakeDriver(never), tables },
      abort.signal,
    );
    abort.abort();
    expect(out(await pending)).toMatch(/cancelled/);
    expect(tables.use(HANDLE)).toMatchObject({ type: "live", projectId: PROJECT });
    // The cancelled build replaced the first one's reference; the table lives on in it.
    expect(built.map((b) => b.computable.resets)).toEqual([1, 0]);
  });

  test("a call that fails to read the columns of a table another call answered leaves it open", async () => {
    const { project } = fakeProject();
    const request = { columns: [READS.columnId] };
    out(
      await createTableResult(project, PROJECT, request, {
        driver: fakeDriver(async () => 1),
        tables,
      }),
    );
    const failing: TableDriver = {
      getSpec: async () => {
        throw new Error("driver went away");
      },
      getShape: async () => ({ columns: 2, rows: 1 }),
    };
    expect(
      out(await createTableResult(project, PROJECT, request, { driver: failing, tables })),
    ).toMatch(/Reading the columns of the new table failed/);
    expect(tables.use(HANDLE)).toMatchObject({ type: "live" });
  });

  test("a table released while its columns are read is not answered as live", async () => {
    const { project } = fakeProject();
    const releasing: TableDriver = {
      getSpec: async () => {
        // The server lets go of the project meanwhile.
        tables.releaseProject(PROJECT);
        return SPEC;
      },
      getShape: async () => ({ columns: 2, rows: 1 }),
    };
    const result = out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [READS.columnId] },
        { driver: releasing, tables },
      ),
    );
    expect(result).toMatch(/released with its project.*create_table again/s);
    expect(tables.size).toBe(0);
  });

  test("a table built across a change of connection is not kept", async () => {
    const { project, built } = fakeProject(async () => {
      // The server changes its middle layer while the table is built.
      tables.releaseAll();
      return { type: "ok", handle: HANDLE };
    });
    const result = out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [READS.columnId] },
        { driver: fakeDriver(async () => 1), tables },
      ),
    );
    expect(result).toMatch(/changed its connection.*create_table again/s);
    expect(tables.size).toBe(0);
    expect(built[0].computable.resets).toBe(1);
  });

  test("the generation the call took at its start decides, not the one when it builds", async () => {
    const generation = tables.generation;
    tables.releaseAll();
    const { project, built } = fakeProject();
    const result = out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [READS.columnId] },
        { driver: fakeDriver(async () => 1), tables, generation },
      ),
    );
    expect(result).toMatch(/changed its connection/);
    expect(built[0].computable.resets).toBe(1);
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

  test("looks up the linkers of a discovered column, and builds it by its id", async () => {
    const { project, built, lookedUp } = fakeProject();
    out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [READS.columnId], secondary: [DISCOVERED.columnId] },
        { driver: fakeDriver(async () => 1), tables },
      ),
    );
    expect(lookedUp).toEqual([[READS.columnId, DISCOVERED.columnId], [LINK.columnId]]);
    expect(built[0].def.query).toMatchObject({ secondary: [colEntry(DISCOVERED)] });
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
    expect(result).toMatch(/No table was built/);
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

  /**
   * A project whose first build is the join (handle {@link JOIN}) and second the whole table
   * ({@link HANDLE}), and a driver that gives `joinSpec` for the join.
   */
  function joinFirst(joinSpec: PTableColumnSpec[]) {
    const JOIN = asPTableHandle("d".repeat(64));
    let builds = 0;
    const fake = fakeProject(async () => ({ type: "ok", handle: builds++ === 0 ? JOIN : HANDLE }));
    const driver: TableDriver = {
      getSpec: async (h) => (h === JOIN ? joinSpec : SPEC),
      getShape: async () => ({ columns: 2, rows: 3 }),
    };
    return { ...fake, driver };
  }

  test("a sort refers to the axes a discovered column's linker gives its rows", async () => {
    // `description` is over `donor`; reached through the linker, its rows are over `sample`.
    const joinSpec: PTableColumnSpec[] = [
      { type: "axis", id: getAxisId(SAMPLE), spec: SAMPLE },
      { type: "column", id: DISCOVERED.columnId, spec: DESCRIPTION.spec },
    ];
    const { project, built, driver } = joinFirst(joinSpec);
    const request = { columns: [DISCOVERED.columnId], sort: [{ axis: "sample" }] };
    const result = out(await createTableResult(project, PROJECT, request, { driver, tables }));
    expect(result).toMatchObject({ pTableHandle: HANDLE, rows: 3 });
    expect(built.map((b) => b.def.query.type)).toEqual(["innerJoin", "sort"]);
    expect(built[1].def.query).toEqual({
      type: "sort",
      input: built[0].def.query,
      sortBy: [
        {
          expression: { type: "axisRef", value: { name: "sample", type: "String" } },
          ascending: true,
          nullsFirst: false,
        },
      ],
    });
    // The join was built for its axes only; the table is kept.
    expect(built.map((b) => b.computable.resets)).toEqual([1, 0]);
    expect(tables.isOpenIn(HANDLE, PROJECT)).toBe(true);

    // The leaf's own axis is not one the table has.
    const { project: again, built: builtAgain, driver: driverAgain } = joinFirst(joinSpec);
    const refused = out(
      await createTableResult(
        again,
        PROJECT,
        { columns: [DISCOVERED.columnId], sort: [{ axis: "donor" }] },
        { driver: driverAgain, tables },
      ),
    );
    expect(refused).toMatch(/no axis "donor".*Its axes: sample \(String\)\./s);
    expect(builtAgain.map((b) => b.computable.resets)).toEqual([1]);
  });

  test("axes that differ only in their context domain stay apart in a reference", async () => {
    const side = (s: string): AxisSpec => ({
      name: "g",
      type: "String",
      contextDomain: { side: s },
    });
    const pair = column("pairs", "pair", [side("a"), side("b")]);
    const withPair = (id: ColumnUniversalId) => (id === pair.columnId ? pair : lookUp(id));
    const joinSpec: PTableColumnSpec[] = [
      { type: "axis", id: getAxisId(side("a")), spec: side("a") },
      { type: "axis", id: getAxisId(side("b")), spec: side("b") },
      { type: "column", id: pair.columnId, spec: pair.spec },
    ];
    const create = async (sort: TableRequest["sort"]) => {
      const { project, built, driver } = joinFirst(joinSpec);
      const withPairs: TableProject = {
        ...project,
        getPoolColumnsById: (ids) => ({ getValue: async () => ids.map(withPair) }),
      };
      const result = out(
        await createTableResult(
          withPairs,
          PROJECT,
          { columns: [pair.columnId], sort },
          { driver, tables },
        ),
      );
      return { result, built };
    };

    const ambiguous = await create([{ axis: "g" }]);
    expect(ambiguous.result).toMatch(
      /2 axes "g": g \(String, contextDomain \{"side":"a"\}\); g \(String, contextDomain \{"side":"b"\}\).*Add `domain` or `contextDomain`/s,
    );
    const chosen = await create([{ axis: "g", contextDomain: { side: "b" } }]);
    expect(chosen.result).toMatchObject({ pTableHandle: HANDLE });
    expect(chosen.built[1].def.query).toMatchObject({
      sortBy: [
        {
          expression: {
            type: "axisRef",
            value: { name: "g", type: "String", contextDomain: { side: "b" } },
          },
        },
      ],
    });
    // The input takes `contextDomain` in a reference.
    expect(tableSortInput.safeParse([{ axis: "g", contextDomain: { side: "b" } }]).success).toBe(
      true,
    );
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

  describe("queryTableToolResult", () => {
    const OTHER_PROJECT = "p2" as ProjectId;
    let tables: AgentTables;
    let held: string[];

    /** A table the registry keeps, which counts nothing. */
    const kept = { resetState: () => {}, isChanged: () => false };

    /**
     * What query_table works with: `owner` is the loaded project whose block outputs carried the
     * handle; `knows` whether the driver knows the handle; `beforeHold` runs as the hold is taken.
     */
    function deps(
      options: { owner?: ProjectId; knows?: boolean; beforeHold?: () => void } = {},
    ): QueryTableDeps {
      const reads: DataQueryDriver = {
        ...driver,
        getSpec: async (h) => {
          held.push("read");
          if (options.knows === false) throw new PFrameDriverError("Invalid PTable handle");
          return await driver.getSpec(h);
        },
      };
      return {
        driver: reads,
        tables,
        holdProject: async (projectId, fn) => {
          options.beforeHold?.();
          held.push(`project ${projectId}`);
          return await fn();
        },
        withHandleOwner: async (_handle, fn) => {
          if (options.owner !== undefined) held.push(`owner ${options.owner}`);
          return await fn(options.owner);
        },
      };
    }

    beforeEach(() => {
      tables = new AgentTables({ idleMs: 180_000, maxTables: 4 });
      held = [];
    });

    afterEach(() => {
      tables.releaseAll();
    });

    test("reads a live table holding its project", async () => {
      tables.add(PROJECT, HANDLE, kept);
      expect(out(await queryTableToolResult(deps(), input))).toMatchObject({ rows: [["s1", 3]] });
      expect(held).toEqual([`project ${PROJECT}`, "read"]);
    });

    test("a table that went is read through a block whose table has the same handle", async () => {
      tables.add(PROJECT, HANDLE, kept);
      tables.drop(HANDLE);
      const result = out(await queryTableToolResult(deps({ owner: OTHER_PROJECT }), input));
      expect(result).toMatchObject({ rows: [["s1", 3]] });
      expect(result.stale).toBeUndefined();
      expect(held).toEqual([`owner ${OTHER_PROJECT}`, "read"]);
    });

    test("a table that went says why when the driver does not know the handle", async () => {
      tables.add(PROJECT, HANDLE, kept);
      tables.drop(HANDLE);
      expect(
        out(await queryTableToolResult(deps({ owner: OTHER_PROJECT, knows: false }), input)),
      ).toMatch(/was dropped with drop_table.*create_table again/s);
    });

    test("a table that went says why, without a read, when no block that has it is loaded", async () => {
      tables.add(PROJECT, HANDLE, kept);
      tables.drop(HANDLE);
      expect(out(await queryTableToolResult(deps(), input))).toMatch(/was dropped with drop_table/);
      expect(held).toEqual([]);
    });

    test("a table that goes between the lookup and the hold is not read as live", async () => {
      tables.add(PROJECT, HANDLE, kept);
      const result = out(
        await queryTableToolResult(deps({ beforeHold: () => tables.drop(HANDLE) }), input),
      );
      expect(result).toMatch(/was dropped with drop_table/);
      expect(held).toEqual([`project ${PROJECT}`]);
    });

    test("a table being read stays while other tables are built, until the read ends", async () => {
      tables.add(PROJECT, HANDLE, kept);
      const known = (h: string) => tables.lookUp(asPTableHandle(h)).type === "live";
      const reads: QueryTableDeps = {
        ...deps(),
        driver: {
          ...driver,
          getShape: async (h, signal) => {
            // Other calls build as many tables as the cap holds while the rows are counted.
            for (let i = 1; i <= 4; i++)
              tables.add(PROJECT, asPTableHandle(i.toString(16).padStart(64, "0")), kept);
            return await driver.getShape(h, signal);
          },
          getData: async (h, ...rest) => {
            if (!known(h)) throw new PFrameDriverError("Invalid PTable handle");
            return await driver.getData(h, ...rest);
          },
        },
      };
      expect(out(await queryTableToolResult(reads, input))).toMatchObject({ rows: [["s1", 3]] });
      // The read was the latest use: the cap takes the oldest of the others once it ends.
      expect(tables.lookUp(HANDLE)).toMatchObject({ type: "live" });
      expect(tables.size).toBe(4);
    });

    test("an unknown handle is read through a block that has it, with the block hints", async () => {
      expect(out(await queryTableToolResult(deps({ knows: false }), input))).toMatch(
        /not valid.*get_block_outputs again/s,
      );
    });
  });
});
