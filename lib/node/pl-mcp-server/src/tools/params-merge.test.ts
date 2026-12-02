import {
  createColumnDiscoveredId,
  createColumnValueId,
  createGlobalPObjectId,
} from "@milaboratories/pl-model-common";
import { describe, expect, test } from "vitest";
import { mergeThreeWay } from "./params-merge";

/**
 * The merge of set_block_params over the shapes of real blocks seen in the D-040 round-trip check
 * (research/d040-params-roundtrip.md): `base = init(p0)`, `theirs = init(p1)`, `ours` = the
 * block's data. Each block's `init` and `templateParams` are modelled here after the block's own.
 */

/** Merges and expects no conflicts. */
function merged(base: unknown, theirs: unknown, ours: unknown): unknown {
  const outcome = mergeThreeWay(base, theirs, ours);
  expect(outcome.conflicts).toEqual([]);
  return outcome.merged;
}

describe("Samples & Data: metadata columns hold per-sample values the params strip", () => {
  type Column = { id: string; label: string; valueType: string; data: Record<string, unknown> };
  type SdData = {
    sampleIds: string[];
    sampleLabels: Record<string, string>;
    metadata: Column[];
    datasets: { id: string; label: string; content: { type: string; data: object } }[];
    sampleLabelColumnLabel: string;
  };
  type SdParams = Pick<SdData, "metadata" | "datasets" | "sampleLabelColumnLabel">;

  const ours: SdData = {
    sampleIds: ["s1", "s2"],
    sampleLabels: { s1: "S1", s2: "S2" },
    metadata: [
      { id: "c0", label: "Time point", valueType: "String", data: { s1: "T01", s2: "T02" } },
      { id: "c1", label: "Time point index", valueType: "Long", data: { s1: 1, s2: 2 } },
      { id: "c2", label: "Donor", valueType: "String", data: { s1: "D1", s2: "D1" } },
      { id: "c3", label: "Collection date", valueType: "String", data: { s1: "2024-01", s2: "" } },
    ],
    datasets: [
      { id: "d1", label: "Reads", content: { type: "Fastq", data: { s1: { R1: "h1" } } } },
    ],
    sampleLabelColumnLabel: "Sample",
  };

  /** `templateParams`: files, samples and metadata values stripped. */
  function templateParams(d: SdData): SdParams {
    return {
      datasets: d.datasets.map((ds) => ({ ...ds, content: { ...ds.content, data: {} } })),
      metadata: d.metadata.map((m) => ({ ...m, data: {} })),
      sampleLabelColumnLabel: d.sampleLabelColumnLabel,
    };
  }

  /** `init`: the params as they are, no samples. */
  function init(p: SdParams): SdData {
    return { sampleIds: [], sampleLabels: {}, ...structuredClone(p) };
  }

  const p0 = templateParams(ours);
  const base = init(p0);

  function mergeWith(change: (p: SdParams) => void): SdData {
    const p1 = structuredClone(p0);
    change(p1);
    const result = merged(base, init(p1), ours);
    // The check of set_block_params passes too.
    expect(templateParams(result as SdData)).toEqual(templateParams(init(p1)));
    return result as SdData;
  }

  /** Column label → its per-sample values. */
  function valuesByLabel(d: SdData) {
    return Object.fromEntries(d.metadata.map((m) => [m.label, m.data]));
  }

  test("renaming a column keeps its values", () => {
    const result = mergeWith((p) => {
      p.metadata[3].label = "Collection date (ISO)";
    });
    expect(result.metadata[3]).toEqual({ ...ours.metadata[3], label: "Collection date (ISO)" });
    expect(result.sampleIds).toEqual(ours.sampleIds);
    expect(result.datasets).toEqual(ours.datasets);
  });

  test("swapping two columns moves their values with them", () => {
    const result = mergeWith((p) => {
      [p.metadata[0], p.metadata[1]] = [p.metadata[1], p.metadata[0]];
    });
    expect(result.metadata.map((m) => m.id)).toEqual(["c1", "c0", "c2", "c3"]);
    expect(valuesByLabel(result)).toEqual(valuesByLabel(ours));
  });

  test("removing a column drops it and only it, values and all", () => {
    const result = mergeWith((p) => {
      p.metadata.splice(2, 1);
    });
    expect(result.metadata.map((m) => m.id)).toEqual(["c0", "c1", "c3"]);
    expect(result.metadata).toEqual(ours.metadata.filter((m) => m.id !== "c2"));
  });

  test("adding a column adds it empty and keeps the values of the others", () => {
    const added: Column = { id: "c4", label: "Batch", valueType: "String", data: {} };
    const result = mergeWith((p) => {
      p.metadata.push(added);
    });
    expect(result.metadata).toEqual([...ours.metadata, added]);
    expect(result.sampleLabels).toEqual(ours.sampleLabels);
  });
});

