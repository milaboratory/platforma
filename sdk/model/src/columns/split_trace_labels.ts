import type { AxisId } from "@milaboratories/pl-model-common";
import { getAxisId, splitTraceType } from "@milaboratories/pl-model-common";
import type { ColumnRecipe } from "./column_recipes";
import { ColumnFilteredRecipe } from "./column_recipes/column_filtered_recipe";
import { ColumnOverriddenRecipe } from "./column_recipes/column_overrided_recipe";
import { ColumnSplitRecipe } from "./column_recipes/column_split_recipe";
import { deriveAxisValuesLabels } from "./derive_axis_values_labels";

/** The labels of the values of an axis, by value; `undefined` when the axis has none. */
export type AxisValuesLabels = (axisId: AxisId) => undefined | Record<string | number, string>;

/** An axis of a source column that a split fixes. One object for all the splits of the source. */
export interface SplitValueAxis {
  readonly axisId: AxisId;
  /** The type of the trace entry that names the value raw. */
  readonly traceType: string;
}

/** A value that one split layer of a recipe fixes an axis to. */
export interface SplitAxisValue {
  readonly axis: SplitValueAxis;
  readonly value: string | number;
}

/**
 * Gives a function that lists the values that the split layers of a recipe fix, inner layer first;
 * empty for a recipe with no split layer.
 *
 * A split column holds no labels: its `split:` trace entries name the raw values, such as sample
 * ids. Whoever shows the column looks the labels up from what this lists, so a recipe is labelled
 * the same however it was built, from `splitByAxes` or from its id.
 *
 * Make one finder for all the columns that are labelled together: the splits of one source share
 * their {@link SplitValueAxis} objects, so a caller keeps what it found for an axis by that object.
 */
export function createSplitAxisValuesFinder(): (recipe: ColumnRecipe) => SplitAxisValue[] {
  // The splits of one source share their inner recipe, so the axis is resolved once per source.
  const bySource = new Map<ColumnRecipe, Map<number, SplitValueAxis>>();

  const splitAxis = (source: ColumnRecipe, idx: number): SplitValueAxis => {
    const ofSource = bySource.get(source) ?? new Map<number, SplitValueAxis>();
    bySource.set(source, ofSource);
    const known = ofSource.get(idx);
    if (known !== undefined) {
      return known;
    }
    const axisId = getAxisId(source.getSpec().axesSpec[idx]);
    const found = { axisId, traceType: splitTraceType(axisId) };
    ofSource.set(idx, found);
    return found;
  };

  const collect = (recipe: ColumnRecipe): SplitAxisValue[] => {
    if (recipe instanceof ColumnOverriddenRecipe || recipe instanceof ColumnFilteredRecipe) {
      return collect(recipe.getInner());
    }
    if (!(recipe instanceof ColumnSplitRecipe)) {
      return [];
    }
    const source = recipe.getInner();
    return [
      ...collect(source),
      ...recipe.getAxes().map(({ idx, value }) => ({ axis: splitAxis(source, idx), value })),
    ];
  };

  return collect;
}

/**
 * Gives a function that finds the labels of the values that the split layers of a recipe fix, by
 * the type of the trace entry that names each value raw; `undefined` for a recipe with no such
 * label. Label derivation takes the result as the entry's `traceLabels`.
 *
 * The labels are read in the model, so they are found only in label columns stored as inline JSON
 * (see {@link deriveAxisValuesLabels}). A table does not use this: it names the label column of
 * each split value and its UI reads the label.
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
  const splitValues = createSplitAxisValuesFinder();
  const byAxis = new Map<SplitValueAxis, undefined | Record<string | number, string>>();

  const labelsOf = (axis: SplitValueAxis): undefined | Record<string | number, string> => {
    if (byAxis.has(axis)) {
      return byAxis.get(axis);
    }
    labelsOfAxis ??= deriveAxisValuesLabels();
    const labels = labelsOfAxis(axis.axisId);
    byAxis.set(axis, labels);
    return labels;
  };

  return (recipe) => {
    const labels = splitValues(recipe).flatMap(({ axis, value }) => {
      const label = labelsOf(axis)?.[value];
      return label === undefined ? [] : [[axis.traceType, label] as const];
    });
    return labels.length === 0 ? undefined : new Map(labels);
  };
}
