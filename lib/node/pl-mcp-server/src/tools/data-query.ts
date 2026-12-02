import type {
  PFrameHandle,
  PoolFrame,
  PoolFrameRefusal,
  PTableHandle,
  PTableColumnSpec,
  PTableVector,
} from "@milaboratories/pl-middle-layer";
import {
  Annotation,
  getAxisId,
  isValueNA,
  ValueType,
  isPFrameDriverError,
  pTableValue,
  readAnnotation,
  type AxisSpec,
  type ColumnUniversalId,
  type PColumnIdAndSpec,
  type PFrameDriver,
  createColumnValueIds,
  isGlobalPObjectId,
  type PTableRecordFilter,
  type ProjectId,
  type PTableShape,
  type TableRange,
  type UniqueValuesRequest,
  type UniqueValuesResponse,
} from "@milaboratories/pl-model-common";
import { z } from "zod";
import { ownValue } from "./block-storage";
import {
  blockIdInput,
  frameColumnIdInput,
  parseColumnId,
  pFrameHandleInput,
  projectIdInput,
  pTableHandleInput,
} from "./ids";
import type { ToolContext, ToolRegistrar } from "./types";
import { expressionTimeoutText, safeEval } from "./sandbox";
import { errorResult, hints, textResult, transformFailedResult } from "./types";
import type { AgentTables } from "../agent-tables";
import { goneTableResult } from "./agent-tables";
import { findBlock, STALE_RESULTS_NOTE } from "./readiness";
import {
  clip,
  clipMiddle,
  NAMED_OUTPUT_ERRORS_CHARS,
  OUTPUT_ERROR_CHARS,
  OUTPUT_ERROR_TEXTS,
  outputErrorText,
  summarizeOutputs,
  type OutputSummary,
} from "./tokens";
import { isRecord } from "./value-outline";

const HEX_HASH_RE = /^[a-f0-9]{64}$/;

/**
 * The error of a tool given a handle the driver does not know (any more). A handle lives as long as
 * a project it came from stays loaded, and the server lets a project go some time after the last
 * call on it.
 */
function staleHandleResult(
  kind: "PFrame" | "PTable",
  handle: string,
  err: Error,
  agentTable = false,
) {
  return errorResult(
    `${kind} handle ${handle} is not valid: ${err.message}`,
    agentTable
      ? "Tables made by create_table are temporary: call create_table again."
      : "Handles stop working some time after the last call on their project. " +
          "Call get_block_outputs again for a fresh handle.",
  );
}

/** Whether `err` is the driver's answer to a handle it does not know (any more). */
function isUnknownHandleError(err: unknown): err is Error {
  return isPFrameDriverError(err) && /^Invalid P(Frame|Table) handle/.test(err.message);
}

/** What summing up the handles of block outputs uses of the PFrame driver. */
export type OutputsDriver = Pick<PFrameDriver, "getSpec" | "listColumns"> & {
  getShape(handle: PTableHandle, signal?: AbortSignal): Promise<PTableShape>;
};

/**
 * Try to resolve a 64-char hex handle as PTable, then PFrame.
 * Returns a summary object or the original string if neither works.
 */
async function resolveHandle(
  handle: string,
  driver: OutputsDriver,
  maxColumns: number,
  cache: Map<string, unknown>,
  signal: AbortSignal | undefined,
): Promise<unknown> {
  if (cache.has(handle)) return cache.get(handle);

  // Try PTable first (has rows — more useful info)
  try {
    const spec = await driver.getSpec(handle as PTableHandle);
    const shape = await driver.getShape(handle as PTableHandle, signal);
    const summary: Record<string, unknown> = {
      _type: "PTable",
      handle,
      rows: shape.rows,
      columnCount: spec.length,
      columns: spec.slice(0, maxColumns).map((s: PTableColumnSpec, idx: number) => ({
        index: idx,
        type: s.type,
        ...(s.type === "column" ? { columnId: s.id } : {}),
        name: s.spec.name,
        valueType: s.type === "column" ? s.spec.valueType : s.spec.type,
        label: readAnnotation(s.spec, Annotation.Label),
      })),
    };
    if (spec.length > maxColumns) {
      summary.truncated = true;
      summary.showing = maxColumns;
    }
    cache.set(handle, summary);
    return summary;
  } catch {
    // not a PTable
  }

  // Try PFrame
  try {
    const columns = await driver.listColumns(handle as PFrameHandle);
    const summary: Record<string, unknown> = {
      _type: "PFrame",
      handle,
      columnCount: columns.length,
      columns: columns.slice(0, maxColumns).map((c) => ({
        columnId: c.columnId,
        name: c.spec.name,
        valueType: c.spec.valueType,
        label: readAnnotation(c.spec, Annotation.Label),
      })),
    };
    if (columns.length > maxColumns) {
      summary.truncated = true;
      summary.showing = maxColumns;
    }
    cache.set(handle, summary);
    return summary;
  } catch {
    // not a PFrame either
  }

  cache.set(handle, handle);
  return handle;
}

/**
 * Recursively walk a value tree, replacing 64-char hex handles
 * with PFrame/PTable summaries (column specs + row count).
 */
