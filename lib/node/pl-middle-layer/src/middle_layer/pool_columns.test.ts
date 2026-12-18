import { ConsoleLoggerAdapter } from "@milaboratories/ts-helpers";
import {
  asBlockId,
  createColumnFilteredId,
  createColumnOverriddenId,
  createGlobalPObjectId,
  createLocalPObjectId,
  deriveSpecDelta,
  isColumnDiscoveredId,
  stringifyColumnDiscoveredId,
  stringifyColumnSplitId,
  type ColumnUniversalId,
  type PColumnSpec,
} from "@milaboratories/pl-model-common";
import { describe, expect, test } from "vitest";
import { createModelServiceRegistry } from "../service_factories";
import { FakeProject, type Columns } from "../test/fake_project";
import { poolColumns, poolColumnsById, poolRefOf, type PoolColumnsEnv } from "./pool_columns";

describe("poolRefOf", () => {
  test("the ref a result-pool column id stands for", () => {
    expect(poolRefOf(createGlobalPObjectId("block-1", "numbers"))).toEqual({
      __isRef: true,
      blockId: "block-1",
      name: "numbers",
    });
  });

  test("no ref for the id of a column of a block's own outputs", () => {
    expect(poolRefOf(createLocalPObjectId(["main"], "numbers"))).toBeUndefined();
  });
});

const ENV: PoolColumnsEnv = {
  serviceRegistry: createModelServiceRegistry({ logger: new ConsoleLoggerAdapter() }),
};

const VALUE: PColumnSpec = {
  kind: "PColumn",
  name: "pl7.app/test/value",
  valueType: "Int",
  axesSpec: [{ name: "pl7.app/test/name", type: "String" }],
};

/** Links names to groups; the engine reads a linker's axes in this order, as table-test has them. */
const LINKER: PColumnSpec = {
  kind: "PColumn",
  name: "pl7.app/test/nameToGroup",
  valueType: "Int",
  annotations: { "pl7.app/isLinkerColumn": "true" },
  axesSpec: [
    { name: "pl7.app/test/group", type: "String" },
    { name: "pl7.app/test/name", type: "String" },
  ],
};

const DESCRIPTION: PColumnSpec = {
  kind: "PColumn",
  name: "pl7.app/test/description",
  valueType: "String",
  axesSpec: [{ name: "pl7.app/test/group", type: "String" }],
};

/** Values by name and round: a column with an Int axis. */
const BY_ROUND: PColumnSpec = {
  kind: "PColumn",
  name: "pl7.app/test/byRound",
  valueType: "Int",
  axesSpec: [
    { name: "pl7.app/test/name", type: "String" },
    { name: "pl7.app/test/round", type: "Int" },
  ],
};

/** A project whose blocks, in order, export the given columns. */
function project(blocks: Record<string, Columns>) {
  const prj = new FakeProject();
  for (const [blockId, columns] of Object.entries(blocks))
    prj.block(blockId, {
      prodCtx: prj.value("BContext", {}),
      prodUiCtx: prj.frame(columns),
    });
  return prj;
}

describe("poolColumns", () => {
  test("a column of the pool keeps its id and its ref, and names its export", async () => {
    const prj = project({ one: { value: { spec: VALUE, cells: ["1"] } } });
    const { columns } = await poolColumns(prj.tree().entry(), {}, ENV).getValue();
    expect(columns).toEqual([
      {
        columnId: createGlobalPObjectId("one", "value"),
        ref: { __isRef: true, blockId: "one", name: "value" },
        exportName: "value",
        producedBy: "one",
        spec: VALUE,
      },
    ]);
  });

  test("from anchors, a column reached through a linker has its discovered id, no ref", async () => {
    const prj = project({
      one: {
        value: { spec: VALUE, cells: ["1"] },
        link: { spec: LINKER, cells: ["1"] },
        description: { spec: DESCRIPTION, cells: ["first"] },
      },
    });
    const anchor = createGlobalPObjectId("one", "value");
    const { columns } = await poolColumns(
      prj.tree().entry(),
      { anchors: { main: anchor } },
      ENV,
    ).getValue();

    const linked = columns.filter((c) => c.spec.name === DESCRIPTION.name);
    expect(linked).toHaveLength(1);
    const [description] = linked;
    expect(isColumnDiscoveredId(description.columnId)).toBe(true);
    expect(description.ref).toBeUndefined();
    expect(description).toMatchObject({
      exportName: "description",
      producedBy: "one",
      path: [createGlobalPObjectId("one", "link")],
      spec: DESCRIPTION,
    });
    // The anchor itself is listed by its own id.
    expect(columns.find((c) => c.columnId === anchor)?.ref).toEqual({
      __isRef: true,
      blockId: "one",
      name: "value",
    });
  });
});

