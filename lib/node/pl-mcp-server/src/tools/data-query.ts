import type {
  PFrameHandle,
  PTableHandle,
  PTableColumnSpec,
  PTableVector,
} from "@milaboratories/pl-middle-layer";
import {
  Annotation,
  isPFrameDriverError,
  pTableValue,
  readAnnotation,
  PFrameDriver,
} from "@milaboratories/pl-model-common";
import { z } from "zod";
import { projectIdInput, blockIdInput, pFrameHandleInput, pTableHandleInput } from "./ids";
import type { ToolContext, ToolRegistrar } from "./types";
import { safeEval } from "./sandbox";
import { errorResult, hints, textResult, transformFailedResult } from "./types";
import { findBlock } from "./readiness";

const HEX_HASH_RE = /^[a-f0-9]{64}$/;

/**
 * The error of a tool given a handle the driver does not know (any more). A handle lives as long as
 * a project it came from stays loaded, and the server lets a project go some time after the last
 * call on it.
 */
function staleHandleResult(kind: "PFrame" | "PTable", handle: string, err: Error) {
  return errorResult(
    `${kind} handle ${handle} is not valid: ${err.message}`,
    "Handles stop working some time after the last call on their project. " +
      "Call get_block_outputs again for a fresh handle.",
  );
}

/** Whether `err` is the driver's answer to a handle it does not know (any more). */
function isUnknownHandleError(err: unknown): err is Error {
  return isPFrameDriverError(err) && /^Invalid P(Frame|Table) handle/.test(err.message);
}

/**
 * Try to resolve a 64-char hex handle as PTable, then PFrame.
 * Returns a summary object or the original string if neither works.
 */