async function resolveHandlesInValue(
  value: unknown,
  driver: OutputsDriver,
  maxColumns: number,
  cache: Map<string, unknown>,
  signal: AbortSignal | undefined,
): Promise<unknown> {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return HEX_HASH_RE.test(value)
      ? resolveHandle(value, driver, maxColumns, cache, signal)
      : value;
  }
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return Promise.all(
      value.map((v) => resolveHandlesInValue(v, driver, maxColumns, cache, signal)),
    );
  }
  const entries: [string, unknown][] = [];
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    entries.push([k, await resolveHandlesInValue(v, driver, maxColumns, cache, signal)]);
  }
  // `Object.fromEntries` defines own keys: a key such as `__proto__` stays a key of the copy.
  return Object.fromEntries(entries);
}

/**
 * Replaces every PFrame or PTable summary of `outputs` (output key → resolved value) whose handle
 * an earlier one already summed up with `{ sameAs: "<path>" }`, the path to that first summary in
 * `outputs`, written as a JavaScript accessor: `main.table`, `list[0]`, `["a key"].x`. Outputs are
 * walked in their order, values depth-first. A block often gives the same table in two outputs
 * (D-025): each summary is then given once, and every repeat names the one it repeats.
 */
export function dedupeHandleSummaries(outputs: Record<string, unknown>): Record<string, unknown> {
  const firstSeen = new Map<string, string>();
  const walk = (value: unknown, path: string): unknown => {
    if (typeof value !== "object" || value === null) return value;
    if (Array.isArray(value)) return value.map((v, i) => walk(v, `${path}[${i}]`));
    const record: Record<string, unknown> = Object.fromEntries(Object.entries(value));
    const handle = record.handle;
    if ((record._type === "PTable" || record._type === "PFrame") && typeof handle === "string") {
      const first = firstSeen.get(handle);
      if (first !== undefined) return { sameAs: first };
      firstSeen.set(handle, path);
      return record;
    }
    return Object.fromEntries(
      Object.entries(record).map(([k, v]) => [k, walk(v, `${path}${propertyAccessor(k)}`)]),
    );
  };
  return Object.fromEntries(
    Object.entries(outputs).map(([key, v]) => [
      key,
      walk(v, JS_IDENTIFIER.test(key) ? key : propertyAccessor(key)),
    ]),
  );
}

/** A name JavaScript accepts after a dot. */
const JS_IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** How JavaScript reads property `key`: `.key`, or `["key"]` for a key that is not a plain name. */
function propertyAccessor(key: string): string {
  return JS_IDENTIFIER.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
}

/**
 * Converts a PTableVector column to a JSON-serializable array using the SDK helper. Binary values,
 * which the helper does not read, are given by their size, `{bytes: N}`; NA as `null`.
 */
function vectorToJson(vector: PTableVector, rows: number): unknown[] {
  const result: unknown[] = [];
  for (let i = 0; i < rows; i++) {
    if (vector.type === ValueType.Bytes) {
      const value: unknown = vector.data[i];
      result.push(
        isValueNA(vector, i) || !(value instanceof Uint8Array) ? null : { bytes: value.length },
      );
    } else result.push(pTableValue(vector, i));
  }
  return result;
}

const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * The value at `row` of `vector`, or null for NA. A Long outside the safe integer range is its
 * exact decimal text: `pTableValue` rounds it to a number, and a value's id is built from its text.
 */
function exactValue(vector: PTableVector, row: number): string | number | null {
  const raw = vector.data[row];
  if (typeof raw === "bigint" && !isValueNA(vector, row))
    return raw >= MIN_SAFE_BIGINT && raw <= MAX_SAFE_BIGINT ? Number(raw) : raw.toString();
  return pTableValue(vector, row, { na: null });
}

/** The most rows one `query_table` call returns, whatever `maxLimit` asks for. */
export const QUERY_MAX_ROWS = 10_000;
/** Columns `list_columns` gives by default. */
export const LIST_COLUMNS_DEFAULT = 100;
/** The most columns one `list_columns` page has. */
export const LIST_COLUMNS_MAX = 1000;
/** Values `get_column_values` gives by default. */
export const COLUMN_VALUES_DEFAULT = 100;
/** The most values one `get_column_values` call asks the driver for. */
export const COLUMN_VALUES_MAX = 10_000;
/** How long one driver call of a data query may take before it is given up. */
export const DATA_QUERY_TIMEOUT_MS = 60_000;

/**
 * What the data query tools use of the PFrame driver: the public methods, and the internal
 * driver's `signal` on the ones that take it.
 */
export type DataQueryDriver = Pick<PFrameDriver, "getSpec" | "listColumns"> & {
  getShape(handle: PTableHandle, signal?: AbortSignal): Promise<PTableShape>;
  getUniqueValues(
    handle: PFrameHandle,
    request: UniqueValuesRequest,
    signal?: AbortSignal,
  ): Promise<UniqueValuesResponse>;
  getData(
    handle: PTableHandle,
    columnIndices: number[],
    range: TableRange | undefined,
    signal?: AbortSignal,
  ): Promise<PTableVector[]>;
};

/** The signal of one driver call: the tool call's, and {@link DATA_QUERY_TIMEOUT_MS}. */
export function querySignal(callSignal: AbortSignal | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(DATA_QUERY_TIMEOUT_MS);
  return callSignal === undefined ? timeout : AbortSignal.any([callSignal, timeout]);
}

function clampInt(v: number | undefined, fallback: number, min: number, max: number): number {
  if (v === undefined || !Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(v)));
}

/** Options of {@link listColumnsResult}. */
export type ListColumnsOptions = {
  offset?: number;
  limit?: number;
  detail?: "brief" | "full";
  /** Case-insensitive substring of the column's name or label. */
  name?: string;
  valueType?: string;
  /** Annotation key → value every listed column must have. */
  annotations?: Record<string, string>;
};

