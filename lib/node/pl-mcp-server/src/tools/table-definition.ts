import type { PoolColumn } from "@milaboratories/pl-middle-layer";
import {
  isBooleanExpression,
  type ColumnUniversalId,
  type FilterSpec,
  type FilterSpecLeaf,
  type PTableDefV2,
  type SpecQuery,
  type SpecQueryExpression,
} from "@milaboratories/pl-model-common";
import { filterSpecToSpecQueryExpr, type QueryColumnId } from "@platforma-sdk/model";
import { z } from "zod";
import { columnIdInput } from "./ids";
import { regexText } from "./result-pool";

/** The most nodes (leaves and `and`/`or`/`not`) one filter has. */
export const MAX_FILTER_NODES = 200;
/** The most sort keys one table has. */
export const MAX_SORT_KEYS = 16;

// The definition an agent gives

/**
 * A column of the table by its pool id, or one of its axes by name (and domain or context domain,
 * when needed).
 */
export type TableColumnRef =
  | { column: ColumnUniversalId }
  | { axis: string; domain?: Record<string, string>; contextDomain?: Record<string, string> };

/** A leaf of a table filter: the `FilterSpec` leaves a query expression can express. */
export type TableFilterLeaf = Exclude<
  FilterSpecLeaf<TableColumnRef>,
  { type: undefined | "topN" | "bottomN" | "ifNa" }
>;

/** A table filter: the `FilterSpec` tree of table filters, its column references by id or name. */
export type TableFilter = FilterSpec<TableFilterLeaf>;

/** One sort key of a table. Default: ascending, missing values last. */
export type TableSortKey = TableColumnRef & { ascending?: boolean; nullsFirst?: boolean };

/** What `create_table` builds a table from. */
export interface TableRequest {
  /** Pool column ids, joined by {@link join}. */
  columns: ColumnUniversalId[];
  /** Pool column ids joined onto the primary columns: every primary row stays. */
  secondary?: ColumnUniversalId[];
  join?: "inner" | "full";
  filter?: TableFilter;
  sort?: TableSortKey[];
}

// The schemas used more than once carry an `id`: the JSON Schema a client is sent then defines each
// once under `$defs` and refers to it, instead of repeating a reference at every leaf of the filter
// (12 kB of arguments for create_table otherwise).

const domainInput = z.record(z.string(), z.string());

/** A column id of `create_table`, as `columnIdInput` takes it. */
export const tableColumnIdInput = columnIdInput.meta({ id: "ColumnId" });

const refInput: z.ZodType<TableColumnRef> = z
  .union([
    z.strictObject({ column: tableColumnIdInput }),
    z.strictObject({
      axis: z.string().min(1),
      domain: domainInput.optional(),
      contextDomain: domainInput.optional(),
    }),
  ])
  .meta({ id: "TableColumnRef" });

const leafInput = z.union([
  z.strictObject({ type: z.enum(["isNA", "isNotNA"]), column: refInput }),
  z.strictObject({
    type: z.enum([
      "patternEquals",
      "patternNotEquals",
      "patternContainSubsequence",
      "patternNotContainSubsequence",
    ]),
    column: refInput,
    value: z.string(),
  }),
  z.strictObject({
    type: z.literal("patternMatchesRegularExpression"),
    column: refInput,
    value: regexText("A `patternMatchesRegularExpression` value"),
  }),
  z.strictObject({
    type: z.literal("patternFuzzyContainSubsequence"),
    column: refInput,
    value: z.string(),
    maxEdits: z.number().int().min(0).optional(),
    substitutionsOnly: z.boolean().optional(),
    wildcard: z.string().optional(),
  }),
  z.strictObject({
    type: z.enum(["inSet", "notInSet"]),
    column: refInput,
    value: z.array(z.string()),
  }),
  z.strictObject({
    type: z.enum([
      "equal",
      "notEqual",
      "lessThan",
      "greaterThan",
      "lessThanOrEqual",
      "greaterThanOrEqual",
    ]),
    column: refInput,
    x: z.number(),
  }),
  z.strictObject({ type: z.literal("equalToColumn"), column: refInput, rhs: refInput }),
  z.strictObject({
    type: z.enum([
      "lessThanColumn",
      "greaterThanColumn",
      "lessThanColumnOrEqual",
      "greaterThanColumnOrEqual",
    ]),
    column: refInput,
    rhs: refInput,
    minDiff: z.number().optional(),
  }),
]);

