import type {
  PColumn,
  PColumnSpec,
  PColumnValues,
  PObjectId,
  SpecQuery,
} from "@milaboratories/pl-model-common";
import { getAxisId, pTableValue } from "@milaboratories/pl-model-common";
import type { PFrameInternal } from "@milaboratories/pl-model-middle-layer";
import * as fs from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import { describe, onTestFinished, test } from "vitest";
import type { FileName } from "./driver_double";
import { createPFrameDriverDouble, makeFolderPath } from "./driver_double";
import { PartitionSlicer, collectColumnSlices } from "./partition_slices";

type Data = PFrameInternal.DataInfo<FileName>;
type Column = PColumn<Data | PColumnValues>;
type Row = (string | number | null)[];

const assets = join(import.meta.dirname, "..", "assets");
const formats = ["JsonPartitioned", "BinaryPartitioned", "ParquetPartitioned"] as const;
const partitions: [sample: string, lane: number][] = [
  ["s1", 1],
  ["s1", 2],
  ["s2", 1],
  ["s2", 2],
];
const partitionRows = [
  [42, 0, 1],
  [42, 1, 3],
  [42, 7, 5],
  [42, 8, 5],
  [85, 1, 3],
  [86, 1, 7],
  [86, 2, 0],
];
const allRows = partitions.flatMap(([sample, lane], partition) =>
  partitionRows.map(([axisA, axisB, value]) => [
    sample,
    lane,
    axisA,
    axisB,
    value + 100 * partition,
  ]),
);

const spec: PColumnSpec = {
  kind: "PColumn",
  name: "column",
  valueType: "Int",
  axesSpec: [
    { name: "sample", type: "String" },
    { name: "lane", type: "Int" },
    { name: "A", type: "Int" },
    { name: "B", type: "Int" },
  ],
};

function fileName(name: string): FileName {
  return name as FileName;
}

/** Writes the blobs of the partitions in `present`; the data info lists the partitions in `keys`. */
function writeColumn(
  folder: string,
  {
    format,
    id = "column",
    keys = partitions,
    present = () => true,
  }: {
    format: (typeof formats)[number];
    id?: string;
    keys?: typeof partitions;
    present?: (key: (typeof partitions)[number]) => boolean;
  },
): Column {
  const column = (data: Data): Column => ({ id: id as PObjectId, spec, data });
  const writeParts = <Part>(
    write: (name: string, partition: number) => void,
    part: (name: string) => Part,
  ) => {
    for (const [partition, key] of partitions.entries())
      if (present(key)) write(key.join("-"), partition);
    return Object.fromEntries(keys.map((key) => [JSON.stringify(key), part(key.join("-"))]));
  };

  switch (format) {
    case "JsonPartitioned":
      return column({
        type: format,
        partitionKeyLength: 2,
        parts: writeParts(
          (name, partition) => {
            const values = partitionRows.map(([axisA, axisB, value]) => [
              JSON.stringify([axisA, axisB]),
              value + 100 * partition,
            ]);
            const content = JSON.stringify(Object.fromEntries(values));
            fs.writeFileSync(join(folder, `${name}.json`), content);
          },
          (name) => fileName(`${name}.json`),
        ),
      });
    case "BinaryPartitioned":
      return column({
        type: format,
        partitionKeyLength: 2,
        parts: writeParts(
          (name, partition) => {
            const source = join(assets, "02_binary", "column_1");
            fs.copyFileSync(`${source}.binidx`, join(folder, `${name}.binidx`));
            const values = fs.readFileSync(`${source}.binval`);
            // The file ends with the seven Int values, in the order of `partitionRows`.
            const start = values.length - 4 * partitionRows.length;
            for (const [row, [, , value]] of partitionRows.entries())
              values.writeInt32LE(value + 100 * partition, start + 4 * row);
            fs.writeFileSync(join(folder, `${name}.binval`), values);
          },
          (name) => ({ index: fileName(`${name}.binidx`), values: fileName(`${name}.binval`) }),
        ),
      });
    case "ParquetPartitioned":
      return column({
        type: format,
        partitionKeyLength: 2,
        parts: writeParts(
          (name) =>
            fs.copyFileSync(
              join(assets, "04_partitioned", `${name}.parquet`),
              join(folder, `${name}.parquet`),
            ),
          (name) => ({
            data: fileName(`${name}.parquet`),
            axes: [
              { id: "a1", type: "Int" },
              { id: "a2", type: "Int" },
            ],
            column: { id: "c1", type: "Int" },
          }),
        ),
      });
  }
}

