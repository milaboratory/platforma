import type {
  BlockStateOverview,
  PoolColumn,
  PoolColumns,
  PoolColumnsQuery,
} from "@milaboratories/pl-middle-layer";
import {
  Annotation,
  isPlRef,
  isPObjectId,
  legacyColumnSelectorsToPredicate,
  readAnnotation,
  ValueType,
  type AnchorEntry,
  type AxisSpec,
  type BlockId,
  type ColumnSelector,
  type ColumnUniversalId,
  type MatchingMode,
  type PColumnSelector,
  type ProjectId,
  type RelaxedAxisSelector,
  type RelaxedColumnSelector,
  type StringMatcher,
} from "@milaboratories/pl-model-common";
import { z } from "zod";
import { ownValue } from "./block-storage";
import { blockIdInput, columnIdInput, parseColumnId, plRefObject, projectIdInput } from "./ids";
import { pagingArgs } from "./paging";
import { findBlock, type BlockLookupProject } from "./readiness";
import { expressionTimeoutText, safeEval } from "./sandbox";
import type { ToolContext, ToolRegistrar } from "./types";
import { errorResult, hints, textResult, transformFailedResult } from "./types";

/** Default page of {@link listPoolColumnsResult}. */
export const POOL_COLUMNS_DEFAULT = 50;
/** Largest page of {@link listPoolColumnsResult}. */
export const POOL_COLUMNS_MAX = 200;

// Selectors, in the forms block models pass them. Typed against the SDK's types, so a schema that
// drifts from them does not compile.
//
// The schemas used more than once carry an `id`: the JSON Schema a client is sent then defines each
// once under `$defs` and refers to it, instead of repeating it at every use (40 kB of arguments for
// list_pool_columns otherwise). The id is the name of the SDK type the schema stands for.

