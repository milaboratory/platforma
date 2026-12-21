import type {
  ColumnUniversalId,
  PFrameHandle,
  PObjectId,
  PlDataTableColumnMeta,
  PlDataTableColumnsMeta,
} from "@platforma-sdk/model";
import { describe, expect, test, vi } from "vitest";
import type { ValueLabels } from "./split-value-labels";
import { withSplitValueLabels } from "./split-value-labels";

const FRAME = "frame" as PFrameHandle;
const SAMPLE_LABELS = "sample-labels" as PObjectId;
const DONOR_LABELS = "donor-labels" as PObjectId;
const READS_1 = "reads-1" as ColumnUniversalId;
const READS_2 = "reads-2" as ColumnUniversalId;
const KEY = "key" as ColumnUniversalId;

function meta(columns: Record<ColumnUniversalId, PlDataTableColumnMeta>): PlDataTableColumnsMeta {
  return { columns, axes: {} };
}

/** Two splits of the reads by sample, and a column that is no split. */
const SPLIT_BY_SAMPLE = meta({
  [READS_1]: {
    label: "Reads / s-001",
    labelParts: ["Reads / ", { value: "s-001", labelColumn: SAMPLE_LABELS }],
    visibility: "optional",
  } satisfies PlDataTableColumnMeta,
  [READS_2]: {
    label: "Reads / s-002",
    labelParts: ["Reads / ", { value: "s-002", labelColumn: SAMPLE_LABELS }],
  },
  [KEY]: { label: "Key" },
});

const reader = (labels: Record<string, Record<string, string>>) =>
  vi.fn(
    async (_frame: PFrameHandle, labelColumn: PObjectId): Promise<ValueLabels> =>
      new Map(Object.entries(labels[labelColumn] ?? {})),
  );

const labelsOf = (columnsMeta: PlDataTableColumnsMeta | undefined) =>
  Object.fromEntries(
    Object.entries<PlDataTableColumnMeta>(columnsMeta?.columns ?? {}).map(([id, { label }]) => [
      id,
      label,
    ]),
  );

describe("the labels of split values in column labels", () => {
  test("replace the values in the labels of the split columns", async () => {
    const readLabels = reader({ [SAMPLE_LABELS]: { "s-001": "Donor A", "s-002": "Donor B" } });
    const result = await withSplitValueLabels(FRAME, SPLIT_BY_SAMPLE, readLabels);
    expect(labelsOf(result)).toEqual({
      [READS_1]: "Reads / Donor A",
      [READS_2]: "Reads / Donor B",
      [KEY]: "Key",
    });
  });

  test("leave the rest of the column metadata as the model gave it", async () => {
    const readLabels = reader({ [SAMPLE_LABELS]: { "s-001": "Donor A" } });
    const result = await withSplitValueLabels(FRAME, SPLIT_BY_SAMPLE, readLabels);
    expect(result?.columns[READS_1]?.visibility).toBe("optional");
    expect(result?.columns[KEY]).toBe(SPLIT_BY_SAMPLE.columns[KEY]);
    expect(result?.axes).toBe(SPLIT_BY_SAMPLE.axes);
  });

  test("keep the value where the label column holds no label for it", async () => {
    const readLabels = reader({ [SAMPLE_LABELS]: { "s-002": "Donor B" } });
    const result = await withSplitValueLabels(FRAME, SPLIT_BY_SAMPLE, readLabels);
    expect(labelsOf(result)).toMatchObject({
      [READS_1]: "Reads / s-001",
      [READS_2]: "Reads / Donor B",
    });
  });

  test("are read once for a label column, however many columns name it", async () => {
    const readLabels = reader({ [SAMPLE_LABELS]: {} });
    await withSplitValueLabels(FRAME, SPLIT_BY_SAMPLE, readLabels);
    expect(readLabels).toHaveBeenCalledTimes(1);
    expect(readLabels).toHaveBeenCalledWith(FRAME, SAMPLE_LABELS);
  });

  test("are found for a numeric value by its text", async () => {
    const columnsMeta = meta({
      [READS_1]: { label: "7", labelParts: [{ value: 7, labelColumn: SAMPLE_LABELS }] },
    });
    const readLabels = reader({ [SAMPLE_LABELS]: { "7": "Week 7" } });
    const result = await withSplitValueLabels(FRAME, columnsMeta, readLabels);
    expect(labelsOf(result)).toEqual({ [READS_1]: "Week 7" });
  });

  test("come from the label column of each axis of a column split by two axes", async () => {
    const columnsMeta = meta({
      [READS_1]: {
        label: "Reads / d-1 / s-001",
        labelParts: [
          "Reads / ",
          { value: "d-1", labelColumn: DONOR_LABELS },
          " / ",
          { value: "s-001", labelColumn: SAMPLE_LABELS },
        ],
      },
    });
    const readLabels = reader({
      [DONOR_LABELS]: { "d-1": "Donor 1" },
      [SAMPLE_LABELS]: { "s-001": "Day 0" },
    });
    const result = await withSplitValueLabels(FRAME, columnsMeta, readLabels);
    expect(labelsOf(result)).toEqual({ [READS_1]: "Reads / Donor 1 / Day 0" });
  });

  test("keep the values of a label column that cannot be read, and still read the others", async () => {
    const columnsMeta = meta({
      [READS_1]: { label: "d-1", labelParts: [{ value: "d-1", labelColumn: DONOR_LABELS }] },
      [READS_2]: { label: "s-002", labelParts: [{ value: "s-002", labelColumn: SAMPLE_LABELS }] },
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const readLabels = vi.fn(async (_frame: PFrameHandle, labelColumn: PObjectId) => {
      if (labelColumn === DONOR_LABELS) throw new Error("column is not ready");
      return new Map([["s-002", "Donor B"]]);
    });
    const result = await withSplitValueLabels(FRAME, columnsMeta, readLabels);
    expect(labelsOf(result)).toEqual({ [READS_1]: "d-1", [READS_2]: "Donor B" });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  test("read nothing for a table with no split value to label", async () => {
    const columnsMeta = meta({ [KEY]: { label: "Key" } });
    const readLabels = reader({});
    expect(await withSplitValueLabels(FRAME, columnsMeta, readLabels)).toBe(columnsMeta);
    expect(readLabels).not.toHaveBeenCalled();
  });

  test("read nothing while the table has no frame", async () => {
    const readLabels = reader({});
    expect(await withSplitValueLabels(undefined, SPLIT_BY_SAMPLE, readLabels)).toBe(
      SPLIT_BY_SAMPLE,
    );
    expect(readLabels).not.toHaveBeenCalled();
  });
});
