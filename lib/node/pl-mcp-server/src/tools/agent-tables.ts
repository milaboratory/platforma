import type { PoolColumn, PoolTable, PoolTableRefusal } from "@milaboratories/pl-middle-layer";
import {
  Annotation,
  canonicalizeJson,
  getAxisId,
  getNormalizedAxesList,
  isBooleanExpression,
  LinkerMap,
  readAnnotation,
  type AxisId,
  type AxisSpec,
  type ColumnUniversalId,
  type FilterSpec,
  type FilterSpecLeaf,
  type PTableColumnSpec,
  type PTableDefV2,
  type PTableHandle,
  type PTableShape,
  type ProjectId,
  type SpecQuery,
  type SpecQueryExpression,
} from "@milaboratories/pl-model-common";
import { filterSpecToSpecQueryExpr, type QueryColumnId } from "@platforma-sdk/model";
import { z } from "zod";
import type { AgentTables, HeldTable, TableGone } from "../agent-tables";
import { columnIdInput, projectIdInput, pTableHandleInput } from "./ids";
import { regexText } from "./result-pool";
import type { ToolContext, ToolRegistrar } from "./types";
import { errorResult, hints, textResult } from "./types";

/** How long a table an agent built is kept after it was built or last read: three minutes. */
export const AGENT_TABLE_IDLE_MS = 180_000;
/** How many tables agents built the server keeps open; the least recently used goes first. */
export const MAX_AGENT_TABLES = 16;
/** The most columns, primary and secondary each, one `create_table` takes. */
export const MAX_TABLE_COLUMNS = 64;
/** The most nodes (leaves and `and`/`or`/`not`) one filter has. */
export const MAX_FILTER_NODES = 200;
/** The most sort keys one table has. */
export const MAX_SORT_KEYS = 16;
/** How long `create_table` waits for the row count before it answers without it. */
export const CREATE_TABLE_ROWS_TIMEOUT_MS = 20_000;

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
const tableColumnIdInput = columnIdInput.meta({ id: "ColumnId" });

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

/** The join of a table's columns, as {@link createTableJoin} makes it: no filter, no sort. */
export interface TableJoin {
  def: PTableDefV2<ColumnUniversalId>;
  /** The pool columns the table reads, primary first. */
  columns: PoolColumn[];
}

/**
 * The pool columns a table is built from, by id: the columns it names, and the linker columns of
 * each discovered one. `undefined` for an id that is no column of the pool.
 */
export type TableColumnLookup = (id: ColumnUniversalId) => PoolColumn | undefined;

/**
 * The join of the table `request` asks for over the pool columns `lookUp` finds, built the way a
 * block's `createPTableDefV3` builds one: the primary columns inner- or full-joined, secondary
 * columns outer-joined onto them. Each column is named by its id, discovered, filtered and
 * overridden ids included: the middle layer builds the query an id stands for. The filter and sort
 * come after the join is built ({@link filterAndSortTable}), since only the built join tells the
 * axes its rows are over; the filter's size is checked here, before anything is built.
 *
 * @throws {TableRequestError} for a column not in the pool or named twice, columns that share no
 *   axis to join on, and a filter over the limits
 */
export function createTableJoin(request: TableRequest, lookUp: TableColumnLookup): TableJoin {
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
  const all = [...primary.found, ...secondary.found];
  const ids = all.map((c) => c.columnId);
  const twice = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  if (twice.length > 0)
    throw new TableRequestError(
      `Column ${twice.join(", ")} is named twice.`,
      "Name each column once, in `columns` or in `secondary`.",
    );
  checkJoin(primary.found, secondary.found, lookUp);
  if (request.filter !== undefined) {
    const nodes = countNodes(request.filter);
    if (nodes > MAX_FILTER_NODES)
      throw new TableRequestError(
        `The filter has ${nodes} nodes; at most ${MAX_FILTER_NODES} are taken.`,
        "Use `inSet` for a list of values, or a smaller filter.",
      );
  }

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
  return { def: { query }, columns: all };
}

/** Whether `request` filters or sorts the rows of its join. */
export function filtersOrSorts(request: Pick<TableRequest, "filter" | "sort">): boolean {
  return request.filter !== undefined || (request.sort !== undefined && request.sort.length > 0);
}