/** The columns of a PFrame, filtered and paged (`list_columns`). */
export async function listColumnsResult(
  driver: DataQueryDriver,
  pFrameHandle: PFrameHandle,
  options: ListColumnsOptions,
) {
  let columns: PColumnIdAndSpec[];
  try {
    columns = await driver.listColumns(pFrameHandle);
  } catch (err) {
    if (isUnknownHandleError(err)) return staleHandleResult("PFrame", pFrameHandle, err);
    throw err;
  }
  const needle = options.name?.toLowerCase();
  const matching = columns.filter((c) => {
    if (options.valueType !== undefined && c.spec.valueType !== options.valueType) return false;
    if (needle !== undefined) {
      const label = readAnnotation(c.spec, Annotation.Label) ?? "";
      if (!c.spec.name.toLowerCase().includes(needle) && !label.toLowerCase().includes(needle))
        return false;
    }
    // Filter keys are names an agent gives: only keys a spec has itself match them.
    for (const [key, value] of Object.entries(options.annotations ?? {}))
      if (ownValue(c.spec.annotations ?? {}, key) !== value) return false;
    return true;
  });
  const offset = clampInt(options.offset, 0, 0, Number.MAX_SAFE_INTEGER);
  const limit = clampInt(options.limit, LIST_COLUMNS_DEFAULT, 1, LIST_COLUMNS_MAX);
  const page = matching.slice(offset, offset + limit);
  const end = offset + page.length;
  const full = options.detail === "full";
  return textResult(
    {
      total: matching.length,
      ...(matching.length !== columns.length ? { inFrame: columns.length } : {}),
      offset,
      hasMore: end < matching.length,
      ...(end < matching.length ? { nextOffset: end } : {}),
      columns: page.map((c) => ({
        columnId: c.columnId,
        name: c.spec.name,
        valueType: c.spec.valueType,
        label: readAnnotation(c.spec, Annotation.Label),
        ...(full
          ? {
              visibility: readAnnotation(c.spec, Annotation.Table.Visibility),
              domain: c.spec.domain,
              annotations: c.spec.annotations,
              axes: c.spec.axesSpec.map((a) => ({
                name: a.name,
                type: a.type,
                domain: a.domain,
                label: readAnnotation(a, Annotation.Label),
              })),
            }
          : { axes: c.spec.axesSpec.map((a) => a.name) }),
      })),
    },
    { hint: 'Ask for fewer columns: a smaller `limit`, `detail: "brief"`, or a `name` filter.' },
  );
}

/** Input of {@link columnValuesResult}. */
export type ColumnValuesInput = {
  pFrameHandle: PFrameHandle;
  /** The column's id as the agent wrote it: as listed, or any written form of the same id. */
  columnId: string;
  /** An axis of the column, by index or name: its values instead of the column's. */
  axis?: number | string;
  /** Case-insensitive substring the values must contain (string values only). */
  search?: string;
  limit?: number;
};

/**
 * The column of a PFrame an agent's column id names: listed under exactly that id, or under the
 * same id written another way (escaped, other spacing or key order, a PlRef for a global id).
 * Ids of older block APIs are not `ColumnUniversalId`s: they match only as listed.
 */
function findFrameColumn(
  listed: readonly PColumnIdAndSpec[],
  written: string,
): PColumnIdAndSpec | undefined {
  const exact = listed.find((c) => c.columnId === written);
  if (exact !== undefined) return exact;
  const canonical = parseColumnId(written);
  if (canonical === undefined) return undefined;
  return listed.find((c) => parseColumnId(c.columnId) === canonical);
}

