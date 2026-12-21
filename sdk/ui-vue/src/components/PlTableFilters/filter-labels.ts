import type { PTableColumnSpec, PlDataTableColumnsMeta } from "@platforma-sdk/model";
import { Annotation, deriveDistinctLabels, readAnnotation } from "@platforma-sdk/model";
import { zip } from "es-toolkit";

/**
 * The name of each of `columns` in the filter panel: the model's label, as in the table
 * header, or, for columns without one, a label derived from their specs.
 */
export function filterColumnLabels(
  columns: PTableColumnSpec[],
  meta?: PlDataTableColumnsMeta<string>,
): string[] {
  const modelLabels = columns.map((column) => {
    if (column.type !== "column") {
      return undefined;
    }
    return nonEmpty(meta?.columns[column.id]?.label);
  });
  const unlabeledSpecs = columns
    .map((column, index) => {
      if (column.type !== "column" || modelLabels[index] !== undefined) {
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
      modelLabels[index] ??
      nonEmpty(derivedLabels.get(spec)) ??
      nonEmpty(readAnnotation(spec, Annotation.Label)) ??
      `Unlabeled ${type} ${index}`,
  );
}

function nonEmpty(label: string | undefined): string | undefined {
  const trimmed = label?.trim();
  if (trimmed === undefined || trimmed === "") {
    return undefined;
  }
  return trimmed;
}
