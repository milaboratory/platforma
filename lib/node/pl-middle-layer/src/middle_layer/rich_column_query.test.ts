import {
  createColumnDiscoveredId,
  createColumnFilteredId,
  createColumnOverriddenId,
  createGlobalPObjectId,
  createLocalPObjectId,
  type AxisQualification,
  type ColumnUniversalId,
  type PColumnSpec,
  type PObjectId,
  type PTableDefV2,
} from "@milaboratories/pl-model-common";
import { describe, expect, test } from "vitest";
import {
  hitQualifications,
  queriesQualifications,
  richColumnQuery,
  richColumnReferences,
  richTableDef,
} from "./rich_column_query";

// Expectations follow sdk/model's column_recipes.test.ts: the query each recipe's `getQuery`
// builds, its data leaf named by the recipe's own id.

const LEAF = createLocalPObjectId(["main", "out"], "col-1");
const L1 = createLocalPObjectId(["main"], "L1");
const L2 = createLocalPObjectId(["main"], "L2");

function spec(axes: PColumnSpec["axesSpec"]): PColumnSpec {
  return { kind: "PColumn", name: "stub", valueType: "String", axesSpec: axes, annotations: {} };
}

const SPECS = new Map<PObjectId, PColumnSpec>([
  [
    LEAF,
    spec([
      { name: "sample", type: "String", domain: { kind: "patient" } },
      { name: "gene", type: "String" },
    ]),
  ],
  [L1, spec([{ name: "sample", type: "String" }])],
  [L2, spec([{ name: "sample", type: "String" }])],
]);
const specOf = (leaf: PObjectId) => SPECS.get(leaf);

const QUAL: AxisQualification = {
  axis: { name: "sample", type: "String" },
  contextDomain: { a: "1" },
};
const PRIMARY_QUAL: AxisQualification = {
  axis: { name: "sample", type: "String" },
  contextDomain: { b: "2" },
};

describe("richColumnQuery", () => {
  test("a leaf is its column", () => {
    expect(richColumnQuery(LEAF, specOf)).toEqual({ type: "column", column: LEAF });
    const global = createGlobalPObjectId("block", "out");
    expect(richColumnQuery(global, specOf)).toEqual({ type: "column", column: global });
  });

  test("a filtered id slices its source's axes, the leaf named by the filtered id", () => {
    const id = createColumnFilteredId({ source: LEAF, axisFilters: [[0, "S1"]] });
    expect(richColumnQuery(id, specOf)).toEqual({
      type: "sliceAxes",
      input: { type: "column", column: id },
      axisFilters: [
        {
          axisSelector: { name: "sample", type: "String", domain: { kind: "patient" } },
          constant: "S1",
        },
      ],
    });
  });

  test("a filter carries contextDomain to tell apart axes of the same name, type and domain", () => {
    const leaf = createLocalPObjectId(["main"], "ctx");
    const specs = new Map([
      [
        leaf,
        spec([
          { name: "g", type: "String", domain: { d: "x" }, contextDomain: { block: "A" } },
          { name: "g", type: "String", domain: { d: "x" }, contextDomain: { block: "B" } },
        ]),
      ],
    ]);
    const id = createColumnFilteredId({ source: leaf, axisFilters: [[1, "v"]] });
    expect(richColumnQuery(id, (l) => specs.get(l))).toMatchObject({
      axisFilters: [
        {
          axisSelector: {
            name: "g",
            type: "String",
            domain: { d: "x" },
            contextDomain: { block: "B" },
          },
        },
      ],
    });
  });

  test("a filtered id without a spec of its source, or past its axes, throws", () => {
    const id = createColumnFilteredId({ source: LEAF, axisFilters: [[0, "S1"]] });
    expect(() => richColumnQuery(id, () => undefined)).toThrow(/has no spec/);
    const past = createColumnFilteredId({ source: LEAF, axisFilters: [[5, "S1"]] });
    expect(() => richColumnQuery(past, specOf)).toThrow(/axis 5/);
  });

  test("an overridden id patches its source's spec, the leaf named by the overridden id", () => {
    const override = { annotations: { a: "1" } };
    const id = createColumnOverriddenId({ source: LEAF, specOverrides: override });
    expect(richColumnQuery(id, specOf)).toEqual({
      type: "specOverride",
      input: { type: "column", column: id },
      override,
    });
  });

  test("a discovered id without a path is its hit, named by the discovered id", () => {
    const id = createColumnDiscoveredId({ column: LEAF });
    expect(richColumnQuery(id, specOf)).toEqual({ type: "column", column: id });
  });

  test("a discovered id joins its hit through each linker, the first outermost", () => {
    const id = createColumnDiscoveredId({
      column: LEAF,
      path: [
        { type: "linker", column: L1 },
        { type: "linker", column: L2 },
      ],
    });
    expect(richColumnQuery(id, specOf)).toEqual({
      type: "linkerJoin",
      linker: { type: "column", column: L1 },
      secondary: [
        {
          entry: {
            type: "linkerJoin",
            linker: { type: "column", column: L2 },
            secondary: [{ entry: { type: "column", column: id } }],
          },
        },
      ],
    });
  });

  test("an overridden discovered id wraps the linker join, its leaf named by the outer id", () => {
    const discovered = createColumnDiscoveredId({
      column: LEAF,
      path: [{ type: "linker", column: L1 }],
    });
    const override = { annotations: { label: "x" } };
    const id = createColumnOverriddenId({ source: discovered, specOverrides: override });
    expect(richColumnQuery(id, specOf)).toEqual({
      type: "specOverride",
      input: {
        type: "linkerJoin",
        linker: { type: "column", column: L1 },
        secondary: [{ entry: { type: "column", column: id } }],
      },
      override,
    });
  });

  test("a discovered filtered id slices under the linker join, axes named from the leaf", () => {
    const filtered = createColumnFilteredId({ source: LEAF, axisFilters: [[1, "G"]] });
    const id = createColumnDiscoveredId({
      column: filtered,
      path: [{ type: "linker", column: L1 }],
    });
    expect(richColumnQuery(id, specOf)).toEqual({
      type: "linkerJoin",
      linker: { type: "column", column: L1 },
      secondary: [
        {
          entry: {
            type: "sliceAxes",
            input: { type: "column", column: id },
            axisFilters: [{ axisSelector: { name: "gene", type: "String" }, constant: "G" }],
          },
        },
      ],
    });
  });
});

