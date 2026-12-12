import type { PoolFrame, PoolFrameRefusal, PTableVector } from "@milaboratories/pl-middle-layer";
import {
  Annotation,
  isPFrameUnknownHandleError,
  getAxisId,
  isValueNA,
  pTableValue,
  readAnnotation,
  type AxisSpec,
  type ColumnUniversalId,
  type PColumnIdAndSpec,
  createColumnValueIds,
  isGlobalPObjectId,
  type PFrameHandle,
  type PTableRecordFilter,
  type ProjectId,
  type UniqueValuesResponse,
} from "@milaboratories/pl-model-common";
import { ownValue } from "@milaboratories/pl-middle-layer";
import { errorMessage } from "../errors";
import { columnIdFromAgent } from "../ids";
import { type PageBounds, pageWindow } from "../paging";
import { refusalResult, textResult } from "../results";
import { type DataQueryDriver, staleHandleResult } from "./driver";

/** The columns of a `list_columns` page: a brief column is small, so more fit than in a list. */
export const LIST_COLUMNS_PAGE: PageBounds = { defaultLimit: 100, maxLimit: 1000 };
/** The values `get_column_values` asks the driver for: single values, so many fit. */
export const COLUMN_VALUES_PAGE: PageBounds = { defaultLimit: 100, maxLimit: 10_000 };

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
    if (isPFrameUnknownHandleError(err)) return staleHandleResult("PFrame", pFrameHandle, err);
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
  const { offset, limit } = pageWindow(options, LIST_COLUMNS_PAGE);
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
 * same id written another way (escaped, other spacing or key order at its top level, a PlRef for a
 * global id). Ids of older block APIs are not `ColumnUniversalId`s: they match only as listed.
 */
function findFrameColumn(
  listed: readonly PColumnIdAndSpec[],
  written: string,
): PColumnIdAndSpec | undefined {
  const exact = listed.find((c) => c.columnId === written);
  if (exact !== undefined) return exact;
  const canonical = columnIdFromAgent(written);
  if (canonical === undefined) return undefined;
  return listed.find((c) => columnIdFromAgent(c.columnId) === canonical);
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
    if (isPFrameUnknownHandleError(err))
      return staleHandleResult("PFrame", input.pFrameHandle, err);
    throw err;
  }
  const column = findFrameColumn(listed, input.columnId);
  if (column === undefined)
    return refusalResult(
      "column-not-found",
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
      return refusalResult(
        "axis-not-found",
        `The column has no axis ${JSON.stringify(input.axis)}.`,
        `Its axes: ${axes.map((a, i) => `${i}: ${a.name}`).join(", ")}.`,
      );
  }
  const valueType = axisSpec !== undefined ? axisSpec.type : spec.valueType;
  if (input.search !== undefined && valueType !== "String")
    return refusalResult(
      "invalid-arguments",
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
  const { limit } = pageWindow(input, COLUMN_VALUES_PAGE);
  let response: UniqueValuesResponse;
  try {
    response = await driver.getUniqueValues(
      handle,
      { columnId, ...(axisId !== undefined ? { axis: axisId } : {}), filters, limit },
      signal,
    );
  } catch (err) {
    if (isPFrameUnknownHandleError(err))
      return staleHandleResult("PFrame", input.pFrameHandle, err);
    if (signal?.aborted)
      return refusalResult(
        "read-stopped",
        "Reading the values was stopped: it took too long or the request was cancelled.",
        "Narrow it with `search`, or ask for a smaller `limit`.",
      );
    return refusalResult("read-failed", `Reading the values failed: ${errorMessage(err)}`);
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
  const valueIds =
    axisSpec === undefined && isGlobalPObjectId(columnId)
      ? createColumnValueIds({ column: columnId, values: values.map(String) })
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
  const id = columnIdFromAgent(input.columnId);
  if (id === undefined)
    return refusalResult(
      "column-not-found",
      `${input.columnId} is not a column id of the result pool.`,
      "Copy `columnId` whole from list_pool_columns.",
    );
  const frame = project.createPoolFrame([id]);
  try {
    let built: PoolFrame;
    try {
      built = await frame.getValue();
    } catch (err) {
      return refusalResult("read-failed", `Reading column ${id} failed: ${errorMessage(err)}`);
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
  return refusalResult(
    "columns-unreadable",
    `The values cannot be read.\n${lines.join("\n")}`,
    [...hints].join(" "),
  );
}
