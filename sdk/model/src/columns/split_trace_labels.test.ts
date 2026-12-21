import type { AxisId, AxisSpec, PColumnSpec, PObjectId } from "@milaboratories/pl-model-common";
import {
  canonicalizeAxisId,
  createGlobalPObjectId,
  getAxisId,
  splitTraceType,
} from "@milaboratories/pl-model-common";
import { throwError } from "@milaboratories/helpers";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createTestCollectionDriver,
  type TestCollectionDriverHandle,
} from "./__test_helpers__/collection_driver";
import { ColumnRecipe } from "./column_recipes";
import { ColumnFilteredRecipe } from "./column_recipes/column_filtered_recipe";
import { ColumnSplitRecipe } from "./column_recipes/column_split_recipe";
import { ColumnsCollection } from "./columns_collection";
import { DataColumn } from "./data_column";
import type { AxisValuesLabels } from "./split_trace_labels";
import { createSplitTraceLabelsFinder } from "./split_trace_labels";
import { deriveColumnOptions } from "./utils";

/** The labels the render ctx gives, by canonical axis id: what `deriveAxisValuesLabels()` reads. */
const ctxLabels = vi.hoisted(() => ({
  byAxis: new Map<string, Record<string | number, string>>(),
  reads: 0,
}));

vi.mock("./derive_axis_values_labels", () => ({
  deriveAxisValuesLabels: (): AxisValuesLabels => {
    ctxLabels.reads += 1;
    return (axisId) => ctxLabels.byAxis.get(canonicalizeAxisId(axisId));
  },
}));

const SAMPLE: AxisSpec = { name: "sample", type: "String" };
const CHAIN: AxisSpec = { name: "chain", type: "String" };
const KEY: AxisSpec = { name: "key", type: "String" };

const sampleType = splitTraceType(getAxisId(SAMPLE));
const chainType = splitTraceType(getAxisId(CHAIN));

function column(name: string, axesSpec: AxisSpec[]): { id: PObjectId; spec: PColumnSpec } {
  return {
    id: createGlobalPObjectId("test-block", name),
    spec: { kind: "PColumn", name, valueType: "Int", axesSpec, annotations: {} },
  };
}

const reads = column("reads", [SAMPLE, CHAIN, KEY]);
const plain = column("plain", [KEY]);

/** Labels of the sample and chain axes, and how many times each axis was asked for. */
function labelSource() {
  const asked: AxisId[] = [];
  const axisValuesLabels: AxisValuesLabels = (axisId) => {
    asked.push(axisId);
    if (axisId.name === SAMPLE.name) return { s1: "Sample A", s2: "Sample B" };
    if (axisId.name === CHAIN.name) return { IGH: "Heavy" };
    return undefined;
  };
  return { asked, axisValuesLabels };
}

let handle: TestCollectionDriverHandle;

beforeEach(() => {
  ctxLabels.byAxis.clear();
  ctxLabels.reads = 0;
  handle = createTestCollectionDriver();
  handle.register([reads, plain]);
  handle.installAmbientCtx();
});

afterEach(async () => {
  handle.uninstallAmbientCtx();
  await handle.dispose();
});

const source = () => DataColumn.fromColumn({ ...reads, data: undefined });
const splitBySample = (sample: string, inner: ColumnRecipe = source()) =>
  ColumnSplitRecipe.wrap(inner, [{ idx: 0, value: sample }]);

