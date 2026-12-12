import type { PoolColumn, PoolTable, PoolTableRefusal } from "@milaboratories/pl-middle-layer";
import {
  Annotation,
  readAnnotation,
  type ColumnUniversalId,
  type PTableColumnSpec,
  type PTableDefV2,
  type PTableHandle,
  type PTableShape,
  type ProjectId,
} from "@milaboratories/pl-model-common";
import { z } from "zod";
import type { Tool } from "./define";
import { defineTool } from "./define";
import { errorMessage } from "./errors";
import type { AgentTables, HeldTable } from "../agent-table-registry";
import { projectIdInput, pTableHandleInput } from "./ids";
import type { ToolContext } from "./context";
import { type ErrorResult, refusalResult, textResult } from "./results";
import { hints } from "./hints";
import {
  createTableDef,
  tableColumnIdInput,
  type TableDef,
  tableFilterInput,
  type TableRequest,
  TableRequestError,
  tableSortInput,
} from "./table-definition";

/** How long a table an agent built is kept after it was built or last read: three minutes. */
export const AGENT_TABLE_IDLE_MS = 180_000;
/** How many tables agents built the server keeps open; the least recently used goes first. */
export const MAX_AGENT_TABLES = 16;
/** The most columns, primary and secondary each, one `create_table` takes. */
export const MAX_TABLE_COLUMNS = 64;
/** How long `create_table` waits for the row count before it answers without it. */
export const CREATE_TABLE_ROWS_TIMEOUT_MS = 20_000;

function columnText(c: PoolColumn): string {
  const label = readAnnotation(c.spec, Annotation.Label);
  return `${label ?? c.spec.name} ${c.columnId}`;
}

const JOIN_HINT =
  "Columns join on their common axes: the same name, type and domain. list_pool_columns shows " +
  "each column's axes; pick columns over the same axis, or build a table per group.";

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
  const found = new Map<ColumnUniversalId, PoolColumn>();
  try {
    // Each id is looked up by itself, so a column the listing leaves out for having the same spec
    // as another is found too.
    await lookUpInto(project, [...request.columns, ...(request.secondary ?? [])], found);
  } catch (err) {
    return refusalResult("read-failed", `Reading the result pool failed: ${errorMessage(err)}`);
  }
  let table: TableDef;
  try {
    table = createTableDef(request, (id) => found.get(id));
  } catch (err) {
    if (err instanceof TableRequestError)
      return refusalResult("invalid-table-request", err.message, err.hint);
    throw err;
  }
  const built = await buildTable(project, table.def, table.columns, blockTitle);
  if (built.type === "error") return built.result;
  const { handle } = built;

  // A call that fails or is cancelled from here on leaves the table to its idle time.
  const evicted = deps.tables.add(projectId, handle, built.table);
  let spec: PTableColumnSpec[];
  try {
    spec = await deps.driver.getSpec(handle);
  } catch (err) {
    return refusalResult(
      "read-failed",
      `Reading the columns of the new table failed: ${errorMessage(err)}`,
    );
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
    if (signal?.aborted) return refusalResult("cancelled", "Building the table was cancelled.");
    rowsNote = timeout.aborted
      ? "Counting the rows took too long; the table is built as you read it: query_table " +
        "reads it and gives `totalRows`."
      : `Counting the rows failed: ${errorMessage(err)}`;
  }

  return textResult(
    {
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
    },
    {
      keep: CREATED_TABLE_KEPT_FIELDS,
      hint: "The table was built, `pTableHandle` names it: do not build it again. query_table reads it.",
    },
  );
}

/**
 * The fields of a create_table result an outline over the limit gives whole: the new table's
 * handle, so that the agent reads it rather than building it again, and what it dropped.
 */
const CREATED_TABLE_KEPT_FIELDS = [
  "pTableHandle",
  "rows",
  "note",
  "expiresInSec",
  "evicted",
  "evictedNote",
] as const;

/** What {@link buildTable} gives: the table and its handle, or the error to answer. */
type BuiltTable =
  | { type: "ok"; table: PoolTableComputable; handle: PTableHandle }
  | { type: "error"; result: ErrorResult };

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
      result: refusalResult(
        "table-build-failed",
        `The table could not be built: ${errorMessage(err)}`,
        `Check the columns, and the axes the filter and sort name. ${JOIN_HINT}`,
      ),
    };
  }
  if (built.type === "refused") {
    table.resetState();
    return { type: "error", result: columnsRefusedResult(built.refused, columns, blockTitle) };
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
function columnsRefusedResult(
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
  return refusalResult(
    "columns-unreadable",
    `No table was built: these columns cannot be read.\n${lines.join("\n")}`,
    [...hints].join(" "),
  );
}

const REF_TEXT =
  'A reference is `{ column: "<columnId>" }` (a column of the table, by the id given in ' +
  '`columns` or `secondary`) or `{ axis: "<axis name>", domain?: {…}, contextDomain?: {…} }`, ' +
  "an axis the table's rows are over (a discovered column's rows are over the axes its linkers " +
  "lead to); domain or contextDomain only when axes share the name.";

/** What create_table needs of a project: its pool columns and tables, and its blocks' titles. */
export type CreateTableProject = TableProject & {
  overview: { getValue(): Promise<{ blocks: { id: string; title?: string }[] } | undefined> };
};

/**
 * create_table on one project: {@link createTableResult}, its messages naming blocks by their
 * titles.
 */
export async function createTable(
  project: CreateTableProject,
  projectId: ProjectId,
  request: TableRequest,
  deps: CreateTableDeps,
  signal?: AbortSignal,
) {
  const overview = await project.overview.getValue();
  const titles = new Map<string, string>();
  for (const b of overview?.blocks ?? []) titles.set(b.id, b.title ?? b.id);
  return await createTableResult(
    project,
    projectId,
    request,
    deps,
    signal,
    (id) => titles.get(id) ?? id,
  );
}

export function agentTableTools(ctx: ToolContext): Tool[] {
  return [
    defineTool({
      name: "create_table",
      title: "Create Table",
      hints: hints.additive,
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
      input: z.object({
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
      // Counts the rows of the new table, up to CREATE_TABLE_ROWS_TIMEOUT_MS.
      traits: { waits: true },
      handler: async ({ projectId, ...request }, call) =>
        await ctx.withProject(projectId, async (project, ml) =>
          createTable(
            project,
            projectId,
            request,
            // The driver of the middle layer the project is of, not the one the server has now.
            { driver: ml.internalDriverKit.pFrameDriver, tables: ctx.agentTables },
            call?.mcpReq.signal,
          ),
        ),
    }),
    defineTool({
      name: "drop_table",
      title: "Drop Table",
      // Idempotent, not destructive: it discards only a temporary table of the agent's own, which
      // create_table builds again from the same arguments; nothing of the project changes.
      hints: hints.idempotent,
      description:
        "Drop a table made by create_table, freeing what it holds: `{ dropped }`. `dropped: " +
        "false` for a handle that is not an open table (dropped or expired already); that is " +
        "not an error. Tables also go on their own after a while without a read.",
      input: z.object({
        pTableHandle: pTableHandleInput.describe("Table handle from create_table."),
      }),
      handler: async ({ pTableHandle }) =>
        textResult({ dropped: ctx.agentTables.drop(pTableHandle) }),
    }),
  ];
}