describe("Sequence Diversity: metric rows carry ids, view state sits beside them", () => {
  const metric = (id: string, type: string) => ({
    id,
    type,
    downsampling: { type: "none" },
    isExpanded: false,
  });
  const defaults = { tableState: { sorting: [] }, graphState: { title: "" } };
  const init = (p: { metrics: unknown[] }) => ({ metrics: p.metrics, ...defaults });
  const metrics = ["shannon", "chao1", "gini", "d50", "observed", "simpson", "inverseSimpson"].map(
    (type, i) => metric(`m${i}`, type),
  );
  const ours = {
    metrics,
    tableState: { sorting: [{ column: "shannon", desc: true }] },
    graphState: { title: "Diversity" },
  };

  test("seven metrics to three, one with another downsampling: only the metrics change", () => {
    const p1 = {
      metrics: [
        metrics[0],
        { ...metrics[1], downsampling: { type: "hypergeometric", valueChooser: "min" } },
        metrics[2],
      ],
    };
    expect(merged(init({ metrics }), init(p1), ours)).toEqual({ ...ours, metrics: p1.metrics });
  });
});

describe("Differential Abundance: thresholds and contrasts", () => {
  const init = (p: Record<string, unknown>) => ({ ...p, tableState: { filters: [] } });
  const p0 = {
    numerators: ["T01", "T02"],
    denominator: "T00",
    log2FcThreshold: 1,
    padjThreshold: 0.05,
    label: "",
  };
  const filters = [
    { column: "padj", op: "<=", value: 0.05 },
    { column: "log2foldchange", op: ">=", value: 1 },
  ];
  const ours = { ...p0, tableState: { filters } };

  test("contrast, threshold and label change; table filters stay", () => {
    const p1 = { ...p0, numerators: ["T01"], log2FcThreshold: 2, label: "T01 vs T00" };
    expect(merged(init(p0), init(p1), ours)).toEqual({ ...p1, tableState: { filters } });
  });
});

describe("Miltenyi Clonotyping: resources keys the params leave out", () => {
  const p0 = { chains: ["TCRBeta"], species: "hsa" };
  const init = (p: Record<string, unknown>) => ({ ...p, defaultBlockLabel: "" });
  const ours = { ...p0, defaultBlockLabel: "TCRAlpha, TCRBeta" };

  test("a resources key in the new params is written; the stored label stays", () => {
    const p1 = { ...p0, chains: ["TCRAlpha", "TCRBeta"], perProcessMemGB: 8 };
    expect(merged(init(p0), init(p1), ours)).toEqual({
      chains: ["TCRAlpha", "TCRBeta"],
      species: "hsa",
      defaultBlockLabel: "TCRAlpha, TCRBeta",
      perProcessMemGB: 8,
    });
  });

  test("dropping a resources key from the params removes it", () => {
    const withMem = { ...p0, perProcessMemGB: 8 };
    expect(merged(init(withMem), init(p0), { ...ours, perProcessMemGB: 8 })).toEqual(ours);
  });
});

