import { throwError } from "@milaboratories/helpers";
import {
  Annotation,
  canonicalizeAxisId,
  getAxisId,
  parseColumnId,
  parseColumnOverriddenId,
  type AxisSpec,
  type JsonPartitionedDataInfoEntries,
  type PColumnSpec,
  type PObjectId,
} from "@milaboratories/pl-model-common";
import { describe, expect, test } from "vitest";
import { deriveDistinctLabels } from "../labels/derive_distinct_labels";
import type { PColumnDataUniversal } from "../render/internal";
import { stubLeafEntry } from "./__test_helpers__/stub_registry";
import { ColumnSplitRecipe, splitTraceLabels } from "./column_recipes/column_split_recipe";
import type { DataColumnRecipe } from "./data_column";
import { DataColumnImpl } from "./data_column";
import type { SplitByAxesOpts } from "./split_by_axes";
import { splitByAxes } from "./split_by_axes";

// --- Helpers ---

function createAxis(name: string, type = "String"): AxisSpec {
  return { name, type } as AxisSpec;
}

function createSpec(name: string, axes: AxisSpec[]): PColumnSpec {
  return {
    kind: "PColumn",
    name,
    valueType: "Int",
    axesSpec: axes,
    annotations: {},
  } as PColumnSpec;
}

/** Build a synthetic DataColumnRecipe whose data is a JsonPartitioned DataInfoEntries. */
function createReadyLazy(
  id: string,
  spec: PColumnSpec,
  partitionKeyLength: number,
  parts: { key: (string | number)[]; value: unknown }[],
): DataColumnRecipe {
  const dataEntries: JsonPartitionedDataInfoEntries<unknown> = {
    type: "JsonPartitioned",
    partitionKeyLength,
    parts,
  };
  // `data` is typed `PColumnDataUniversal` but `getUniquePartitionKeys`
  // duck-types DataInfoEntries via `isDataInfoEntries`, so the JsonPartitioned
  // payload works at runtime.
  return DataColumnImpl.fromColumn({
    id: id as PObjectId,
    spec,
    data: dataEntries as unknown as PColumnDataUniversal,
  });
}

function createComputingLazy(id: string, spec: PColumnSpec): DataColumnRecipe {
  return DataColumnImpl.fromColumn({
    id: id as PObjectId,
    spec,
    data: undefined,
  });
}

interface Trace {
  type: string;
  label: string;
  importance?: number;
}

function extractTrace(recipe: { getSpec(): PColumnSpec }): Trace[] {
  const raw = recipe.getSpec().annotations?.[Annotation.Trace];
  return raw ? (JSON.parse(raw) as Trace[]) : [];
}

/**
 * `axisValuesLabels` defaults to `deriveAxisValuesLabels()`, which needs the
 * ambient render ctx these unit tests deliberately run without. Every case
 * below is about the split itself, so opt out of label resolution explicitly.
 */
const NO_LABELS: SplitByAxesOpts = { axisValuesLabels: () => undefined };

// --- Tests ---

