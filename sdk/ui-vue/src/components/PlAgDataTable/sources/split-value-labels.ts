import type {
  PFrameHandle,
  PObjectId,
  PlDataTableColumnMeta,
  PlDataTableColumnsMeta,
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
  const columns = Object.values<PlDataTableColumnMeta>(columnsMeta.columns).flatMap(
    ({ labelParts }) =>
      (labelParts ?? []).flatMap((part) => (typeof part === "string" ? [] : [part.labelColumn])),
  );
  return [...new Set(columns)];
}

/**
 * Gives the column metadata with the values of split axes in the labels replaced by their labels.
 *
 * The model reads no labels of split values: it names the label column of each in `labelParts`.
 * Here the labels are read from the table's PFrame, as the cells of a labelled axis are, so a label
 * column is read however its data is stored. A value with no label, and every value of a label
 * column that cannot be read, keeps the raw form the model put into `label`.
 *
 * @param readLabels how a label column is read; the PFrame driver by default.
 */
export async function withSplitValueLabels(
  frame: PFrameHandle | undefined,
  columnsMeta: PlDataTableColumnsMeta | undefined,
  readLabels: (
    frame: PFrameHandle,
    labelColumn: PObjectId,
  ) => Promise<ValueLabels> = readValueLabels,
): Promise<PlDataTableColumnsMeta | undefined> {
  if (columnsMeta === undefined || frame === undefined) {
    return columnsMeta;
  }
  const labelColumns = labelColumnsOf(columnsMeta);
  if (labelColumns.length === 0) {
    return columnsMeta;
  }

  const read = await Promise.all(
    labelColumns.map(async (labelColumn) => {
      try {
        return [labelColumn, await readLabels(frame, labelColumn)] as const;
      } catch (error: unknown) {
        console.warn(`Labels of split values were not read from column ${labelColumn}`, error);
        return [labelColumn, new Map<string, string>()] as const;
      }
    }),
  );
  const labelsByColumn = new Map<PObjectId, ValueLabels>(read);

  const columns = Object.fromEntries(
    Object.entries<PlDataTableColumnMeta>(columnsMeta.columns).map(([id, meta]) => {
      if (meta.labelParts === undefined) {
        return [id, meta];
      }
      const label = meta.labelParts
        .map((part) =>
          typeof part === "string"
            ? part
            : (labelsByColumn.get(part.labelColumn)?.get(String(part.value)) ?? String(part.value)),
        )
        .join("");
      return [id, { ...meta, label }];
    }),
  );
  return { ...columnsMeta, columns };
}
