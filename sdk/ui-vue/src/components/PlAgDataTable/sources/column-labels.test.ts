import type {
  ColumnUniversalId,
  PFrameHandle,
  PObjectId,
  PlDataTableColumnMeta,
  PlDataTableColumnsMeta,
  PlDataTableValueLabel,
} from "@platforma-sdk/model";
import { describe, expect, test, vi } from "vitest";
import type { ValueLabels } from "./column-labels";
import { resolveColumnLabels } from "./column-labels";

const FRAME = "frame" as PFrameHandle;
const SAMPLE_LABELS = "sample-labels" as PObjectId;
const DONOR_LABELS = "donor-labels" as PObjectId;
const READS_1 = "reads-1" as ColumnUniversalId;
const READS_2 = "reads-2" as ColumnUniversalId;
const KEY = "key" as ColumnUniversalId;

function meta(columns: Record<ColumnUniversalId, PlDataTableColumnMeta>): PlDataTableColumnsMeta {
  return { columns, axes: {} };
}

const labelOf = (value: string | number, labelColumn: PObjectId): PlDataTableValueLabel => ({
  type: "valueLabel",
  value,
  labelColumn,
});

/** Two splits of the reads by sample, and a column that is no split. */
const SPLIT_BY_SAMPLE = meta({
  [READS_1]: {
    label: ["Reads / ", labelOf("s-001", SAMPLE_LABELS)],
    visibility: "optional",
  } satisfies PlDataTableColumnMeta,
  [READS_2]: { label: ["Reads / ", labelOf("s-002", SAMPLE_LABELS)] },
  [KEY]: { label: "Key" },
});

const reader = (labels: Record<string, Record<string, string>>) =>
  vi.fn(
    async (_frame: PFrameHandle, labelColumn: PObjectId): Promise<ValueLabels> =>
      new Map(Object.entries(labels[labelColumn] ?? {})),
  );

const labelsOf = (columnsMeta: PlDataTableColumnsMeta<string> | undefined) =>
  Object.fromEntries(
    Object.entries<PlDataTableColumnMeta<string>>(columnsMeta?.columns ?? {}).map(
      ([id, { label }]) => [id, label],
    ),
  );

describe("the column labels of a table as text", () => {
  test("show the label of a value in place of the value", async () => {
    const readLabels = reader({ [SAMPLE_LABELS]: { "s-001": "Donor A", "s-002": "Donor B" } });
    const result = await resolveColumnLabels(FRAME, SPLIT_BY_SAMPLE, readLabels);
    expect(labelsOf(result)).toEqual({
      [READS_1]: "Reads / Donor A",
      [READS_2]: "Reads / Donor B",
      [KEY]: "Key",
    });
  });

  test("leave the rest of the column metadata as the model gave it", async () => {
    const readLabels = reader({ [SAMPLE_LABELS]: { "s-001": "Donor A" } });
    const result = await resolveColumnLabels(FRAME, SPLIT_BY_SAMPLE, readLabels);
    expect(result?.columns[READS_1]).toEqual({ label: "Reads / Donor A", visibility: "optional" });
    expect(result?.columns[KEY]).toEqual({ label: "Key" });
    expect(result?.axes).toBe(SPLIT_BY_SAMPLE.axes);
  });

  test("leave a column with no label without one", async () => {
    const result = await resolveColumnLabels(FRAME, meta({ [KEY]: { order: 3 } }), reader({}));
    expect(result?.columns[KEY]).toEqual({ order: 3 });
  });

  test("show the value where the label column holds no label for it", async () => {
    const readLabels = reader({ [SAMPLE_LABELS]: { "s-002": "Donor B" } });
    const result = await resolveColumnLabels(FRAME, SPLIT_BY_SAMPLE, readLabels);
    expect(labelsOf(result)).toMatchObject({
      [READS_1]: "Reads / s-001",
      [READS_2]: "Reads / Donor B",
    });
  });

  test("read a label column once, however many columns name it", async () => {
    const readLabels = reader({ [SAMPLE_LABELS]: {} });
    await resolveColumnLabels(FRAME, SPLIT_BY_SAMPLE, readLabels);
    expect(readLabels).toHaveBeenCalledTimes(1);
    expect(readLabels).toHaveBeenCalledWith(FRAME, SAMPLE_LABELS);
  });

  test("find the label of a numeric value by its text", async () => {
    const columnsMeta = meta({ [READS_1]: { label: [labelOf(7, SAMPLE_LABELS)] } });
    const readLabels = reader({ [SAMPLE_LABELS]: { "7": "Week 7" } });
    const result = await resolveColumnLabels(FRAME, columnsMeta, readLabels);
    expect(labelsOf(result)).toEqual({ [READS_1]: "Week 7" });
  });

  test("take each value's label from its own label column", async () => {
    const columnsMeta = meta({
      [READS_1]: {
        label: ["Reads / ", labelOf("d-1", DONOR_LABELS), " / ", labelOf("s-001", SAMPLE_LABELS)],
      },
    });
    const readLabels = reader({
      [DONOR_LABELS]: { "d-1": "Donor 1" },
      [SAMPLE_LABELS]: { "s-001": "Day 0" },
    });
    const result = await resolveColumnLabels(FRAME, columnsMeta, readLabels);
    expect(labelsOf(result)).toEqual({ [READS_1]: "Reads / Donor 1 / Day 0" });
  });

  test("show the values of a label column that cannot be read, and still read the others", async () => {
    const columnsMeta = meta({
      [READS_1]: { label: [labelOf("d-1", DONOR_LABELS)] },
      [READS_2]: { label: [labelOf("s-002", SAMPLE_LABELS)] },
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const readLabels = vi.fn(async (_frame: PFrameHandle, labelColumn: PObjectId) => {
      if (labelColumn === DONOR_LABELS) throw new Error("column is not ready");
      return new Map([["s-002", "Donor B"]]);
    });
    const result = await resolveColumnLabels(FRAME, columnsMeta, readLabels);
    expect(labelsOf(result)).toEqual({ [READS_1]: "d-1", [READS_2]: "Donor B" });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  test("read nothing for a table whose labels are all text", async () => {
    const readLabels = reader({});
    const result = await resolveColumnLabels(FRAME, meta({ [KEY]: { label: "Key" } }), readLabels);
    expect(labelsOf(result)).toEqual({ [KEY]: "Key" });
    expect(readLabels).not.toHaveBeenCalled();
  });

  test("show the values while the table has no frame", async () => {
    const readLabels = reader({});
    const result = await resolveColumnLabels(undefined, SPLIT_BY_SAMPLE, readLabels);
    expect(labelsOf(result)).toMatchObject({
      [READS_1]: "Reads / s-001",
      [READS_2]: "Reads / s-002",
    });
    expect(readLabels).not.toHaveBeenCalled();
  });

  test("give nothing for a table with no metadata", async () => {
    expect(await resolveColumnLabels(FRAME, undefined, reader({}))).toBeUndefined();
  });
});
