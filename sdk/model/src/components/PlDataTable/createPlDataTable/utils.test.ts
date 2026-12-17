import type { PColumnSpec, PObjectId } from "@milaboratories/pl-model-common";
import {
  Annotation,
  createGlobalPObjectId,
  extractPObjectId,
} from "@milaboratories/pl-model-common";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { buildDataStatusMap, deriveAllLabels, evaluateRules, type LabelableColumn } from "./utils";
import type { ColumnOrderRule, ColumnVisibilityRule } from "./createPlDataTableV3";
import { DataColumn, type DataColumnRecipe } from "../../../columns";
import {
  createTestCollectionDriver,
  type TestCollectionDriverHandle,
} from "../../../columns/__test_helpers__/collection_driver";
import {
  installStubRegistry,
  type StubLeafConfig,
} from "../../../columns/__test_helpers__/stub_registry";
import { ColumnSplitRecipe } from "../../../columns/column_recipes/column_filtered_recipe";
import { getCfgRenderCtx } from "../../../internal";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeSpec(overrides: Partial<PColumnSpec> = {}): PColumnSpec {
  return {
    kind: "PColumn",
    name: "col",
    valueType: "Int",
    annotations: {},
    axesSpec: [],
    ...overrides,
  } as PColumnSpec;
}

function makeLabelableColumn(
  id: string,
  spec: Partial<PColumnSpec> = {},
  linkerPath?: LabelableColumn["linkerPath"],
): LabelableColumn {
  return {
    id: id as PObjectId,
    spec: makeSpec(spec),
    linkerPath,
  };
}

// ---------------------------------------------------------------------------
// deriveAllLabels
// ---------------------------------------------------------------------------

describe("deriveAllLabels", () => {
  test("returns column labels derived from deriveDistinctLabels", () => {
    const columns: LabelableColumn[] = [
      makeLabelableColumn("c1", {
        name: "alpha",
        annotations: { [Annotation.Label]: "Alpha" },
      }),
      makeLabelableColumn("c2", {
        name: "beta",
        annotations: { [Annotation.Label]: "Beta" },
      }),
    ];

    const result = deriveAllLabels({
      columns,
      deriveLabelsOptions: { includeNativeLabel: true },
    });

    expect(result["c1"]).toBe("Alpha");
    expect(result["c2"]).toBe("Beta");
  });

  test("does not produce axis labels", () => {
    const axis = { type: "String", name: "sample" } as const;
    const columns: LabelableColumn[] = [
      makeLabelableColumn("c1", {
        name: "score",
        axesSpec: [axis],
        annotations: { [Annotation.Label]: "Score" },
      }),
    ];

    const result = deriveAllLabels({
      columns,
      deriveLabelsOptions: { includeNativeLabel: true },
    });

    expect(Object.keys(result)).toEqual(["c1"]);
    expect(result["c1"]).toBe("Score");
  });

  test("distinct labels for columns sharing an axis", () => {
    const sharedAxis = { type: "String", name: "sample" } as const;
    const columns: LabelableColumn[] = [
      makeLabelableColumn("c1", {
        name: "score1",
        axesSpec: [sharedAxis],
        annotations: { [Annotation.Label]: "Score 1" },
      }),
      makeLabelableColumn("c2", {
        name: "score2",
        axesSpec: [sharedAxis],
        annotations: { [Annotation.Label]: "Score 2" },
      }),
    ];

    const result = deriveAllLabels({
      columns,
      deriveLabelsOptions: { includeNativeLabel: true },
    });

    expect(result["c1"]).toBe("Score 1");
    expect(result["c2"]).toBe("Score 2");
  });

  test("linkerPath flows into deriveDistinctLabels and produces the 'via' suffix", () => {
    const linkerSpec = makeSpec({
      name: "linker",
      annotations: { [Annotation.LinkLabel]: "ClusterA" },
    });
    const columns: LabelableColumn[] = [
      makeLabelableColumn(
        "c1",
        { name: "shared", annotations: { [Annotation.Label]: "Cluster size" } },
        [{ linker: { id: "lk" as PObjectId, spec: linkerSpec } as never }],
      ),
      makeLabelableColumn("c2", {
        name: "shared",
        annotations: { [Annotation.Label]: "Cluster size" },
      }),
    ];

    const result = deriveAllLabels({
      columns,
      deriveLabelsOptions: { includeNativeLabel: true },
    });

    expect(result["c1"]).toContain("via ClusterA");
    expect(result["c2"]).not.toContain("via ");
  });
});

// ---------------------------------------------------------------------------
// evaluateRules
// ---------------------------------------------------------------------------

let driverHandle: TestCollectionDriverHandle;

beforeEach(() => {
  driverHandle = createTestCollectionDriver();
  driverHandle.installAmbientCtx();
});

afterEach(async () => {
  driverHandle.uninstallAmbientCtx();
  await driverHandle.dispose();
});

function gid(name: string): PObjectId {
  return createGlobalPObjectId("test-block", name);
}

function makeLazyColumn(name: string, spec: Partial<PColumnSpec> = {}): DataColumnRecipe {
  const s = makeSpec({ axesSpec: [{ name: "id", type: "String" }], ...spec });
  const id = gid(name);
  driverHandle.register([{ id, spec: s }]);
  return DataColumn.fromColumn({ id, spec: s, data: undefined as never });
}

