import { Computable } from "@milaboratories/computable";
import type { PlTreeEntry } from "@milaboratories/pl-tree";
import {
  collectSpecQueryColumns,
  mapPTableDefV2,
  PoolEntryGuard,
  type PObjectId,
  type PTableDefV2,
  type PTableHandle,
} from "@milaboratories/pl-model-common";
import { buildColumnRegistry, resolvePColumnById } from "../js_render/column_registry";
import { collapseSpecOverrideNode } from "../js_render/spec_override_collapse";
import type { InternalPFrameDriver } from "../pool/driver";
import { poolView } from "./pool_columns";
import { poolColumnProblem, type PoolColumnIssue } from "./pool_frame";

/** Why {@link poolTable} refused a column (see {@link PoolColumnIssue}). */
export type PoolTableIssue = PoolColumnIssue;

/** A column {@link poolTable} refused, and why. */
export interface PoolTableRefusal {
  readonly columnId: PObjectId;
  readonly issue: PoolTableIssue;
  /** The error of a `failed` column. */
  readonly message?: string;
}

/**
 * What {@link poolTable} computes: the handle of the table, or, with nothing built, the columns
 * it refused.
 */
export type PoolTable =
  | { readonly type: "ok"; readonly handle: PTableHandle }
  | { readonly type: "refused"; readonly refused: readonly PoolTableRefusal[] };

/** What {@link poolTable} uses besides the project tree: the driver that builds the table. */
export type PoolTableEnv = {
  readonly driverKit: { readonly pFrameDriver: Pick<InternalPFrameDriver, "createPTableV2"> };
};

/**
 * A table over columns of a project's result pool, built by the PFrame driver from `def`, whose
 * columns are pool column ids (those {@link poolColumns} lists): what a block's model gets from
 * `createPTableV2` over the same ids, with no block involved.
 *
 * Every column must be ready: an unknown column, or one whose data is missing, still being
 * calculated or failed, is refused and nothing is built, where a block's model would get an empty
 * column instead.
 *
 * The table is made when the value is first asked for and lives as long as the computable's state:
 * `resetState()` releases it. Ask for the value once. Asking again after the project changed
 * builds a new table and releases the first; {@link Computable.isChanged} tells whether that
 * would happen, i.e. whether what the table was built from may have changed (any change of the
 * project's structure counts too).
 */
export function poolTable(
  prjEntry: PlTreeEntry,
  def: PTableDefV2<PObjectId>,
  env: PoolTableEnv,
): Computable<PoolTable> {
  return Computable.make((ctx): PoolTable => {
    const registry = buildColumnRegistry({
      upstreamBlockCtxes: poolView(ctx, prjEntry, undefined) ?? [],
    });
    const ids = [...new Set(collectSpecQueryColumns(def.query))];
    const refused = ids.flatMap((columnId): PoolTableRefusal[] => {
      const problem = poolColumnProblem(registry, columnId);
      return problem === undefined ? [] : [{ columnId, ...problem }];
    });
    if (refused.length > 0) return { type: "refused", refused };

    using guard = new PoolEntryGuard(
      env.driverKit.pFrameDriver.createPTableV2(
        mapPTableDefV2(def, {
          column: (id) => resolvePColumnById(registry, id),
          node: collapseSpecOverrideNode,
        }),
      ),
    );
    ctx.addOnDestroy(guard.entry.unref);
    return { type: "ok", handle: guard.keep().key };
  });
}
