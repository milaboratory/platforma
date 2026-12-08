import { z } from "zod";
import type { Tool } from "../define";
import { defineTool } from "../define";
import {
  blockIdInput,
  frameColumnIdInput,
  pFrameHandleInput,
  projectIdInput,
  pTableHandleInput,
} from "../ids";
import type { ProjectMiddleLayer, ToolContext } from "../context";
import { hints } from "../hints";
import { readSignal } from "../read-signal";
import { transformArgs } from "../sandbox";
import { limitArg, pagingArgs } from "../paging";
import { blockOutputs } from "./block-outputs";
import {
  COLUMN_VALUES_PAGE,
  columnValuesResult,
  LIST_COLUMNS_PAGE,
  listColumnsResult,
  poolColumnValuesResult,
} from "./columns";
import type { DataQueryDriver } from "./driver";
import { QUERY_MAX_ROWS, QUERY_PAGE, queryTableResult } from "./table-rows";

export function dataQueryTools(ctx: ToolContext): Tool[] {
  // The driver of the middle layer the project is of, not of the one the server has now.
  const driver = (ml: ProjectMiddleLayer): DataQueryDriver => ml.internalDriverKit.pFrameDriver;

  return [
    defineTool({
      name: "get_block_outputs",
      title: "Get Block Outputs",
      hints: hints.read,
      description:
        "Get block output values: `{ calculationStatus, stale, note?, outputs }`, `outputs` a " +
        "JSON map, output key → value. `stale: true` with `calculationStatus` Done means the " +
        "results are from an earlier configuration (`note` says so); run_block runs it again. " +
        "PFrame/PTable handles are resolved inline to summaries with column specs (with " +
        "`columnId`, for get_column_values); query_table counts rows; " +
        'a handle already summed up earlier appears as `{ sameAs: "<path>" }`, the path to its summary ' +
        "in this result written as a JS accessor (`main.table`, `list[0]`). " +
        "An output that failed or has no value gives `{ status }` instead (error or pending); a " +
        "failed one named in `keys` adds its `error` text. " +
        "Use this to discover block results and available data before querying tables.",
      input: z.object({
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
      }),
      handler: async ({ projectId, ...input }) =>
        await ctx.withProject(projectId, (project, ml) =>
          blockOutputs(project, projectId, input, () => driver(ml)),
        ),
    }),
    defineTool({
      name: "list_columns",
      title: "List Columns",
      hints: hints.read,
      description:
        "List the columns of a PFrame, a page at a time: `{ total, offset, hasMore, " +
        "nextOffset?, columns: [{ columnId, name, valueType, label, axes }] }`. Filter by " +
        '`name` (part of the name or label), `valueType` or `annotations`; `detail: "full"` ' +
        "adds domains, annotations and axis specs. `columnId` is the column's id as a block or " +
        "table refers to it. Use get_block_outputs first to find the PFrame handle; " +
        "get_column_values reads a column's values and their `valueIds` by its `columnId`.",
      input: z.object({
        projectId: projectIdInput.describe("Project the handle came from"),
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
        ...pagingArgs("columns", LIST_COLUMNS_PAGE),
      }),
      handler: async ({ projectId, pFrameHandle, ...options }) => {
        // The handle lives as long as its project stays loaded: the read holds it.
        return await ctx.withProject(projectId, (_project, ml) =>
          listColumnsResult(driver(ml), pFrameHandle, options),
        );
      },
    }),
    defineTool({
      name: "get_column_values",
      title: "Get Column Values",
      hints: hints.read,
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
        "summaries of get_block_outputs; values of a pool column come by its `columnId` from " +
        "list_pool_columns, without `pFrameHandle`.",
      input: z.object({
        projectId: projectIdInput.describe(
          "Project the handle came from, or of the result-pool column.",
        ),
        pFrameHandle: pFrameHandleInput
          .optional()
          .describe(
            "PFrame handle (64-char hex hash from get_block_outputs); omit for a pool column.",
          ),
        columnId: frameColumnIdInput.describe(
          "Column id, from list_columns, or from list_pool_columns without `pFrameHandle`.",
        ),
        axis: z
          .union([z.number(), z.string()])
          .optional()
          .describe("An axis of the column, by index or name: its values instead of the column's."),
        search: z
          .string()
          .optional()
          .describe("Only values that contain this text (case-insensitive; string values only)."),
        limit: limitArg("values", COLUMN_VALUES_PAGE),
      }),
      handler: async ({ pFrameHandle, projectId, ...input }, call) => {
        const signal = readSignal(call?.mcpReq.signal);
        return await ctx.withProject(projectId, (project, ml) =>
          pFrameHandle === undefined
            ? poolColumnValuesResult(project, projectId, driver(ml), input, signal)
            : columnValuesResult(driver(ml), { ...input, pFrameHandle }, signal),
        );
      },
    }),
    defineTool({
      name: "query_table",
      title: "Query Table",
      hints: hints.read,
      description:
        "Query data from a PTable. Returns rows as arrays of values, with `columns: [{ index, " +
        "type, columnId?, name, label }]` (`columnId` on columns, not axes), `totalRows`, " +
        "`hasMore` and `nextOffset` for the next page. At most " +
        `${QUERY_MAX_ROWS} rows per call. The handle comes from get_block_outputs, or from ` +
        "create_table for a table of your own; for such a table `stale: true` says its source " +
        "columns changed since it was built (not given with `transform`). " +
        "Use `transform` to process results server-side and return only what you need.",
      input: z.object({
        projectId: projectIdInput.describe("Project the handle came from"),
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
        ...pagingArgs(
          "rows",
          QUERY_PAGE,
          "A limit of 0 reads only the column headers and `totalRows`.",
        ),
        ...transformArgs(
          "JS expression evaluated server-side against query results. " +
            "Available variables: `rows` (array of row arrays), `columns` (column headers), " +
            "`offset`, `rowCount`, `totalRows`. " +
            "Example: `rows.map(r => r[0])` — extract first column only.",
        ),
      }),
      handler: async (input, call) =>
        // The handle lives as long as its project stays loaded: the read holds it. A table of the
        // agent's own counts as used, so its idle time starts again.
        await ctx.withProject(input.projectId, async (_project, ml) => {
          const table = ctx.agentTables.use(input.pTableHandle);
          return await queryTableResult(
            driver(ml),
            input,
            readSignal(call?.mcpReq.signal),
            table === undefined ? undefined : { stale: table.stale },
          );
        }),
    }),
  ];
}
