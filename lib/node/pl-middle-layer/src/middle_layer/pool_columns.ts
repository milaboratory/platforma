import { Computable, type ComputableCtx } from "@milaboratories/computable";
import type { PlTreeEntry, PlTreeNodeAccessor } from "@milaboratories/pl-tree";
import { isPlainObject } from "@milaboratories/helpers";
import { notEmpty } from "@milaboratories/ts-helpers";
import {
  asBlockId,
  extractPObjectId,
  isColumnDiscoveredKey,
  isColumnFilteredKey,
  isColumnOverriddenKey,
  isColumnSplitKey,
  isPColumnSpec,
  isPObjectKey,
  parseColumnIdSafely,
  parseJsonSafely,
  PlRef,
  reconstructSpecFromId,
  Services,
  type AnchorEntry,
  type BlockId,
  type ColumnRegistry,
  type ColumnsCollectionDriver,
  type ColumnsCollectionDriverHost,
  type ColumnSelector,
  type ColumnUniversalId,
  type MatchingMode,
  type PColumnSpec,
  type PObjectId,
  type UpstreamBlockCtx,
} from "@milaboratories/pl-model-common";
import { buildColumnRegistry, resolveColumnSpec } from "../js_render/column_registry";
import type { ProjectStructure } from "../model/project_model";
import { ProjectStructureKey } from "../model/project_model";
import { allBlocks } from "../model/project_model_util";
import { collectUpstreamBlockCtx } from "../pool/upstream_block_ctx";
import type { MiddleLayerEnvironment } from "./middle_layer";

/** One column of a project's result pool: its spec and how a block points at it. */
export interface PoolColumn {
  /**
   * The id a block's model gets for the column from `ColumnsCollection(["result_pool"])`: the
   * `GlobalPObjectId` of an exported column, or, found from anchors, a discovered id around it.
   */
  readonly columnId: ColumnUniversalId;
  /**
   * The reference a block stores in its data or args to point at the column: the object form of
   * `columnId`, set only when `columnId` is the `GlobalPObjectId` of an exported column.
   */
  readonly ref?: PlRef;
  /** The name under which the block exports the column the id comes down to. */
  readonly exportName: string;
  /** Of a discovered id: the ids of the linker columns it was reached through, in order. */
  readonly path?: ColumnUniversalId[];
  /** The block that exports the column the id comes down to. */
  readonly producedBy: BlockId;
  /** The spec the id stands for: the exported spec with what the id changes in it applied. */
  readonly spec: PColumnSpec;
}

/** The result-pool columns of a project, as {@link poolColumns} lists them. */
export interface PoolColumns {
  readonly columns: PoolColumn[];
  /**
   * False while a block whose results the view covers is still being calculated: more columns
   * may come.
   */
  readonly isComplete: boolean;
}

/** Which columns of the result pool {@link poolColumns} lists. */
export interface PoolColumnsQuery {
  /**
   * List the pool as this block sees it: the columns exported by the block and every block above
   * it. Default: as the last block of the project sees it, which is every block's columns.
   */
  readonly viewAs?: BlockId;
  /**
   * Keep only columns matching these selectors, as a block model passes them to
   * `ColumnsCollection(["result_pool"]).filter({ include })`.
   */
  readonly include?: ColumnSelector;
  /** Drop columns matching these selectors, as `filter({ exclude })` does. */
  readonly exclude?: ColumnSelector;
  /**
   * List the columns reachable from these columns, through linker columns too, as
   * `ColumnsCollection(["result_pool"]).discover({ anchors })` does: with discovered ids.
   */
  readonly anchors?: Record<string, AnchorEntry>;
  /** How axes of a discovered column may match the anchors' (default `enrichment`). */
  readonly mode?: MatchingMode;
  /** The most linker columns between an anchor and a discovered column (default 4). */
  readonly maxHops?: number;
}

/** What {@link poolColumns} reads besides the project tree. */
export type PoolColumnsEnv = Pick<MiddleLayerEnvironment, "serviceRegistry">;

/**
 * The columns of a project's result pool with their specs, no data, as a block's model gets them
 * from `ColumnsCollection(["result_pool"])`, filtered the way its `filter` does. Computed only when
 * its value is asked for; reads the order of the blocks and the results of the blocks in view.
 *
 * @throws (from the value) when `viewAs` is not a block of the project
 */
