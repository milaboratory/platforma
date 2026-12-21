import type { AxisId } from "@milaboratories/pl-model-common";
import { getAxisId, splitTraceType } from "@milaboratories/pl-model-common";
import type { ColumnRecipe } from "./column_recipes";
import { ColumnFilteredRecipe } from "./column_recipes/column_filtered_recipe";
import { ColumnOverriddenRecipe } from "./column_recipes/column_overrided_recipe";
import { ColumnSplitRecipe } from "./column_recipes/column_split_recipe";
import { deriveAxisValuesLabels } from "./derive_axis_values_labels";

/** The labels of the values of an axis, by value; `undefined` when the axis has none. */
export type AxisValuesLabels = (axisId: AxisId) => undefined | Record<string | number, string>;

/** What one split axis of one source column needs to label its values. */
interface SplitAxisLabels {
  /** The type of the trace entry that names the value raw. */
  readonly traceType: string;
  readonly labels: undefined | Record<string | number, string>;
}

/**
 * Gives a function that finds the labels of the values that the split layers of a recipe fix, by
 * the type of the trace entry that names each value raw; `undefined` for a recipe with no such
 * label. Label derivation takes the result as the entry's `traceLabels`.
 *
 * A split column holds no labels: its `split:` trace entries name the raw values, such as sample
 * ids. The labels are looked up here, from the axis each split layer fixes, so a recipe gets the
 * same labels however it was built, from `splitByAxes` or from its id.
 *
 * Make one finder for all the columns that are labelled together: it reads the labels of an axis
 * once.
 *
 * @param axisValuesLabels Where the labels come from. Defaults to {@link deriveAxisValuesLabels}
 *   over the ambient render ctx (current block outputs and the result pool), built when the first
 *   split layer is met.
 */
export function createSplitTraceLabelsFinder(
  axisValuesLabels?: AxisValuesLabels,
): (recipe: ColumnRecipe) => ReadonlyMap<string, string> | undefined {
  let labelsOfAxis = axisValuesLabels;
  // The splits of one source share their inner recipe, so the axis is resolved once per source.
  const bySource = new Map<ColumnRecipe, Map<number, SplitAxisLabels>>();

  const splitAxisLabels = (source: ColumnRecipe, idx: number): SplitAxisLabels => {
    const ofSource = bySource.get(source) ?? new Map<number, SplitAxisLabels>();
    bySource.set(source, ofSource);
    const known = ofSource.get(idx);
    if (known !== undefined) {
      return known;
    }
    const axisId = getAxisId(source.getSpec().axesSpec[idx]);
    labelsOfAxis ??= deriveAxisValuesLabels();
    const found = { traceType: splitTraceType(axisId), labels: labelsOfAxis(axisId) };
    ofSource.set(idx, found);
    return found;
  };

  const collect = (recipe: ColumnRecipe): (readonly [string, string])[] => {
    if (recipe instanceof ColumnOverriddenRecipe || recipe instanceof ColumnFilteredRecipe) {
      return collect(recipe.getInner());
    }
    if (!(recipe instanceof ColumnSplitRecipe)) {
      return [];
    }
    const source = recipe.getInner();
    const own = recipe.getAxes().flatMap(({ idx, value }) => {
      const { traceType, labels } = splitAxisLabels(source, idx);
      const label = labels?.[value];
      return label === undefined ? [] : [[traceType, label] as const];
    });
    return [...collect(source), ...own];
  };

  return (recipe) => {
    const labels = collect(recipe);
    return labels.length === 0 ? undefined : new Map(labels);
  };
}