/** The distinct values of a column, or of one of its axes, in a PFrame (`get_column_values`). */
export async function columnValuesResult(
  driver: DataQueryDriver,
  input: ColumnValuesInput,
  signal?: AbortSignal,
) {
  const handle = input.pFrameHandle;
  let listed: PColumnIdAndSpec[];
  try {
    listed = await driver.listColumns(handle);
  } catch (err) {
    if (isUnknownHandleError(err)) return staleHandleResult("PFrame", input.pFrameHandle, err);
    throw err;
  }
  const column = findFrameColumn(listed, input.columnId);
  if (column === undefined)
    return errorResult(
      `Column ${input.columnId} is not in PFrame ${input.pFrameHandle}.`,
      "list_columns on the PFrame gives the ids of its columns; ids can change when a block " +
        "runs again: list again.",
    );
  const { columnId, spec } = column;

  let axisSpec: AxisSpec | undefined;
  if (input.axis !== undefined) {
    const axes = spec.axesSpec;
    axisSpec =
      typeof input.axis === "number" ? axes[input.axis] : axes.find((a) => a.name === input.axis);
    if (axisSpec === undefined)
      return errorResult(
        `The column has no axis ${JSON.stringify(input.axis)}.`,
        `Its axes: ${axes.map((a, i) => `${i}: ${a.name}`).join(", ")}.`,
      );
  }
  const valueType = axisSpec !== undefined ? axisSpec.type : spec.valueType;
  if (input.search !== undefined && valueType !== "String")
    return errorResult(
      `\`search\` works on string values; these are ${valueType}.`,
      "Leave out `search`.",
    );

  const axisId = axisSpec !== undefined ? getAxisId(axisSpec) : undefined;
  const filters: PTableRecordFilter[] =
    input.search === undefined || input.search === ""
      ? []
      : [
          {
            type: "bySingleColumnV2",
            column:
              axisId !== undefined
                ? { type: "axis", id: axisId }
                : { type: "column", id: columnId },
            predicate: { operator: "StringIContains", substring: input.search },
          },
        ];
  const limit = clampInt(input.limit, COLUMN_VALUES_DEFAULT, 1, COLUMN_VALUES_MAX);
  let response: UniqueValuesResponse;
  try {
    response = await driver.getUniqueValues(
      handle,
      { columnId, ...(axisId !== undefined ? { axis: axisId } : {}), filters, limit },
      signal,
    );
  } catch (err) {
    if (isUnknownHandleError(err)) return staleHandleResult("PFrame", input.pFrameHandle, err);
    if (signal?.aborted)
      return errorResult(
        "Reading the values was stopped: it took too long or the request was cancelled.",
        "Narrow it with `search`, or ask for a smaller `limit`.",
      );
    return errorResult(`Reading the values failed: ${errorMessage(err)}`);
  }
  const values: (string | number)[] = [];
  let naDropped = 0;
  for (let i = 0; i < response.values.data.length; i++) {
    const v = exactValue(response.values, i);
    if (v === null) naDropped++;
    else values.push(v);
  }
  // A picked value is named by its ColumnValueId; only a column's own values have one, and only
  // a column a block can use: a block's export itself (GlobalPObjectId). Not a column local to
  // the block that made the frame, and not a filtered, overridden or discovered id over an
  // export, since block workflows resolve leaf ids only.
  const valueColumn = axisSpec === undefined ? parseColumnId(columnId) : undefined;
  const valueIds =
    valueColumn !== undefined && isGlobalPObjectId(valueColumn)
      ? createColumnValueIds({ column: valueColumn, values: values.map(String) })
      : undefined;
  return textResult(
    {
      columnId,
      ...(axisSpec !== undefined ? { axis: axisSpec.name } : {}),
      valueType,
      count: values.length,
      overflow: response.overflow,
      ...(naDropped > 0 ? { naDropped } : {}),
      values,
      ...(valueIds !== undefined ? { valueIds } : {}),
    },
    { hint: "Ask for fewer values: a smaller `limit`, or `search`." },
  );
}

/** What get_column_values needs of a project to read a pool column: a frame over the column. */
export interface PoolFrameProject {
  createPoolFrame(ids: readonly ColumnUniversalId[]): {
    getValue(): Promise<PoolFrame>;
    resetState(): void;
  };
}

/** Input of {@link poolColumnValuesResult}: that of {@link columnValuesResult}, with no frame. */
export type PoolColumnValuesInput = Omit<ColumnValuesInput, "pFrameHandle">;

/**
 * The distinct values of a column of the result pool, or of one of its axes (`get_column_values`
 * with `projectId`): read from a frame built over the column alone and released after. Its
 * `valueIds` name the column by its pool id, and come, as for a frame, only for a block's export
 * itself: a discovered pool column gets none.
 */
export async function poolColumnValuesResult(
  project: PoolFrameProject,
  projectId: ProjectId,
  driver: DataQueryDriver,
  input: PoolColumnValuesInput,
  signal?: AbortSignal,
) {
  const id = parseColumnId(input.columnId);
  if (id === undefined)
    return errorResult(
      `${input.columnId} is not a column id of the result pool.`,
      "Copy `columnId` whole from list_pool_columns.",
    );
  const frame = project.createPoolFrame([id]);
  try {
    let built: PoolFrame;
    try {
      built = await frame.getValue();
    } catch (err) {
      return errorResult(`Reading column ${id} failed: ${errorMessage(err)}`);
    }
    if (built.type === "refused") return poolColumnRefusedResult(built.refused, projectId);
    return await columnValuesResult(
      driver,
      { ...input, pFrameHandle: built.handle, columnId: id },
      signal,
    );
  } finally {
    frame.resetState();
  }
}

/** Why the values of pool columns cannot be read, by the issue the middle layer names. */
function poolColumnRefusedResult(refused: readonly PoolFrameRefusal[], projectId: ProjectId) {
  const lines: string[] = [];
  const hints = new Set<string>();
  for (const r of refused) {
    switch (r.issue) {
      case "unknown":
        lines.push(`${r.columnId}: not in the result pool of project ${projectId}.`);
        hints.add("Ids follow current specs: list_pool_columns again.");
        break;
      case "noData":
        lines.push(
          `${r.columnId}: has no data; its block has not run, or exports it from a pre-run only.`,
        );
        hints.add("Run the block (run_block), wait for it (await_block_done), then try again.");
        break;
      case "notReady":
        lines.push(`${r.columnId}: still being calculated by its block.`);
        hints.add("Wait for the block (await_block_done), then try again.");
        break;
      case "failed":
        lines.push(`${r.columnId}: its data failed: ${r.message ?? "no message"}.`);
        hints.add("get_block_logs and get_project_overview tell why the block failed.");
        break;
      case "filtered":
        lines.push(`${r.columnId}: filters an axis; its values would be the whole column's.`);
        hints.add("Read the values of the column it filters, its `source`.");
        break;
    }
  }
  return errorResult(`The values cannot be read.\n${lines.join("\n")}`, [...hints].join(" "));
}

/** Input of {@link queryTableResult}. */
export type QueryTableInput = {
  pTableHandle: PTableHandle;
  columns?: number[];
  offset: number;
  limit: number;
  maxLimit: number;
  transform?: string;
  transformTimeout: number;
};