function slice(column: Column, ...filters: [axis: number, constant: string | number][]) {
  return {
    type: "sliceAxes",
    input: { type: "column", column },
    axisFilters: filters.map(([index, constant]) => ({
      axisSelector: getAxisId(spec.axesSpec[index]),
      constant,
    })),
  } satisfies SpecQuery<Column>;
}

/** Rows in one order: the engine's order depends on the storage format. */
function sorted(rows: Row[]): Row[] {
  return rows.toSorted((lhs, rhs) => (JSON.stringify(lhs) < JSON.stringify(rhs) ? -1 : 1));
}

async function openDriver({ resolveDataKey }: { resolveDataKey?: () => string } = {}) {
  const folder = fs.mkdtempSync(join(os.tmpdir(), "pf-slices-"));
  const driver = await createPFrameDriverDouble({
    dataFolder: makeFolderPath(folder),
    logger: () => {},
    ...(resolveDataKey !== undefined && { resolveDataKey }),
  });
  onTestFinished(async () => {
    await driver[Symbol.asyncDispose]();
    fs.rmSync(folder, { recursive: true, force: true });
  });

  const readRows = async (query: SpecQuery<Column>): Promise<Row[]> => {
    using table = driver.createPTableV2({ query });
    const shape = await driver.getShape(table.key);
    const columns = Array.from({ length: shape.columns }, (_, column) => column);
    const vectors = await driver.getData(table.key, columns, {
      offset: 0,
      length: shape.rows,
    });
    const rows = Array.from({ length: shape.rows }, (_, row) =>
      vectors.map((vector) => pTableValue(vector, row, { na: null })),
    );
    return sorted(rows);
  };
  return { folder, driver, readRows };
}

