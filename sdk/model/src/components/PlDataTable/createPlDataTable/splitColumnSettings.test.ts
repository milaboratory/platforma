import type {
  AxisId,
  AxisSpec,
  ColumnUniversalId,
  PColumnSpec,
  PTableSorting,
} from "@milaboratories/pl-model-common";
import {
  Annotation,
  PColumnName,
  canonicalizeJson,
  createColumnFilteredId,
  createColumnOverriddenId,
  createGlobalPObjectId,
  reconstructSpecFromId,
  stringifyColumnSplitId,
} from "@milaboratories/pl-model-common";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { TestCollectionDriverHandle } from "../../../columns/__test_helpers__/collection_driver";
import { createTestCollectionDriver } from "../../../columns/__test_helpers__/collection_driver";
import { ColumnSplitRecipe } from "../../../columns/column_recipes/column_split_recipe";
import { DataColumn } from "../../../columns/data_column";
import { RenderCtxBase } from "../../../render";
import { upgradeSplitColumnId } from "../state-migration";
import type {
  PlDataTableColumnChanges,
  PlDataTableFiltersWithMeta,
  PlDataTableStateV2CacheEntry,
  PlDataTableStateV2Normalized,
} from "../typesV8";
import type { ColumnVisibilityRule } from "./createPlDataTableV3";
import { createPlDataTableV3 } from "./createPlDataTableV3";

const SAMPLE: AxisSpec = { name: "sample", type: "String" };
const KEY: AxisSpec = { name: "key", type: "String" };
const SAMPLES = ["sample-0001", "sample-0002"];

let driverHandle: TestCollectionDriverHandle;
beforeEach(() => {
  driverHandle = createTestCollectionDriver();
  driverHandle.installAmbientCtx();
});
afterEach(async () => {
  driverHandle.uninstallAmbientCtx();
  await driverHandle.dispose();
});

class TestRenderCtx extends RenderCtxBase {}

type Saved = Pick<PlDataTableStateV2CacheEntry, "sorting" | "filtersState" | "columnChanges">;

const sortingBy = (id: ColumnUniversalId): PTableSorting[] => [
  { column: { type: "column", id }, ascending: true, naAndAbsentAreLeastValues: true },
];
const filterBy = (id: ColumnUniversalId): PlDataTableFiltersWithMeta => ({
  id: 1,
  type: "and",
  filters: [{ id: 2, type: "greaterThan", column: { type: "column", id }, x: 10 }],
});
const hiding = (id: ColumnUniversalId): PlDataTableColumnChanges => ({
  shown: [],
  hidden: [{ type: "column", id }],
  moved: [],
});

function stateWith(saved: Partial<Saved>): PlDataTableStateV2Normalized {
  return {
    version: 10,
    stateCache: [
      {
        sourceId: "source",
        gridState: {},
        sorting: null,
        hiddenColIds: null,
        columnChanges: null,
        sheetsState: [],
        filtersState: null,
        defaultFiltersState: null,
        ...saved,
      },
    ],
    pTableParams: {
      sourceId: "source",
      hiddenColIds: null,
      sorting: null,
      filters: null,
      defaultFilters: null,
    },
  };
}

/**
 * A table of a key column and the reads split by sample. `sampleLabels` says whether the result
 * pool of this render holds a label column of the sample axis.
 */
function table(sampleLabels: "labelled" | "unlabelled", visibility?: ColumnVisibilityRule[]) {
  const keyId = createGlobalPObjectId("block", "key");
  const keySpec: PColumnSpec = {
    kind: "PColumn",
    name: "key",
    valueType: "String",
    axesSpec: [KEY],
  };
  const readsId = createGlobalPObjectId("block", "reads");
  const readsSpec: PColumnSpec = {
    kind: "PColumn",
    name: "reads",
    valueType: "Int",
    axesSpec: [SAMPLE, KEY],
    annotations: { [Annotation.Label]: "Reads" },
  };
  const sampleLabelId = createGlobalPObjectId("block", "sampleLabel");
  const sampleLabelSpec: PColumnSpec = {
    kind: "PColumn",
    name: PColumnName.Label,
    valueType: "String",
    axesSpec: [SAMPLE],
  };
  driverHandle.register([
    { id: keyId, spec: keySpec },
    { id: readsId, spec: readsSpec },
    ...(sampleLabels === "labelled" ? [{ id: sampleLabelId, spec: sampleLabelSpec }] : []),
  ]);
  const key = DataColumn.fromColumn({ id: keyId, spec: keySpec, data: undefined });
  const reads = DataColumn.fromColumn({ id: readsId, spec: readsSpec, data: undefined });
  const splits = SAMPLES.map((sample) =>
    ColumnSplitRecipe.wrap(reads, [{ idx: 0, value: sample }]),
  );
  const ctx = new TestRenderCtx();
  const createPFrame = vi.spyOn(ctx, "createPFrame").mockReturnValue(undefined);
  const createPTable = vi.spyOn(ctx, "createPTableV2").mockReturnValue(undefined);
  const build = (saved: Partial<Saved>) =>
    createPlDataTableV3(ctx, {
      primaryColumns: [key],
      columns: splits,
      tableState: stateWith(saved),
      ...(visibility !== undefined && { displayOptions: { visibility } }),
    });
  /** The queries of every table the render built: the full one, then the visible one. */
  const render = (saved: Partial<Saved>) => {
    createPTable.mockClear();
    build(saved);
    return createPTable.mock.calls.map(([def]) => def.query);
  };
  return { keyId, readsId, readsSpec, sampleLabelId, splits, build, render, createPFrame };
}

