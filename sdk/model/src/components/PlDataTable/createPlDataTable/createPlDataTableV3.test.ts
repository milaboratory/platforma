import type {
  AxisSpec,
  ColumnUniversalId,
  PColumnSpec,
  PTableSorting,
} from "@milaboratories/pl-model-common";
import { createGlobalPObjectId } from "@milaboratories/pl-model-common";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { TestCollectionDriverHandle } from "../../../columns/__test_helpers__/collection_driver";
import { createTestCollectionDriver } from "../../../columns/__test_helpers__/collection_driver";
import { ColumnSplitRecipe } from "../../../columns/column_recipes/column_split_recipe";
import { DataColumn } from "../../../columns/data_column";
import { RenderCtxBase } from "../../../render";
import type {
  PlDataTableFiltersWithMeta,
  PlDataTableStateV2CacheEntry,
  PlDataTableStateV2Normalized,
} from "../typesV8";
import { createPlDataTableV3 } from "./createPlDataTableV3";

const SAMPLE: AxisSpec = { name: "sample", type: "String" };
const KEY: AxisSpec = { name: "key", type: "String" };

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

function sortingBy(id: ColumnUniversalId): PTableSorting[] {
  return [{ column: { type: "column", id }, ascending: true, naAndAbsentAreLeastValues: true }];
}

function filterBy(id: ColumnUniversalId): PlDataTableFiltersWithMeta {
  return {
    id: 1,
    type: "and",
    filters: [{ id: 2, type: "greaterThan", column: { type: "column", id }, x: 10 }],
  };
}

type SavedSettings = Pick<
  PlDataTableStateV2CacheEntry,
  "sorting" | "filtersState" | "defaultFiltersState"
>;

function stateWith(saved: Partial<SavedSettings>): PlDataTableStateV2Normalized {
  return {
    version: 10,
    stateCache: [
      {
        sourceId: "source",
        gridState: {},
        sorting: null,
        hiddenColIds: null,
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

describe("a setting that names the source column of a split", () => {
  function setup(samples = ["sample-0001", "sample-0002"]) {
    const id = createGlobalPObjectId("block", "reads");
    const spec: PColumnSpec = {
      kind: "PColumn",
      name: "reads",
      valueType: "Int",
      axesSpec: [SAMPLE, KEY],
    };
    driverHandle.register([{ id, spec }]);
    const source = DataColumn.fromColumn({ id, spec, data: undefined });
    const splits = samples.map((sample) =>
      ColumnSplitRecipe.wrap(source, [{ idx: 0, value: sample }]),
    );

    const ctx = new TestRenderCtx();
    vi.spyOn(ctx, "createPFrame").mockReturnValue(undefined);
    const createPTable = vi.spyOn(ctx, "createPTableV2").mockReturnValue(undefined);
    const render = (
      options: Pick<
        Parameters<typeof createPlDataTableV3>[1],
        "tableState" | "sorting" | "filters"
      >,
    ) => {
      createPlDataTableV3(ctx, { primaryColumns: splits, columns: [], ...options });
      return createPTable.mock.lastCall?.[0].query;
    };
    return { id, splits, render };
  }

  describe.each([[["sample-0001", "sample-0002"]], [["sample-0001"]]])("into %j", (samples) => {
    test.each<[string, (id: ColumnUniversalId) => Partial<SavedSettings>]>([
      ["sorting", (id) => ({ sorting: sortingBy(id) })],
      ["filter", (id) => ({ filtersState: filterBy(id) })],
      ["default filter", (id) => ({ defaultFiltersState: filterBy(id) })],
    ])("is dropped when it is a %s saved before the block split the column", (_, saved) => {
      const { id, splits, render } = setup(samples);
      const unset = render({ tableState: stateWith({}) });
      expect(render({ tableState: stateWith(saved(id)) })).toEqual(unset);
      expect(render({ tableState: stateWith(saved(splits[0].id)) })).not.toEqual(unset);
    });
  });

  test("means the first column of the split when it is the block's default", () => {
    const { id, splits, render } = setup();
    expect(render({ sorting: sortingBy(id) })).toEqual(
      render({ sorting: sortingBy(splits[0].id) }),
    );
    expect(render({ filters: filterBy(id) })).toEqual(render({ filters: filterBy(splits[0].id) }));
  });
});
