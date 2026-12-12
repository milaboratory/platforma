import type { PFrameHandle, PTableColumnSpec, PTableHandle } from "@milaboratories/pl-middle-layer";
import {
  Annotation,
  isPFrameUnknownHandleError,
  readAnnotation,
  type BlockId,
  type ProjectId,
} from "@milaboratories/pl-model-common";
import { isPlainObject } from "@milaboratories/helpers";
import { childPath, elementPath, hasPFrameHandleForm } from "@milaboratories/pl-middle-layer";
import { RESULT_CHAR_LIMIT, refusalResult, textResult } from "../results";
import { type BlockLookupProject, findBlock } from "../block-lookup";
import { STALE_RESULTS_NOTE } from "../readiness";
import { clipMiddle, failedOutputsNote, outputErrorText, summarizeOutputs } from "../tokens";
import type { OutputsDriver } from "./driver";

/**
 * Try to resolve a value of the handle form as PTable, then PFrame.
 * Returns a summary object or the original string if neither works.
 */
async function resolveHandle(
  handle: string,
  driver: OutputsDriver,
  maxColumns: number,
  cache: Map<string, unknown>,
): Promise<unknown> {
  if (cache.has(handle)) return cache.get(handle);

  // Try PTable first. Its spec only: counting rows would build the whole join.
  try {
    const spec = await driver.getSpec(handle as PTableHandle);
    const summary: Record<string, unknown> = {
      _type: "PTable",
      handle,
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
  } catch (err: unknown) {
    // Not a PTable; any other failure of the driver is the call's.
    if (!isPFrameUnknownHandleError(err)) throw err;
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
  } catch (err: unknown) {
    // Not a PFrame either: a value that only looks like a handle.
    if (!isPFrameUnknownHandleError(err)) throw err;
  }

  cache.set(handle, handle);
  return handle;
}

/**
 * Recursively walk a value tree, replacing PFrame/PTable handles
 * with PFrame/PTable summaries (column specs).
 */
async function resolveHandlesInValue(
  value: unknown,
  driver: OutputsDriver,
  maxColumns: number,
  cache: Map<string, unknown>,
): Promise<unknown> {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return hasPFrameHandleForm(value) ? resolveHandle(value, driver, maxColumns, cache) : value;
  }
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return Promise.all(value.map((v) => resolveHandlesInValue(v, driver, maxColumns, cache)));
  }
  const entries: [string, unknown][] = [];
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    entries.push([k, await resolveHandlesInValue(v, driver, maxColumns, cache)]);
  }
  // `Object.fromEntries` defines own keys: a key such as `__proto__` stays a key of the copy.
  return Object.fromEntries(entries);
}

/**
 * Replaces every PFrame or PTable summary of `outputs` (output key → resolved value) whose handle
 * an earlier one already summed up with `{ sameAs: "<path>" }`, the path to that first summary in
 * `outputs`, written as a JavaScript accessor: `main.table`, `list[0]`, `["a key"].x`. Outputs are
 * walked in their order, values depth-first. A block often gives the same table in two outputs:
 * each summary is then given once, and every repeat names the one it repeats.
 */
export function dedupeHandleSummaries(outputs: Record<string, unknown>): Record<string, unknown> {
  const firstSeen = new Map<string, string>();
  const walk = (value: unknown, path: string): unknown => {
    if (typeof value !== "object" || value === null) return value;
    if (Array.isArray(value)) return value.map((v, i) => walk(v, elementPath(path, i)));
    const record: Record<string, unknown> = Object.fromEntries(Object.entries(value));
    const handle = record.handle;
    if ((record._type === "PTable" || record._type === "PFrame") && typeof handle === "string") {
      const first = firstSeen.get(handle);
      if (first !== undefined) return { sameAs: first };
      firstSeen.set(handle, path);
      return record;
    }
    return Object.fromEntries(
      Object.entries(record).map(([k, v]) => [k, walk(v, childPath(path, k))]),
    );
  };
  return Object.fromEntries(
    Object.entries(outputs).map(([key, v]) => [key, walk(v, childPath("", key))]),
  );
}