/**
 * Whether a setting saved on one render still acts on the next one: `false` when the next render
 * is the same as without the setting.
 */
function followsTheColumn(
  before: "labelled" | "unlabelled",
  after: "labelled" | "unlabelled",
  setting: (id: ColumnUniversalId) => Partial<Saved>,
) {
  const savedOn = table(before).splits[0].id;
  const { render } = table(after);
  return JSON.stringify(render(setting(savedOn))) !== JSON.stringify(render({}));
}

const SETTINGS: [string, (id: ColumnUniversalId) => Partial<Saved>][] = [
  ["sorting", (id) => ({ sorting: sortingBy(id) })],
  ["filter", (id) => ({ filtersState: filterBy(id) })],
  ["hidden column (columnChanges)", (id) => ({ columnChanges: hiding(id) })],
];

describe("a split column", () => {
  test("has an id of its source and fixed value only", () => {
    const { readsId, splits } = table("labelled");
    expect(splits.map(({ id }) => id)).toEqual(
      SAMPLES.map((value) =>
        stringifyColumnSplitId({ source: readsId, axes: [{ idx: 0, value }] }),
      ),
    );
  });

  test("has the same spec from the recipe and from its id", () => {
    const { readsSpec, splits } = table("labelled");
    expect(reconstructSpecFromId(readsSpec, splits[0].id)).toEqual(splits[0].getSpec());
  });

  test("takes a rule on its source to all its values, and a rule on one value to that value", () => {
    const { splits, build } = table("labelled", [
      { match: { name: "^reads$", domain: { sample: "^sample-0002$" } }, visibility: "hidden" },
      { match: { name: "^reads$" }, visibility: "optional" },
    ]);
    const columnsMeta = build({})?.columnsMeta;
    expect(splits.map(({ id }) => columnsMeta?.columns[id]?.visibility)).toEqual([
      "optional",
      "hidden",
    ]);
  });

  test("names in the table header the sample and the label column that holds its label", () => {
    const { sampleLabelId, splits, build } = table("labelled");
    const columnsMeta = build({})?.columnsMeta;
    expect(splits.map(({ id }) => columnsMeta?.columns[id]?.labelParts)).toEqual(
      SAMPLES.map((value) => ["Reads / ", { value, labelColumn: sampleLabelId }]),
    );
  });

  test("names the sample by its id in the label that is shown before the labels are read", () => {
    const { splits, build } = table("labelled");
    const columnsMeta = build({})?.columnsMeta;
    expect(splits.map(({ id }) => columnsMeta?.columns[id]?.label)).toEqual(
      SAMPLES.map((value) => `Reads / ${value}`),
    );
  });

  test("shows the sample id in the table header while the sample axis has no label column", () => {
    const { splits, build } = table("unlabelled");
    const columnsMeta = build({})?.columnsMeta;
    expect(splits.map(({ id }) => columnsMeta?.columns[id])).toEqual(
      SAMPLES.map((value) => expect.objectContaining({ label: `Reads / ${value}` })),
    );
    expect(splits.map(({ id }) => columnsMeta?.columns[id]?.labelParts)).toEqual([
      undefined,
      undefined,
    ]);
  });

  test("puts the label column of the sample axis into the frame of the table", () => {
    const { keyId, readsId, sampleLabelId, build, createPFrame } = table("labelled");
    build({});
    expect(createPFrame).toHaveBeenCalledWith([keyId, readsId, sampleLabelId]);
  });

  test("puts no label column into the frame of a table with no label column of the sample axis", () => {
    const { keyId, readsId, build, createPFrame } = table("unlabelled");
    build({});
    expect(createPFrame).toHaveBeenCalledWith([keyId, readsId]);
  });

  test.each(SETTINGS)("keeps a saved %s", (_, setting) => {
    expect(followsTheColumn("labelled", "labelled", setting)).toBe(true);
  });

  test.each(SETTINGS)(
    "keeps a saved %s after the label column of the sample axis appears",
    (_, setting) => {
      expect(followsTheColumn("unlabelled", "labelled", setting)).toBe(true);
    },
  );

  test("saved in a v9 state takes the id of its source and fixed value", () => {
    const axis: AxisId = { name: "sample", type: "String" };
    const reads = createGlobalPObjectId("block", "reads");
    const old = createColumnOverriddenId({
      source: createColumnFilteredId({ source: reads, axisFilters: [[0, "sample-0001"]] }),
      specOverrides: {
        domain: { sample: "sample-0001" },
        annotations: {
          [Annotation.Trace]: JSON.stringify([
            { type: `split:${canonicalizeJson<AxisId>(axis)}`, label: "Old label", importance: 1 },
          ]),
        },
      },
    });
    expect(upgradeSplitColumnId(old)).toBe(
      stringifyColumnSplitId({ source: reads, axes: [{ idx: 0, value: "sample-0001" }] }),
    );
  });
});