export function poolColumns(
  prjEntry: PlTreeEntry,
  query: PoolColumnsQuery,
  env: PoolColumnsEnv,
): Computable<PoolColumns> {
  return Computable.make((ctx) => {
    const upstream = poolView(ctx, prjEntry, query.viewAs);
    if (upstream === undefined) return { columns: [], isComplete: true };
    const registry = buildColumnRegistry({ upstreamBlockCtxes: upstream });
    const host: ColumnsCollectionDriverHost<PlTreeNodeAccessor> = {
      resolveAccessor: () => {
        throw new Error("A result pool listing has no accessor sources.");
      },
      getUpstreamBlockCtxes: () => upstream,
      getSpecDriver: () =>
        notEmpty(env.serviceRegistry.get(Services.PFrameSpec), "PFrameSpec service"),
      resolveSpec: (id) => resolveColumnSpec(registry, id),
    };
    const driver: ColumnsCollectionDriver = notEmpty(
      env.serviceRegistry.get(Services.ColumnsCollection),
      "ColumnsCollection service",
    );

    using pool = driver.create([{ kind: "result_pool" }], host);
    const isComplete = driver.isFinal(pool.key);
    let ids: ColumnUniversalId[];
    if (query.anchors !== undefined) {
      using discovered = driver.discover(
        pool.key,
        {
          include: query.include,
          exclude: query.exclude,
          anchors: query.anchors,
          mode: query.mode ?? "enrichment",
          maxHops: query.maxHops ?? 4,
        },
        host,
      );
      ids = driver.getColumns(discovered.key, host);
    } else if (query.include === undefined && query.exclude === undefined) {
      ids = driver.getColumns(pool.key, host);
    } else {
      using filtered = driver.filter(
        pool.key,
        { include: query.include, exclude: query.exclude },
        host,
      );
      ids = driver.getColumns(filtered.key, host);
    }

    const columns: PoolColumn[] = [];
    for (const id of ids) {
      const column = poolColumnOf(registry, id);
      if (column !== undefined) columns.push(column);
    }
    return { columns, isComplete };
  });
}

/**
 * The pool columns `ids` stand for, each looked up by its id as `viewAs` sees the pool, in the order
 * of `ids`; `undefined` for an id that is no column of that pool. Unlike {@link poolColumns}, which
 * lists one of several columns with the same spec, this finds each of them by its id.
 *
 * @throws (from the value) when `viewAs` is not a block of the project
 */
export function poolColumnsById(
  prjEntry: PlTreeEntry,
  ids: readonly ColumnUniversalId[],
  viewAs: BlockId | undefined,
): Computable<(PoolColumn | undefined)[]> {
  return Computable.make((ctx) => {
    const upstream = poolView(ctx, prjEntry, viewAs);
    if (upstream === undefined) return ids.map(() => undefined);
    const registry = buildColumnRegistry({ upstreamBlockCtxes: upstream });
    return ids.map((id) => (isWellFormedColumnId(id) ? poolColumnOf(registry, id) : undefined));
  });
}

/**
 * Whether `id` has, in every layer down to its leaf, the shape the lookup of a pool column reads:
 * a leaf object id; a filtered id whose `axisFilters` are `[axis index, value]` pairs; an
 * overridden id whose `specOverrides` are records of strings (axes patches: objects by axis index);
 * a discovered id whose `path` is absent or a list of linker steps, each through a well-formed id.
 * A caller may check only the top layer of an id it was handed; an id of any other shape is no
 * column of the pool.
 */
function isWellFormedColumnId(id: unknown): boolean {
  const key = typeof id === "string" ? parseJsonSafely(id) : id;
  if (isPObjectKey(key)) return true;
  if (isColumnFilteredKey(key))
    return (
      Array.isArray(key.axisFilters) &&
      key.axisFilters.every(isAxisFilterByIdx) &&
      isWellFormedColumnId(key.source)
    );
  if (isColumnSplitKey(key))
    return (
      Array.isArray(key.axes) &&
      key.axes.every((axis) => isPlainObject(axis) && isAxisFilterByIdx([axis.idx, axis.value])) &&
      isWellFormedColumnId(key.source)
    );
  if (isColumnOverriddenKey(key))
    return isWellFormedSpecOverrides(key.specOverrides) && isWellFormedColumnId(key.source);
  if (isColumnDiscoveredKey(key))
    return (
      (key.path === undefined || (Array.isArray(key.path) && key.path.every(isLinkerStep))) &&
      isWellFormedColumnId(key.column)
    );
  return false;
}

