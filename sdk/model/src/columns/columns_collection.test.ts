import type { AxisSpec, PColumnSpec, PObjectId } from "@milaboratories/pl-model-common";
import { createGlobalPObjectId } from "@milaboratories/pl-model-common";

import { afterEach, beforeEach, describe, expect, test } from "vitest";
import {
  createTestCollectionDriver,
  type TestCollectionDriverHandle,
} from "./__test_helpers__/collection_driver";
import { ColumnRecipe } from "./column_recipes";
import { ColumnSplitRecipe, splitTraceLabels } from "./column_recipes/column_split_recipe";
import { ColumnsCollection } from "./columns_collection";
import { DataColumn } from "./data_column";
import { deriveColumnOptions } from "./utils";

let handle: TestCollectionDriverHandle;

beforeEach(() => {
  handle = createTestCollectionDriver();
});

afterEach(async () => {
  await handle.dispose();
});

const DEFAULT_AXIS: AxisSpec = { name: "id", type: "String" } as AxisSpec;

function gid(name: string): PObjectId {
  return createGlobalPObjectId("test-block", name);
}

function spec(name: string, axesSpec: AxisSpec[] = [DEFAULT_AXIS]): PColumnSpec {
  return { kind: "PColumn", name, valueType: "Int", axesSpec, annotations: {} } as PColumnSpec;
}

function makeCollection(
  cols: ReadonlyArray<{ id: PObjectId; spec: PColumnSpec }>,
  options?: { isFinal?: boolean },
): ColumnsCollection {
  handle.register(cols);
  return ColumnsCollection(
    [
      {
        columns: cols.map((c) => ({ id: c.id, spec: c.spec, data: undefined })) as never,
        isFinal: options?.isFinal ?? true,
      },
    ],
    { driver: handle.driver },
  );
}

describe("ColumnsCollection constructor", () => {
  test("accepts column array source", () => {
    const c = { id: gid("c1"), spec: spec("col1") };
    expect(makeCollection([c]).getColumnIds()).toEqual([c.id]);
  });

  test("merges multiple sources", () => {
    const c1 = { id: gid("c1"), spec: spec("col1") };
    const c2 = { id: gid("c2"), spec: spec("col2") };
    handle.register([c1, c2]);
    const ids = ColumnsCollection(
      [
        { columns: [{ id: c1.id, spec: c1.spec, data: undefined }] as never, isFinal: true },
        { columns: [{ id: c2.id, spec: c2.spec, data: undefined }] as never, isFinal: true },
      ],
      { driver: handle.driver },
    ).getColumnIds();
    expect(ids).toEqual([c1.id, c2.id]);
  });

  test("empty sources array yields empty collection", () => {
    const coll = ColumnsCollection([], { driver: handle.driver });
    expect(coll.getColumnIds()).toEqual([]);
  });
});

describe("ColumnsCollection.isEmpty", () => {
  test("true when no columns", () => {
    expect(ColumnsCollection([], { driver: handle.driver }).isEmpty()).toBe(true);
  });

  test("false when at least one column", () => {
    const c = { id: gid("c1"), spec: spec("col1") };
    expect(makeCollection([c]).isEmpty()).toBe(false);
  });

  test("driver: true when the only export is not a column", () => {
    const file = { id: gid("library"), spec: { kind: "File", name: "library" } };
    handle.register([file]);
    const collection = handle.driver.create([{ kind: "ids", ids: [file.id], isFinal: true }]);
    expect(handle.driver.isEmpty(collection)).toBe(true);
  });

  test("driver: lists an id only once its spec is readable", () => {
    const late = { id: gid("late"), spec: spec("late") };
    const collection = handle.driver.create([{ kind: "ids", ids: [late.id], isFinal: true }]);
    expect(handle.driver.getColumns(collection)).toEqual([]);
    expect(handle.driver.isEmpty(collection)).toBe(true);
    handle.register([late]);
    expect(handle.driver.getColumns(collection)).toEqual([late.id]);
    expect(handle.driver.isEmpty(collection)).toBe(false);
  });
});

