import { Computable, type ComputableCtx } from "@milaboratories/computable";
import type { PlTreeEntry, PlTreeNodeAccessor } from "@milaboratories/pl-tree";
import { notEmpty } from "@milaboratories/ts-helpers";
import {
  asBlockId,
  extractPObjectId,
  isPColumnSpec,
  parseJsonSafely,
  PlRef,
  Services,
  type BlockId,
  type ColumnsCollectionDriver,
  type ColumnsCollectionDriverHost,
  type ColumnSelector,
  type ColumnUniversalId,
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
  /** The id a block's model gets for the column from `ColumnsCollection(["result_pool"])`. */
  readonly columnId: PObjectId;
  /** The reference a block stores in its data or args to point at the column. */
  readonly ref: PlRef;
  /** The block that exports the column. */
  readonly producedBy: BlockId;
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
    if (query.include === undefined && query.exclude === undefined) {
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
      const columnId = extractPObjectId(id);
      const ref = poolRefOf(columnId);
      const spec = resolveColumnSpec(registry, columnId);
      if (ref === undefined || spec === undefined || !isPColumnSpec(spec)) continue;
      columns.push({ columnId, ref, producedBy: asBlockId(ref.blockId), spec });
    }
    return { columns, isComplete };
  });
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