/** A regular expression the pattern of a selector must compile to. */
function regexText(what: string) {
  return z.string().superRefine((value, ctx) => {
    try {
      new RegExp(value);
    } catch (err) {
      ctx.addIssue({
        code: "custom",
        message: `${what} is not a valid regular expression: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });
}

const stringMatcher: z.ZodType<StringMatcher> = z
  .union([
    z.strictObject({ type: z.literal("exact"), value: z.string() }),
    z.strictObject({ type: z.literal("regex"), value: regexText("A `regex` matcher") }),
  ])
  .meta({ id: "StringMatcher" });

/** A plain string is a regular expression, as in the SDK. */
const relaxedMatchers = z
  .union([
    regexText("A plain-string matcher"),
    stringMatcher,
    z.array(z.union([regexText("A plain-string matcher"), stringMatcher])),
  ])
  .meta({ id: "RelaxedStringMatchers" });

const relaxedRecord = z.record(z.string(), relaxedMatchers);
const valueType = z.enum(ValueType).meta({ id: "ValueType" });
const axisValueType = z.enum(["Int", "Long", "String"]);

const relaxedAxisSelector: z.ZodType<RelaxedAxisSelector> = z
  .strictObject({
    name: relaxedMatchers.optional(),
    type: z.union([axisValueType, z.array(axisValueType)]).optional(),
    domain: relaxedRecord.optional(),
    contextDomain: relaxedRecord.optional(),
    annotations: relaxedRecord.optional(),
  })
  .meta({ id: "RelaxedAxisSelector" });

const relaxedColumnSelector: z.ZodType<RelaxedColumnSelector> = z
  .strictObject({
    name: relaxedMatchers.optional(),
    type: z.union([valueType, z.array(valueType)]).optional(),
    domain: relaxedRecord.optional(),
    contextDomain: relaxedRecord.optional(),
    annotations: relaxedRecord.optional(),
    axes: z.array(relaxedAxisSelector).optional(),
    partialAxesMatch: z.boolean().optional(),
  })
  .meta({ id: "RelaxedColumnSelector" });

/** `ColumnSelector`: one selector or several, any of which may match. */
export const columnSelectorInput: z.ZodType<ColumnSelector> = z
  .union([relaxedColumnSelector, z.array(relaxedColumnSelector)])
  .meta({ id: "ColumnSelector" });

/**
 * An anchor of `ColumnsCollection.discover`: the id of a column of the pool (its `columnId` as
 * list_pool_columns lists it without anchors, or its PlRef object), or a selector that matches one
 * column.
 */
export const poolAnchorInput = z
  .union([z.string(), plRefObject, relaxedColumnSelector])
  .transform((raw, ctx): AnchorEntry => {
    if (typeof raw !== "string" && !isPlRef(raw)) return raw;
    const id = parseColumnId(raw);
    if (id !== undefined && isPObjectId(id)) return id;
    ctx.addIssue({
      code: "custom",
      message:
        "an anchor is a `columnId` that list_pool_columns gives without anchors, its `ref`, " +
        "or a selector",
    });
    return z.NEVER;
  });

/** The `include` / `exclude` pair of `ColumnsCollection.filter`. */
export const poolSelectorInput = z.strictObject({
  include: columnSelectorInput.optional(),
  exclude: columnSelectorInput.optional(),
});

const stringRecord = z.record(z.string(), z.string());

const legacyAxisSelector = z.strictObject({
  type: z.union([valueType, z.array(valueType)]).optional(),
  name: z.string().optional(),
  domain: stringRecord.optional(),
  contextDomain: stringRecord.optional(),
});

const legacyColumnSelector: z.ZodType<PColumnSelector> = z
  .strictObject({
    name: z.string().optional(),
    namePattern: regexText("`namePattern`").optional(),
    type: z.union([valueType, z.array(valueType)]).optional(),
    domain: stringRecord.optional(),
    contextDomain: stringRecord.optional(),
    axes: z.array(legacyAxisSelector).optional(),
    partialAxesMatch: z.boolean().optional(),
    annotations: stringRecord.optional(),
    annotationPatterns: z.record(z.string(), regexText("An `annotationPatterns` value")).optional(),
    matchStrategy: z.enum(["expectSingle", "expectMultiple", "takeFirst"]).optional(),
  })
  .meta({ id: "PColumnSelector" });

/** `PColumnSelector` or an array of them, as `resultPool.getOptions` takes them. */
export const legacySelectorInput: z.ZodType<PColumnSelector | PColumnSelector[]> = z.union([
  legacyColumnSelector,
  z.array(legacyColumnSelector),
]);

// Results

/** What the pool tools need of a project: its overview (block titles) and its pool columns. */
export type PoolProject = BlockLookupProject<Pick<BlockStateOverview, "id" | "title">> & {
  getPoolColumns(query: PoolColumnsQuery): { getValue(): Promise<PoolColumns> };
  getPoolColumnsById(
    ids: readonly ColumnUniversalId[],
    viewAs?: BlockId,
  ): { getValue(): Promise<(PoolColumn | undefined)[]> };
};

/** Which part of the pool a tool reads, and how it is filtered. */
export type PoolListInput = {
  blockId?: BlockId;
  /** Case-insensitive substring of the column's name or label. */
  text?: string;
  valueType?: ValueType;
  /** Case-insensitive substring of the name of one of the column's axes. */
  axisName?: string;
  /** Domain key → value the column, or one of its axes, has. */
  domain?: Record<string, string>;
  /** Annotation key → value the column has. */
  annotations?: Record<string, string>;
  selector?: { include?: ColumnSelector; exclude?: ColumnSelector };
  /** Columns to discover from: the pool lists what is reachable from them, with discovered ids. */
  anchors?: Record<string, AnchorEntry>;
  mode?: MatchingMode;
  maxHops?: number;
  legacySelector?: PColumnSelector | PColumnSelector[];
  detail?: "summary" | "full";
  limit?: number;
  offset?: number;
};

const POOL_NOT_COMPLETE_NOTE =
  "Some blocks in view are still being calculated: more columns may appear when they finish.";

/** The titles of the project's blocks by id, or the error result to return. */
async function blockTitles(
  project: PoolProject,
  projectId: ProjectId,
  blockId: BlockId | undefined,
): Promise<
  | { titles: Map<string, string>; error?: undefined }
  | { titles?: undefined; error: ReturnType<typeof errorResult> }
> {
  const overview = await project.overview.getValue();
  if (overview === undefined)
    return { error: errorResult("Project overview not available yet. Try again.") };
  if (blockId !== undefined) {
    const { error } = await findBlock(project, projectId, blockId);
    if (error) return { error };
  }
  const titles = new Map<string, string>();
  for (const b of overview.blocks) if (b.title !== undefined) titles.set(b.id, b.title);
  return { titles };
}

/** Reads the pool columns, or the error result to return. */
async function readPool(
  project: PoolProject,
  projectId: ProjectId,
  input: Pick<PoolListInput, "blockId" | "selector" | "anchors" | "mode" | "maxHops">,
): Promise<
  | { pool: PoolColumns; titles: Map<string, string>; error?: undefined }
  | { error: ReturnType<typeof errorResult> }
> {
  const { titles, error } = await blockTitles(project, projectId, input.blockId);
  if (error !== undefined) return { error };
  try {
    const pool = await project
      .getPoolColumns({
        viewAs: input.blockId,
        include: input.selector?.include,
        exclude: input.selector?.exclude,
        anchors: input.anchors,
        mode: input.mode,
        maxHops: input.maxHops,
      })
      .getValue();
    return { pool, titles };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      error:
        input.anchors !== undefined
          ? errorResult(
              `The anchors or the selector were not accepted: ${message}`,
              "An anchor selector must match exactly one column, and two anchors not the same one.",
            )
          : input.selector !== undefined
            ? errorResult(
                `The selector was not accepted: ${message}`,
                "Check the selector against the ColumnSelector type of the SDK; a plain string is a regular expression.",
              )
            : errorResult(`Reading the result pool failed: ${message}`),
    };
  }
}

function axisEntry(a: AxisSpec, full: boolean) {
  return {
    name: a.name,
    type: a.type,
    ...(a.domain !== undefined && Object.keys(a.domain).length > 0 ? { domain: a.domain } : {}),
    ...(readAnnotation(a, Annotation.Label) !== undefined
      ? { label: readAnnotation(a, Annotation.Label) }
      : {}),
    ...(full && a.annotations !== undefined ? { annotations: a.annotations } : {}),
  };
}

function nonEmpty(r: Record<string, string> | undefined): Record<string, string> | undefined {
  return r !== undefined && Object.keys(r).length > 0 ? r : undefined;
}

/** One column as the pool tools show it. */
export function poolColumnEntry(c: PoolColumn, titles: Map<string, string>, full: boolean) {
  const spec = c.spec;
  const label = readAnnotation(spec, Annotation.Label);
  const title = titles.get(c.producedBy);
  const domain = nonEmpty(spec.domain);
  const contextDomain = nonEmpty(spec.contextDomain);
  return {
    columnId: c.columnId,
    ...(c.ref !== undefined ? { ref: c.ref } : {}),
    ...(c.path !== undefined ? { path: c.path } : {}),
    exportName: c.exportName,
    producedBy: { blockId: c.producedBy, ...(title !== undefined ? { label: title } : {}) },
    name: spec.name,
    ...(label !== undefined ? { label } : {}),
    valueType: spec.valueType,
    axes: spec.axesSpec.map((a) => axisEntry(a, full)),
    ...(domain !== undefined ? { domain } : {}),
    ...(contextDomain !== undefined ? { contextDomain } : {}),
    ...(full && spec.annotations !== undefined ? { annotations: spec.annotations } : {}),
  };
}

/** Whether a column passes the plain filters of `list_pool_columns`. */
export function matchesPoolFilters(
  column: Pick<PoolColumn, "spec" | "exportName">,
  input: PoolListInput,
): boolean {
  const { spec } = column;
  if (input.valueType !== undefined && spec.valueType !== input.valueType) return false;
  const text = input.text?.toLowerCase();
  if (text !== undefined) {
    const label = readAnnotation(spec, Annotation.Label) ?? "";
    const found = [spec.name, label, column.exportName].some((s) => s.toLowerCase().includes(text));
    if (!found) return false;
  }
  const axisName = input.axisName?.toLowerCase();
  if (axisName !== undefined && !spec.axesSpec.some((a) => a.name.toLowerCase().includes(axisName)))
    return false;
  // Filter keys are names an agent gives: only keys a spec has itself match them.
  for (const [key, value] of Object.entries(input.domain ?? {})) {
    const has =
      ownValue(spec.domain ?? {}, key) === value ||
      spec.axesSpec.some((a) => ownValue(a.domain ?? {}, key) === value);
    if (!has) return false;
  }
  for (const [key, value] of Object.entries(input.annotations ?? {}))
    if (ownValue(spec.annotations ?? {}, key) !== value) return false;
  if (
    input.legacySelector !== undefined &&
    !legacyColumnSelectorsToPredicate(input.legacySelector)(spec)
  )
    return false;
  return true;
}

/** The result-pool columns of a project, filtered and paged (`list_pool_columns`). */
export async function listPoolColumnsResult(
  project: PoolProject,
  projectId: ProjectId,
  input: PoolListInput,
) {
  const read = await readPool(project, projectId, input);
  if (read.error) return read.error;
  const { pool, titles } = read;
  const matching = pool.columns.filter((c) => matchesPoolFilters(c, input));
  const offset = input.offset ?? 0;
  const limit = input.limit ?? POOL_COLUMNS_DEFAULT;
  const pageItems = matching.slice(offset, offset + limit);
  const end = offset + pageItems.length;
  const full = input.detail === "full";
  return textResult(
    {
      total: matching.length,
      ...(matching.length !== pool.columns.length ? { inPool: pool.columns.length } : {}),
      offset,
      hasMore: end < matching.length,
      ...(end < matching.length ? { nextOffset: end } : {}),
      ...(pool.isComplete ? {} : { isComplete: false, note: POOL_NOT_COMPLETE_NOTE }),
      columns: pageItems.map((c) => poolColumnEntry(c, titles, full)),
    },
    {
      hint:
        'Ask for fewer columns: a smaller `limit`, `detail: "summary"`, a `text` filter or a ' +
        "selector.",
    },
  );
}

/** Default timeout of a `transform` of `get_pool_column`, in milliseconds. */
const DEFAULT_TRANSFORM_TIMEOUT = 5000;

const POOL_COLUMN_TRANSFORM_VARIABLES =
  "`spec`, `columnId`, `ref`, `path`, `exportName`, `producedBy`";

/**
 * One column of the result pool with its whole spec (`get_pool_column`), or, with `transform`, the
 * value of that expression evaluated in the sandbox against it (variables `spec`, `columnId`, `ref`,
 * `path`, `exportName` and `producedBy`).
 */
export async function poolColumnResult(
  project: PoolProject,
  projectId: ProjectId,
  input: {
    columnId: ColumnUniversalId;
    blockId?: BlockId;
    transform?: string;
    transformTimeout?: number;
  },
) {
  const { titles, error } = await blockTitles(project, projectId, input.blockId);
  if (error !== undefined) return error;
  const [column] = await project.getPoolColumnsById([input.columnId], input.blockId).getValue();
  if (column === undefined)
    return errorResult(
      `Column ${input.columnId} is not in the result pool of project ${projectId}` +
        (input.blockId !== undefined ? ` as block ${input.blockId} sees it.` : "."),
      "list_pool_columns lists the column ids of the pool" +
        (input.blockId !== undefined
          ? "; a block sees only its own columns and those of the blocks above it"
          : "") +
        "; ids follow current specs: list_pool_columns again.",
    );
  const title = titles.get(column.producedBy);
  const producedBy = {
    blockId: column.producedBy,
    ...(title !== undefined ? { label: title } : {}),
  };
  if (input.transform) {
    try {
      return textResult(
        await safeEval(
          input.transform,
          {
            spec: column.spec,
            columnId: column.columnId,
            ref: column.ref,
            path: column.path,
            exportName: column.exportName,
            producedBy,
          },
          input.transformTimeout ?? DEFAULT_TRANSFORM_TIMEOUT,
        ),
      );
    } catch (e: unknown) {
      return transformFailedResult(
        e,
        `Check your JS expression syntax. Available variables: ${POOL_COLUMN_TRANSFORM_VARIABLES}.`,
      );
    }
  }
  return textResult(
    {
      columnId: column.columnId,
      ...(column.ref !== undefined ? { ref: column.ref } : {}),
      ...(column.path !== undefined ? { path: column.path } : {}),
      exportName: column.exportName,
      producedBy,
      spec: column.spec,
    },
    {
      hint:
        "Read part of the spec with `transform`, e.g. `spec.annotations`, `spec.domain` or " +
        "`spec.axesSpec[0]`.",
    },
  );
}

// Tools

const WHAT_THE_POOL_IS =
  "The result pool is the set of columns that blocks export for blocks below them: a block sees " +
  "the columns of the blocks above it and its own.";

export function registerResultPoolTools(server: ToolRegistrar, ctx: ToolContext): void {
  server.registerTool(
    "list_pool_columns",
    {
      title: "List Result Pool Columns",
      annotations: hints.read,
      description:
        `${WHAT_THE_POOL_IS} List those columns with their specs, a page at a time: \`{ total, ` +
        "offset, hasMore, nextOffset?, isComplete?, columns: [{ columnId, ref?, path?, " +
        "exportName, producedBy: { blockId, label? }, name, label?, valueType, axes: [{ name, " +
        "type, domain?, label? }], " +
        'domain?, contextDomain?, annotations? }] }` (annotations with `detail: "full"`). ' +
        "With `blockId`, the pool as that block sees it; without, every block's columns. " +
        "Use it to see what data a project has, and to write or check the column selector of a " +
        "block's model: `selector` takes `{ include?, exclude? }` exactly as a model passes them " +
        'to `ColumnsCollection(["result_pool"]).filter(…)`, `legacySelector` a `PColumnSelector` ' +
        "or an array of them, as `resultPool.getOptions(…)` takes them; the result is what the " +
        "selector matches here. `anchors` lists the columns reachable from those columns, through " +
        "linker columns too, with discovered ids and the linker ids in `path`; `ref` is the " +
        "object form of a leaf's `columnId`; `exportName` is the name its block exports the " +
        "column under. Specs only, no values. A block's choices are in its own option outputs " +
        "(get_block_outputs); a column's `ref`, or its `columnId` when it has a `ref`, fits a " +
        "block field of that form (get_block_contract).",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput
          .optional()
          .describe("See the pool as this block does: its own columns and those of blocks above."),
        text: z
          .string()
          .optional()
          .describe(
            "Only columns whose name, label or export name contains this (case-insensitive).",
          ),
        valueType: z
          .enum(ValueType)
          .optional()
          .describe("Only columns of this value type: Int, Long, Float, Double, String, Bytes."),
        axisName: z
          .string()
          .optional()
          .describe("Only columns with an axis whose name contains this (case-insensitive)."),
        domain: z
          .record(z.string(), z.string())
          .optional()
          .describe(
            "Only columns with these domain values, on the column or on one of its axes, e.g. " +
              '`{"pl7.app/vdj/chain": "IGHeavy"}`.',
          ),
        annotations: z
          .record(z.string(), z.string())
          .optional()
          .describe(
            'Only columns with these annotation values, e.g. `{"pl7.app/isAnchor": "true"}`.',
          ),
        selector: poolSelectorInput
          .optional()
          .describe(
            "`{ include?, exclude? }` of `ColumnsCollection.filter`: a `ColumnSelector` each " +
              "(one selector or an array, any of which may match). A selector has `name`, " +
              "`type`, `domain`, `contextDomain`, `annotations`, `axes`, `partialAxesMatch`; a " +
              'matcher is `{ type: "exact" | "regex", value }`, and a plain string is a regex.',
          ),
        anchors: z
          .record(z.string(), poolAnchorInput)
          .optional()
          .describe(
            "Name → anchor column: its `columnId` (as listed without anchors), its `ref`, or a " +
              "selector matching one column. Lists what `ColumnsCollection.discover({ anchors })` " +
              "finds from them; `selector` narrows it.",
          ),
        mode: z
          .enum(["enrichment", "related", "exact"])
          .optional()
          .describe(
            "With `anchors`, how axes may match theirs: `enrichment` (default), `related` " +
              "(widest) or `exact`.",
          ),
        maxHops: z
          .number()
          .int()
          .min(0)
          .max(8)
          .optional()
          .describe("With `anchors`, the most linker columns on the way (default 4)."),
        legacySelector: legacySelectorInput
          .optional()
          .describe(
            "A `PColumnSelector` or an array of them (any may match), the form " +
              "`resultPool.getOptions` takes: exact `name`, `namePattern` regex, `type`, " +
              "`domain`, `axes`, `annotations`, `annotationPatterns`.",
          ),
        detail: z
          .enum(["summary", "full"])
          .optional()
          .describe("`summary` (default): no annotations; `full`: column and axis annotations."),
        ...pagingArgs("columns", POOL_COLUMNS_DEFAULT, POOL_COLUMNS_MAX),
      }),
    },
    async ({ projectId, ...input }) =>
      await ctx.withProject(projectId, (project) =>
        listPoolColumnsResult(project, projectId, input),
      ),
  );

  server.registerTool(
    "get_pool_column",
    {
      title: "Get Result Pool Column",
      annotations: hints.read,
      description:
        "Get one column of the result pool with its whole spec: `{ columnId, ref?, path?, " +
        "exportName, producedBy: { blockId, label? }, spec }`, the spec with every " +
        "domain and annotation of the column and its axes. Column ids come from " +
        "list_pool_columns. Specs only, no values: get_column_values reads them. " +
        "Read part of a large spec with `transform`, e.g. `spec.annotations`.",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        columnId: columnIdInput.describe("Column id from list_pool_columns, or a PlRef object."),
        blockId: blockIdInput
          .optional()
          .describe("Look the column up as this block sees the pool (default: every block's)."),
        transform: z
          .string()
          .optional()
          .describe(
            "JS expression evaluated server-side against the column. Available variables: " +
              `${POOL_COLUMN_TRANSFORM_VARIABLES} (\`{ blockId, label? }\`). Omit for the whole ` +
              "answer.",
          ),
        transformTimeout: z
          .number()
          .optional()
          .default(DEFAULT_TRANSFORM_TIMEOUT)
          .describe(expressionTimeoutText("transform evaluation", DEFAULT_TRANSFORM_TIMEOUT)),
      }),
    },
    async ({ projectId, ...input }) =>
      await ctx.withProject(projectId, (project) => poolColumnResult(project, projectId, input)),
  );
}