async function resolveHandle(
  handle: string,
  driver: PFrameDriver,
  maxColumns: number,
  cache: Map<string, unknown>,
): Promise<unknown> {
  if (cache.has(handle)) return cache.get(handle);

  // Try PTable first (has rows — more useful info)
  try {
    const spec = await driver.getSpec(handle as PTableHandle);
    const shape = await driver.getShape(handle as PTableHandle);
    const summary: Record<string, unknown> = {
      _type: "PTable",
      handle,
      rows: shape.rows,
      columnCount: spec.length,
      columns: spec.slice(0, maxColumns).map((s: PTableColumnSpec, idx: number) => ({
        index: idx,
        type: s.type,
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
  driver: Parameters<typeof resolveHandle>[1],
  maxColumns: number,
  cache: Map<string, unknown>,
): Promise<unknown> {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return HEX_HASH_RE.test(value) ? resolveHandle(value, driver, maxColumns, cache) : value;
  }
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return Promise.all(value.map((v) => resolveHandlesInValue(v, driver, maxColumns, cache)));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = await resolveHandlesInValue(v, driver, maxColumns, cache);
  }
  return out;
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

/** Converts a PTableVector column to a JSON-serializable array using the SDK helper. */
function vectorToJson(vector: PTableVector, rows: number): (string | number | null)[] {
  const result: (string | number | null)[] = [];
  for (let i = 0; i < rows; i++) {
    result.push(pTableValue(vector, i));
  }
  return result;
}

export function registerDataQueryTools(server: ToolRegistrar, ctx: ToolContext): void {
  server.registerTool(
    "get_block_outputs",
    {
      title: "Get Block Outputs",
      annotations: hints.read,
      description:
        "Get block output values as a JSON map. " +
        "PFrame/PTable handles are resolved inline to summaries with column specs and row counts; " +
        'a handle already summed up earlier appears as `{ sameAs: "<path>" }`, the path to its summary ' +
        "in this result written as a JS accessor (`main.table`, `list[0]`). " +
        "Use this to discover block results and available data before querying tables.",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID"),
        maxColumns: z
          .number()
          .optional()
          .default(30)
          .describe("Max columns to show per PFrame/PTable summary (default 30)."),
      }),
    },
    async ({ projectId, blockId, maxColumns }) => {
      return await ctx.withProject(projectId, async (project) => {
        const { error } = await findBlock(project, projectId, blockId);
        if (error) return error;
        const state = await project.getBlockState(blockId).getValue();
        if (!state.outputs)
          return errorResult(
            "Block has no outputs yet.",
            "The block may not have been run. Use get_project_overview to check its calculationStatus, then run_block if needed.",
          );
        const outputs = state.outputs as Record<string, { ok?: boolean; value?: unknown }>;
        const driver = ctx.requireMl().internalDriverKit.pFrameDriver;
        const cache = new Map<string, unknown>();

        const result: Record<string, unknown> = {};
        for (const [key, output] of Object.entries(outputs)) {
          if (!output?.ok || output.value == null) {
            result[key] = { ok: output?.ok ?? false };
            continue;
          }
          result[key] = await resolveHandlesInValue(output.value, driver, maxColumns, cache);
        }

        return textResult(dedupeHandleSummaries(result), {
          hint:
            "Read one output at a time: get_block_state with `transform`, e.g. " +
            "`outputs.<key>?.value`; or a smaller `maxColumns`.",
        });
      });
    },
  );

  server.registerTool(
    "list_columns",
    {
      title: "List Columns",
      annotations: hints.read,
      description:
        "List all columns in a PFrame with their specs. Use get_block_outputs first to find the PFrame handle.",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project the handle came from"),
        pFrameHandle: pFrameHandleInput.describe(
          "PFrame handle (64-char hex hash from get_block_outputs)",
        ),
      }),
    },
    async ({ projectId, pFrameHandle }) => {
      // The handle lives as long as its project stays loaded: the read holds it.
      return await ctx.withProject(projectId, async () => {
        const pFrameDriver = ctx.requireMl().internalDriverKit.pFrameDriver;
        let columns;
        try {
          columns = await pFrameDriver.listColumns(pFrameHandle);
        } catch (err) {
          if (isUnknownHandleError(err)) return staleHandleResult("PFrame", pFrameHandle, err);
          throw err;
        }
        return textResult(
          columns.map((c) => ({
            columnId: c.columnId,
            name: c.spec.name,
            valueType: c.spec.valueType,
            label: readAnnotation(c.spec, Annotation.Label),
            visibility: readAnnotation(c.spec, Annotation.Table.Visibility),
            axes: c.spec.axesSpec.map((a) => ({
              name: a.name,
              type: a.type,
              label: readAnnotation(a, Annotation.Label),
            })),
          })),
        );
      });
    },
  );

  server.registerTool(
    "query_table",
    {
      title: "Query Table",
      annotations: hints.read,
      description:
        "Query data from a PTable. Returns rows as arrays of values. Use get_block_outputs first to find the PTable handle. " +
        "Use `transform` to process results server-side and return only what you need.",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project the handle came from"),
        pTableHandle: pTableHandleInput.describe(
          "PTable handle (64-char hex hash from get_block_outputs)",
        ),
        columns: z
          .array(z.number())
          .optional()
          .describe(
            "Column indices to retrieve (default: all). Use get_block_outputs to see column indices.",
          ),
        offset: z.number().optional().default(0).describe("Row offset (default 0)"),
        limit: z.number().optional().default(50).describe("Number of rows to return (default 50)."),
        maxLimit: z
          .number()
          .optional()
          .default(1000)
          .describe("Upper bound for limit (default 1000). Increase for large exports."),
        transform: z
          .string()
          .optional()
          .describe(
            "JS expression evaluated server-side against query results. " +
              "Available variables: `rows` (array of row arrays), `columns` (column headers), `offset`, `rowCount`. " +
              "Example: `rows.map(r => r[0])` — extract first column only.",
          ),
        transformTimeout: z
          .number()
          .optional()
          .default(5000)
          .describe("Timeout in ms for transform evaluation (default 5000)."),
      }),
    },
    async ({
      projectId,
      pTableHandle,
      columns,
      offset,
      limit,
      maxLimit,
      transform,
      transformTimeout,
    }) => {
      // The handle lives as long as its project stays loaded: the read holds it.
      return await ctx.withProject(projectId, async () => {
        const pFrameDriver = ctx.requireMl().internalDriverKit.pFrameDriver;
        const handle = pTableHandle;

        let spec;
        try {
          spec = await pFrameDriver.getSpec(handle);
        } catch (err) {
          if (isUnknownHandleError(err)) return staleHandleResult("PTable", pTableHandle, err);
          throw err;
        }

        const effectiveLimit = Math.min(limit, maxLimit);
        const range = { offset, length: effectiveLimit };

        // If no columns specified, get all
        const columnIndices = columns ?? spec.map((_: PTableColumnSpec, i: number) => i);

        let vectors: PTableVector[];
        try {
          vectors = await pFrameDriver.getData(handle, columnIndices, range);
        } catch (err) {
          if (isUnknownHandleError(err)) return staleHandleResult("PTable", pTableHandle, err);
          return textResult({
            error: `getData failed: ${err}`,
            columnIndices,
            range,
          });
        }

        const actualRows = vectors.length > 0 ? vectors[0].data.length : 0;
        const columnVectors = vectors.map((v) => vectorToJson(v, actualRows));
        const rows: unknown[][] = [];
        for (let r = 0; r < actualRows; r++) {
          rows.push(columnVectors.map((col) => col[r]));
        }

        const columnHeaders = columnIndices.map((idx: number) => {
          const s = spec[idx];
          return {
            index: idx,
            type: s.type,
            name: s.type === "column" ? s.spec.name : s.spec.name,
            label: readAnnotation(s.spec, Annotation.Label),
          };
        });

        if (transform) {
          try {
            const result = await safeEval(
              transform,
              {
                rows,
                columns: columnHeaders,
                offset,
                rowCount: actualRows,
              },
              transformTimeout,
            );
            return textResult(result);
          } catch (e: unknown) {
            return transformFailedResult(
              e,
              "Check your JS expression syntax. Available variables: rows, columns, offset, rowCount.",
            );
          }
        }

        return textResult({
          offset,
          rowCount: actualRows,
          columns: columnHeaders,
          rows,
        });
      });
    },
  );
}