/**
 * The definition of the table `request` asks for: `join` (from {@link createTableJoin}), then its
 * filter, then its sort. A column reference names one of the join's columns by its id; an axis
 * reference names one of `joinSpec`'s axes, the spec the PFrame driver gives for the built join:
 * the axes its rows are over, as the engine makes them. They are not the axes of the columns'
 * specs: a discovered column's rows are over the axes its linkers lead to, and qualifications set
 * an axis's `contextDomain`.
 *
 * @throws {TableRequestError} for a reference to a column not in the table, to an axis the table
 *   does not have, or to an axis name more than one axis has, unless `domain` or `contextDomain`
 *   says which
 */
export function filterAndSortTable(
  join: TableJoin,
  request: Pick<TableRequest, "filter" | "sort">,
  joinSpec: readonly PTableColumnSpec[],
): PTableDefV2<ColumnUniversalId> {
  let query = join.def.query;
  const refs = new RefResolver(join.columns, joinSpec);
  if (request.filter !== undefined) {
    const predicate = filterSpecToSpecQueryExpr(mapFilter(request.filter, (r) => refs.resolve(r)));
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
        expression: refExpression(refs.resolve(key)),
        ascending: key.ascending ?? true,
        nullsFirst: key.nullsFirst ?? false,
      })),
    };
  return { query };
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
 * What joins axes, for {@link checkJoin}: two axes join when their name, type and domain are the
 * same. `contextDomain` is left out: it is matched by kinship (subset, superset, overlap), not
 * equality, and the engine refuses what it cannot join.
 */
