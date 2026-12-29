import type {
  AxisId,
  AxisSpec,
  ColumnUniversalId,
  PColumnSpec,
  PObjectId,
  PTableColumnId,
  SUniversalPColumnId,
} from "@milaboratories/pl-model-common";
import {
  Annotation,
  createColumnDiscoveredId,
  createColumnFilteredId,
  createColumnOverriddenId,
  createLocalPObjectId,
} from "@milaboratories/pl-model-common";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { DataColumnImpl } from "../../columns";
import type { ColumnRecipe } from "../../columns";
import { ColumnFilteredRecipe } from "../../columns/column_recipes/column_filtered_recipe";
import { ColumnSplitRecipe } from "../../columns/column_recipes/column_split_recipe";
import type { ColumnRefOrigin } from "./columnResolver";
import { createColumnResolver } from "./columnResolver";

function wrap(id: PObjectId | SUniversalPColumnId, tag: string): SUniversalPColumnId {
  return createColumnOverriddenId({
    source: id,
    specOverrides: { annotations: { tag }, domain: {}, contextDomain: {}, axesSpec: {} },
  });
}

// DataColumnRecipe constructor pulls `getCfgRenderCtx()` from globalThis on some
// paths — keep a minimal mock the same way p_column_lazy.test.ts does.
const mockCtx = {
  getAccessorHandleByName: () => undefined,
  getUpstreamBlockCtx: () => [],
} as unknown as never;

beforeEach(() => {
  (globalThis as { cfgRenderCtx?: unknown }).cfgRenderCtx = mockCtx;
});
afterEach(() => {
  delete (globalThis as { cfgRenderCtx?: unknown }).cfgRenderCtx;
});

function lazyOf(id: PObjectId, axes: AxisSpec[] = []) {
  const spec = { kind: "PColumn", name: "stub", axesSpec: axes } as unknown as PColumnSpec;
  return DataColumnImpl.fromColumn({
    id,
    spec,
    data: undefined,
  });
}

function axisSpec(name: string): AxisSpec {
  return { type: "String", name } as unknown as AxisSpec;
}

describe("createColumnResolver", () => {
  test("exact lazy id match returns the same id (column)", () => {
    const id = createLocalPObjectId(["main", "out"], "col-1");
    const resolver = createColumnResolver([lazyOf(id)]);
    const ref: PTableColumnId = { type: "column", id };
    expect(resolver(ref, "saved-filter")).toEqual({ type: "column", id });
  });

  test("bare PObjectId resolves to the recipe's full id", () => {
    const pid = createLocalPObjectId(["main", "out"], "col-1");
    const wrapped = wrap(pid, "A");
    const fake: ColumnRecipe = {
      id: wrapped,
      getReferencedIds: () => [pid],
      getSpec: () => ({ kind: "PColumn", name: "stub", axesSpec: [] }) as unknown as PColumnSpec,
      getQuery: () => ({ type: "column", column: pid }) as never,
      getDataStatus: () => "present",
      withSpecs: () => fake,
    };

    const resolver = createColumnResolver([fake]);
    const out = resolver({ type: "column", id: pid }, "block");
    expect(out).toEqual({ type: "column", id: wrapped });
  });

  test("axis hit passes through unchanged", () => {
    const ax = axisSpec("sampleId");
    const id = createLocalPObjectId(["main", "out"], "col-1");
    const resolver = createColumnResolver([lazyOf(id, [ax])]);
    const ref: PTableColumnId = {
      type: "axis",
      id: { type: "String", name: "sampleId" } as AxisId,
    };
    expect(resolver(ref, "saved-filter")).toEqual(ref);
  });

  test("axis miss → undefined", () => {
    const id = createLocalPObjectId(["main", "out"], "col-1");
    const resolver = createColumnResolver([lazyOf(id, [axisSpec("sampleId")])]);
    const ref: PTableColumnId = { type: "axis", id: { type: "String", name: "missing" } as AxisId };
    expect(resolver(ref, "saved-filter")).toBeUndefined();
  });

  test("column miss → undefined", () => {
    const id = createLocalPObjectId(["main", "out"], "col-1");
    const other = createLocalPObjectId(["main", "out"], "col-2");
    const resolver = createColumnResolver([lazyOf(id)]);
    expect(resolver({ type: "column", id: other }, "saved-filter")).toBeUndefined();
  });

  test("collision keeps first", () => {
    const pid = createLocalPObjectId(["main", "out"], "col-1");
    const wrappedA = wrap(pid, "A");
    const wrappedB = wrap(pid, "B");
    const makeFake = (wrapped: SUniversalPColumnId): ColumnRecipe => {
      const recipe: ColumnRecipe = {
        id: wrapped,
        getReferencedIds: () => [pid],
        getSpec: () => ({ kind: "PColumn", name: "stub", axesSpec: [] }) as unknown as PColumnSpec,
        getQuery: () => ({ type: "column", column: pid }) as never,
        getDataStatus: () => "present",
        withSpecs: () => recipe,
      };
      return recipe;
    };

    const resolver = createColumnResolver([makeFake(wrappedA), makeFake(wrappedB)]);
    const out = resolver({ type: "column", id: pid }, "block");
    expect(out).toEqual({ type: "column", id: wrappedA });
  });
});

