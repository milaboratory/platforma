import { extractPObjectId, type PObjectId } from "@milaboratories/pl-model-common";
import { findAxisLabelColumns } from "../../../columns/derive_axis_values_labels";
import type { ColumnRecipe } from "../../../columns";
import {
  createSplitAxisValuesFinder,
  type SplitValueAxis,
} from "../../../columns/split_trace_labels";
import { derivedLabelText, type DerivedLabelPart } from "../../../labels/derive_distinct_labels";
import type { PlDataTableLabel, PlDataTableLabelPart, PlDataTableValueLabel } from "../typesV8";

/**
 * Lets a table label the values of split axes without reading a label: the model names the label
 * column of each value, and the UI reads the labels, as it does for the cells of an axis.
 *
 * - `toLabel` turns the parts of a column's derived label into the label the table gives its UI.
 *   A part that is the trace entry of a split axis with a label column becomes the value and the
 *   id of that column; the rest stays text. A label with no such part is text.
 * - `labelColumns` lists the label columns that the labels given so far name; the table's PFrame
 *   must hold them.
 *
 * The label columns are looked up in the ambient render ctx when the first split layer is met.
 */
export function createSplitValueLabels(): {
  toLabel: (recipe: ColumnRecipe, derived: readonly DerivedLabelPart[]) => PlDataTableLabel;
  labelColumns: () => PObjectId[];
} {
  const splitValues = createSplitAxisValuesFinder();
  let findLabelColumn: undefined | ReturnType<typeof findAxisLabelColumns>;
  const labelColumnByAxis = new Map<SplitValueAxis, PObjectId | undefined>();
  const named = new Set<PObjectId>();

  const labelColumnOf = (axis: SplitValueAxis): PObjectId | undefined => {
    if (labelColumnByAxis.has(axis)) {
      return labelColumnByAxis.get(axis);
    }
    findLabelColumn ??= findAxisLabelColumns();
    const column = findLabelColumn(axis.axisId);
    const id = column === undefined ? undefined : extractPObjectId(column.id);
    labelColumnByAxis.set(axis, id);
    return id;
  };

  /** The value labels of a recipe's split axes that have a label column, by trace entry type. */
  const valueLabelsOf = (recipe: ColumnRecipe): Map<string, PlDataTableValueLabel> =>
    new Map(
      splitValues(recipe).flatMap(({ axis, value }) => {
        const labelColumn = labelColumnOf(axis);
        return labelColumn === undefined
          ? []
          : [[axis.traceType, { type: "valueLabel", value, labelColumn }] as const];
      }),
    );

  return {
    toLabel: (recipe, derived) => {
      const valueLabels = valueLabelsOf(recipe);
      if (!derived.some((part) => part.kind === "trace" && valueLabels.has(part.traceType))) {
        return derivedLabelText(derived);
      }
      return derived.reduce<PlDataTableLabelPart[]>((label, part) => {
        const valueLabel = part.kind === "trace" ? valueLabels.get(part.traceType) : undefined;
        const last = label.at(-1);
        if (valueLabel !== undefined) {
          named.add(valueLabel.labelColumn);
          return [...label, valueLabel];
        }
        // Text parts next to each other make one text.
        return typeof last === "string"
          ? [...label.slice(0, -1), last + part.text]
          : [...label, part.text];
      }, []);
    },
    labelColumns: () => [...named],
  };
}