describe("ColumnsCollection.isFinal", () => {
  test("true when all sources final", () => {
    const c = { id: gid("c1"), spec: spec("col1") };
    expect(makeCollection([c], { isFinal: true }).isFinal()).toBe(true);
  });

  test("false when any source incomplete", () => {
    const c = { id: gid("c1"), spec: spec("col1") };
    expect(makeCollection([c], { isFinal: false }).isFinal()).toBe(false);
  });

  test("true with no sources (vacuous)", () => {
    expect(ColumnsCollection([], { driver: handle.driver }).isFinal()).toBe(true);
  });
});

describe("ColumnsCollection.getColumnIds", () => {
  test("deduplicates by id across sources (first wins)", () => {
    const id = gid("c1");
    const c1 = { id, spec: spec("col1") };
    const c2 = { id, spec: spec("col1-dup") };
    handle.register([c1]);
    const ids = ColumnsCollection(
      [
        { columns: [{ id: c1.id, spec: c1.spec, data: undefined }] as never, isFinal: true },
        { columns: [{ id: c2.id, spec: c2.spec, data: undefined }] as never, isFinal: true },
      ],
      { driver: handle.driver },
    ).getColumnIds();
    expect(ids).toEqual([id]);
  });
});

describe("ColumnsCollection driver getColumns", () => {
  test("drops ids whose spec is not a column", () => {
    const column = { id: gid("c1"), spec: spec("col1") };
    const file = { id: gid("library"), spec: { kind: "File", name: "library" } };
    handle.register([column, file]);
    const collection = handle.driver.create([
      { kind: "ids", ids: [column.id, file.id], isFinal: true },
    ]);
    expect(handle.driver.getColumns(collection)).toEqual([column.id]);
  });

  test("filter over a collection with a file export returns only columns", () => {
    const column = { id: gid("c1"), spec: spec("col1") };
    const file = { id: gid("library"), spec: { kind: "File", name: "library" } };
    handle.register([column, file]);
    const collection = handle.driver.create([
      { kind: "ids", ids: [column.id, file.id], isFinal: true },
    ]);
    expect(handle.driver.getColumns(handle.driver.filter(collection, {}))).toEqual([column.id]);
  });
});

describe("ColumnsCollection.addSource", () => {
  test("returns new instance, original unchanged", () => {
    const c1 = { id: gid("c1"), spec: spec("col1") };
    const c2 = { id: gid("c2"), spec: spec("col2") };
    handle.register([c1, c2]);
    const base = makeCollection([c1]);
    const next = base.addSource({
      columns: [{ id: c2.id, spec: c2.spec, data: undefined } as never],
      isFinal: true,
    });

    expect(next).not.toBe(base);
    expect(base.getColumnIds()).toEqual([c1.id]);
    expect(next.getColumnIds()).toEqual([c1.id, c2.id]);
  });

  test("isFinal reflects appended source", () => {
    const c1 = { id: gid("c1"), spec: spec("col1") };
    const c2 = { id: gid("c2"), spec: spec("col2") };
    handle.register([c1, c2]);
    const base = makeCollection([c1], { isFinal: true });
    expect(base.isFinal()).toBe(true);

    const next = base.addSource({
      columns: [{ id: c2.id, spec: c2.spec, data: undefined } as never],
      isFinal: false,
    });
    expect(next.isFinal()).toBe(false);
  });
});

describe("ColumnsCollection.filter", () => {
  test("returns collection with filtered ids", () => {
    const c1 = { id: gid("c1"), spec: spec("col1") };
    const c2 = { id: gid("c2"), spec: spec("col2") };
    const ids = makeCollection([c1, c2])
      .filter({ exclude: { name: "col1" } })
      .getColumnIds();
    expect(ids).toEqual([c2.id]);
  });

  test("no filters returns all ids", () => {
    const c1 = { id: gid("c1"), spec: spec("col1") };
    const c2 = { id: gid("c2"), spec: spec("col2") };
    const ids = makeCollection([c1, c2]).filter({}).getColumnIds();
    expect(ids).toEqual([c1.id, c2.id]);
  });
});