/** Options of {@link blockOutputsResult}. */
export type BlockOutputsOptions = {
  /** The block the outputs are of: where its run stands, and whether its results follow its data. */
  block: { calculationStatus: string; stale: boolean };
  keys?: string[];
  maxColumns: number;
};

/** The most characters of the error text of one output named in `keys`; it is cut in the middle. */
export const NAMED_OUTPUT_ERROR_CHARS = RESULT_CHAR_LIMIT / 2;

/**
 * The outputs of a block for `get_block_outputs`: `{ calculationStatus, stale, note?, outputs }`,
 * `outputs` output key → value, PFrame and PTable handles summed up (once per handle). An output
 * that failed, or has no value, gives its `status` instead; a failed output named in `keys` also
 * its error text, one not named a note saying how to read it. `note` says when the results are
 * from an earlier configuration.
 */
export async function blockOutputsResult(
  outputs: Record<string, unknown>,
  driver: OutputsDriver,
  options: BlockOutputsOptions,
) {
  const all = Object.keys(outputs);
  if (options.keys !== undefined) {
    const unknown = options.keys.filter((k) => !Object.hasOwn(outputs, k));
    if (unknown.length > 0)
      return refusalResult(
        "output-not-found",
        `The block has no outputs ${unknown.join(", ")}.`,
        `Its outputs: ${all.join(", ") || "none"}.`,
      );
  }
  const keys = options.keys ?? all;
  const selected = Object.fromEntries(keys.map((k) => [k, outputs[k]]));
  const summaries = new Map(summarizeOutputs(selected).map((s) => [s.key, s]));
  const cache = new Map<string, unknown>();

  const result: Record<string, unknown> = {};
  for (const key of keys) {
    const output = selected[key];
    const summary = summaries.get(key);
    if (summary === undefined || !summary.hasValue) {
      const status = summary?.status ?? "error";
      const error = status === "error" ? outputErrorText(output) : undefined;
      result[key] =
        error === undefined
          ? { status }
          : options.keys !== undefined
            ? { status, error: clipMiddle(error, NAMED_OUTPUT_ERROR_CHARS) }
            : { status, note: failedOutputsNote(1, key) };
      continue;
    }
    const value = isPlainObject(output) ? output.value : undefined;
    result[key] = await resolveHandlesInValue(value, driver, options.maxColumns, cache);
  }

  const { calculationStatus, stale } = options.block;
  return textResult(
    {
      calculationStatus,
      stale,
      ...(calculationStatus === "Done" && stale ? { note: STALE_RESULTS_NOTE } : {}),
      outputs: dedupeHandleSummaries(result),
    },
    {
      hint:
        "Ask for fewer outputs (`keys`), a smaller `maxColumns`, or read one output with " +
        "get_block_state `transform`, e.g. `outputs.<key>?.value`.",
    },
  );
}

/** What get_block_outputs reads of a project; a middle-layer `Project` has it. */
export type BlockOutputsProject = BlockLookupProject<{
  id: string;
  calculationStatus: string;
  stale: boolean;
}> & {
  getBlockState(blockId: BlockId): { getValue(): Promise<{ outputs?: Record<string, unknown> }> };
};

/**
 * get_block_outputs on one project: the block must be in it and have outputs; then
 * {@link blockOutputsResult}, with the handles summed up by `driver`.
 */
export async function blockOutputs(
  project: BlockOutputsProject,
  projectId: ProjectId,
  input: { blockId: BlockId; keys?: string[]; maxColumns: number },
  driver: () => OutputsDriver,
) {
  const { blockId, keys, maxColumns } = input;
  const found = await findBlock(project, projectId, blockId);
  if (found.refusal) return refusalResult(found.refusal);
  const { block } = found;
  const state = await project.getBlockState(blockId).getValue();
  if (!state.outputs)
    return refusalResult(
      "no-outputs",
      "Block has no outputs yet.",
      "The block may not have been run. Use get_project_overview to check its calculationStatus, then run_block if needed.",
    );
  return await blockOutputsResult(state.outputs, driver(), { block, keys, maxColumns });
}