describe("evaluateRules", () => {
  test("returns empty map when rules or columns are empty", () => {
    expect(evaluateRules([], [makeLazyColumn("c1")]).size).toBe(0);
    expect(
      evaluateRules<ColumnVisibilityRule>(
        [{ match: { name: "anything" }, visibility: "hidden" }],
        [],
      ).size,
    ).toBe(0);
  });

  test("evaluates selector rules via the columnsCollection service", () => {
    const rules: ColumnVisibilityRule[] = [
      { match: { name: "^note$" }, visibility: "hidden" },
      { match: { name: "^score$" }, visibility: "optional" },
    ];
    const columns = [
      makeLazyColumn("n", { name: "note" }),
      makeLazyColumn("s", { name: "score" }),
      makeLazyColumn("x", { name: "other" }),
    ];

    const result = evaluateRules(rules, columns);

    expect(result.get(gid("n"))?.visibility).toBe("hidden");
    expect(result.get(gid("s"))?.visibility).toBe("optional");
    expect(result.has(gid("x"))).toBe(false);
  });

  test("preserves original rule order with overlapping selector rules", () => {
    const rules: ColumnOrderRule[] = [
      { match: { name: "^alpha$" }, priority: 100 },
      { match: { name: "^alpha$" }, priority: 1 }, // shadowed by the earlier rule
      { match: { name: "^beta$" }, priority: 50 },
    ];
    const result = evaluateRules(rules, [
      makeLazyColumn("a", { name: "alpha" }),
      makeLazyColumn("b", { name: "beta" }),
    ]);

    expect(result.get(gid("a"))?.priority).toBe(100);
    expect(result.get(gid("b"))?.priority).toBe(50);
  });

  test("a rule matching zero columns does not suppress the other rules", () => {
    const rules: ColumnOrderRule[] = [
      { match: { name: "^nothing-matches-this$" }, priority: 999 },
      { match: { name: "^alpha$" }, priority: 100 },
      { match: { name: "^beta$" }, priority: 50 },
    ];
    const columns = [makeLazyColumn("a", { name: "alpha" }), makeLazyColumn("b", { name: "beta" })];

    const result = evaluateRules(rules, columns);

    expect(result.get(gid("a"))?.priority).toBe(100);
    expect(result.get(gid("b"))?.priority).toBe(50);
    expect(result.size).toBe(2);
  });

  test("rules matching zero columns are skipped regardless of their position", () => {
    const rules: ColumnVisibilityRule[] = [
      { match: { name: "^ghost-a$" }, visibility: "hidden" },
      { match: { name: "^note$" }, visibility: "hidden" },
      { match: { name: "^ghost-b$" }, visibility: "hidden" },
      { match: { name: "^score$" }, visibility: "optional" },
      { match: { name: "^ghost-c$" }, visibility: "hidden" },
    ];
    const columns = [makeLazyColumn("n", { name: "note" }), makeLazyColumn("s", { name: "score" })];

    const result = evaluateRules(rules, columns);

    expect(result.get(gid("n"))?.visibility).toBe("hidden");
    expect(result.get(gid("s"))?.visibility).toBe("optional");
  });

  test("matches one column per split and applies the rule to all of them", () => {
    const axesSpec: PColumnSpec["axesSpec"] = [
      { name: "sample", type: "String" },
      { name: "id", type: "String" },
    ];
    const fraction = makeLazyColumn("f", { name: "fraction", axesSpec });
    const reads = makeLazyColumn("r", { name: "reads", axesSpec });
    const splits = [fraction, reads].flatMap((column) =>
      ["s1", "s2", "s3"].map((sample) => ColumnSplitRecipe.wrap(column, [[0, sample]])),
    );
    const create = vi.spyOn(driverHandle.driver, "create");

    const result = evaluateRules<ColumnVisibilityRule>(
      [{ match: { name: "^fraction$" }, visibility: "optional" }],
      splits,
    );

    expect(splits.map((split) => result.get(extractPObjectId(split.id))?.visibility)).toEqual([
      "optional",
      "optional",
      "optional",
      undefined,
      undefined,
      undefined,
    ]);
    expect(create).toHaveBeenCalledWith([
      { kind: "ids", ids: [splits[0].id, splits[3].id], isFinal: true },
    ]);
  });

  test("dedupes columns by id before building spec frame (no duplicate-key crash)", () => {
    const rules: ColumnVisibilityRule[] = [{ match: { name: "^dup$" }, visibility: "hidden" }];
    const dup = makeLazyColumn("d", { name: "dup" });

    const result = evaluateRules(rules, [dup, dup, dup]);

    expect(result.get(gid("d"))?.visibility).toBe("hidden");
  });
});

// ---------------------------------------------------------------------------
// buildDataStatusMap
// ---------------------------------------------------------------------------

describe("buildDataStatusMap", () => {
  test("tells ready, computing, absent and failed data apart", () => {
    const spec = makeSpec();
    const leaves: [PObjectId, StubLeafConfig][] = [
      [gid("ready"), { spec, data: "ready" }],
      [gid("no-bytes"), { spec, data: "pending" }],
      [gid("unset"), { spec, data: "unset" }],
      [gid("resolving"), { spec, accessorLocked: false }],
      [gid("absent"), { spec }],
      [gid("errored"), { spec, data: "errored" }],
      [gid("errored-with-value"), { spec, data: "erroredWithValue" }],
    ];
    installStubRegistry(getCfgRenderCtx(), new Map(leaves));
    const columns = leaves.map(([id]) => {
      const column = DataColumn.fromId(id);
      if (column === undefined) throw new Error(`no column for ${id}`);
      return column;
    });

    expect(buildDataStatusMap(columns)).toEqual({
      [gid("ready")]: "ready",
      [gid("no-bytes")]: "computing",
      [gid("unset")]: "computing",
      [gid("resolving")]: "computing",
      [gid("absent")]: "absent",
      [gid("errored")]: "error",
      [gid("errored-with-value")]: "error",
    });
  });
});
