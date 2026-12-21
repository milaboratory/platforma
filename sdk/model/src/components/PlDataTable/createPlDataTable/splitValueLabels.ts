import type { PObjectId } from "@milaboratories/pl-model-common";
import { extractPObjectId } from "@milaboratories/pl-model-common";
import type { ColumnRecipe } from "../../../columns";
import { findAxisLabelColumns } from "../../../columns/derive_axis_values_labels";
import type { SplitValueAxis } from "../../../columns/split_trace_labels";
import { createSplitAxisValuesFinder } from "../../../columns/split_trace_labels";
import type { PlDataTableLabel, PlDataTableLabelPart, PlDataTableValueLabel } from "../typesV8";

/**
 * A mark stands in a derived label for one value of a split axis: a private-use character, the
 * number of the value, a second private-use character. Label derivation joins strings, so the mark
 * is how the place of the value is found in its result.
 */
const MARK_START = "\uE000";
const MARK_END = "\uE001";
const MARK_PATTERN = new RegExp(`${MARK_START}(\\d+)${MARK_END}`);

/**
 * Lets a table label the values of split axes without reading a label: the model names the label
 * column of each value, and the UI reads the labels, as it does for the cells of an axis.
 *
 * - `traceLabels` goes to label derivation: for each split value whose axis has a label column it
 *   puts a mark in place of the value.
 * - `toLabel` turns a derived label into the label the table gives its UI: the text around the
 *   marks, and for each mark the value and its label column. A label with no mark stays text.
 * - `labelColumns` lists the label columns the marks refer to; the table's PFrame must hold them.
 *
 * The label columns are looked up in the ambient render ctx when the first split layer is met.
 */
export function createSplitValueLabels(): {
  traceLabels: (recipe: ColumnRecipe) => ReadonlyMap<string, string> | undefined;
  toLabel: (label: string) => PlDataTableLabel;
  labelColumns: () => PObjectId[];
} {
  const splitValues = createSplitAxisValuesFinder();
  let findLabelColumn: undefined | ReturnType<typeof findAxisLabelColumns>;
  const labelColumnByAxis = new Map<SplitValueAxis, PObjectId | undefined>();
  const marked: PlDataTableValueLabel[] = [];
  const marksByColumn = new Map<PObjectId, Map<string | number, string>>();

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

  const markOf = (labelColumn: PObjectId, value: string | number): string => {
    const marks = marksByColumn.get(labelColumn) ?? new Map<string | number, string>();
    marksByColumn.set(labelColumn, marks);
    const known = marks.get(value);
    if (known !== undefined) {
      return known;
    }
    const mark = `${MARK_START}${marked.length}${MARK_END}`;
    marked.push({ type: "valueLabel", value, labelColumn });
    marks.set(value, mark);
    return mark;
  };

  return {
    traceLabels: (recipe) => {
      const marks = splitValues(recipe).flatMap(({ axis, value }) => {
        const labelColumn = labelColumnOf(axis);
        return labelColumn === undefined
          ? []
          : [[axis.traceType, markOf(labelColumn, value)] as const];
      });
      return marks.length === 0 ? undefined : new Map(marks);
    },
    toLabel: (label) => {
      // The pattern has one group, so the pieces alternate: text, mark number, text, ...
      const pieces = label.split(MARK_PATTERN);
      if (pieces.length === 1) {
        return label;
      }
      return pieces.flatMap((piece, index): PlDataTableLabelPart[] => {
        if (index % 2 === 1) {
          return [marked[Number(piece)]];
        }
        return piece === "" ? [] : [piece];
      });
    },
    labelColumns: () => [...marksByColumn.keys()],
  };
}
