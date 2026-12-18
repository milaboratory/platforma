import type { AxisId } from "@milaboratories/pl-model-common";
import { getAxisId, isDataInfoEntries } from "@milaboratories/pl-model-common";
import { TreeNodeAccessor } from "../render/accessor";
import { getUniquePartitionKeys } from "../render/util/pcolumn_data";
import type { Column } from "./column";
import type { ColumnRecipe } from "./column_recipes";
import { ColumnSplitRecipe } from "./column_recipes/column_split_recipe";
import { deriveAxisValuesLabels } from "./derive_axis_values_labels";
import { hasReachableData } from "./utils";

// --- Types ---

export interface SplitAxis {
  /** Index of the axis in the column's axesSpec to split by. */
  readonly idx: number;
}

export interface SplitByAxesOpts {
  /**
   * Resolve axis values to human-readable labels.
   *
   * Defaults to {@link deriveAxisValuesLabels} over the ambient render ctx
   * (current block outputs + result pool), resolved lazily on the first
   * lookup. Pass an explicit callback to narrow the label source, or
   * `() => undefined` to keep raw axis values.
   */
  axisValuesLabels?: (axisId: AxisId) => undefined | Record<string | number, string>;
}

// --- Implementation ---

const MAX_KEY_COMBINATIONS = 10_000;

/**
 * Split each input column along the requested axes into one
 * {@link ColumnRecipe} per Cartesian combination of the axes' distinct values.
 *
 * The split axes must be partition-key axes of the input's data — the distinct
 * values are read off the partition keys.
 *
 * Each split is a {@link ColumnSplitRecipe}. Its spec is the input's without the
 * split axes, and with, per split axis, a `domain[axisName] = String(value)` entry
 * and a `split:<canonicalAxisId>` entry with the raw value at the end of the
 * `pl7.app/trace` annotation. The engine slices the data via the `sliceAxes`
 * query node.
 *
 * The id names the input and the fixed values, so a column built from it has the
 * same spec, and it stays the same when a sample is renamed or added. The labels of
 * the values are kept apart from the spec: the table shows them in its headers.
 *
 * Returns `undefined` when the partitions of any input cannot be read: its
 * data is not there yet, or it failed. A failed input stays that way, and
 * tells so through `hasDataError()`.
 */
export function splitByAxes(
  inputs: Column[],
  splitAxes: SplitAxis[],
  opts?: SplitByAxesOpts,
): ColumnRecipe[] | undefined {
  if (splitAxes.length === 0) {
    return [...inputs];
  }

  const axisValuesLabels = opts?.axisValuesLabels ?? deriveAxisValuesLabels();

  const splitAxisIdxs = splitAxes.map(({ idx }) => idx).sort((left, right) => left - right);
  const maxSplitIdx = splitAxisIdxs[splitAxisIdxs.length - 1];

  const result: ColumnRecipe[] = [];

  for (const inner of inputs) {
    const data = hasReachableData(inner) ? inner.getData() : undefined;
    // Partition inspection requires either a live tree-accessor or already
    // parsed DataInfoEntries. Anything else means the input has no data to
    // inspect: not yet, or because it failed.
    if (!(data instanceof TreeNodeAccessor) && !isDataInfoEntries(data)) {
      return undefined;
    }

    const uniqueKeys = getUniquePartitionKeys(data);
    if (uniqueKeys === undefined) return undefined;

    if (maxSplitIdx >= uniqueKeys.length) {
      throw new Error(
        `Not enough partition keys (${uniqueKeys.length}) for requested split axes (max index ${maxSplitIdx}) in column ${inner.getSpec().name}`,
      );
    }

    const spec = inner.getSpec();
    const axesLabels = splitAxisIdxs.map((idx) => axisValuesLabels(getAxisId(spec.axesSpec[idx])));

    const splits = generateKeyCombinations(uniqueKeys, splitAxisIdxs).map((values) =>
      ColumnSplitRecipe.wrap(
        inner,
        values.map((value, position) => ({ idx: splitAxisIdxs[position], value })),
        values.map((value, position) => axesLabels[position]?.[value]),
      ),
    );
    result.push(...splits);
  }

  return result;
}

function generateKeyCombinations(
  uniqueKeys: (string | number)[][],
  splitAxisIdxs: number[],
): (string | number)[][] {
  const combinations: (string | number)[][] = [];

  function generate(currentCombo: (string | number)[], sAxisIdx: number): void {
    if (sAxisIdx >= splitAxisIdxs.length) {
      combinations.push([...currentCombo]);
      if (combinations.length > MAX_KEY_COMBINATIONS) {
        throw new Error("Too many key combinations, aborting.");
      }
      return;
    }

    const axisIdx = splitAxisIdxs[sAxisIdx];
    if (axisIdx >= uniqueKeys.length) {
      throw new Error(
        `Axis index ${axisIdx} out of bounds for unique keys array (length ${uniqueKeys.length})`,
      );
    }

    const axisValues = uniqueKeys[axisIdx];
    if (!axisValues || axisValues.length === 0) {
      combinations.length = 0;
      return;
    }

    for (const val of axisValues) {
      currentCombo.push(val);
      generate(currentCombo, sAxisIdx + 1);
      currentCombo.pop();
    }
  }

  generate([], 0);
  return combinations;
}