describe("conflicts", () => {
  test("a value where base, theirs and ours all differ is named by its path", () => {
    const outcome = mergeThreeWay(
      { preset: { type: "name", name: "default" }, n: 1 },
      { preset: { type: "name", name: "other" }, n: 2 },
      { preset: { type: "file", file: "f.json" }, n: 1 },
    );
    expect(outcome.conflicts).toEqual(["preset.name"]);
  });

  test("arrays without ids merge as whole values", () => {
    expect(mergeThreeWay({ xs: [1, 2] }, { xs: [1, 3] }, { xs: [1, 4] }).conflicts).toEqual(["xs"]);
    expect(merged({ xs: [1, 2] }, { xs: [1, 3] }, { xs: [1, 2] })).toEqual({ xs: [1, 3] });
  });

  test("an element changed on both sides is named by its id", () => {
    const outcome = mergeThreeWay(
      { cols: [{ id: "a", label: "A" }] },
      { cols: [{ id: "a", label: "B" }] },
      { cols: [{ id: "a", label: "C" }] },
    );
    expect(outcome.conflicts).toEqual(['cols[id="a"].label']);
  });

  test("ids repeated in one array make it a whole value", () => {
    const outcome = mergeThreeWay(
      [{ id: "a", v: 1 }],
      [
        { id: "a", v: 2 },
        { id: "a", v: 3 },
      ],
      [{ id: "a", v: 4 }],
    );
    expect(outcome.conflicts).toEqual(["(root)"]);
  });

  test("a numeric id and a string id are different elements", () => {
    expect(merged([{ id: 1, v: 1 }], [{ id: "1", v: 1 }], [{ id: 1, v: 1, open: true }])).toEqual([
      { id: "1", v: 1 },
    ]);
  });
});

describe("what stays as it is", () => {
  test("nothing changes when the params do not", () => {
    const ours = { a: 1, view: { x: 2 } };
    expect(merged({ a: 1 }, { a: 1 }, ours)).toEqual(ours);
  });

  test("an element only ours has stays after its neighbour", () => {
    const base = [{ id: "a" }, { id: "b" }];
    const theirs = [{ id: "b" }, { id: "a" }];
    const ours = [{ id: "a" }, { id: "x" }, { id: "b" }];
    expect(merged(base, theirs, ours)).toEqual([{ id: "b" }, { id: "a" }, { id: "x" }]);
  });

  test("a key named like a prototype key is merged as a key", () => {
    const parse = (s: string): unknown => JSON.parse(s);
    const result = merged(
      parse('{"__proto__": {"a": 1}}'),
      parse('{"__proto__": {"a": 2}}'),
      parse('{"__proto__": {"a": 1}, "v": 1}'),
    );
    expect(JSON.stringify(result)).toBe('{"__proto__":{"a":2},"v":1}');
  });
});

describe("column ids pass through as written (D-042)", () => {
  const leaf = createGlobalPObjectId("block1", "clones");
  const discovered = createColumnDiscoveredId({
    column: leaf,
    path: [{ type: "linker", column: createGlobalPObjectId("block2", "linker") }],
  });
  const ids = {
    column: discovered,
    picked: [createColumnValueId({ column: discovered, value: "s1" })],
    input: { __isRef: true, blockId: "block1", name: "clones", requireEnrichments: true },
  };

  test("ids the new params write are taken byte for byte, never narrowed to their leaf", () => {
    const result = merged({ ids: null, view: 1 }, { ids, view: 1 }, { ids: null, view: 2 });
    expect(JSON.stringify(result)).toBe(JSON.stringify({ ids, view: 2 }));
  });

  test("ids the block holds stay byte for byte when the params change something else", () => {
    const result = merged({ ids, n: 1 }, { ids, n: 2 }, { ids, n: 1, view: 3 });
    expect(JSON.stringify(result)).toBe(JSON.stringify({ ids, n: 2, view: 3 }));
  });
});
