import type { PTableColumnSpec, PlDataTableColumnsMeta } from "@platforma-sdk/model";
import { Annotation, deriveDistinctLabels, readAnnotation } from "@platforma-sdk/model";
import { zip } from "es-toolkit";

/**
 * The name of each of `columns` in the filter panel: the model's label, as in the table
 * header, or, for columns without one, a label derived from their specs.
 */
export function filterColumnLabels(
  columns: PTableColumnSpec[],
  meta?: PlDataTableColumnsMeta,
): string[] {
  const modelLabels = columns.map((column) => {
    if (column.type !== "column") {
      return undefined;
    }
    return meta?.columns[column.id]?.label?.trim();
  });
  const unlabeledSpecs = columns
    .map((column, index) => {
      if (column.type !== "column" || modelLabels[index]) {
        return undefined;
      }
      return column.spec;
    })
    .filter((spec) => spec !== undefined);
  const derivedLabels = new Map<PTableColumnSpec["spec"], string>(
    zip(unlabeledSpecs, deriveDistinctLabels(unlabeledSpecs)),
  );
  return columns.map(
    ({ type, spec }, index) =>
      modelLabels[index] ||
      derivedLabels.get(spec)?.trim() ||
      readAnnotation(spec, Annotation.Label)?.trim() ||
      `Unlabeled ${type} ${index}`,
  );
}