/** What {@link queryTableResult} knows of a table an agent built with create_table. */
export type AgentTableRead = {
  /** What the table was built from may have changed since. */
  stale: boolean;
};

const STALE_TABLE_NOTE =
  "The columns this table was built from changed since (a block ran again, or the project " +
  "changed): call create_table again for current data.";

/**
 * Rows of a PTable (`query_table`). `agentTable`: the table is one an agent built with
 * create_table; the answer says so when it is stale, and the hints name create_table.
 * `unknownHandle`: the answer when the driver does not know the handle, instead of the default
 * one, which says the handle is stale.
 */
export async function queryTableResult(
  driver: DataQueryDriver,
  input: QueryTableInput,
  signal?: AbortSignal,
  agentTable?: AgentTableRead,
  unknownHandle?: () => ReturnType<typeof errorResult>,
) {
  const { pTableHandle, columns, transform, transformTimeout } = input;
  const handle = pTableHandle;
  const isAgentTable = agentTable !== undefined;
  const staleFlag = agentTable?.stale === true ? { stale: true, staleNote: STALE_TABLE_NOTE } : {};

  let spec: PTableColumnSpec[];
  let totalRows: number;
  try {
    spec = await driver.getSpec(handle);
    totalRows = (await driver.getShape(handle, signal)).rows;
  } catch (err) {
    if (isUnknownHandleError(err))
      return unknownHandle?.() ?? staleHandleResult("PTable", pTableHandle, err, isAgentTable);
    if (signal?.aborted)
      return errorResult(
        `Reading the size of the table failed: ${errorMessage(err)}`,
        "The read took too long or was cancelled: try again, or ask for a smaller table.",
      );
    throw err;
  }

  if (columns !== undefined && columns.length === 0)
    return errorResult(
      "`columns` is empty: there is nothing to read.",
      "Leave `columns` out to read every column, or name the indices of the ones you need.",
    );
  const columnIndices = columns ?? spec.map((_: PTableColumnSpec, i: number) => i);
  const outOfRange = columnIndices.filter((i) => !Number.isInteger(i) || i < 0 || i >= spec.length);
  if (outOfRange.length > 0)
    return errorResult(
      `No columns ${outOfRange.join(", ")}: the table has columns 0 to ${spec.length - 1}.`,
      isAgentTable
        ? "create_table listed the table's columns with their indices."
        : "get_block_outputs lists the table's columns with their indices.",
    );

  const offset = clampInt(input.offset, 0, 0, Number.MAX_SAFE_INTEGER);
  const effectiveLimit = Math.min(
    clampInt(input.limit, 50, 0, QUERY_MAX_ROWS),
    clampInt(input.maxLimit, 1000, 0, QUERY_MAX_ROWS),
  );
  const length = Math.max(0, Math.min(effectiveLimit, totalRows - offset));
  const range = { offset, length };

  let vectors: PTableVector[];
  try {
    vectors = length === 0 ? [] : await driver.getData(handle, columnIndices, range, signal);
  } catch (err) {
    if (isUnknownHandleError(err))
      return unknownHandle?.() ?? staleHandleResult("PTable", pTableHandle, err, isAgentTable);
    return errorResult(
      `Reading rows ${offset} to ${offset + length} of columns [${columnIndices.join(", ")}] ` +
        `failed: ${errorMessage(err)}`,
      signal?.aborted
        ? "The read took too long or was cancelled: ask for fewer rows or columns."
        : isAgentTable
          ? "Ask for fewer rows or columns; if a block it reads ran again, call create_table " +
            "again."
          : "Ask for fewer rows or columns; if the block ran again, get_block_outputs gives a " +
            "fresh handle.",
    );
  }

  const actualRows = vectors.length > 0 ? vectors[0].data.length : 0;
  const columnVectors = vectors.map((v) => vectorToJson(v, actualRows));
  const rows: unknown[][] = [];
  for (let r = 0; r < actualRows; r++) rows.push(columnVectors.map((col) => col[r]));

  const columnHeaders = columnIndices.map((idx: number) => {
    const s = spec[idx];
    return {
      index: idx,
      type: s.type,
      ...(s.type === "column" ? { columnId: s.id } : {}),
      name: s.spec.name,
      label: readAnnotation(s.spec, Annotation.Label),
    };
  });
  const bytesColumns = columnIndices.filter((_, i) => vectors[i]?.type === ValueType.Bytes);
  const bytesNote =
    bytesColumns.length > 0
      ? {
          note:
            `Columns ${bytesColumns.join(", ")} hold binary values; they are given by their ` +
            "size, `{bytes: N}`.",
        }
      : {};
  const hasMore = offset + actualRows < totalRows;

  if (transform) {
    try {
      const result = await safeEval(
        transform,
        { rows, columns: columnHeaders, offset, rowCount: actualRows, totalRows },
        transformTimeout,
      );
      return textResult(result);
    } catch (e: unknown) {
      return transformFailedResult(
        e,
        "Check your JS expression syntax. Available variables: rows, columns, offset, rowCount, " +
          "totalRows.",
      );
    }
  }

  return textResult(
    {
      ...staleFlag,
      offset,
      rowCount: actualRows,
      totalRows,
      hasMore,
      ...(hasMore ? { nextOffset: offset + actualRows } : {}),
      ...bytesNote,
      columns: columnHeaders,
      rows,
    },
    { hint: "Ask for fewer rows (`limit`) or columns (`columns`), or use `transform`." },
  );
}