describe("ColumnsCollection.discoverRoots", () => {
  const cellAxis: AxisSpec = { name: "cell", type: "Int" };
  const sampleAxis: AxisSpec = { name: "sample", type: "Long" };
  const linkerSpec: PColumnSpec = {
    ...spec("cellToSample", [cellAxis, sampleAxis]),
    annotations: { "pl7.app/isLinkerColumn": "true" },
  };

  const cellData = { id: gid("cellData"), spec: spec("cellData", [cellAxis]) };
  const linker = { id: gid("cellToSample"), spec: linkerSpec };
  const sampleData = { id: gid("sampleData"), spec: spec("sampleData", [sampleAxis]) };

  beforeEach(() => handle.installAmbientCtx());
  afterEach(() => handle.uninstallAmbientCtx());

  test("finds the column the given one hangs off, with the linker path", () => {
    const found = makeCollection([cellData, linker, sampleData]).discoverRoots({
      leaves: [cellData.id],
      maxHops: 1,
    });

    expect(found.map((r) => r.root.id)).toEqual([sampleData.id]);
    expect(found[0]?.path.map((c) => c.id)).toEqual([linker.id]);
  });

  test("the leaf is what discover anchored on the root returns", () => {
    const collection = makeCollection([cellData, linker, sampleData]);
    const [found] = collection.discoverRoots({ leaves: [cellData.id], maxHops: 1 });

    const discovered = collection
      .discover({ anchors: { r: sampleData.id }, maxHops: 1 })
      .getColumnIds();

    expect(found).toBeDefined();
    expect(discovered).toContain(found?.leaf.id);
  });

  test("a column at the top of the hierarchy has no roots", () => {
    const found = makeCollection([cellData, linker, sampleData]).discoverRoots({
      leaves: [sampleData.id],
      maxHops: 1,
    });

    expect(found).toEqual([]);
  });
});

describe("ColumnsCollection keeps the labels of split columns", () => {
  const sampleAxis = { name: "sample", type: "String" } as AxisSpec;
  const reads = { id: gid("reads"), spec: spec("reads", [sampleAxis, DEFAULT_AXIS]) };
  const splitOf = () =>
    ColumnSplitRecipe.wrap(
      DataColumn.fromColumn({ ...reads, data: undefined }),
      [{ idx: 0, value: "s1" }],
      ["Sample A"],
    );

  beforeEach(() => {
    handle.register([reads]);
    handle.installAmbientCtx();
  });
  afterEach(() => handle.uninstallAmbientCtx());

  test("gives back the split recipe it was given", () => {
    const split = splitOf();
    const [column] = ColumnsCollection([{ columns: [split], isFinal: true }]).getColumns();

    expect(column?.id).toBe(split.id);
    expect(column === undefined ? undefined : splitTraceLabels(column)).toEqual(
      splitTraceLabels(split),
    );
  });

  test("keeps them through a filter, and in column options", () => {
    const split = splitOf();
    const collection = ColumnsCollection([{ columns: [split], isFinal: true }]);

    expect(collection.filter({ include: { name: "^reads$" } }).getColumns()).toEqual([split]);
    expect(deriveColumnOptions(collection).map(({ label }) => label)).toEqual([
      expect.stringContaining("Sample A"),
    ]);
  });

  test("finds a known split under a wrapper of its id", () => {
    const split = splitOf();
    const wrapped = split.withSpecs({ annotations: { "pl7.app/label": "Reads" } });

    const rebuilt = ColumnRecipe(wrapped.id, { known: new Map([[split.id, split]]) });

    expect(rebuilt === undefined ? undefined : splitTraceLabels(rebuilt)).toEqual(
      splitTraceLabels(split),
    );
  });
});
