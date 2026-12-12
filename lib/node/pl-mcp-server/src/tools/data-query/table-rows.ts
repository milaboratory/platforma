import type { PTableColumnSpec, PTableHandle, PTableVector } from "@milaboratories/pl-middle-layer";
import {
  Annotation,
  isPFrameUnknownHandleError,
  isValueNA,
  pTableValue,
  readAnnotation,
  ValueType,
} from "@milaboratories/pl-model-common";
import { errorMessage } from "../errors";
import { type PageBounds, pageWindow } from "../paging";
import { refusalResult, textResult, transformFailedResult } from "../results";
import { safeEval } from "../sandbox";
import { type DataQueryDriver, staleHandleResult } from "./driver";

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

/** The most rows one `query_table` call returns. */
export const QUERY_MAX_ROWS = 10_000;
/**
 * The rows of a `query_table` page: a row is one value per column, so many fit. A limit of 0 is
 * taken: it reads the column headers and `totalRows` alone.
 */
export const QUERY_PAGE: PageBounds = { defaultLimit: 50, maxLimit: QUERY_MAX_ROWS, minLimit: 0 };

/** Input of {@link queryTableResult}. */
export type QueryTableInput = {
  pTableHandle: PTableHandle;
  columns?: number[];
  offset?: number;
  limit?: number;
  transform?: string;
  transformTimeout?: number;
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
 */
export async function queryTableResult(
  driver: DataQueryDriver,
  input: QueryTableInput,
  signal?: AbortSignal,
  agentTable?: AgentTableRead,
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
    if (isPFrameUnknownHandleError(err)) return staleHandleResult("PTable", pTableHandle, err);
    if (signal?.aborted)
      return refusalResult(
        "read-stopped",
        `Reading the size of the table failed: ${errorMessage(err)}`,
        "The read took too long or was cancelled: try again, or ask for a smaller table.",
      );
    throw err;
  }

  if (columns !== undefined && columns.length === 0)
    return refusalResult(
      "invalid-arguments",
      "`columns` is empty: there is nothing to read.",
      "Leave `columns` out to read every column, or name the indices of the ones you need.",
    );
  const columnIndices = columns ?? spec.map((_: PTableColumnSpec, i: number) => i);
  const outOfRange = columnIndices.filter((i) => !Number.isInteger(i) || i < 0 || i >= spec.length);
  if (outOfRange.length > 0)
    return refusalResult(
      "column-not-found",
      `No columns ${outOfRange.join(", ")}: the table has columns 0 to ${spec.length - 1}.`,
      isAgentTable
        ? "create_table listed the table's columns with their indices."
        : "get_block_outputs lists the table's columns with their indices.",
    );

  const { offset, limit: effectiveLimit } = pageWindow(input, QUERY_PAGE);
  const length = Math.max(0, Math.min(effectiveLimit, totalRows - offset));
  const range = { offset, length };

  let vectors: PTableVector[];
  try {
    vectors = length === 0 ? [] : await driver.getData(handle, columnIndices, range, signal);
  } catch (err) {
    if (isPFrameUnknownHandleError(err)) return staleHandleResult("PTable", pTableHandle, err);
    return refusalResult(
      signal?.aborted ? "read-stopped" : "read-failed",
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