describe("createSplitTraceLabelsFinder", () => {
  test("finds the label of each fixed value, by the type of its trace entry", () => {
    const split = ColumnSplitRecipe.wrap(source(), [
      { idx: 0, value: "s1" },
      { idx: 1, value: "IGH" },
    ]);

    expect(createSplitTraceLabelsFinder(labelSource().axisValuesLabels)(split)).toEqual(
      new Map([
        [sampleType, "Sample A"],
        [chainType, "Heavy"],
      ]),
    );
  });

  test("leaves out a value that has no label", () => {
    const split = ColumnSplitRecipe.wrap(source(), [
      { idx: 0, value: "s9" },
      { idx: 1, value: "IGH" },
    ]);
    const splitTraceLabels = createSplitTraceLabelsFinder(labelSource().axisValuesLabels);

    expect(splitTraceLabels(split)).toEqual(new Map([[chainType, "Heavy"]]));
    expect(splitTraceLabels(splitBySample("s9"))).toBeUndefined();
  });

  test("gives a recipe built from the id the labels of the one from the split", () => {
    const split = splitBySample("s1");
    const rebuilt = ColumnRecipe(split.id) ?? throwError("no recipe");
    const splitTraceLabels = createSplitTraceLabelsFinder(labelSource().axisValuesLabels);

    expect(rebuilt).not.toBe(split);
    expect(splitTraceLabels(rebuilt)).toEqual(new Map([[sampleType, "Sample A"]]));
    expect(splitTraceLabels(rebuilt)).toEqual(splitTraceLabels(split));
  });

  test("gives a column that came back from a collection the same labels", () => {
    const split = splitBySample("s1");
    const [found] = ColumnsCollection([{ columns: [split], isFinal: true }])
      .filter({ include: { name: "^reads$" } })
      .getColumns();
    const splitTraceLabels = createSplitTraceLabelsFinder(labelSource().axisValuesLabels);

    expect(found?.id).toBe(split.id);
    expect(found === undefined ? undefined : splitTraceLabels(found)).toEqual(
      splitTraceLabels(split),
    );
  });

  test("finds the labels under an override, a filter and a second split", () => {
    const bySample = splitBySample("s2");
    const overridden = bySample.withSpecs({ annotations: { "pl7.app/label": "Reads" } });
    const filtered = ColumnFilteredRecipe.wrap(bySample, [[0, "IGH"]]);
    const byChain = ColumnSplitRecipe.wrap(bySample, [{ idx: 0, value: "IGH" }]);
    const splitTraceLabels = createSplitTraceLabelsFinder(labelSource().axisValuesLabels);

    expect(splitTraceLabels(overridden)).toEqual(new Map([[sampleType, "Sample B"]]));
    expect(splitTraceLabels(filtered)).toEqual(new Map([[sampleType, "Sample B"]]));
    expect(splitTraceLabels(byChain)).toEqual(
      new Map([
        [sampleType, "Sample B"],
        [chainType, "Heavy"],
      ]),
    );
  });

  test("asks for the labels of an axis once for all the splits of one source", () => {
    const inner = source();
    const { asked, axisValuesLabels } = labelSource();
    const splitTraceLabels = createSplitTraceLabelsFinder(axisValuesLabels);

    for (const sample of ["s1", "s2", "s1"]) {
      splitTraceLabels(splitBySample(sample, inner));
    }

    expect(asked).toEqual([getAxisId(SAMPLE)]);
  });

  test("has no labels for a column that is not split, and reads none from the ctx for it", () => {
    const splitTraceLabels = createSplitTraceLabelsFinder();

    expect(splitTraceLabels(DataColumn.fromColumn({ ...plain, data: undefined }))).toBeUndefined();
    expect(ctxLabels.reads).toBe(0);
  });

  test("reads the labels from the ctx once when no source is given", () => {
    ctxLabels.byAxis.set(canonicalizeAxisId(getAxisId(SAMPLE)), { s1: "Sample A" });
    const splitTraceLabels = createSplitTraceLabelsFinder();

    expect(splitTraceLabels(splitBySample("s1"))).toEqual(new Map([[sampleType, "Sample A"]]));
    expect(splitTraceLabels(splitBySample("s2"))).toBeUndefined();
    expect(ctxLabels.reads).toBe(1);
  });
});

describe("column options of split columns", () => {
  test("show the label of the fixed value, also for columns built from their ids", () => {
    ctxLabels.byAxis.set(canonicalizeAxisId(getAxisId(SAMPLE)), {
      s1: "Sample A",
      s2: "Sample B",
    });
    const collection = ColumnsCollection([
      { columns: [splitBySample("s1"), splitBySample("s2")], isFinal: true },
    ]);

    expect(deriveColumnOptions(collection).map(({ label }) => label)).toEqual([
      "Sample A",
      "Sample B",
    ]);
  });
});