/** What `query_table` works with besides the request ({@link queryTableToolResult}). */
export interface QueryTableDeps {
  driver: DataQueryDriver;
  tables: AgentTables;
  /** Runs `fn` holding the project, as a call on it does. */
  holdProject: <T>(projectId: ProjectId, fn: () => Promise<T>) => Promise<T>;
  /**
   * Runs `fn`, a read of `handle`, holding a loaded project whose block outputs carried it; `fn`
   * is told which, `undefined` when none is loaded and nothing is held.
   */
  withHandleOwner: <T>(
    handle: PTableHandle,
    fn: (owner: ProjectId | undefined) => Promise<T>,
  ) => Promise<T>;
}

/** How many times `query_table` looks a table of the agent's own up again when it went meanwhile. */
const AGENT_TABLE_READ_ATTEMPTS = 3;

/**
 * `query_table`: a table of the agent's own is read holding its project; any other handle holding a
 * project whose block outputs carried it.
 *
 * A handle is a hash of what the table holds, so a table the agent built and a block's table can
 * share it: a table of the agent's own that went is still read through a block that has it, and
 * only when none does (no owner is loaded, or the driver does not know the handle) the answer says
 * why the agent's table went.
 */
export async function queryTableToolResult(
  deps: QueryTableDeps,
  input: QueryTableInput,
  signal?: AbortSignal,
) {
  const handle = input.pTableHandle;
  for (let attempt = 0; attempt < AGENT_TABLE_READ_ATTEMPTS; attempt++) {
    const lookup = deps.tables.use(handle);
    if (lookup.type === "unknown") {
      // The handle lives as long as a project it came from stays loaded: the read holds one.
      return await deps.withHandleOwner(handle, () => queryTableResult(deps.driver, input, signal));
    }
    if (lookup.type === "gone") {
      const gone = () => goneTableResult(handle, lookup.reason);
      return await deps.withHandleOwner(handle, async (owner) =>
        owner === undefined
          ? gone()
          : await queryTableResult(deps.driver, input, signal, undefined, gone),
      );
    }
    // A table of the agent's own lives while the server holds its project: the read holds it.
    const { projectId, stale } = lookup;
    const read = await deps.holdProject(projectId, async () => {
      // The table may have gone between the lookup and the hold: then it is looked up again.
      if (!deps.tables.isOpenIn(handle, projectId)) return undefined;
      // Other calls building tables while this one reads must not evict it, nor may it expire.
      const endRead = deps.tables.beginRead(handle);
      try {
        return await queryTableResult(deps.driver, input, signal, { stale });
      } finally {
        endRead();
      }
    });
    if (read !== undefined) return read;
  }
  return errorResult(
    `Table ${handle} kept going and being built again while it was read.`,
    "Read it again.",
  );
}

/** Options of {@link blockOutputsResult}. */
export type BlockOutputsOptions = {
  /** The block the outputs are of: where its run stands, and whether its results follow its data. */
  block: { calculationStatus: string; stale: boolean };
  keys?: string[];
  maxColumns: number;
  /** `full`: PFrame and PTable handles become summaries; `none`: handles stay as they are. */
  resolveHandles: "full" | "none";
};

/**
 * The error texts of the failed outputs among `selected`, by output key. Outputs the caller named
 * give theirs whole, unless together they pass {@link NAMED_OUTPUT_ERRORS_CHARS}: then each is cut
 * in the middle to its share, keeping the root cause at the end. Otherwise the first
 * {@link OUTPUT_ERROR_TEXTS} give theirs cut at {@link OUTPUT_ERROR_CHARS}.
 */
function outputErrors(
  selected: Record<string, unknown>,
  summaries: Map<string, OutputSummary>,
  named: boolean,
): Map<string, string> {
  const texts: [string, string][] = [];
  for (const [key, output] of Object.entries(selected)) {
    if (summaries.get(key)?.status !== "error") continue;
    if (!named && texts.length >= OUTPUT_ERROR_TEXTS) break;
    const text = outputErrorText(output);
    if (text !== undefined) texts.push([key, text]);
  }
  if (!named) return new Map(texts.map(([key, text]) => [key, clip(text, OUTPUT_ERROR_CHARS)]));
  const share = Math.floor(NAMED_OUTPUT_ERRORS_CHARS / Math.max(1, texts.length));
  return new Map(texts.map(([key, text]) => [key, clipMiddle(text, share)]));
}

/**
 * The outputs of a block for `get_block_outputs`: `{ calculationStatus, stale, note?, outputs }`,
 * `outputs` output key → value, PFrame and PTable handles summed up (once per handle). An output
 * that failed, or has no value, gives its `status` and the error text instead
 * ({@link outputErrors}). `note` says when the results are from an earlier configuration.
 */
