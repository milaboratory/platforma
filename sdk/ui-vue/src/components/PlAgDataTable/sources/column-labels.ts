import type {
  PFrameHandle,
  PObjectId,
  PlDataTableColumnMeta,
  PlDataTableColumnsMeta,
  PlDataTableLabel,
} from "@platforma-sdk/model";
import { getSingleColumnData } from "@platforma-sdk/model";
import { isNil } from "es-toolkit";

/** The labels that a label column holds, by axis value written as a string. */
export type ValueLabels = ReadonlyMap<string, string>;

/** Reads a label column whole through the PFrame driver. */
async function readValueLabels(frame: PFrameHandle, labelColumn: PObjectId): Promise<ValueLabels> {
  const { axesData, data } = await getSingleColumnData(frame, labelColumn);
  const [values = []] = Object.values(axesData);
  return new Map(
    values.flatMap((value, row) => {
      const label = data[row];
      return isNil(value) || isNil(label) ? [] : [[String(value), String(label)] as const];
    }),
  );
}

function labelColumnsOf(columnsMeta: PlDataTableColumnsMeta): PObjectId[] {
  const columns = Object.values<PlDataTableColumnMeta>(columnsMeta.columns).flatMap(({ label }) =>
    isNil(label) || typeof label === "string"
      ? []
      : label.flatMap((part) => (typeof part === "string" ? [] : [part.labelColumn])),
  );
  return [...new Set(columns)];
}

function labelText(
  label: PlDataTableLabel,
  labelsByColumn: ReadonlyMap<PObjectId, ValueLabels>,
): string {
  if (typeof label === "string") {
    return label;
  }
  return label
    .map((part) =>
      typeof part === "string"
        ? part
        : (labelsByColumn.get(part.labelColumn)?.get(String(part.value)) ?? String(part.value)),
    )
    .join("");
}

/**
 * Turns the column labels of a table's metadata into text.
 *
 * The model gives a label that names values, such as the values a split fixes its axes to, as
 * parts: it reads no label of a value and names the label column instead. Here the label columns
 * are read from the table's PFrame, as the cells of a labeled axis are, so a label column is read
 * however its data is stored. A value with no label, and every value of a label column that
 * cannot be read, is shown itself. Each label column is read once.
 *
 * `PlAgDataTableV2` does this for its headers, filters and export. Call it in code that shows the
 * labels of `columnsMeta` on its own, with `fullPframeHandle` of the same table model.
 *
 * @param readLabels how a label column is read; the PFrame driver by default.
 */
export async function resolveColumnLabels(
  frame: PFrameHandle | undefined,
  columnsMeta: PlDataTableColumnsMeta | undefined,
  readLabels: (
    frame: PFrameHandle,
    labelColumn: PObjectId,
  ) => Promise<ValueLabels> = readValueLabels,
): Promise<PlDataTableColumnsMeta<string> | undefined> {
  if (columnsMeta === undefined) {
    return undefined;
  }

  const labelsByColumn = new Map<PObjectId, ValueLabels>(
    frame === undefined
      ? []
      : await Promise.all(
          labelColumnsOf(columnsMeta).map(async (labelColumn) => {
            try {
              return [labelColumn, await readLabels(frame, labelColumn)] as const;
            } catch (error: unknown) {
              console.warn(`Labels of values were not read from column ${labelColumn}`, error);
              return [labelColumn, new Map<string, string>()] as const;
            }
          }),
        ),
  );

  const columns = Object.fromEntries(
    Object.entries<PlDataTableColumnMeta>(columnsMeta.columns).map(
      ([id, { label, ...rest }]): [string, PlDataTableColumnMeta<string>] => [
        id,
        isNil(label) ? rest : { ...rest, label: labelText(label, labelsByColumn) },
      ],
    ),
  );
  return { axes: columnsMeta.axes, columns };
}