describe.for(formats)("slices of a partitioned column, %s", (format) => {
  test.for([
    { name: "first partition axis", filters: [[0, "s2"]] },
    { name: "second partition axis", filters: [[1, 2]] },
    {
      name: "both partition axes",
      filters: [
        [0, "s1"],
        [1, 2],
      ],
    },
    {
      name: "partition axis and data axis",
      filters: [
        [0, "s2"],
        [2, 86],
      ],
    },
    { name: "data axis only", filters: [[3, 1]] },
    { name: "value no partition has", filters: [[0, "s3"]] },
  ] satisfies { name: string; filters: [axis: number, constant: string | number][] }[])(
    "$name",
    async ({ filters }, { expect }) => {
      const { folder, readRows } = await openDriver();
      const expected = allRows
        .filter((row) => filters.every(([index, constant]) => row[index] === constant))
        .map((row) => row.filter((_, column) => filters.every(([index]) => index !== column)));
      expect(await readRows(slice(writeColumn(folder, { format }), ...filters))).toEqual(
        sorted(expected),
      );
    },
  );

  test("does not touch the other partitions", async ({ expect }) => {
    const { folder, readRows } = await openDriver();
    const column = writeColumn(folder, { format, present: ([sample]) => sample === "s2" });
    const rows = await readRows(slice(column, [0, "s2"], [1, 1]));
    expect(rows).toEqual(
      sorted(partitionRows.map(([axisA, axisB, value]) => [axisA, axisB, value + 200])),
    );
    await expect(readRows(slice(column, [2, 86]))).rejects.toThrow(
      "PFrame creation failed synchronously",
    );
  });

  test("a combination that no partition has gives no rows", async ({ expect }) => {
    const { folder, readRows } = await openDriver();
    const column = writeColumn(folder, {
      format,
      keys: [
        ["s1", 1],
        ["s2", 2],
      ],
    });
    expect(await readRows(slice(column, [0, "s1"], [1, 2]))).toEqual([]);
  });

  test("a slice of a slice", async ({ expect }) => {
    const { folder, readRows } = await openDriver();
    const rows = await readRows({
      type: "sliceAxes",
      input: slice(writeColumn(folder, { format }), [0, "s1"]),
      axisFilters: [{ axisSelector: getAxisId(spec.axesSpec[1]), constant: 2 }],
    });
    expect(rows).toEqual(
      sorted(partitionRows.map(([axisA, axisB, value]) => [axisA, axisB, value + 100])),
    );
  });

  test("slices of one column side by side", async ({ expect }) => {
    const { folder, readRows } = await openDriver();
    const entries = (["s1", "s2"] as const).map((sample) => ({
      entry: slice(writeColumn(folder, { format, id: sample }), [0, sample], [1, 1]),
    }));
    expect(await readRows({ type: "innerJoin", entries })).toEqual(
      sorted(partitionRows.map(([axisA, axisB, value]) => [axisA, axisB, value, value + 200])),
    );
  });

  test("slices in a join read only their own partitions", async ({ expect }) => {
    const { folder, readRows } = await openDriver();
    const [first, second] = (["s1", "s2"] as const).map((sample) =>
      slice(
        writeColumn(folder, { format, id: sample, present: ([key]) => key === sample }),
        [0, sample],
        [1, 1],
      ),
    );
    const expected = sorted(
      partitionRows.map(([axisA, axisB, value]) => [axisA, axisB, value, value + 200]),
    );
    expect(
      await readRows({ type: "innerJoin", entries: [{ entry: first }, { entry: second }] }),
    ).toEqual(expected);
    expect(
      await readRows({
        type: "outerJoin",
        primary: { entry: first },
        secondary: [{ entry: second }],
      }),
    ).toEqual(expected);
  });

  test("a column read both sliced and whole keeps all its partitions", async ({ expect }) => {
    const { folder, readRows } = await openDriver();
    const column = writeColumn(folder, { format });
    const rows = await readRows({
      type: "outerJoin",
      primary: { entry: { type: "column", column } },
      secondary: [{ entry: slice(column, [0, "s1"], [1, 1]) }],
    });
    expect(rows).toEqual(
      sorted(
        partitions.flatMap(([sample, lane], partition) =>
          partitionRows.map(([axisA, axisB, value]) => [
            sample,
            lane,
            axisA,
            axisB,
            value + 100 * partition,
            value,
          ]),
        ),
      ),
    );
  });

  test("columns with one data key resolve their data once", async ({ expect }) => {
    const { folder, readRows } = await openDriver({ resolveDataKey: () => "data" });
    const first = writeColumn(folder, { format, id: "first" });
    // Not the same data, against the contract: shows that the data of `first` is reused.
    const second: Column = { ...first, id: "second" as PObjectId, data: [] };
    const rows = await readRows({
      type: "innerJoin",
      entries: [
        { entry: slice(first, [0, "s1"], [1, 1]) },
        { entry: slice(second, [0, "s2"], [1, 2]) },
      ],
    });
    expect(rows).toEqual(
      sorted(partitionRows.map(([axisA, axisB, value]) => [axisA, axisB, value, value + 300])),
    );
  });

  test("a constant of another type than the axis is refused", async ({ expect }) => {
    const { folder, readRows } = await openDriver();
    const column = writeColumn(folder, { format });
    const refusal = "PFrame createTable request failed";
    await expect(readRows(slice(column, [0, 1]))).rejects.toThrow(refusal);
    await expect(readRows(slice(column, [1, "1"]))).rejects.toThrow(refusal);
  });

  test("partition keys of another type than the axis are refused", async ({ expect }) => {
    const { folder, readRows } = await openDriver();
    const column = writeColumn(folder, { format });
    const [sample, lane, ...dataAxes] = spec.axesSpec;
    const swapped: PColumnSpec = {
      ...spec,
      axesSpec: [{ ...sample, type: "Int" }, { ...lane, type: "String" }, ...dataAxes],
    };
    const query: SpecQuery<Column> = {
      type: "sliceAxes",
      input: { type: "column", column: { ...column, spec: swapped } },
      axisFilters: [{ axisSelector: getAxisId(swapped.axesSpec[1]), constant: "1" }],
    };
    await expect(readRows(query)).rejects.toThrow("PFrame creation failed asynchronously");
  });

  test("equal slices give one table", async ({ expect }) => {
    const { folder, driver } = await openDriver();
    const query = () => slice(writeColumn(folder, { format }), [0, "s1"]);
    using first = driver.createPTableV2({ query: query() });
    using again = driver.createPTableV2({ query: query() });
    expect(again.key).toBe(first.key);
  });
});