describe("richColumnReferences", () => {
  test("the id, then every linker its query reads", () => {
    expect(richColumnReferences(LEAF)).toEqual([LEAF]);
    const discovered = createColumnDiscoveredId({
      column: LEAF,
      path: [
        { type: "linker", column: L1 },
        { type: "linker", column: L2 },
      ],
    });
    const id = createColumnOverriddenId({ source: discovered, specOverrides: { annotations: {} } });
    expect(richColumnReferences(id)).toEqual([id, L1, L2]);
  });
});

describe("qualifications", () => {
  const discovered = createColumnDiscoveredId({
    column: LEAF,
    path: [{ type: "linker", column: L1 }],
    columnQualifications: [QUAL],
    queriesQualifications: { [L2]: [PRIMARY_QUAL] },
  });

  test("come from the outermost discovered layer, under overrides", () => {
    const id = createColumnOverriddenId({ source: discovered, specOverrides: { annotations: {} } });
    expect(hitQualifications(id)).toEqual([QUAL]);
    expect(queriesQualifications(id)).toEqual({ [L2]: [PRIMARY_QUAL] });
    expect(hitQualifications(LEAF)).toEqual([]);
    expect(queriesQualifications(LEAF)).toEqual({});
  });

  test("richTableDef builds join entries and puts qualifications where createPTableDefV3 does", () => {
    const primary: ColumnUniversalId[] = [L2, discovered];
    const def: PTableDefV2<ColumnUniversalId> = {
      query: {
        type: "sort",
        input: {
          type: "outerJoin",
          primary: {
            entry: {
              type: "innerJoin",
              entries: primary.map((column) => ({ entry: { type: "column", column } })),
            },
          },
          secondary: [{ entry: { type: "column", column: discovered } }],
        },
        sortBy: [
          {
            expression: { type: "columnRef", value: discovered },
            ascending: true,
            nullsFirst: false,
          },
        ],
      },
    };
    const linked = {
      type: "linkerJoin",
      linker: { type: "column", column: L1 },
      secondary: [{ entry: { type: "column", column: discovered } }],
    };
    expect(richTableDef(def, specOf)).toEqual({
      query: {
        type: "sort",
        input: {
          type: "outerJoin",
          primary: {
            entry: {
              type: "innerJoin",
              // A discovered primary column gets no qualifications of its own.
              entries: [{ entry: { type: "column", column: L2 } }, { entry: linked }],
            },
            qualifications: [PRIMARY_QUAL],
          },
          secondary: [{ entry: linked, qualifications: [QUAL] }],
        },
        sortBy: def.query.type === "sort" ? def.query.sortBy : [],
      },
    });
  });

  test("primary qualifications follow the primary columns' order, not the id's key order", () => {
    const first: AxisQualification = {
      axis: { name: "sample", type: "String" },
      contextDomain: { p: "1" },
    };
    const second: AxisQualification = {
      axis: { name: "sample", type: "String" },
      contextDomain: { p: "2" },
    };
    // Canonical JSON sorts the keys of queriesQualifications: L2 comes before LEAF in the id.
    const secondary = createColumnDiscoveredId({
      column: L1,
      queriesQualifications: { [L2]: [second], [LEAF]: [first] },
    });
    expect(Object.keys(queriesQualifications(secondary))).toEqual([L2, LEAF]);
    const def: PTableDefV2<ColumnUniversalId> = {
      query: {
        type: "outerJoin",
        primary: {
          entry: {
            type: "innerJoin",
            entries: [LEAF, L2].map((column) => ({ entry: { type: "column", column } })),
          },
        },
        secondary: [{ entry: { type: "column", column: secondary } }],
      },
    };
    const built = richTableDef(def, specOf);
    expect(built.query.type === "outerJoin" && built.query.primary.qualifications).toEqual([
      first,
      second,
    ]);
  });

  test("richTableDef leaves a table of leaves as it is", () => {
    const def: PTableDefV2<ColumnUniversalId> = {
      query: {
        type: "outerJoin",
        primary: { entry: { type: "column", column: LEAF } },
        secondary: [{ entry: { type: "column", column: L1 } }],
      },
    };
    expect(richTableDef(def, specOf)).toEqual(def);
  });
});