/** A table filter as an agent writes it. */
export const tableFilterInput: z.ZodType<TableFilter> = z
  .lazy(() =>
    z.union([
      leafInput,
      z.strictObject({ type: z.literal("not"), filter: tableFilterInput }),
      z.strictObject({ type: z.enum(["and", "or"]), filters: z.array(tableFilterInput).min(1) }),
    ]),
  )
  .meta({ id: "TableFilter" });

const sortKeyFields = {
  ascending: z.boolean().optional(),
  nullsFirst: z.boolean().optional(),
};

/** The sort keys of a table as an agent writes them. */
export const tableSortInput: z.ZodType<TableSortKey[]> = z
  .array(
    z.union([
      z.strictObject({ column: tableColumnIdInput, ...sortKeyFields }),
      z.strictObject({
        axis: z.string().min(1),
        domain: domainInput.optional(),
        contextDomain: domainInput.optional(),
        ...sortKeyFields,
      }),
    ]),
  )
  .max(MAX_SORT_KEYS);

// From the request to the definition

/** A request `create_table` cannot build a table from: what is wrong, and how to fix it. */
export class TableRequestError extends Error {
  constructor(
    message: string,
    readonly hint: string,
  ) {
    super(message);
    this.name = "TableRequestError";
  }
}

/** The definition of a table, as {@link createTableDef} makes it. */
export interface TableDef {
  def: PTableDefV2<ColumnUniversalId>;
  /** The pool columns the table reads, primary first. */
  columns: PoolColumn[];
}

/** The pool columns a table is built from, by id; `undefined` for an id that is no column of the pool. */
export type TableColumnLookup = (id: ColumnUniversalId) => PoolColumn | undefined;

/**
 * The definition of the table `request` asks for over the pool columns `lookUp` finds, built the
 * way a block's `createPTableDefV3` builds one: the primary columns inner- or full-joined,
 * secondary columns outer-joined onto them, then the filter, then the sort. Each column is named
 * by its id, discovered, filtered and overridden ids included: the middle layer builds the query an
 * id stands for. A column reference names one of the table's columns by its id; an axis reference
 * is a selector (name, and domain or context domain when given) the engine matches against the
 * axes the join's rows are over, refusing one that matches no axis or several. Columns that share
 * no axis to join on are refused by the engine too.
 *
 * @throws {TableRequestError} for a column not in the pool or named twice, a reference to a column
 *   not in the table, and a filter over the limits
 */
