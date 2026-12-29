import type { AxisSpec, PColumnSpec } from "@milaboratories/pl-model-common";
import { PColumnName, createGlobalPObjectId } from "@milaboratories/pl-model-common";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { TestCollectionDriverHandle } from "../../../columns/__test_helpers__/collection_driver";
import { createTestCollectionDriver } from "../../../columns/__test_helpers__/collection_driver";
import { ColumnSplitRecipe } from "../../../columns/column_recipes/column_split_recipe";
import type { DataColumnRecipe } from "../../../columns/data_column";
import { DataColumn } from "../../../columns/data_column";
import { getCfgRenderCtx } from "../../../internal";
import { discoverLabelColumns } from "./discoverColumns";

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

function register(
  name: string,
  { specName = name, axesSpec }: { specName?: string; axesSpec: AxisSpec[] },
): DataColumnRecipe {
  const id = createGlobalPObjectId("test-block", name);
  const spec: PColumnSpec = { kind: "PColumn", name: specName, valueType: "String", axesSpec };
  driverHandle.register([{ id, spec }]);
  return DataColumn.fromColumn({ id, spec, data: undefined });
}

function splitsOf(column: DataColumnRecipe) {
  return ["s1", "s2", "s3"].map((sample) =>
    ColumnSplitRecipe.wrap(column, [{ idx: 0, value: sample }]),
  );
}

test("split columns are no anchors and the request does not grow with them", () => {
  const keyLabel = register("keyLabel", { specName: PColumnName.Label, axesSpec: [KEY] });
  register("sampleLabel", { specName: PColumnName.Label, axesSpec: [SAMPLE] });
  const annotation = register("annotation", { axesSpec: [KEY] });
  const splits = splitsOf(register("reads", { axesSpec: [SAMPLE, KEY] }));
  const discover = vi.spyOn(driverHandle.driver, "discover");

  const labels = discoverLabelColumns({ ctx: getCfgRenderCtx() }, [annotation, ...splits]);

  expect(labels.map((label) => label.id)).toEqual([keyLabel.id]);
  const [, request] = discover.mock.calls[0];
  expect(request.include).toHaveLength(1);
  expect(Object.values(request.anchors ?? {})).toEqual([annotation.getSpec()]);
});

test("split columns alone find no labels, as when they were anchors", () => {
  register("keyLabel", { specName: PColumnName.Label, axesSpec: [KEY] });
  const splits = splitsOf(register("reads", { axesSpec: [SAMPLE, KEY] }));

  expect(discoverLabelColumns({ ctx: getCfgRenderCtx() }, splits)).toEqual([]);
});
