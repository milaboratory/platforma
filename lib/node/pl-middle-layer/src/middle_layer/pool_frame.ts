import { Computable } from "@milaboratories/computable";
import type { PlTreeEntry, PlTreeNodeAccessor } from "@milaboratories/pl-tree";
import {
  extractPObjectId,
  isColumnDiscoveredKey,
  isColumnFilteredKey,
  isColumnOverriddenKey,
  parseColumnIdSafely,
  PoolEntryGuard,
  reconstructSpecFromId,
  type ColumnRegistry,
  type ColumnUniversalId,
  type PColumn,
  type PColumnValues,
  type PFrameHandle,
} from "@milaboratories/pl-model-common";
import {
  buildColumnRegistry,
  resolveColumnSpec,
  resolvePColumnById,
} from "../js_render/column_registry";
import type { InternalPFrameDriver } from "../pool/driver";
import { poolView } from "./pool_columns";

/**
 * Why a column of the result pool cannot be read:
 * - `unknown`: no block of the project exports a column with this id;
 * - `noData`: the column has a spec but no data, e.g. it comes from a block's pre-run only, or its
 *   block has not run;
 * - `notReady`: its spec or data is still being calculated;
 * - `failed`: its data is an error.
 */
export type PoolColumnIssue = "unknown" | "noData" | "notReady" | "failed";

/** What keeps a column of the result pool from being read, as {@link poolColumnProblem} says. */
export interface PoolColumnProblem {
  readonly issue: PoolColumnIssue;
  /** The error of a `failed` column. */
  readonly message?: string;
}

/**
 * What keeps the column `id` stands for from being read; `undefined` for a column ready to read.
 * Its readiness is that of its leaf, the exported column the id comes down to.
 */
export function poolColumnProblem(
  registry: ColumnRegistry<PlTreeNodeAccessor>,
  id: ColumnUniversalId,
): PoolColumnProblem | undefined {
  const leafId = extractPObjectId(id);
  const leaf = registry.resolve(leafId);
  if (leaf === undefined) return { issue: "unknown" };
  if (resolveColumnSpec(registry, leafId) === undefined) return { issue: "notReady" };
  const data = leaf.accessor.traverseOrError({
    field: `${leaf.name}.data`,
    assertFieldType: "Input",
    allowPermanentAbsence: true,
  });
  // A result list still open may get the field yet.
  if (data === undefined) return { issue: leaf.accessor.getInputsLocked() ? "noData" : "notReady" };
  if (!data.ok) return { issue: "failed", message: data.error.message };
  if (!data.value.getIsReadyOrError()) return { issue: "notReady" };
  const error = data.value.getError();
  if (error !== undefined)
    return { issue: "failed", message: error.getDataAsString() ?? "the data is an error" };
  return undefined;
}

/**
 * Why {@link poolFrame} refused a column: a {@link PoolColumnIssue}, or `filtered` for an id that
 * filters an axis, whose values would be those of the whole column it filters.
 */
export type PoolFrameIssue = PoolColumnIssue | "filtered";

/** A column {@link poolFrame} refused, and why. */
export interface PoolFrameRefusal {
  readonly columnId: ColumnUniversalId;
  readonly issue: PoolFrameIssue;
  /** The error of a `failed` column. */
  readonly message?: string;
}

/**
 * What {@link poolFrame} computes: the handle of the frame, or, with nothing built, the columns it
 * refused.
 */
export type PoolFrame =
  | { readonly type: "ok"; readonly handle: PFrameHandle }
  | { readonly type: "refused"; readonly refused: readonly PoolFrameRefusal[] };

/** What {@link poolFrame} uses besides the project tree: the driver that builds the frame. */
export type PoolFrameEnv = {
  readonly driverKit: { readonly pFrameDriver: Pick<InternalPFrameDriver, "createPFrame"> };
};

/**
 * A PFrame over columns of a project's result pool, by the ids {@link poolColumns} lists, with no
 * block involved: what reads the values of a pool column. Each column of the frame has the id it
 * was asked by, so values read from it are named after that id, and the spec that id gives, the
 * one {@link poolColumns} lists: an overridden id renames axes in the frame too.
 *
 * Every column must be ready: an unknown column, one whose data is missing, still being calculated
 * or failed, and one whose id filters an axis are refused, and nothing is built.
 *
 * The frame is made when the value is first asked for and lives as long as the computable's state:
 * `resetState()` releases it. Ask for the value once.
 */
export function poolFrame(
  prjEntry: PlTreeEntry,
  ids: readonly ColumnUniversalId[],
  env: PoolFrameEnv,
): Computable<PoolFrame> {
  return Computable.make((ctx): PoolFrame => {
    const registry = buildColumnRegistry({
      upstreamBlockCtxes: poolView(ctx, prjEntry, undefined) ?? [],
    });
    const unique = [...new Set(ids)];
    const refused = unique.flatMap((columnId): PoolFrameRefusal[] => {
      if (filtersAxes(columnId)) return [{ columnId, issue: "filtered" }];
      const problem = poolColumnProblem(registry, columnId);
      return problem === undefined ? [] : [{ columnId, ...problem }];
    });
    if (refused.length > 0) return { type: "refused", refused };

    using guard = new PoolEntryGuard(
      env.driverKit.pFrameDriver.createPFrame(unique.map((id) => poolFrameColumn(registry, id))),
    );
    ctx.addOnDestroy(guard.entry.unref);
    return { type: "ok", handle: guard.keep().key };
  });
}

/**
 * The column of the frame for `id`: its leaf's data under the spec the id gives. Unlike a block's
 * render, no query node applies the id's overrides on top, so the spec carries them itself.
 */
function poolFrameColumn(
  registry: ColumnRegistry<PlTreeNodeAccessor>,
  id: ColumnUniversalId,
): PColumn<PColumnValues | PlTreeNodeAccessor> {
  const column = resolvePColumnById(registry, id);
  return { ...column, spec: reconstructSpecFromId(column.spec, id) };
}

/** Whether a layer of the id filters an axis of the column under it. */
function filtersAxes(id: ColumnUniversalId): boolean {
  const key = parseColumnIdSafely(id);
  if (isColumnFilteredKey(key)) return true;
  if (isColumnDiscoveredKey(key)) return filtersAxes(key.column);
  if (isColumnOverriddenKey(key)) return filtersAxes(key.source);
  return false;
}
