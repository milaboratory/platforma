import type { PoolColumn } from "@milaboratories/pl-middle-layer";
import { createGlobalPObjectId } from "@milaboratories/pl-model-common";
import { describe, expect, test } from "vitest";
import { columnIdInput } from "./ids";
import {
  createTableDef,
  tableFilterInput,
  tableSortInput,
  TableRequestError,
  type TableColumnLookup,
  type TableRequest,
} from "./table-definition";
import { colEntry, COUNT, DISCOVERED, lookUp, QUALITY, READS } from "../test/pool-columns";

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
