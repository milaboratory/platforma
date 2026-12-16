import { Pl } from "@milaboratories/pl-middle-layer";
import type { PColumnSpec, PObjectId } from "@milaboratories/pl-model-common";
import { pTableValue } from "@milaboratories/pl-model-common";
import { LONG_TEST_TIMEOUT } from "@milaboratories/test-helpers";
import { awaitStableState, tplTest } from "@platforma-sdk/test";
import { assert, vi } from "vitest";

vi.setConfig({ testTimeout: LONG_TEST_TIMEOUT });

const csvBySuperKey = {
  '["S1"]': "ax1,ax2,col1\nA1,B1,X1\nA2,B2,X2",
  '["S2"]': "ax1,ax2,col1\nA1,B1,Y1\nA2,B2,Y2",
};
const expectedRows = [
  ["S1", "A1", "B1", "X1"],
  ["S1", "A2", "B2", "X2"],
  ["S2", "A1", "B1", "Y1"],
  ["S2", "A2", "B2", "Y2"],
];

const axes = ["ax1", "ax2"].map((name) => ({ name, type: "String" as const }));
const columnSpec: PColumnSpec = {
  kind: "PColumn",
  name: "col1",
  valueType: "String",
  axesSpec: [{ name: "super", type: "String" }, ...axes],
};

tplTest.concurrent.for(["Json", "Binary", "Parquet"])(
  "PTable has the rows of a super-partitioned %s column",
  async (storageFormat, { helper, expect, driverKit, testCancel }) => {
    const result = await helper.renderTemplate(
      false,
      "pframes.xsv.import-csv-map",
      ["pf"],
      (tx) => ({
        csvMap: Pl.createPlMap(
          tx,
          Object.fromEntries(
            Object.entries(csvBySuperKey).map(([key, csv]) => [key, helper.createObject(tx, csv)]),
          ),
          false,
        ),
        keyLength: helper.createObject(tx, 1),
        spec: helper.createObject(tx, {
          axes: axes.map((spec) => ({ column: spec.name, spec })),
          columns: [{ column: "col1", id: "col1", spec: { valueType: "String" } }],
          storageFormat,
          partitionKeyLength: 1,
        }),
      }),
    );

    const table = result.computeOutput("pf", (pf, ctx) => {
      const data = pf?.traverse("col1.data");
      if (data === undefined || !data.getIsReadyOrError()) {
        ctx.markUnstable("not_ready");
        return undefined;
      }
      const { key, unref } = driverKit.pFrameDriver.createPTableV2({
        query: { type: "column", column: { id: "col1" as PObjectId, spec: columnSpec, data } },
      });
      ctx.addOnDestroy(unref);
      return { key, resourceType: data.resourceType.name };
    });
    const stableTable = await awaitStableState(table, testCancel);
    assert(stableTable);
    expect(stableTable.resourceType).toBe(`PColumnData/Partitioned/${storageFormat}Partitioned`);

    const vectors = await driverKit.pFrameDriver.getData(stableTable.key, [0, 1, 2, 3], undefined);
    const rows = Array.from({ length: vectors[0].data.length }, (_, row) =>
      vectors.map((vector) => pTableValue(vector, row)),
    );
    expect(rows.sort()).toEqual(expectedRows);
  },
);