/** Whether `filter` is an axis filter by index: `[index, value]`, the value a number or a string. */
function isAxisFilterByIdx(filter: unknown): boolean {
  return (
    Array.isArray(filter) &&
    filter.length === 2 &&
    Number.isInteger(filter[0]) &&
    filter[0] >= 0 &&
    (typeof filter[1] === "number" || typeof filter[1] === "string")
  );
}

/** Whether `step` is a step of a discovered id's path: a linker column, by a well-formed id. */
function isLinkerStep(step: unknown): boolean {
  return isPlainObject(step) && step.type === "linker" && isWellFormedColumnId(step.column);
}

/**
 * Whether `overrides` are spec overrides: an object whose `domain`, `contextDomain` and
 * `annotations` are absent or records of strings, and whose `axesSpec` is absent or an object of
 * axis patches by axis index, each with such records.
 */
function isWellFormedSpecOverrides(overrides: unknown): boolean {
  if (!isPlainObject(overrides) || !hasStringRecords(overrides)) return false;
  const axes = overrides.axesSpec;
  if (axes === undefined) return true;
  return (
    isPlainObject(axes) &&
    Object.entries(axes).every(
      ([index, patch]) =>
        /^(0|[1-9]\d*)$/.test(index) && isPlainObject(patch) && hasStringRecords(patch),
    )
  );
}

/** Whether the `domain`, `contextDomain` and `annotations` of `value` are absent or records of strings. */
function hasStringRecords(value: Record<string, unknown>): boolean {
  return (["domain", "contextDomain", "annotations"] as const).every((field) => {
    const record = value[field];
    return (
      record === undefined ||
      (isPlainObject(record) && Object.values(record).every((item) => typeof item === "string"))
    );
  });
}

/**
 * The pool column `id` stands for: the column of the registry its leaf is, with the spec the id
 * makes of it. `undefined` when the leaf is not a column a block exports, or has no spec yet.
 */
function poolColumnOf(
  registry: ColumnRegistry<PlTreeNodeAccessor>,
  id: ColumnUniversalId,
): PoolColumn | undefined {
  const leaf = extractPObjectId(id);
  const leafRef = poolRefOf(leaf);
  if (leafRef === undefined) return undefined;
  const leafSpec = resolveColumnSpec(registry, leaf);
  if (leafSpec === undefined || !isPColumnSpec(leafSpec)) return undefined;
  const path = linkerPath(id);
  return {
    columnId: id,
    ...(id === leaf ? { ref: leafRef } : {}),
    exportName: leafRef.name,
    ...(path !== undefined ? { path } : {}),
    producedBy: asBlockId(leafRef.blockId),
    spec: reconstructSpecFromId(leafSpec, id),
  };
}

/**
 * The ids of the linker columns a discovered id was reached through, read through the filtered
 * and overridden ids wrapped around it; `undefined` for an id with no discovered layer or no path.
 */
function linkerPath(id: ColumnUniversalId): ColumnUniversalId[] | undefined {
  let key = parseColumnIdSafely(id);
  while (isColumnFilteredKey(key) || isColumnSplitKey(key) || isColumnOverriddenKey(key))
    key = parseColumnIdSafely(key.source);
  if (!isColumnDiscoveredKey(key) || key.path === undefined || key.path.length === 0)
    return undefined;
  return key.path.map((step) => step.column);
}

/**
 * The contexts of the blocks whose results the pool holds as `viewAs` sees it: the block and every
 * block above it; by default the last block of the project, which sees every block's results.
 * `undefined` for a project with no blocks.
 *
 * @throws when `viewAs` is not a block of the project
 */
export function poolView(
  ctx: ComputableCtx,
  prjEntry: PlTreeEntry,
  viewAs: BlockId | undefined,
): UpstreamBlockCtx<PlTreeNodeAccessor>[] | undefined {
  const prj = ctx.accessor(prjEntry).node();
  const structure = notEmpty(prj.getKeyValueAsJson<ProjectStructure>(ProjectStructureKey));
  const blockIds = [...allBlocks(structure)].map((b) => b.id);
  const block = viewAs ?? blockIds.at(-1);
  if (block === undefined) return undefined;
  if (!blockIds.includes(block)) throw new Error(`Block ${block} not found in the project.`);
  return collectUpstreamBlockCtx(ctx, prjEntry, block);
}

/** The reference a result-pool column id stands for: the id is that reference as canonical JSON. */
export function poolRefOf(columnId: PObjectId): PlRef | undefined {
  const parsed = PlRef.safeParse(parseJsonSafely(columnId));
  return parsed.success ? parsed.data : undefined;
}