describe("createColumnResolver with stored ids", () => {
  const reads = createLocalPObjectId(["main", "out"], "reads");

  test("an id that cannot be parsed resolves to nothing instead of throwing", () => {
    const id = createLocalPObjectId(["main", "out"], "col-1");
    const resolver = createColumnResolver([lazyOf(id)]);
    // A discovered id saved before the column-access rework: no `__isDiscovered` marker.
    const legacy = JSON.stringify({ column: id }) as SUniversalPColumnId;
    expect(resolver({ type: "column", id: legacy }, "saved-filter")).toBeUndefined();
  });

  describe("for a column the table shows split", () => {
    const source = lazyOf(reads, [axisSpec("sampleId"), axisSpec("clonotypeKey")]);
    const split = (sample: string) => ColumnSplitRecipe.wrap(source, [{ idx: 0, value: sample }]);
    const resolve = (
      id: ColumnUniversalId,
      { samples, origin = "saved-filter" }: { samples: string[]; origin?: ColumnRefOrigin },
    ) => createColumnResolver(samples.map(split))({ type: "column", id }, origin);

    test.each([[["sample-0001", "sample-0002"]], [["sample-0001"]]])(
      "the id of a sample that left %j resolves to nothing, not to another sample",
      (samples) => {
        expect(resolve(split("sample-0003").id, { samples })).toBeUndefined();
      },
    );

    test("an id of another form resolves to the column with the same fixed value", () => {
      const filtered = createColumnFilteredId({
        source: reads,
        axisFilters: [[0, "sample-0002"]],
      });
      const stored = createColumnOverriddenId({
        source: filtered,
        specOverrides: { domain: { sampleId: "sample-0002" } },
      });
      expect(resolve(stored, { samples: ["sample-0001", "sample-0002"] })).toEqual({
        type: "column",
        id: split("sample-0002").id,
      });
    });

    test("the id of the source column resolves to the first sample for a block's setting", () => {
      expect(resolve(reads, { samples: ["sample-0001", "sample-0002"], origin: "block" })).toEqual({
        type: "column",
        id: split("sample-0001").id,
      });
    });

    test.each([[["sample-0001", "sample-0002"]], [["sample-0001"]]])(
      "the id of the source column resolves to nothing for a saved filter on %j",
      (samples) => {
        expect(resolve(reads, { samples })).toBeUndefined();
      },
    );

    test("any id of the source resolves to the first sample for `createPlDataTableV2`", () => {
      const samples = ["sample-0001", "sample-0002"];
      const first = { type: "column", id: split("sample-0001").id };
      expect(resolve(reads, { samples, origin: "deprecated-v2" })).toEqual(first);
      expect(resolve(split("sample-0003").id, { samples, origin: "deprecated-v2" })).toEqual(first);
    });
  });

  describe("for a column that others are built on", () => {
    const source = lazyOf(reads, [axisSpec("sampleId"), axisSpec("gene"), axisSpec("key")]);
    const splitBySample = (column: ColumnRecipe) =>
      ["sample-0001", "sample-0002"].map((sample) =>
        ColumnSplitRecipe.wrap(column, [{ idx: 0, value: sample }]),
      );

    test.each([
      ["renamed", source.withSpecs({ annotations: { [Annotation.Label]: "Reads" } })],
      ["filtered", ColumnFilteredRecipe.wrap(source, [[1, "gene-1"]])],
    ])("only a block's setting on a %s column resolves to the first of its split", (_, column) => {
      const splits = splitBySample(column);
      const resolver = createColumnResolver(splits);
      expect(resolver({ type: "column", id: column.id }, "block")).toEqual({
        type: "column",
        id: splits[0].id,
      });
      expect(resolver({ type: "column", id: column.id }, "saved-filter")).toBeUndefined();
    });

    test("a saved filter moves to the renamed form of its column, a saved sorting does not", () => {
      const [first, second] = splitBySample(source);
      const renamed = second.withSpecs({ annotations: { [Annotation.Label]: "Reads" } });
      const resolver = createColumnResolver([first, renamed]);
      const ref: PTableColumnId = { type: "column", id: second.id };
      expect(resolver(ref, "saved-filter")).toEqual({ type: "column", id: renamed.id });
      expect(resolver(ref, "saved-sorting")).toBeUndefined();
    });
  });

  describe("for a column reached through linkers", () => {
    const id = createLocalPObjectId(["main", "out"], "col-1");
    const linker = (name: string) => createLocalPObjectId(["main", "out"], name);
    const via = (name: string) =>
      createColumnDiscoveredId({ column: id, path: [{ type: "linker", column: linker(name) }] });
    const reachedVia = (name: string, columnId = via(name)): ColumnRecipe => ({
      id: columnId,
      getReferencedIds: () => [id, linker(name)],
      getSpec: () => ({ kind: "PColumn", name: "stub", valueType: "Int", axesSpec: [] }),
      getQuery: () => ({ type: "column", column: id }),
      getDataStatus: () => "present",
      withSpecs: () => reachedVia(name, columnId),
    });
    const resolve = (columns: ColumnRecipe[], name: string) =>
      createColumnResolver(columns)({ type: "column", id: via(name) }, "saved-filter");

    test("an id whose path no longer exists is not guessed among several", () => {
      const [left, right] = [reachedVia("left"), reachedVia("right")];
      expect(resolve([left, right], "gone")).toBeUndefined();
      expect(resolve([left], "gone")).toEqual({ type: "column", id: left.id });
    });

    test("an id resolves to the renamed form of its column, not to another path", () => {
      const renamed = reachedVia("left", wrap(via("left"), "A"));
      expect(resolve([reachedVia("right"), renamed], "left")).toEqual({
        type: "column",
        id: renamed.id,
      });
    });
  });
});