describe("splitByAxes", () => {
  test("no split axes returns inputs unchanged", () => {
    const s = createReadyLazy("col1", createSpec("c", [createAxis("a")]), 1, [
      { key: ["x"], value: {} },
    ]);
    const result = splitByAxes([s], []);
    expect(result).toBeDefined();
    expect(result).toHaveLength(1);
    expect(result![0]).toBe(s); // same reference
  });

  test("single axis split produces K recipes", () => {
    const s = createReadyLazy(
      "col1",
      createSpec("c", [createAxis("sample"), createAxis("gene")]),
      2,
      [
        { key: ["s1", "g1"], value: {} },
        { key: ["s1", "g2"], value: {} },
        { key: ["s2", "g1"], value: {} },
      ],
    );

    const result = splitByAxes([s], [{ idx: 0 }], NO_LABELS);
    expect(result).toBeDefined();
    // unique values on axis 0: s1, s2 → 2 recipes
    expect(result).toHaveLength(2);

    // split axis removed from axesSpec on each recipe
    for (const recipe of result!) {
      const spec = recipe.getSpec();
      expect(spec.axesSpec).toHaveLength(1);
      expect(spec.axesSpec[0].name).toBe("gene");
    }
  });

  test("multi-axis split produces K1 x K2 recipes", () => {
    const s = createReadyLazy(
      "col1",
      createSpec("c", [createAxis("a"), createAxis("b"), createAxis("value")]),
      2,
      [
        { key: ["a1", "b1"], value: {} },
        { key: ["a1", "b2"], value: {} },
        { key: ["a2", "b1"], value: {} },
      ],
    );

    const result = splitByAxes([s], [{ idx: 0 }, { idx: 1 }], NO_LABELS);
    expect(result).toBeDefined();
    // a: a1, a2 (2) × b: b1, b2 (2) = 4
    expect(result).toHaveLength(4);

    // both split axes removed, only "value" remains
    for (const recipe of result!) {
      const spec = recipe.getSpec();
      expect(spec.axesSpec).toHaveLength(1);
      expect(spec.axesSpec[0].name).toBe("value");
    }
  });

  test("a split wrapped with axes out of order equals the split with sorted axes", () => {
    const source = createReadyLazy(
      "col1",
      createSpec("c", [createAxis("a"), createAxis("b"), createAxis("value")]),
      2,
      [{ key: ["a1", "b1"], value: {} }],
    );
    const split = ColumnSplitRecipe.wrap(
      source,
      [
        { idx: 1, value: "b1" },
        { idx: 0, value: "a1" },
      ],
      ["Label B", "Label A"],
    );

    const sorted = ColumnSplitRecipe.wrap(
      source,
      [
        { idx: 0, value: "a1" },
        { idx: 1, value: "b1" },
      ],
      ["Label A", "Label B"],
    );

    expect(split.id).toBe(sorted.id);
    expect(split.getSpec()).toEqual(sorted.getSpec());
    expect(split.getValueLabels()).toEqual([
      { axis: getAxisId(createAxis("a")), label: "Label A" },
      { axis: getAxisId(createAxis("b")), label: "Label B" },
    ]);
    expect(splitTraceLabels(split)).toEqual(
      new Map([
        [`split:${canonicalizeAxisId(getAxisId(createAxis("a")))}`, "Label A"],
        [`split:${canonicalizeAxisId(getAxisId(createAxis("b")))}`, "Label B"],
      ]),
    );
  });

  test("trace annotations include split info appended to base trace", () => {
    const s = createReadyLazy(
      "col1",
      createSpec("c", [createAxis("sample"), createAxis("gene")]),
      1,
      [
        { key: ["s1"], value: {} },
        { key: ["s2"], value: {} },
      ],
    );

    const result = splitByAxes([s], [{ idx: 0 }], NO_LABELS);
    expect(result).toBeDefined();
    expect(result).toHaveLength(2);

    const expectedType = `split:${canonicalizeAxisId(getAxisId(createAxis("sample")))}`;

    const trace0 = extractTrace(result![0]);
    expect(trace0).toEqual([
      {
        type: expectedType,
        label: "s1",
        importance: 1_000_000,
      },
    ]);

    const trace1 = extractTrace(result![1]);
    expect(trace1).toEqual([
      {
        type: expectedType,
        label: "s2",
        importance: 1_000_000,
      },
    ]);
  });

  test("existing trace is preserved and split entry is appended", () => {
    const baseTrace = [{ type: "ingest", label: "Input" }, { type: "no-label" }];
    const spec: PColumnSpec = {
      ...createSpec("c", [createAxis("sample"), createAxis("gene")]),
      annotations: {
        [Annotation.Trace]: JSON.stringify(baseTrace),
      },
    };
    const column = createReadyLazy("col1", spec, 1, [{ key: ["s1"], value: {} }]);

    const result = splitByAxes([column], [{ idx: 0 }], NO_LABELS);
    expect(result).toBeDefined();
    expect(result).toHaveLength(1);

    const trace0 = extractTrace(result![0]);
    expect(trace0.slice(0, 2)).toEqual(baseTrace);
    expect(trace0[2].type).toBe(`split:${canonicalizeAxisId(getAxisId(createAxis("sample")))}`);
    expect(trace0[2].label).toBe("s1");
  });

  test("the trace names the raw value, and the label from axisValuesLabels reaches the derived label", () => {
    const sampleAxis = createAxis("sample");
    const column = createReadyLazy("col1", createSpec("c", [sampleAxis, createAxis("gene")]), 1, [
      { key: ["sample-0001"], value: {} },
      { key: ["sample-0002"], value: {} },
    ]);

    const labels: Record<string | number, string> = {
      "sample-0001": "Sample A",
      "sample-0002": "Sample B",
    };

    const result =
      splitByAxes([column], [{ idx: 0 }], { axisValuesLabels: () => labels }) ??
      throwError("no split");

    const splitType = `split:${canonicalizeAxisId(getAxisId(sampleAxis))}`;
    expect(result.map(extractTrace)).toEqual([
      [{ type: splitType, label: "sample-0001", importance: 1_000_000 }],
      [{ type: splitType, label: "sample-0002", importance: 1_000_000 }],
    ]);
    expect(result.map(splitTraceLabels)).toEqual([
      new Map([[splitType, "Sample A"]]),
      new Map([[splitType, "Sample B"]]),
    ]);
    expect(
      deriveDistinctLabels(
        result.map((recipe) => ({ spec: recipe.getSpec(), traceLabels: splitTraceLabels(recipe) })),
      ),
    ).toEqual(["Sample A", "Sample B"]);
  });

  test("computing input (data undefined) returns undefined", () => {
    const s = createComputingLazy("col1", createSpec("c", [createAxis("a")]));
    const result = splitByAxes([s], [{ idx: 0 }], NO_LABELS);
    expect(result).toBeUndefined();
  });

  test("empty unique keys for an axis produces no recipes for that column", () => {
    const s = createReadyLazy(
      "col1",
      createSpec("c", [createAxis("a"), createAxis("b")]),
      2,
      [], // no parts → no unique keys
    );

    const result = splitByAxes([s], [{ idx: 0 }], NO_LABELS);
    expect(result).toBeDefined();
    expect(result).toHaveLength(0);
  });

  const splitSamples = (
    samples: string[],
    { labels, trace = [] }: { labels?: Record<string, string>; trace?: Trace[] } = {},
  ) => {
    const spec: PColumnSpec = {
      ...createSpec("c", [createAxis("sample"), createAxis("gene")]),
      domain: { chain: "A" },
      annotations: { [Annotation.Trace]: JSON.stringify(trace) },
    };
    const column = createReadyLazy(
      "col1",
      spec,
      1,
      samples.map((sample) => ({ key: [sample], value: {} })),
    );
    return (
      splitByAxes([column], [{ idx: 0 }], { axisValuesLabels: () => labels }) ??
      throwError("no split")
    );
  };

  test("recipe ids name the source and the fixed value only", () => {
    const trace = [{ type: "ingest", label: "Input" }];
    const ids = splitSamples(["s1", "s2"], { labels: { s1: "One" }, trace }).map(({ id }) => id);

    expect(ids.map(parseColumnId)).toEqual([
      { __isSplit: true, source: "col1", axes: [{ idx: 0, value: "s1" }] },
      { __isSplit: true, source: "col1", axes: [{ idx: 0, value: "s2" }] },
    ]);
  });

  test("ids stay the same when samples are renamed or added", () => {
    const before = splitSamples(["s1", "s2"], { labels: { s1: "One", s2: "Two" } });
    const renamed = splitSamples(["s1", "s2"], { labels: { s1: "First", s2: "Second" } });
    const extended = splitSamples(["s0", "s1", "s2", "s3"]);

    const ids = before.map(({ id }) => id);
    expect(renamed.map(({ id }) => id)).toEqual(ids);
    expect(extended.slice(1, 3).map(({ id }) => id)).toEqual(ids);
    expect(new Set(extended.map(({ id }) => id)).size).toBe(4);
  });

  test("the domain holds the fixed value under the name of its axis", () => {
    const domains = splitSamples(["s1", "s2"]).map((recipe) => recipe.getSpec().domain);
    expect(domains).toEqual([
      { chain: "A", sample: "s1" },
      { chain: "A", sample: "s2" },
    ]);
  });

  test("overrides on a split column keep its domain, trace and trace labels", () => {
    const [split] = splitSamples(["s1"], { labels: { s1: "One" } });
    const renamed = split.withSpecs({ annotations: { [Annotation.Label]: "Renamed" } });
    const splitType = `split:${canonicalizeAxisId(getAxisId(createAxis("sample")))}`;

    expect(parseColumnOverriddenId(renamed.id)).toMatchObject({
      source: split.id,
      specOverrides: { annotations: { [Annotation.Label]: "Renamed" } },
    });
    expect(renamed.getSpec().domain).toEqual({ chain: "A", sample: "s1" });
    expect(extractTrace(renamed)).toEqual([
      { type: splitType, label: "s1", importance: 1_000_000 },
    ]);
    expect(splitTraceLabels(renamed)).toEqual(new Map([[splitType, "One"]]));
  });

  test("the label of a split value reaches the derived label through an override", () => {
    const renamed = splitSamples(["s1", "s2"], { labels: { s1: "One", s2: "Two" } }).map((split) =>
      split.withSpecs({ annotations: { [Annotation.Label]: "Renamed" } }),
    );

    expect(
      deriveDistinctLabels(
        renamed.map((recipe) => ({
          spec: recipe.getSpec(),
          traceLabels: splitTraceLabels(recipe),
        })),
      ),
    ).toEqual(["One", "Two"]);
  });

  test("multiple input columns are all expanded", () => {
    const s1 = createReadyLazy(
      "col1",
      createSpec("c1", [createAxis("sample"), createAxis("gene")]),
      1,
      [
        { key: ["s1"], value: {} },
        { key: ["s2"], value: {} },
      ],
    );
    const s2 = createReadyLazy(
      "col2",
      createSpec("c2", [createAxis("sample"), createAxis("gene")]),
      1,
      [
        { key: ["x1"], value: {} },
        { key: ["x2"], value: {} },
        { key: ["x3"], value: {} },
      ],
    );

    const result = splitByAxes([s1, s2], [{ idx: 0 }], NO_LABELS);
    expect(result).toBeDefined();
    // s1: 2 unique + s2: 3 unique = 5 total
    expect(result).toHaveLength(5);
  });

  test("throws when split axis exceeds partition key length", () => {
    const s = createReadyLazy(
      "col1",
      createSpec("c", [createAxis("a"), createAxis("b"), createAxis("c")]),
      1, // only 1 partition key
      [{ key: ["x"], value: {} }],
    );

    expect(() => splitByAxes([s], [{ idx: 1 }], NO_LABELS)).toThrow(/Not enough partition keys/);
  });

  test("gives no split when the data of an input failed, and that input tells why", () => {
    const spec = createSpec("c", [createAxis("sample"), createAxis("gene")]);
    const ready = createReadyLazy("col1", spec, 1, [{ key: ["s1"], value: {} }]);
    const failed = DataColumnImpl.fromAccessor(
      stubLeafEntry("col2" as PObjectId, { spec, data: "errored" }),
    );
    if (failed === undefined) throw new Error("no leaf for the failed column");

    expect(splitByAxes([ready, failed], [{ idx: 0 }], NO_LABELS)).toBeUndefined();
    expect(ready.hasDataError()).toBe(false);
    expect(failed.hasDataError()).toBe(true);
  });
});