test("columns with one data key and different axes are read apart", async ({ expect }) => {
  const { readRows } = await openDriver({ resolveDataKey: () => "data" });
  const wide: Column = {
    id: "wide" as PObjectId,
    spec,
    data: [{ key: ["s1", 1, 42, 0], val: 1 }],
  };
  const narrow: Column = {
    id: "narrow" as PObjectId,
    spec: { ...spec, name: "narrow", axesSpec: spec.axesSpec.slice(0, 1) },
    data: [{ key: ["s1"], val: 2 }],
  };
  const rows = await readRows({
    type: "innerJoin",
    entries: [wide, narrow].map((column) => ({ entry: { type: "column", column } })),
  });
  // The driver sorts the columns of a join: `narrow` comes first.
  expect(rows).toEqual([["s1", 1, 42, 0, 2, 1]]);
});

describe("collectColumnSlices", () => {
  const id = "column" as PObjectId;
  const column = { type: "column" as const, column: id };
  const axisFilters = [{ axisSelector: 0, constant: "s1" }];

  test("collects every slice of a column", ({ expect }) => {
    const other = [{ axisSelector: 1, constant: 2 }];
    const slices = collectColumnSlices({
      type: "innerJoin",
      entries: [
        { entry: { type: "sliceAxes", input: column, axisFilters }, axesMapping: [0] },
        { entry: { type: "sliceAxes", input: column, axisFilters: other }, axesMapping: [0] },
      ],
    });
    expect(slices).toEqual(new Map([[id, [axisFilters, other]]]));
  });

  test("ignores a slice that is not right above the column", ({ expect }) => {
    const sliced = { type: "sliceAxes" as const, input: column, axisFilters };
    const join = {
      type: "innerJoin" as const,
      entries: [{ entry: column, axesMapping: [1, 0] }],
    };
    expect(collectColumnSlices({ type: "sliceAxes", input: join, axisFilters })).toEqual(
      new Map([[id, [[]]]]),
    );
    const outerFilters = [{ axisSelector: 0, constant: "s2" }];
    expect(
      collectColumnSlices({ type: "sliceAxes", input: sliced, axisFilters: outerFilters }),
    ).toEqual(new Map([[id, [axisFilters]]]));
  });

  test("a linker column is read whole", ({ expect }) => {
    const slices = collectColumnSlices({
      type: "linkerJoin",
      linker: { column: id, axesMapping: [0], oneSideAxesIndices: [0] },
      secondary: [{ entry: { type: "sliceAxes", input: column, axisFilters }, axesMapping: [0] }],
    });
    expect(slices).toEqual(new Map([[id, [[], axisFilters]]]));
  });

  test("a densified column is read whole", ({ expect }) => {
    const slices = collectColumnSlices({
      type: "sparseToDenseColumn",
      column: id,
      axes: [0],
    });
    expect(slices).toEqual(new Map([[id, [[]]]]));
  });
});

describe("PartitionSlicer", () => {
  const data: Data = {
    type: "JsonPartitioned",
    partitionKeyLength: 1,
    parts: { "[1]": fileName("a"), "[2]": fileName("b"), "[3]": fileName("c") },
  };

  test("keeps the partitions of every slice", ({ expect }) => {
    const narrowed = new PartitionSlicer(data).narrow([
      [{ axisSelector: 0, constant: 1 }],
      [{ axisSelector: 0, constant: 3 }],
    ]);
    expect(narrowed).toEqual({ ...data, parts: { "[1]": "a", "[3]": "c" } });
  });

  test("narrows the same data again and again", ({ expect }) => {
    const parts = {
      '["s1",1]': fileName("a"),
      '["s1",2]': fileName("b"),
      '["s2",1]': fileName("c"),
    };
    const slicer = new PartitionSlicer<FileName>({
      type: "JsonPartitioned",
      partitionKeyLength: 2,
      parts,
    });
    const sample = { axisSelector: 0, constant: "s1" };
    const lane = { axisSelector: 1, constant: 1 };
    const keys = (data: Data) => data.type === "JsonPartitioned" && Object.keys(data.parts);
    expect(keys(slicer.narrow([[sample, lane]]))).toEqual(['["s1",1]']);
    expect(keys(slicer.narrow([[sample]]))).toEqual(['["s1",1]', '["s1",2]']);
    expect(keys(slicer.narrow([[lane]]))).toEqual(['["s1",1]', '["s2",1]']);
    expect(keys(slicer.narrow([[]]))).toEqual(Object.keys(parts));
  });

  test("keeps all partitions when one slice is empty", ({ expect }) => {
    const narrowed = new PartitionSlicer(data).narrow([[{ axisSelector: 0, constant: 1 }], []]);
    expect(narrowed).toEqual(data);
  });
});
