import type { ColumnUniversalId, PObjectId } from "@milaboratories/pl-model-common";
import {
  isColumnDiscoveredKey,
  isColumnFilteredKey,
  isColumnOverriddenKey,
  isColumnSplitKey,
  isPObjectKey,
  parseColumnIdSafely,
} from "@milaboratories/pl-model-common";
import type { GlobalCfgRenderCtx } from "../../render/internal";
import { DataColumn } from "../data_column";
import { ColumnDiscoveredRecipe } from "./column_discovered_recipe";
import { ColumnFilteredRecipe } from "./column_filtered_recipe";
import { ColumnOverriddenRecipe } from "./column_overrided_recipe";
import { ColumnSplitRecipe } from "./column_split_recipe";
import type {
  ColumnRecipe as ColumnRecipeBase,
  ColumnRecipeId,
  ColumnRecipeOptions,
  ColumnResolutionStatus,
} from "./types";

export type {
  ColumnFieldStatus,
  ColumnRecipeId,
  ColumnRecipeOptions,
  ColumnResolutionStatus,
  SpecQuery,
} from "./types";
export { ColumnDiscoveredRecipe } from "./column_discovered_recipe";
export { ColumnFilteredRecipe } from "./column_filtered_recipe";
export { ColumnOverriddenRecipe } from "./column_overrided_recipe";
export { ColumnSplitRecipe, splitTraceLabels } from "./column_split_recipe";

// Re-declare the interface locally so the name can merge with the dispatcher
// value declared below: a single name `ColumnRecipe` resolves to the
// interface in type position and to the factory function (`Object.assign`d
// with `.getStatus`) in value position.
// (Type-only re-exports do not participate in TS declaration merging.)
export interface ColumnRecipe<
  ID extends ColumnRecipeId = ColumnRecipeId,
> extends ColumnRecipeBase<ID> {}

/**
 * Build a `ColumnRecipe` from a stringified id. Dispatches to the matching
 * concrete recipe variant based on the id's encoding and recurses on
 * wrappers' inner `source`:
 *
 *   - bare {@link PObjectId} (non-JSON)               → `DataColumnRecipe.fromId`
 *   - `ColumnDiscoveredKey`                          → {@link ColumnDiscoveredRecipe}
 *   - `ColumnOverriddenKey { source, specOverrides }` → recurse on `source`,
 *                                                       then {@link ColumnOverriddenRecipe.wrap}
 *   - `ColumnFilteredKey { source, axisFilters }`     → recurse on `source`,
 *                                                       then {@link ColumnFilteredRecipe.wrap}
 *   - `ColumnSplitKey { source, axes }`               → recurse on `source`,
 *                                                       then {@link ColumnSplitRecipe.wrap}, with
 *                                                       no labels
 *
 * An id in `opts.known`, at any layer, gives that recipe as it is.
 *
 * Returns `undefined` for unsupported variants (e.g. AnchoredPColumnId,
 * which needs an anchor map to resolve) or when a nested source itself
 * cannot be built.
 */
function ColumnRecipeBuild(
  id: ColumnUniversalId,
  opts: ColumnRecipeOptions = {},
): undefined | ColumnRecipe {
  const known = opts.known?.get(id);
  if (known !== undefined) {
    return known;
  }
  const parsed = parseColumnIdSafely(id);

  if (isPObjectKey(parsed)) {
    return DataColumn.fromId(id as PObjectId, opts);
  }

  if (isColumnDiscoveredKey(parsed)) {
    return ColumnDiscoveredRecipe.fromKey(parsed, opts);
  }

  if (isColumnOverriddenKey(parsed)) {
    const inner = ColumnRecipe(parsed.source, opts);
    if (inner === undefined) {
      return undefined;
    }
    return ColumnOverriddenRecipe.wrap(inner, parsed.specOverrides);
  }

  if (isColumnFilteredKey(parsed)) {
    // ColumnFilteredKey.source is a stringified ColumnUniversalId (leaf or
    // any nested wrapper). Legacy `FilteredPColumnId` with an AnchoredPColumnId
    // (object) source is not supported here — guard against it explicitly.
    if (typeof parsed.source !== "string") {
      throw new Error(
        `Unsupported ColumnRecipe id variant: filtered column with non-string source (${JSON.stringify(parsed.source)})`,
      );
    }
    const inner = ColumnRecipe(parsed.source, opts);
    if (inner === undefined) {
      return undefined;
    }
    return ColumnFilteredRecipe.wrap(inner, parsed.axisFilters);
  }

  if (isColumnSplitKey(parsed)) {
    const inner = ColumnRecipe(parsed.source, opts);
    if (inner === undefined) {
      return undefined;
    }
    return ColumnSplitRecipe.wrap(inner, parsed.axes);
  }

  throw new Error(`Unsupported ColumnRecipe id variant: ${id}`);
}

/**
 * Resolution status counterpart to {@link ColumnRecipeBuild}. Dispatches on
 * the parsed id shape to the matching `getStatusBy*` static — never
 * constructs the recipe. Use this at boundaries (resolver, filter/sort
 * targets) to tell an `absent` column from a `resolving` one: the recipe
 * factory returns `undefined` for both.
 */
function ColumnRecipeGetStatus(
  id: ColumnUniversalId,
  opts: { ctx?: GlobalCfgRenderCtx } = {},
): ColumnResolutionStatus {
  const parsed = parseColumnIdSafely(id);
  if (isPObjectKey(parsed)) return DataColumn.getStatusById(id as PObjectId, opts);
  if (isColumnDiscoveredKey(parsed)) return ColumnDiscoveredRecipe.getStatusByKey(parsed, opts);
  if (isColumnOverriddenKey(parsed)) return ColumnOverriddenRecipe.getStatusByKey(parsed, opts);
  if (isColumnFilteredKey(parsed)) return ColumnFilteredRecipe.getStatusByKey(parsed, opts);
  if (isColumnSplitKey(parsed)) return ColumnRecipeGetStatus(parsed.source, opts);
  throw new Error(`Unsupported ColumnRecipe id variant: ${id}`);
}

export const ColumnRecipe: typeof ColumnRecipeBuild & {
  readonly getStatus: typeof ColumnRecipeGetStatus;
} = Object.assign(ColumnRecipeBuild, {
  getStatus: ColumnRecipeGetStatus,
});