export function createTableDef(request: TableRequest, lookUp: TableColumnLookup): TableDef {
  const primary = lookUpAll(request.columns, lookUp);
  const secondary = lookUpAll(request.secondary ?? [], lookUp);
  const unknown = [...primary.unknown, ...secondary.unknown];
  if (unknown.length > 0)
    throw new TableRequestError(
      `No column ${unknown.join(", ")} in the result pool of the project.`,
      "list_pool_columns lists the columns and their ids; copy a `columnId` whole. Ids follow " +
        "current specs: list_pool_columns again.",
    );
  if (primary.found.length === 0)
    throw new TableRequestError("`columns` is empty.", "Give at least one column id.");
  const columns = [...primary.found, ...secondary.found];
  const ids = columns.map((c) => c.columnId);
  const twice = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  if (twice.length > 0)
    throw new TableRequestError(
      `Column ${twice.join(", ")} is named twice.`,
      "Name each column once, in `columns` or in `secondary`.",
    );

  let query: SpecQuery = {
    type: (request.join ?? "inner") === "inner" ? "innerJoin" : "fullJoin",
    entries: primary.found.map((c) => ({ entry: { type: "column", column: c.columnId } })),
  };
  if (secondary.found.length > 0)
    query = {
      type: "outerJoin",
      primary: { entry: query },
      secondary: secondary.found.map((c) => ({ entry: { type: "column", column: c.columnId } })),
    };
  const ref = (r: TableColumnRef) => queryRef(r, ids);
  if (request.filter !== undefined) {
    const nodes = countNodes(request.filter);
    if (nodes > MAX_FILTER_NODES)
      throw new TableRequestError(
        `The filter has ${nodes} nodes; at most ${MAX_FILTER_NODES} are taken.`,
        "Use `inSet` for a list of values, or a smaller filter.",
      );
    const predicate = filterSpecToSpecQueryExpr(mapFilter(request.filter, ref));
    if (!isBooleanExpression(predicate))
      throw new TableRequestError(
        "The filter does not give true or false for a row.",
        "Use comparisons, patterns, sets and `isNA`, combined with `and`, `or`, `not`.",
      );
    query = { type: "filter", input: query, predicate };
  }
  if (request.sort !== undefined && request.sort.length > 0)
    query = {
      type: "sort",
      input: query,
      sortBy: request.sort.map((key) => ({
        expression: refExpression(ref(key)),
        ascending: key.ascending ?? true,
        nullsFirst: key.nullsFirst ?? false,
      })),
    };
  return { def: { query }, columns };
}

function lookUpAll(ids: readonly ColumnUniversalId[], lookUp: TableColumnLookup) {
  const found: PoolColumn[] = [];
  const unknown: ColumnUniversalId[] = [];
  for (const id of ids) {
    const column = lookUp(id);
    if (column === undefined) unknown.push(id);
    else found.push(column);
  }
  return { found, unknown };
}

/**
 * A reference of a filter or sort as a query names it: a column of the table (`ids`, canonical as
 * looked up; the reference's id is canonical as parsed), or an axis by its selector.
 */
function queryRef(ref: TableColumnRef, ids: readonly ColumnUniversalId[]): QueryColumnId {
  if ("axis" in ref)
    return {
      type: "axis",
      id: {
        name: ref.axis,
        ...(ref.domain !== undefined ? { domain: ref.domain } : {}),
        ...(ref.contextDomain !== undefined ? { contextDomain: ref.contextDomain } : {}),
      },
    };
  if (!ids.includes(ref.column))
    throw new TableRequestError(
      `Column ${ref.column} is not in the table: a filter or a sort reads only the table's ` +
        "columns.",
      "Add the column to `secondary` (or `columns`), and refer to it by the same id.",
    );
  return { type: "column", id: ref.column };
}

function countNodes(filter: TableFilter): number {
  switch (filter.type) {
    case "not":
      return 1 + countNodes(filter.filter);
    case "and":
    case "or":
      return 1 + filter.filters.reduce((n, f) => n + countNodes(f), 0);
    default:
      return 1;
  }
}

/** `filter` with its column references made query references by `ref`. */
function mapFilter(
  filter: TableFilter,
  ref: (r: TableColumnRef) => QueryColumnId,
): FilterSpec<FilterSpecLeaf<QueryColumnId>> {
  switch (filter.type) {
    case "not":
      return { type: "not", filter: mapFilter(filter.filter, ref) };
    case "and":
    case "or":
      return { type: filter.type, filters: filter.filters.map((f) => mapFilter(f, ref)) };
    default:
      return mapLeaf(filter, ref);
  }
}

function mapLeaf(
  leaf: TableFilterLeaf,
  ref: (r: TableColumnRef) => QueryColumnId,
): FilterSpecLeaf<QueryColumnId> {
  if ("rhs" in leaf) return { ...leaf, column: ref(leaf.column), rhs: ref(leaf.rhs) };
  return { ...leaf, column: ref(leaf.column) };
}

function refExpression(ref: QueryColumnId): SpecQueryExpression {
  return ref.type === "axis"
    ? { type: "axisRef", value: ref.id }
    : { type: "columnRef", value: ref.id };
}