function joinKey(axis: AxisSpec): string {
  const id = getAxisId(axis);
  const domain = Object.entries(id.domain ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify([id.name, id.type, domain]);
}

function axisText(axis: AxisSpec): string {
  const domain = axis.domain !== undefined && Object.keys(axis.domain).length > 0;
  const context = axis.contextDomain !== undefined && Object.keys(axis.contextDomain).length > 0;
  return (
    `${axis.name} (${axis.type}${domain ? `, domain ${JSON.stringify(axis.domain)}` : ""}` +
    `${context ? `, contextDomain ${JSON.stringify(axis.contextDomain)}` : ""})`
  );
}

function columnText(c: PoolColumn): string {
  const label = readAnnotation(c.spec, Annotation.Label);
  return `${label ?? c.spec.name} ${c.columnId}`;
}

const JOIN_HINT =
  "Columns join on their common axes: the same name, type and domain. list_pool_columns shows " +
  "each column's axes; pick columns over the same axis, or build a table per group.";

/**
 * The axes the rows of `c`'s query are over, as the engine makes them: a column's own axes, or,
 * for a discovered id, the axes after each `linkerJoin` of its path, innermost first. A linker
 * join joins the linker with the rows inside it and projects out the linker's one side, the group
 * of the linker's axes those rows join on; the linker's other side takes its place. When a linker
 * is not found, or it is not clear which of its sides the rows join on, its axes are all kept, so
 * the check lets the engine decide rather than refuse a join that may be good.
 */
function rowAxes(c: PoolColumn, lookUp: TableColumnLookup): AxisSpec[] {
  let axes: AxisSpec[] = c.spec.axesSpec;
  for (const id of [...(c.path ?? [])].reverse()) {
    const linker = lookUp(id)?.spec.axesSpec;
    if (linker === undefined) return [...axes, ...(c.path ?? []).flatMap(axesOf(lookUp))];
    const inner = new Set(axes.map(joinKey));
    const sides = LinkerMap.getAxesGroups(getNormalizedAxesList(linker)).filter((g) =>
      g.some((a) => inner.has(joinKey(a))),
    );
    const oneSide = new Set(sides.length === 1 ? sides[0].map(joinKey) : []);
    const seen = new Set<string>();
    axes = [...linker, ...axes].filter((a) => {
      const key = joinKey(a);
      if (oneSide.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  return axes;
}

function axesOf(lookUp: TableColumnLookup) {
  return (id: ColumnUniversalId): AxisSpec[] => lookUp(id)?.spec.axesSpec ?? [];
}

/**
 * Refuses columns that cannot be joined: primary columns that do not all connect through common
 * axes (their join would be every row of one times every row of the other), and secondary
 * columns with no axis in common with the primary ones. Each column joins on the axes its rows are
 * over ({@link rowAxes}): for a column reached through linker columns, the axes its linkers lead
 * to, not those of its own spec.
 */
function checkJoin(
  primary: readonly PoolColumn[],
  secondary: readonly PoolColumn[],
  lookUp: TableColumnLookup,
): void {
  const axes = new Map([...primary, ...secondary].map((c) => [c, rowAxes(c, lookUp)]));
  const axesOfAll = (cs: readonly PoolColumn[]) => cs.flatMap((c) => axes.get(c) ?? []);
  const keys = (c: PoolColumn) => new Set((axes.get(c) ?? []).map(joinKey));
  const joined = [primary[0]];
  const joinedKeys = keys(primary[0]);
  let left = primary.slice(1);
  for (let grew = true; grew && left.length > 0;) {
    grew = false;
    for (const c of left) {
      const own = keys(c);
      if ([...own].some((k) => joinedKeys.has(k))) {
        joined.push(c);
        for (const k of own) joinedKeys.add(k);
        grew = true;
      }
    }
    left = left.filter((c) => !joined.includes(c));
  }
  if (left.length > 0)
    throw new TableRequestError(
      `These columns share no axis with ${joined.map(columnText).join(", ")}, so they cannot be ` +
        `joined: ${left.map(columnText).join(", ")}.` +
        `${nearMisses(axesOfAll(joined), axesOfAll(left))}${linkedText([...joined, ...left], axes)}`,
      JOIN_HINT,
    );
  const apart = secondary.filter((c) => ![...keys(c)].some((k) => joinedKeys.has(k)));
  if (apart.length > 0)
    throw new TableRequestError(
      `Secondary columns ${apart.map(columnText).join(", ")} share no axis with the primary ` +
        `columns, so they cannot be joined onto them.` +
        `${nearMisses(axesOfAll(primary), axesOfAll(apart))}${linkedText(apart, axes)}`,
      JOIN_HINT,
    );
}

/** What the rows of the columns reached through linkers are over, said in a sentence each. */
function linkedText(cs: readonly PoolColumn[], axes: ReadonlyMap<PoolColumn, AxisSpec[]>): string {
  return cs
    .filter((c) => (c.path ?? []).length > 0)
    .map(
      (c) =>
        ` The rows of ${columnText(c)}, reached through linker columns, are over ` +
        `${(axes.get(c) ?? []).map(axisText).join(", ")}.`,
    )
    .join("");
}

/** Axes of the same name on both sides that do not join, said in one sentence; or nothing. */
function nearMisses(a: readonly AxisSpec[], b: readonly AxisSpec[]): string {
  const misses: string[] = [];
  for (const x of b)
    for (const y of a)
      if (x.name === y.name && joinKey(x) !== joinKey(y)) {
        const text = `${axisText(y)} and ${axisText(x)}`;
        if (!misses.includes(text)) misses.push(text);
      }
  return misses.length === 0
    ? ""
    : ` Axes of the same name differ in type or domain: ${misses.join("; ")}.`;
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

/**
 * Resolves the column and axis references of a filter or sort: a column against the table's
 * columns, an axis against the axes of the built join, each kept apart by its whole id (name,
 * type, domain and context domain).
 */
class RefResolver {
  private readonly axes: { id: AxisId; spec: AxisSpec }[] = [];

  constructor(
    private readonly columns: readonly PoolColumn[],
    joinSpec: readonly PTableColumnSpec[],
  ) {
    const seen = new Set<string>();
    for (const s of joinSpec) {
      if (s.type !== "axis") continue;
      const id = getAxisId(s.spec);
      const key = canonicalizeJson(id);
      if (seen.has(key)) continue;
      seen.add(key);
      this.axes.push({ id, spec: s.spec });
    }
  }

  resolve(ref: TableColumnRef): QueryColumnId {
    if ("column" in ref) {
      // Both ids are canonical: the table's as looked up, the reference's as parsed.
      const column = this.columns.find((c) => c.columnId === ref.column);
      if (column === undefined)
        throw new TableRequestError(
          `Column ${ref.column} is not in the table: a filter or a sort reads only the table's ` +
            "columns.",
          "Add the column to `secondary` (or `columns`), and refer to it by the same id.",
        );
      return { type: "column", id: column.columnId };
    }
    const within = (want: Record<string, string> | undefined, has: Record<string, string> = {}) =>
      Object.entries(want ?? {}).every(([k, v]) => has[k] === v);
    const matching = this.axes.filter(
      (a) =>
        a.id.name === ref.axis &&
        within(ref.domain, a.id.domain) &&
        within(ref.contextDomain, a.id.contextDomain),
    );
    if (matching.length === 1) return { type: "axis", id: matching[0].id };
    const asked = [
      ref.domain !== undefined ? `domain ${JSON.stringify(ref.domain)}` : "",
      ref.contextDomain !== undefined ? `contextDomain ${JSON.stringify(ref.contextDomain)}` : "",
    ].filter((t) => t !== "");
    if (matching.length === 0)
      throw new TableRequestError(
        `The table has no axis ${JSON.stringify(ref.axis)}` +
          (asked.length > 0 ? ` with ${asked.join(" and ")}.` : "."),
        `Its axes: ${this.axes.map((a) => axisText(a.spec)).join("; ")}.`,
      );
    throw new TableRequestError(
      `The table has ${matching.length} axes ${JSON.stringify(ref.axis)}: ` +
        `${matching.map((a) => axisText(a.spec)).join("; ")}.`,
      "Add `domain` or `contextDomain` to the reference to say which one.",
    );
  }
}

// The tools

/** What `create_table` needs of a loaded project. */
export interface TableProject {
  getPoolColumnsById(ids: readonly ColumnUniversalId[]): {
    getValue(): Promise<(PoolColumn | undefined)[]>;
  };
  createPoolTable(def: PTableDefV2<ColumnUniversalId>): PoolTableComputable;
}

/** The computable `Project.createPoolTable` returns, as `create_table` uses it. */
export interface PoolTableComputable extends HeldTable {
  getValue(): Promise<PoolTable>;
}

/** What `create_table` uses of the PFrame driver. */
export interface TableDriver {
  getSpec(handle: PTableHandle): Promise<PTableColumnSpec[]>;
  getShape(handle: PTableHandle, signal?: AbortSignal): Promise<PTableShape>;
}

/** What {@link createTableResult} works with besides the project. */
export interface CreateTableDeps {
  /** The PFrame driver of the middle layer the project is of. */
  driver: TableDriver;
  tables: AgentTables;
  /**
   * {@link AgentTables.generation} when the call started, before its first wait: a table built
   * across a change of connection is not kept. Default: as it is when {@link createTableResult}
   * starts.
   */
  generation?: number;
  /** Default {@link CREATE_TABLE_ROWS_TIMEOUT_MS}. */
  rowsTimeoutMs?: number;
}

/** The title of a block, by id, for messages; the id when the project has no title for it. */
type BlockTitles = (blockId: string) => string;

/** Builds the table `request` asks for over the project's pool columns (`create_table`). */
export async function createTableResult(
  project: TableProject,
  projectId: ProjectId,
  request: TableRequest,
  deps: CreateTableDeps,
  signal?: AbortSignal,
  blockTitle: BlockTitles = (id) => id,
) {
  const generation = deps.generation ?? deps.tables.generation;
  const found = new Map<ColumnUniversalId, PoolColumn>();
  try {
    // Each id is looked up by itself, so a column the listing leaves out for having the same spec
    // as another is found too; then the linkers of discovered columns, for the join check.
    const named = [...request.columns, ...(request.secondary ?? [])];
    await lookUpInto(project, named, found);
    const linkers = [...found.values()].flatMap((c) => c.path ?? []);
    await lookUpInto(project, linkers, found);
  } catch (err) {
    return errorResult(`Reading the result pool failed: ${errorMessage(err)}`);
  }
  let join: TableJoin;
  try {
    join = createTableJoin(request, (id) => found.get(id));
  } catch (err) {
    if (err instanceof TableRequestError) return errorResult(err.message, err.hint);
    throw err;
  }
  const columns = [...found.values()];

  const joined = await buildTable(project, join.def, columns, blockTitle);
  if (joined.type === "error") return joined.result;
  let { table, handle } = joined;
  if (filtersOrSorts(request)) {
    // A filter or sort refers to the axes of the built join, which the columns' specs do not
    // give: a discovered column's rows are over the axes its linkers lead to. The join is built
    // first for its spec, and given back once the whole table is built over the same frame.
    try {
      let joinSpec: PTableColumnSpec[];
      try {
        joinSpec = await deps.driver.getSpec(joined.handle);
      } catch (err) {
        return errorResult(`Reading the axes of the joined columns failed: ${errorMessage(err)}`);
      }
      let def: PTableDefV2<ColumnUniversalId>;
      try {
        def = filterAndSortTable(join, request, joinSpec);
      } catch (err) {
        if (err instanceof TableRequestError) return errorResult(err.message, err.hint);
        throw err;
      }
      const whole = await buildTable(project, def, columns, blockTitle);
      if (whole.type === "error") return whole.result;
      ({ table, handle } = whole);
    } finally {
      joined.table.resetState();
    }
  }

  const added = deps.tables.add(projectId, handle, table, generation);
  if (added.type === "reset") {
    return errorResult(
      "The server changed its connection while the table was built; nothing was kept.",
      "Call create_table again.",
    );
  }
  const { evicted, abandon } = added;
  // From here on, a call that does not answer the handle gives back its claim only: the same
  // table may have been answered by another call.
  let spec: PTableColumnSpec[];
  try {
    spec = await deps.driver.getSpec(handle);
  } catch (err) {
    abandon();
    return errorResult(`Reading the columns of the new table failed: ${errorMessage(err)}`);
  }

  const timeout = AbortSignal.timeout(deps.rowsTimeoutMs ?? CREATE_TABLE_ROWS_TIMEOUT_MS);
  let rows: number | null = null;
  let rowsNote: string | undefined;
  try {
    rows = (
      await deps.driver.getShape(
        handle,
        signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
      )
    ).rows;
  } catch (err) {
    if (signal?.aborted) {
      // Nobody gets the handle from this call: unless another call answered it, the table goes
      // now, not when it expires. Its claim is on the entry it added: if that went meanwhile and
      // another call built the handle again, the new entry is not this call's to give back.
      abandon();
      return errorResult("Building the table was cancelled.");
    }
    rowsNote = timeout.aborted
      ? "Counting the rows took too long; the table is built as you read it: query_table " +
        "reads it and gives `totalRows`."
      : `Counting the rows failed: ${errorMessage(err)}`;
  }

  // The table can go while its columns and rows are read (dropped, evicted, released with its
  // project): one no longer kept is not answered as live.
  if (!deps.tables.isOpenIn(handle, projectId)) {
    const now = deps.tables.lookUp(handle);
    return now.type === "gone"
      ? goneTableResult(handle, now.reason)
      : errorResult(
          `Table ${handle} was let go while it was built.`,
          "Call create_table again with the same arguments.",
        );
  }

  return textResult({
    pTableHandle: handle,
    rows,
    ...(rowsNote !== undefined ? { note: rowsNote } : {}),
    expiresInSec: deps.tables.expiresInSec,
    ...(evicted.length > 0
      ? {
          evicted,
          evictedNote:
            `At most ${MAX_AGENT_TABLES} tables stay open: the least recently used, listed in ` +
            "`evicted`, were dropped.",
        }
      : {}),
    columns: spec.map((s, index) => ({
      index,
      type: s.type,
      name: s.spec.name,
      label: readAnnotation(s.spec, Annotation.Label),
      ...(s.type === "column" ? { columnId: s.id } : {}),
    })),
  });
}

/** What {@link buildTable} gives: the table and its handle, or the error to answer. */
type BuiltTable =
  | { type: "ok"; table: PoolTableComputable; handle: PTableHandle }
  | { type: "error"; result: ReturnType<typeof errorResult> };

/**
 * Builds the table `def` defines; a table the engine or the middle layer refuses is given back,
 * and the error says why, naming `columns` with the titles of their blocks.
 */
async function buildTable(
  project: TableProject,
  def: PTableDefV2<ColumnUniversalId>,
  columns: readonly PoolColumn[],
  blockTitle: BlockTitles,
): Promise<BuiltTable> {
  const table = project.createPoolTable(def);
  let built: PoolTable;
  try {
    built = await table.getValue();
  } catch (err) {
    table.resetState();
    return {
      type: "error",
      result: errorResult(
        `The table could not be built: ${errorMessage(err)}`,
        `Check the columns and the filter. ${JOIN_HINT}`,
      ),
    };
  }
  if (built.type === "refused") {
    table.resetState();
    return { type: "error", result: refusedResult(built.refused, columns, blockTitle) };
  }
  return { type: "ok", table, handle: built.handle };
}

/** Puts the pool columns `ids` stand for into `found`, by id; an unknown id is left out. */
async function lookUpInto(
  project: TableProject,
  ids: readonly ColumnUniversalId[],
  found: Map<ColumnUniversalId, PoolColumn>,
): Promise<void> {
  const missing = [...new Set(ids)].filter((id) => !found.has(id));
  if (missing.length === 0) return;
  const columns = await project.getPoolColumnsById(missing).getValue();
  missing.forEach((id, i) => {
    const column = columns[i];
    if (column !== undefined) found.set(id, column);
  });
}

/** What `create_table` answers when the middle layer refused columns. */
function refusedResult(
  refused: readonly PoolTableRefusal[],
  columns: readonly PoolColumn[],
  blockTitle: BlockTitles,
) {
  const lines: string[] = [];
  const hints = new Set<string>();
  for (const r of refused) {
    const column = columns.find((c) => c.columnId === r.columnId);
    const block = column === undefined ? "its block" : `block ${blockTitle(column.producedBy)}`;
    const name = column === undefined ? r.columnId : columnText(column);
    switch (r.issue) {
      case "unknown":
        lines.push(`${name}: no longer in the result pool.`);
        hints.add("list_pool_columns lists the columns there are now.");
        break;
      case "noData":
        lines.push(
          `${name}: has no data; ${block} has not run, or exports it from a pre-run only.`,
        );
        hints.add("Run the block (run_block), wait for it (await_block_done), then try again.");
        break;
      case "notReady":
        lines.push(`${name}: still being calculated by ${block}.`);
        hints.add("Wait for the block (await_block_done), then try again.");
        break;
      case "failed":
        lines.push(`${name}: its data failed: ${r.message ?? "no message"}.`);
        hints.add("get_block_logs and get_project_overview tell why the block failed.");
        break;
    }
  }
  return errorResult(
    `No table was built: these columns cannot be read.\n${lines.join("\n")}`,
    [...hints].join(" "),
  );
}

/** What a read of a table no longer kept is told, by why it went. */
export function goneTableResult(handle: PTableHandle, reason: TableGone) {
  const why: Record<TableGone, string> = {
    dropped: "was dropped with drop_table",
    expired: `expired: nobody read it for ${AGENT_TABLE_IDLE_MS / 1000} s`,
    released: "was released with its project, which the server let go after it was idle",
    evicted:
      `was dropped to make room: at most ${MAX_AGENT_TABLES} tables stay open, and it was the ` +
      "least recently used",
    reset: "was released when the server changed its connection or stopped",
  };
  return errorResult(
    `Table ${handle} ${why[reason]}.`,
    "Tables made by create_table are temporary: call create_table again with the same arguments.",
  );
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

const REF_TEXT =
  'A reference is `{ column: "<columnId>" }` (a column of the table, by the id given in ' +
  '`columns` or `secondary`) or `{ axis: "<axis name>", domain?: {…}, contextDomain?: {…} }`, ' +
  "an axis the table's rows are over (a discovered column's rows are over the axes its linkers " +
  "lead to); domain or contextDomain only when axes share the name.";

export function registerAgentTableTools(server: ToolRegistrar, ctx: ToolContext): void {
  server.registerTool(
    "create_table",
    {
      title: "Create Table",
      annotations: hints.additive,
      description:
        "Build a temporary table from result-pool columns of a project (ids from " +
        "list_pool_columns), to answer a question over large results: join columns of several " +
        "blocks, filter and sort rows, then read it with query_table and throw it away. " +
        "Result: `{ pTableHandle, rows, note?, expiresInSec, evicted?, columns: [{ index, type, " +
        "name, label, columnId? }] }`; `rows` is null when counting took too long. `columns` " +
        'are joined on their common axes (same name, type and domain), `join: "inner"` ' +
        '(default: rows present in every column) or `"full"` (rows of any column); ' +
        "`secondary` columns are added to every row the primary join gives, where they have a " +
        "value. Columns must be ready: a block still running or not run is refused, saying " +
        "which. The table is dropped after " +
        `${AGENT_TABLE_IDLE_MS / 1000} s without a read, with drop_table, when the server ` +
        `lets go of the project, or when more than ${MAX_AGENT_TABLES} are open (the least ` +
        "recently used goes). query_table says `stale: true` when its source columns changed. " +
        "A large table can slow the user's open tables while it builds.",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        columns: z
          .array(tableColumnIdInput)
          .min(1)
          .max(MAX_TABLE_COLUMNS)
          .describe(
            "Column ids from list_pool_columns (discovered ids included, put them in " +
              "`secondary` to keep their linker qualifications), or PlRef objects; joined by " +
              "`join`.",
          ),
        join: z
          .enum(["inner", "full"])
          .optional()
          .describe("How `columns` are joined: `inner` (default) or `full`."),
        secondary: z
          .array(tableColumnIdInput)
          .max(MAX_TABLE_COLUMNS)
          .optional()
          .describe(
            "Column ids from list_pool_columns added to the rows of `columns` where they have a " +
              "value (labels, annotations, discovered columns); they add no rows of their own.",
          ),
        filter: tableFilterInput
          .optional()
          .describe(
            "Rows to keep, a FilterSpec tree: leaves `{ type, column, … }` — `isNA`, " +
              "`isNotNA`; `patternEquals`, `patternNotEquals`, `patternContainSubsequence`, " +
              "`patternNotContainSubsequence`, `patternMatchesRegularExpression`, " +
              "`patternFuzzyContainSubsequence` with `value`; `inSet`, `notInSet` with `value: " +
              "[…]`; `equal`, `notEqual`, `lessThan`, `greaterThan`, `lessThanOrEqual`, " +
              "`greaterThanOrEqual` with `x`; `equalToColumn`, `lessThanColumn`, " +
              "`greaterThanColumn`, `lessThanColumnOrEqual`, `greaterThanColumnOrEqual` with " +
              '`rhs` (another reference) and `minDiff?` — and nodes `{ type: "and" | "or", ' +
              `filters: […] }\`, \`{ type: "not", filter }\`. ${REF_TEXT}`,
          ),
        sort: tableSortInput
          .optional()
          .describe(
            "Sort keys, first key first: a reference with `ascending?` (default true) and " +
              `\`nullsFirst?\` (default false). ${REF_TEXT}`,
          ),
      }),
    },
    async ({ projectId, ...request }, call) => {
      // Taken before the first wait, as the middle layer is: a table built across a change of
      // connection is not kept.
      const generation = ctx.agentTables.generation;
      return await ctx.withProject(projectId, async (project, ml) => {
        const overview = await project.overview.getValue();
        const titles = new Map<string, string>();
        for (const b of overview?.blocks ?? []) titles.set(b.id, b.title ?? b.id);
        return await createTableResult(
          project,
          projectId,
          request,
          // The driver of the middle layer the project is of, not the one the server has now.
          { driver: ml.internalDriverKit.pFrameDriver, tables: ctx.agentTables, generation },
          call?.mcpReq.signal,
          (id) => titles.get(id) ?? id,
        );
      });
    },
  );

  server.registerTool(
    "drop_table",
    {
      title: "Drop Table",
      // Idempotent, not destructive: it discards only a temporary table of the agent's own, which
      // create_table builds again from the same arguments; nothing of the project changes.
      annotations: hints.idempotent,
      description:
        "Drop a table made by create_table, freeing what it holds: `{ dropped }`. `dropped: " +
        "false` for a handle that is not an open table (dropped or expired already); that is " +
        "not an error. Tables also go on their own after a while without a read.",
      inputSchema: z.object({
        pTableHandle: pTableHandleInput.describe("Table handle from create_table."),
      }),
    },
    async ({ pTableHandle }) => textResult({ dropped: ctx.agentTables.drop(pTableHandle) }),
  );
}