describe("poolColumnsById", () => {
  test("finds a column the listing leaves out for having another column's spec", async () => {
    const prj = project({
      one: { value: { spec: VALUE, cells: ["1"] } },
      two: { value: { spec: VALUE, cells: ["2"] } },
    });
    const first = createGlobalPObjectId("one", "value");
    const second = createGlobalPObjectId("two", "value");

    const entry = prj.tree().entry();
    const listed = await poolColumns(entry, {}, ENV).getValue();
    expect(listed.columns.map((c) => c.columnId)).toEqual([first]);

    const unknown = createGlobalPObjectId("three", "value");
    const found = await poolColumnsById(entry, [second, unknown], undefined).getValue();
    expect(found).toEqual([
      {
        columnId: second,
        ref: { __isRef: true, blockId: "two", name: "value" },
        exportName: "value",
        producedBy: "two",
        spec: VALUE,
      },
      undefined,
    ]);
  });

  test("a rich id keeps its whole id, gets no ref, and comes as its block sees the pool", async () => {
    const prj = project({
      one: { description: { spec: DESCRIPTION, cells: ["first"] } },
      two: { value: { spec: VALUE, cells: ["2"] } },
    });
    const discovered = stringifyColumnDiscoveredId({
      column: createGlobalPObjectId("two", "value"),
      path: [{ type: "linker", column: createGlobalPObjectId("one", "description") }],
    });
    const entry = prj.tree().entry();
    const [column] = await poolColumnsById(entry, [discovered], undefined).getValue();
    expect(column).toEqual({
      columnId: discovered,
      exportName: "value",
      path: [createGlobalPObjectId("one", "description")],
      producedBy: "two",
      spec: VALUE,
    });

    // The upper block does not see the column of the block below it.
    expect(await poolColumnsById(entry, [discovered], asBlockId("one")).getValue()).toEqual([
      undefined,
    ]);
  });
  test("the linker path of a discovered id is read through filtered and overridden ids", async () => {
    const prj = project({
      one: {
        value: { spec: VALUE, cells: ["1"] },
        link: { spec: LINKER, cells: ["1"] },
        description: { spec: DESCRIPTION, cells: ["first"] },
      },
    });
    const discovered = stringifyColumnDiscoveredId({
      column: createGlobalPObjectId("one", "description"),
      path: [{ type: "linker", column: createGlobalPObjectId("one", "link") }],
    });
    const filtered = createColumnFilteredId({ source: discovered, axisFilters: [[0, "G1"]] });
    const overridden = createColumnOverriddenId({
      source: discovered,
      specOverrides: { annotations: { "pl7.app/label": "Group description" } },
    });
    const overFiltered = createColumnOverriddenId({
      source: filtered,
      specOverrides: { annotations: { "pl7.app/label": "First group" } },
    });
    const ids = [filtered, overridden, overFiltered];
    const found = await poolColumnsById(prj.tree().entry(), ids, undefined).getValue();
    expect(found.map((c) => c?.columnId)).toEqual(ids);
    for (const column of found)
      expect(column).toMatchObject({
        exportName: "description",
        path: [createGlobalPObjectId("one", "link")],
        producedBy: "one",
      });
    expect(found.map((c) => c?.ref)).toEqual([undefined, undefined, undefined]);
  });

  test("ids built as the SDK builds them resolve, with the spec they make", async () => {
    const prj = project({
      one: {
        value: { spec: VALUE, cells: ["1"] },
        link: { spec: LINKER, cells: ["1"] },
        description: { spec: DESCRIPTION, cells: ["first"] },
        byRound: { spec: BY_ROUND, cells: ["1"] },
      },
    });
    const value = createGlobalPObjectId("one", "value");
    const link = createGlobalPObjectId("one", "link");
    const description = createGlobalPObjectId("one", "description");

    // A patch of a field of the first axis, and a whole axis appended.
    const patched: PColumnSpec = {
      ...VALUE,
      axesSpec: [
        { ...VALUE.axesSpec[0], annotations: { "pl7.app/label": "Name" } },
        { name: "pl7.app/test/round", type: "Int", annotations: { "pl7.app/label": "Round" } },
      ],
    };
    const overridden = createColumnOverriddenId({
      source: value,
      specOverrides: deriveSpecDelta(VALUE, patched),
    });
    // A filter fixes the round, an Int axis, by a number.
    const filtered = createColumnFilteredId({
      source: createGlobalPObjectId("one", "byRound"),
      axisFilters: [[1, 7]],
    });
    const qualified = stringifyColumnDiscoveredId({
      column: description,
      path: [{ type: "linker", column: link }],
      columnQualifications: [
        {
          axis: { name: "pl7.app/test/group", type: "String" },
          contextDomain: { "pl7.app/test/context": "first" },
        },
      ],
    });

    const split = stringifyColumnSplitId({
      source: createGlobalPObjectId("one", "byRound"),
      axes: [{ idx: 1, value: 7 }],
    });

    const ids = [overridden, filtered, qualified, split];
    const found = await poolColumnsById(prj.tree().entry(), ids, undefined).getValue();
    expect(found.map((column) => column?.columnId)).toEqual(ids);
    expect(found[0]).toMatchObject({ exportName: "value", spec: patched });
    expect(found[1]).toMatchObject({ exportName: "byRound", producedBy: "one" });
    expect(found[2]).toMatchObject({ exportName: "description", path: [link], spec: DESCRIPTION });
    expect(found[3]).toMatchObject({ exportName: "byRound", producedBy: "one" });
  });

  test("an id with a layer of no known form is no column of the pool", async () => {
    const prj = project({ one: { description: { spec: DESCRIPTION, cells: ["first"] } } });
    const leaf = createGlobalPObjectId("one", "description");
    const ids = [
      createColumnFilteredId({ source: "not an id" as ColumnUniversalId, axisFilters: [] }),
      createColumnOverriddenId({
        source: '{"name":"description"}' as ColumnUniversalId,
        specOverrides: {},
      }),
      JSON.stringify({
        __isFiltered: true,
        source: leaf,
        axisFilters: "none",
      }) as ColumnUniversalId,
    ];
    const found = await poolColumnsById(prj.tree().entry(), ids, undefined).getValue();
    expect(found).toEqual([undefined, undefined, undefined]);
  });

  test("an id whose layers have fields of the wrong shape is no column of the pool", async () => {
    const prj = project({ one: { description: { spec: DESCRIPTION, cells: ["first"] } } });
    const leaf = createGlobalPObjectId("one", "description");
    const raw = (key: object) => JSON.stringify(key) as ColumnUniversalId;
    const ids = [
      // A path that is no list: its steps cannot be read.
      raw({ __isDiscovered: true, column: leaf, path: "x" }),
      raw({ __isDiscovered: true, column: leaf, path: [{ type: "linker", column: 7 }] }),
      raw({ __isDiscovered: true, column: leaf, path: [{ column: leaf }] }),
      raw({ __isOverridden: true, source: leaf, specOverrides: "x" }),
      raw({ __isOverridden: true, source: leaf, specOverrides: { annotations: "x" } }),
      raw({ __isOverridden: true, source: leaf, specOverrides: { annotations: { a: 1 } } }),
      raw({ __isOverridden: true, source: leaf, specOverrides: { axesSpec: { x: {} } } }),
      raw({ __isOverridden: true, source: leaf, specOverrides: { axesSpec: { 0: "x" } } }),
      raw({ __isFiltered: true, source: leaf, axisFilters: [["a", "G1"]] }),
      raw({ __isFiltered: true, source: leaf, axisFilters: [[0]] }),
      raw({ __isSplit: true, source: leaf, axes: "x" }),
      raw({ __isSplit: true, source: leaf, axes: [[0, "G1"]] }),
      raw({ __isSplit: true, source: leaf, axes: [{ idx: -1, value: "G1" }] }),
      raw({ __isSplit: true, source: leaf, axes: [{ idx: 0, value: null }] }),
    ];
    const found = await poolColumnsById(prj.tree().entry(), ids, undefined).getValue();
    expect(found).toEqual(ids.map(() => undefined));
  });

  test("a filtered or overridden leaf id has no linker path", async () => {
    const prj = project({ one: { description: { spec: DESCRIPTION, cells: ["first"] } } });
    const leaf = createGlobalPObjectId("one", "description");
    const ids = [
      createColumnFilteredId({ source: leaf, axisFilters: [[0, "G1"]] }),
      createColumnOverriddenId({ source: leaf, specOverrides: { annotations: { a: "b" } } }),
    ];
    const found = await poolColumnsById(prj.tree().entry(), ids, undefined).getValue();
    expect(found.map((c) => c?.columnId)).toEqual(ids);
    for (const column of found) expect(column?.path).toBeUndefined();
  });
});