export async function blockOutputsResult(
  outputs: Record<string, unknown>,
  driver: OutputsDriver,
  options: BlockOutputsOptions,
  signal?: AbortSignal,
) {
  const all = Object.keys(outputs);
  if (options.keys !== undefined) {
    const unknown = options.keys.filter((k) => !Object.hasOwn(outputs, k));
    if (unknown.length > 0)
      return errorResult(
        `The block has no outputs ${unknown.join(", ")}.`,
        `Its outputs: ${all.join(", ") || "none"}.`,
      );
  }
  const keys = options.keys ?? all;
  const selected = Object.fromEntries(keys.map((k) => [k, outputs[k]]));
  const summaries = new Map(summarizeOutputs(selected).map((s) => [s.key, s]));
  const cache = new Map<string, unknown>();
  const errorOf = outputErrors(selected, summaries, options.keys !== undefined);

  const result: Record<string, unknown> = {};
  for (const key of keys) {
    const output = selected[key];
    const value = isRecord(output) ? output.value : undefined;
    const summary = summaries.get(key);
    if (summary === undefined || !summary.hasValue) {
      const error = errorOf.get(key);
      result[key] = {
        ok: summary?.ok ?? false,
        status: summary?.status ?? "error",
        ...(error !== undefined ? { error } : {}),
      };
      continue;
    }
    result[key] =
      options.resolveHandles === "full"
        ? await resolveHandlesInValue(value, driver, options.maxColumns, cache, signal)
        : value;
  }

  const { calculationStatus, stale } = options.block;
  return textResult(
    {
      calculationStatus,
      stale,
      ...(calculationStatus === "Done" && stale ? { note: STALE_RESULTS_NOTE } : {}),
      outputs: options.resolveHandles === "full" ? dedupeHandleSummaries(result) : result,
    },
    {
      hint:
        "Ask for fewer outputs (`keys`), a smaller `maxColumns`, or read one output with " +
        "get_block_state `transform`, e.g. `outputs.<key>?.value`.",
    },
  );
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) {
    const cause = err.cause instanceof Error ? `: ${err.cause.message}` : "";
    return `${err.message}${cause}`;
  }
  return String(err);
}

