import { Pl, field } from "@milaboratories/pl-middle-layer";
import type { PColumn, PColumnSpec, PObjectId, SpecQuery } from "@milaboratories/pl-model-common";
import { pTableValue } from "@milaboratories/pl-model-common";
import { LONG_TEST_TIMEOUT } from "@milaboratories/test-helpers";
import { awaitStableState, tplTest } from "@platforma-sdk/test";
import { assert, vi } from "vitest";

vi.setConfig({ testTimeout: LONG_TEST_TIMEOUT });

const rows = [
  ["A1", "B1", "C1", "X1"],
  ["A2", "B2", "C2", "X2"],
  ["A3", "B2", "C3", "X3"],
];
const csv = ["ax1,ax2,ax3,col1", ...rows.map((row) => row.join(","))].join("\n");
const axes = ["ax1", "ax2", "ax3"].map((name) => ({ name, type: "String" as const }));
const importSpec = {
  axes: axes.map((spec) => ({ column: spec.name, spec })),
  columns: [{ column: "col1", id: "col1", spec: { valueType: "String" } }],
};
const superKeys = ["S1", "S2"];

// Super-partitioned Parquet is not here: the PFrame driver cannot read it yet.
tplTest.concurrent.for([
  { storageFormat: "Json", superPartitioned: false },
  { storageFormat: "Binary", superPartitioned: false },
  { storageFormat: "Parquet", superPartitioned: false },
  { storageFormat: "Json", superPartitioned: true },
  { storageFormat: "Binary", superPartitioned: true },
])(
  "a slice of an imported column has its rows, $storageFormat, super-partitioned: $superPartitioned",
  async ({ storageFormat, superPartitioned }, { helper, expect, driverKit, testCancel }) => {
    const spec = JSON.stringify({ ...importSpec, storageFormat, partitionKeyLength: 2 });
    const result = await helper.renderTemplate(
      false,
      superPartitioned ? "pframes.xsv.import-csv-map" : "pframes.xsv.import-csv",
      ["pf"],
      (tx) => {
        const csvValue = tx.createValue(Pl.JsonObject, JSON.stringify(csv));
        const specValue = tx.createValue(Pl.JsonObject, spec);
        if (!superPartitioned) {
          return { csv: csvValue, spec: specValue };
        }

        const csvMap = tx.createStruct(Pl.StdMap);
        for (const key of superKeys)
          tx.createField(field(csvMap, JSON.stringify([key])), "Input", csvValue);
        tx.lockInputs(csvMap);
        return { csvMap, keyLength: tx.createValue(Pl.JsonObject, "1"), spec: specValue };
      },
    );

    const columnSpec: PColumnSpec = {
      kind: "PColumn",
      name: "col1",
      valueType: "String",
      axesSpec: superPartitioned ? [{ name: "super", type: "String" }, ...axes] : axes,
    };
    const readRows = async (filters: Record<string, string>) => {
      const table = result.computeOutput("pf", (pf, ctx) => {
        const data = pf?.traverse("col1.data");
        if (data === undefined || !data.getIsReadyOrError()) {
          ctx.markUnstable("not_ready");
          return undefined;
        }
        const column: SpecQuery<PColumn<typeof data>> = {
          type: "column",
          column: { id: "col1" as PObjectId, spec: columnSpec, data },
        };
        const axisFilters = Object.entries(filters).map(([name, constant]) => ({
          axisSelector: { name, type: "String" as const },
          constant,
        }));
        const { key, unref } = driverKit.pFrameDriver.createPTableV2({
          query:
            axisFilters.length === 0 ? column : { type: "sliceAxes", input: column, axisFilters },
        });
        ctx.addOnDestroy(unref);
        return key;
      });
      const handle = await awaitStableState(table, testCancel);
      assert(handle);
      const shape = await driverKit.pFrameDriver.getShape(handle);
      const indices = Array.from({ length: shape.columns }, (_, columnIndex) => columnIndex);
      const vectors = await driverKit.pFrameDriver.getData(handle, indices, {
        offset: 0,
        length: shape.rows,
      });
      return Array.from({ length: shape.rows }, (_, row) =>
        vectors.map((vector) => pTableValue(vector, row, { na: null })),
      ).sort();
    };

    const allRows = superPartitioned
      ? superKeys.flatMap((key) => rows.map((row) => [key, ...row]))
      : rows;
    expect(await readRows({})).toEqual(allRows);

    const slices: Record<string, string>[] = [
      { ax1: "A2" },
      { ax2: "B2" },
      { ax3: "C3" },
      { ax1: "A3", ax2: "B2" },
      { ax1: "A1", ax3: "C2" },
      ...(superPartitioned ? [{ super: "S2" }, { super: "S1", ax2: "B2" }] : []),
    ];
    for (const slice of slices) {
      const names = columnSpec.axesSpec.map(({ name }) => name);
      const expected = allRows
        .filter((row) => names.every((name, axis) => (slice[name] ?? row[axis]) === row[axis]))
        .map((row) => row.filter((_, axis) => slice[names[axis]] === undefined));
      expect(await readRows(slice), JSON.stringify(slice)).toEqual(expected);
    }
  },
);