export function registerDataQueryTools(server: ToolRegistrar, ctx: ToolContext): void {
  const driver = (): DataQueryDriver => ctx.requireMl().internalDriverKit.pFrameDriver;

  server.registerTool(
    "get_block_outputs",
    {
      title: "Get Block Outputs",
      annotations: hints.read,
      description:
        "Get block output values: `{ calculationStatus, stale, note?, outputs }`, `outputs` a " +
        "JSON map, output key → value. `stale: true` with `calculationStatus` Done means the " +
        "results are from an earlier configuration (`note` says so); run_block runs it again. " +
        "PFrame/PTable handles are resolved inline to summaries with column specs (with " +
        "`columnId`, for get_column_values) and row counts; " +
        'a handle already summed up earlier appears as `{ sameAs: "<path>" }`, the path to its summary ' +
        "in this result written as a JS accessor (`main.table`, `list[0]`). " +
        "An output that failed or has no value gives `{ ok, status, error? }` instead: status " +
        "error with the error text (whole for an output named in `keys`, else cut short), or " +
        "pending. " +
        "Use this to discover block results and available data before querying tables.",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID"),
        keys: z
          .array(z.string())
          .optional()
          .describe("Only these outputs (default: all). get_block_state lists the output keys."),
        maxColumns: z
          .number()
          .optional()
          .default(30)
          .describe("Max columns to show per PFrame/PTable summary (default 30)."),
        resolveHandles: z
          .enum(["full", "none"])
          .optional()
          .describe(
            "`full` (default): PFrame and PTable handles become summaries; `none`: they stay " +
              "handle strings, which is faster.",
          ),
      }),
    },
    async ({ projectId, blockId, keys, maxColumns, resolveHandles }, call) => {
      return await ctx.withProject(projectId, async (project) => {
        const { block, error } = await findBlock(project, projectId, blockId);
        if (error) return error;
        const state = await project.getBlockState(blockId).getValue();
        if (!state.outputs)
          return errorResult(
            "Block has no outputs yet.",
            "The block may not have been run. Use get_project_overview to check its calculationStatus, then run_block if needed.",
          );
        ctx.rememberHandles(projectId, state.outputs);
        return await blockOutputsResult(
          state.outputs,
          driver(),
          { block, keys, maxColumns, resolveHandles: resolveHandles ?? "full" },
          querySignal(call?.mcpReq.signal),
        );
      });
    },
  );

  server.registerTool(
    "list_columns",
    {
      title: "List Columns",
      annotations: hints.read,
      description:
        "List the columns of a PFrame, a page at a time: `{ total, offset, hasMore, " +
        "nextOffset?, columns: [{ columnId, name, valueType, label, axes }] }`. Filter by " +
        '`name` (part of the name or label), `valueType` or `annotations`; `detail: "full"` ' +
        "adds domains, annotations and axis specs. `columnId` is the column's id as a block or " +
        "table refers to it. Use get_block_outputs first to find the PFrame handle; " +
        "get_column_values reads a column's values and their `valueIds` by its `columnId`.",
      inputSchema: z.object({
        pFrameHandle: pFrameHandleInput.describe(
          "PFrame handle (64-char hex hash from get_block_outputs)",
        ),
        name: z
          .string()
          .optional()
          .describe("Only columns whose name or label contains this (case-insensitive)."),
        valueType: z
          .string()
          .optional()
          .describe("Only columns of this value type: Int, Long, Float, Double, String…"),
        annotations: z
          .record(z.string(), z.string())
          .optional()
          .describe(
            'Only columns with these annotation values, e.g. `{"pl7.app/isAnchor": "true"}`.',
          ),
        detail: z
          .enum(["brief", "full"])
          .optional()
          .describe("`brief` (default): ids, names, labels, axis names; `full`: whole specs."),
        offset: z.number().optional().describe("Columns to skip (default 0)."),
        limit: z
          .number()
          .optional()
          .describe(
            `Columns per page (default ${LIST_COLUMNS_DEFAULT}, at most ${LIST_COLUMNS_MAX}).`,
          ),
      }),
    },
    async ({ pFrameHandle, ...options }) => {
      // The handle lives as long as a project it came from stays loaded: the read holds one.
      return await ctx.withHandleProject(pFrameHandle, () =>
        listColumnsResult(driver(), pFrameHandle, options),
      );
    },
  );

  server.registerTool(
    "get_column_values",
    {
      title: "Get Column Values",
      annotations: hints.read,
      description:
        "Get the distinct values of a column of a PFrame, or of one of its axes: the choices a " +
        "block offers for a value of its data (a sample, a chain, a gene…). Result: `{ " +
        "columnId, axis?, valueType, count, overflow, naDropped?, values, valueIds? }`; " +
        "`valueIds` holds the ColumnValueId of each value, in the same order: copy it into a " +
        "block that picks values. `valueIds` come only for a block's export itself, the " +
        "columns a block can use; a column local to one block, a filtered, overridden or " +
        "discovered column, or an axis, gives none. `overflow: true` means there are more " +
        "than `limit` values. " +
        "Missing values (NA) are left out. Column ids come from list_columns or the PFrame " +
        "summaries of get_block_outputs; values of a pool column come by `projectId` and its " +
        "`columnId` from list_pool_columns, instead of `pFrameHandle`.",
      inputSchema: z
        .object({
          pFrameHandle: pFrameHandleInput
            .optional()
            .describe("PFrame handle (64-char hex hash from get_block_outputs)"),
          projectId: projectIdInput
            .optional()
            .describe("Project of a result-pool column, instead of `pFrameHandle`."),
          columnId: frameColumnIdInput.describe(
            "Column id, from list_columns, or from list_pool_columns with `projectId`.",
          ),
          axis: z
            .union([z.number(), z.string()])
            .optional()
            .describe(
              "An axis of the column, by index or name: its values instead of the column's.",
            ),
          search: z
            .string()
            .optional()
            .describe("Only values that contain this text (case-insensitive; string values only)."),
          limit: z
            .number()
            .optional()
            .describe(
              `The most values to return (default ${COLUMN_VALUES_DEFAULT}, at most ` +
                `${COLUMN_VALUES_MAX}).`,
            ),
        })
        .refine((input) => (input.pFrameHandle === undefined) !== (input.projectId === undefined), {
          message: "Give `pFrameHandle` or `projectId`, one of them.",
        }),
    },
    async ({ pFrameHandle, projectId, ...input }, call) => {
      const signal = querySignal(call?.mcpReq.signal);
      if (projectId !== undefined)
        return await ctx.withProject(projectId, (project) =>
          poolColumnValuesResult(project, projectId, driver(), input, signal),
        );
      if (pFrameHandle === undefined)
        return errorResult("Give `pFrameHandle` or `projectId`, one of them.");
      return await ctx.withHandleProject(pFrameHandle, () =>
        columnValuesResult(driver(), { ...input, pFrameHandle }, signal),
      );
    },
  );

  server.registerTool(
    "query_table",
    {
      title: "Query Table",
      annotations: hints.read,
      description:
        "Query data from a PTable. Returns rows as arrays of values, with `columns: [{ index, " +
        "type, columnId?, name, label }]` (`columnId` on columns, not axes), `totalRows`, " +
        "`hasMore` and `nextOffset` for the next page. At most " +
        `${QUERY_MAX_ROWS} rows per call. The handle comes from get_block_outputs, or from ` +
        "create_table for a table of your own; for such a table `stale: true` says its source " +
        "columns changed since it was built (not given with `transform`). " +
        "Use `transform` to process results server-side and return only what you need.",
      inputSchema: z.object({
        pTableHandle: pTableHandleInput.describe(
          "PTable handle (64-char hex hash from get_block_outputs or create_table)",
        ),
        columns: z
          .array(z.number())
          .optional()
          .describe(
            "Column indices to retrieve (default: all; not empty). get_block_outputs and " +
              "create_table list column indices. Binary columns give each value's size, " +
              "`{bytes: N}`.",
          ),
        offset: z.number().optional().default(0).describe("Row offset (default 0)"),
        limit: z.number().optional().default(50).describe("Number of rows to return (default 50)."),
        maxLimit: z
          .number()
          .optional()
          .default(1000)
          .describe(
            `Upper bound for limit (default 1000). Raise it for large reads; never above ` +
              `${QUERY_MAX_ROWS}.`,
          ),
        transform: z
          .string()
          .optional()
          .describe(
            "JS expression evaluated server-side against query results. " +
              "Available variables: `rows` (array of row arrays), `columns` (column headers), " +
              "`offset`, `rowCount`, `totalRows`. " +
              "Example: `rows.map(r => r[0])` — extract first column only.",
          ),
        transformTimeout: z
          .number()
          .optional()
          .default(5000)
          .describe(expressionTimeoutText("transform evaluation", 5000)),
      }),
    },
    async (input, call) =>
      await queryTableToolResult(
        {
          driver: driver(),
          tables: ctx.agentTables,
          holdProject: (projectId, fn) => ctx.withProject(projectId, () => fn()),
          withHandleOwner: (handle, fn) => ctx.withHandleProject(handle, fn),
        },
        input,
        querySignal(call?.mcpReq.signal),
      ),
  );
}
