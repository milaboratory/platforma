/**
 * Acceptance of `:v2.spec-function` on a live backend: a workflow exports what its spec function gives, each item with
 * its data and with its spec as the backend stores it. Most tests use `echo-spec.sandbox.ts`, whose args say what it
 * gives, so each test states the function's answer beside the export it expects. One uses `clustering/spec.ts`, which
 * tengo-builder compiles with the stand-in `registerSpecFunction`. The last ones test `wf.prepare` alone.
 */
import { TEST_TIMEOUT } from "@milaboratories/test-helpers";
import { tplTest } from "@platforma-sdk/test";
import { vi } from "vitest";
import {
  describeNode,
  exportsAt,
  hasValuesTree,
  renderWorkflowV2,
  resultJson,
  upstreamRef,
  type Upstream,
  type V2Render,
} from "./render-v2";

// Each test renders several templates on a live backend.
vi.setConfig({ testTimeout: 48 * TEST_TIMEOUT });

const WASM = "wasm:v1";
const BLOCK = "spec-consumer";

/** The workflow with the echo spec function. */
const renderSpecs = (
  helper: Parameters<typeof renderWorkflowV2>[0],
  args: Record<string, unknown>,
  upstream: Upstream[] = [],
) => renderWorkflowV2(helper, "v2.spec-function", { blockId: BLOCK, args, upstream });

/** The text of an exported item's spec, as the backend stores it, at the names from the root to the item. */
const specText = (render: V2Render, path: readonly string[], testCancel: AbortSignal) =>
  exportsAt(
    render,
    path.slice(0, -1),
    (node) =>
      node?.traverse({ field: `${path.at(-1)}.spec`, assertFieldType: "Input" })?.getDataAsString(),
    testCancel,
  );

/** An exported item's spec, parsed. */
const spec = async (render: V2Render, path: readonly string[], testCancel: AbortSignal) =>
  JSON.parse((await specText(render, path, testCancel)) ?? "null");

/** An exported item's data, parsed. */
const data = (render: V2Render, path: readonly string[], testCancel: AbortSignal) =>
  exportsAt(
    render,
    path.slice(0, -1),
    (node) =>
      node?.traverse({ field: `${path.at(-1)}.data`, assertFieldType: "Input" })?.getDataAsJson(),
    testCancel,
  );

tplTest.concurrent(
  "exports the tree the spec function gives: each item with its data and its spec under the backend's names",
  async ({ helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl) || !pl.hasCapability(WASM)) skip("the backend lacks a capability");

    const size = {
      kind: "PColumn",
      name: "test/size",
      type: "Long",
      domain: { "pl7.app/blockId": "$blockId" },
      axes: [
        { name: "test/sample", type: "String" },
        { name: "test/cluster", type: "String", parents: [0] },
      ],
      annotations: { "pl7.app/label": "Size" },
      parents: [1],
    };
    const note = { kind: "Json", name: "test/note", type: "kept", parents: "kept" };
    const render = await renderSpecs(helper, {
      tree: { clusters: { size }, notes: { deeper: { note } }, empty: {} },
      data: { clusters: { size: [3, 4] }, notes: { deeper: { note: { text: "a" } } }, empty: {} },
    });

    const storedSize = {
      kind: "PColumn",
      name: "test/size",
      valueType: "Long",
      domain: { "pl7.app/blockId": BLOCK },
      axesSpec: [
        { name: "test/sample", type: "String" },
        { name: "test/cluster", type: "String", parentAxes: [0] },
      ],
      annotations: { "pl7.app/label": "Size" },
      parentAxes: [1],
    };
    expect(await resultJson(render, "specs", testCancel)).toStrictEqual({
      clusters: { size: storedSize },
      notes: { deeper: { note } },
      empty: {},
    });
    const tree = await Promise.all(
      [[], ["clusters"], ["notes"], ["notes", "deeper"], ["empty"]].map((path) =>
        exportsAt(render, path, describeNode, testCancel),
      ),
    );
    expect(tree).toStrictEqual([
      { type: "std/map/1", fields: ["clusters", "empty", "notes"] },
      { type: "PFrame/1", fields: ["size.data", "size.spec"] },
      { type: "std/map/1", fields: ["deeper"] },
      { type: "PFrame/1", fields: ["note.data", "note.spec"] },
      { type: "PFrame/1", fields: [] },
    ]);
    expect(await spec(render, ["clusters", "size"], testCancel)).toStrictEqual(storedSize);
    expect(await spec(render, ["notes", "deeper", "note"], testCancel)).toStrictEqual(note);
    expect(await data(render, ["clusters", "size"], testCancel)).toStrictEqual([3, 4]);
    expect(await data(render, ["notes", "deeper", "note"], testCancel)).toStrictEqual({
      text: "a",
    });
  },
);

tplTest.concurrent(
  "the spec function gets the args as saved and the upstream specs under its own names, numbers beyond 64 bits included",
  async ({ helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl) || !pl.hasCapability(WASM)) skip("the backend lacks a capability");

    const upstream = await renderWorkflowV2(helper, "v2.spec-items", {
      blockId: "spec-upstream",
      args: {
        items: {
          // a field under both names: the backend's value is the column's
          counts: {
            spec: `{"kind":"PColumn","name":"test/counts","valueType":null,"type":"Long",
              "axesSpec":[{"name":"a","type":"String"},{"name":"b","type":"String","parentAxes":[0]},"odd"],
              "parentAxes":[1],
              "big":12345678901234567890123}`,
          },
          flag: { spec: `{"kind":"Json","name":"test/flag","valueType":"kept","parentAxes":1}` },
        },
      },
    });
    const counts = upstreamRef("spec-upstream", ["counts"]);
    const flag = upstreamRef("spec-upstream", ["flag"]);
    const args = {
      refs: [counts, flag],
      // JSON writes it as digits, which Tengo's decoder would saturate
      big: 1e20,
      expectBig: "1e20",
      seen: { kind: "Json", name: "test/seen", args: "$args", resolved: "$resolved" },
      tree: {
        seen: { $spec: 1, kind: "Json", name: "test/seen", args: "$args", resolved: "$resolved" },
      },
      data: { seen: 1 },
    };
    const render = await renderSpecs(helper, args, [{ block: "spec-upstream", render: upstream }]);

    const seen = await spec(render, ["seen"], testCancel);
    expect(JSON.parse(seen.args)).toStrictEqual(args);
    expect(JSON.parse(seen.resolved)).toStrictEqual([
      {
        ref: counts,
        spec: {
          kind: "PColumn",
          name: "test/counts",
          type: null,
          axes: [{ name: "a", type: "String" }, { name: "b", type: "String", parents: [0] }, "odd"],
          parents: [1],
          // the double that the stored digits 12345678901234567890123 parse to
          big: 1.2345678901234568e22,
        },
      },
      { ref: flag, spec: { kind: "Json", name: "test/flag", valueType: "kept", parentAxes: 1 } },
    ]);
  },
);

tplTest.concurrent(
  "a spec.ts that tengo-builder compiles runs as the workflow's spec function: its specs get the upstream spec by its reference",
  async ({ helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl) || !pl.hasCapability(WASM)) skip("the backend lacks a capability");

    const upstream = await renderWorkflowV2(helper, "v2.spec-items", {
      blockId: "clustering-upstream",
      args: {
        items: {
          abundance: {
            spec: `{"kind":"PColumn","name":"pl7.app/vdj/abundance","valueType":"Long",
              "axesSpec":[{"name":"pl7.app/sampleId","type":"String"},{"name":"pl7.app/vdj/clonotypeKey","type":"String"}]}`,
          },
        },
      },
    });
    const render = await renderWorkflowV2(helper, "v2.clustering", {
      blockId: "clustering",
      args: {
        abundance: upstreamRef("clustering-upstream", ["abundance"]),
        identity: 0.9,
        counts: [5, 7],
      },
      upstream: [{ block: "clustering-upstream", render: upstream }],
    });

    const expected = {
      kind: "PColumn",
      name: "pl7.app/vdj/clusterAbundance",
      valueType: "Long",
      domain: { "pl7.app/blockId": "clustering", "pl7.app/vdj/clustering/identity": "0.9" },
      axesSpec: [
        { name: "pl7.app/sampleId", type: "String" },
        { name: "pl7.app/vdj/clusterId", type: "String" },
      ],
    };
    expect(await spec(render, ["clusters", "abundance"], testCancel)).toStrictEqual(expected);
    expect(await data(render, ["clusters", "abundance"], testCancel)).toStrictEqual([5, 7]);
    expect(await resultJson(render, "specs", testCancel)).toStrictEqual({
      clusters: { abundance: expected },
    });
  },
);

tplTest.concurrent(
  "numbers in the specs the function gives are exported as they are, 64 bits and more included",
  async ({ helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl) || !pl.hasCapability(WASM)) skip("the backend lacks a capability");

    const numbers = {
      whole: 100000000000000000000,
      small: 1e-7,
      half: 0.5,
      none: null,
      nested: [2 ** 64],
    };
    const render = await renderSpecs(helper, {
      tree: { n: { kind: "Json", name: "test/numbers", ...numbers } },
      data: { n: 1 },
    });
    const expected = { kind: "Json", name: "test/numbers", ...numbers };
    expect(await spec(render, ["n"], testCancel)).toStrictEqual(expected);
    // the copy Tengo code gets holds the same numbers
    expect(await resultJson(render, "specs", testCancel)).toStrictEqual({ n: expected });
  },
);

tplTest.concurrent(
  "the spec function needs only the specs upstream: an item whose data never arrives does not hold the render",
  async ({ helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl) || !pl.hasCapability(WASM)) skip("the backend lacks a capability");

    const pool = await renderWorkflowV2(helper, "v2.pool", {
      blockId: "pending-pool",
      args: { numbers: [1], withPending: true },
    });
    const render = await renderSpecs(
      helper,
      {
        refs: [upstreamRef("pending-pool", ["pending"])],
        tree: { c: { $spec: 0, name: "test/c" } },
        data: { c: 1 },
      },
      [{ block: "pending-pool", render: pool }],
    );
    expect(await spec(render, ["c"], testCancel)).toMatchObject({ name: "test/c" });
  },
);

tplTest.concurrent(
  "an item's data may be a value or the data of an item upstream",
  async ({ helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl) || !pl.hasCapability(WASM)) skip("the backend lacks a capability");

    const upstream = await renderWorkflowV2(helper, "v2.spec-items", {
      blockId: "data-upstream",
      args: { items: { counts: { spec: `{"kind":"Json","name":"test/counts"}`, data: [7, 8] } } },
    });
    const render = await renderSpecs(
      helper,
      {
        refs: [upstreamRef("data-upstream", ["counts"])],
        tree: {
          linked: { $spec: 0, name: "test/linked" },
          value: { kind: "Json", name: "test/v" },
        },
        data: { linked: { $ref: 0 }, value: { kind: "Json", name: "a value, not a spec" } },
      },
      [{ block: "data-upstream", render: upstream }],
    );
    expect(await spec(render, ["linked"], testCancel)).toStrictEqual({
      kind: "Json",
      name: "test/linked",
    });
    expect(await data(render, ["linked"], testCancel)).toStrictEqual([7, 8]);
    expect(await data(render, ["value"], testCancel)).toStrictEqual({
      kind: "Json",
      name: "a value, not a spec",
    });
  },
);

tplTest.concurrent(
  "changing the specs the library gives Tengo code does not change the exports",
  async ({ helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl) || !pl.hasCapability(WASM)) skip("the backend lacks a capability");

    const size = { kind: "PColumn", name: "test/size", type: "Int", axes: [] };
    const render = await renderSpecs(helper, { change: "size", tree: { size }, data: { size: 1 } });
    const stored = { kind: "PColumn", name: "test/size", valueType: "Int", axesSpec: [] };
    expect(await spec(render, ["size"], testCancel)).toStrictEqual(stored);
    expect(await resultJson(render, "specs", testCancel)).toStrictEqual({ size: stored });
  },
);

const column = {
  kind: "PColumn",
  name: "test/size",
  type: "Int",
  axes: [{ name: "a", type: "Int" }],
};

tplTest.concurrent.for([
  {
    kind: "a column field under the backend's name",
    tree: { clusters: { size: { ...column, valueType: "Int" } } },
    data: { clusters: { size: 1 } },
    message: /clusters\.size: a spec function gives this field as type, not valueType/,
  },
  {
    kind: "an axis field under the backend's name",
    tree: {
      clusters: { size: { ...column, axes: [...column.axes, { name: "b", parentAxes: [0] }] } },
    },
    data: { clusters: { size: 1 } },
    message: /clusters\.size\.axis 2: a spec function gives this field as parents, not parentAxes/,
  },
  {
    kind: "no data for an item",
    tree: { clusters: { size: column, label: column } },
    data: { clusters: { size: 1 } },
    message: /clusters\.label has no data/,
  },
  {
    kind: "undefined data for an item",
    tree: { clusters: { size: column } },
    data: { clusters: { size: null } },
    message: /clusters\.size has no data/,
  },
  {
    kind: "data for an item it does not announce",
    tree: { clusters: { size: column } },
    data: { clusters: { size: 1, count: 2 } },
    message: /clusters: the spec function gives no "count"/,
  },
  {
    kind: "a value where a collection is announced",
    tree: { clusters: { size: column } },
    data: { clusters: 5 },
    message: /clusters: expected a map with the data of/,
  },
  {
    kind: "specs beside folders",
    tree: { size: column, clusters: { size: column } },
    data: { size: 1, clusters: { size: 1 } },
    message: /the root holds specs beside folders or collections/,
  },
])(
  "data or specs with $kind fail the render",
  async ({ tree, data: given, message }, { helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl) || !pl.hasCapability(WASM)) skip("the backend lacks a capability");
    const render = await renderSpecs(helper, { tree, data: given });
    await expect(exportsAt(render, [], describeNode, testCancel)).rejects.toThrow(message);
  },
);

/** The type of an exported item's data resource, at the names from the root to the item. */
const dataType = (render: V2Render, path: readonly string[], testCancel: AbortSignal) =>
  exportsAt(
    render,
    path.slice(0, -1),
    (node) => {
      const type = node?.traverse({
        field: `${path.at(-1)}.data`,
        assertFieldType: "Input",
      })?.resourceType;
      return type === undefined ? undefined : `${type.name}/${type.version}`;
    },
    testCancel,
  );

const sampleAxis = { name: "test/sample", type: "String" };
const labels = { kind: "PColumn", name: "test/labels", type: "String", axes: [sampleAxis] };

tplTest.concurrent(
  "exports the data the spec function gives, a column as one PColumnData/Json resource, with none from the body",
  async ({ helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl) || !pl.hasCapability(WASM)) skip("the backend lacks a capability");
    const lanes = {
      kind: "PColumn",
      name: "test/lanes",
      type: "Long",
      axes: [sampleAxis, { name: "test/lane", type: "Long" }],
    };
    const note = { kind: "Json", name: "test/note" };
    const size = { kind: "PColumn", name: "test/size", type: "Long", axes: [sampleAxis] };
    const render = await renderSpecs(helper, {
      tree: { samples: { labels, lanes, note }, clusters: { size } },
      announcedData: {
        samples: {
          labels: [
            { key: ["s1"], value: "Day 0" },
            { key: ["s2"], value: null },
          ],
          lanes: [
            { key: ["s1", "9007199254740991"], value: "17" },
            { key: ["s2", -3], value: 4 },
            { key: ["s3", -9_007_199_254_740_991], value: "-9007199254740991" },
          ],
          note: { text: "a" },
        },
      },
      // The body gives the data of the one item whose data the spec function does not give.
      data: { clusters: { size: [3, 4] } },
    });

    expect(await dataType(render, ["samples", "labels"], testCancel)).toBe("PColumnData/Json/1");
    expect(await data(render, ["samples", "labels"], testCancel)).toStrictEqual({
      keyLength: 1,
      data: { '["s1"]': "Day 0", '["s2"]': null },
    });
    // A Long, given as a number or as the string of its digits, is a JSON integer.
    expect(await data(render, ["samples", "lanes"], testCancel)).toStrictEqual({
      keyLength: 2,
      data: {
        '["s1",9007199254740991]': 17,
        '["s2",-3]': 4,
        '["s3",-9007199254740991]': -9_007_199_254_740_991,
      },
    });
    expect(await dataType(render, ["samples", "note"], testCancel)).toBe("json/object/1");
    expect(await data(render, ["samples", "note"], testCancel)).toStrictEqual({ text: "a" });
    expect(await data(render, ["clusters", "size"], testCancel)).toStrictEqual([3, 4]);
  },
);

tplTest.concurrent(
  "exports null and empty data as given, and a column whose 22 axes form a chain of parents",
  async ({ helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl) || !pl.hasCapability(WASM)) skip("the backend lacks a capability");
    const chained = {
      ...labels,
      axes: Array.from({ length: 22 }, (_, index) => ({
        name: `test/a${index}`,
        type: "Int",
        parents: index === 0 ? [] : [index - 1],
      })),
    };
    const note = { kind: "Json", name: "test/note" };
    const render = await renderSpecs(helper, {
      tree: { a: { x: note }, b: { x: labels }, c: { x: chained } },
      announcedData: {
        a: { x: null },
        b: { x: [] },
        c: { x: [{ key: Array<number>(22).fill(1), value: "deep" }] },
      },
      data: {},
    });
    expect(await dataType(render, ["a", "x"], testCancel)).toBe("json/object/1");
    expect(await data(render, ["a", "x"], testCancel)).toBeNull();
    expect(await data(render, ["b", "x"], testCancel)).toStrictEqual({ keyLength: 1, data: {} });
    expect(await data(render, ["c", "x"], testCancel)).toStrictEqual({
      keyLength: 22,
      data: { [JSON.stringify(Array<number>(22).fill(1))]: "deep" },
    });
  },
);

tplTest.concurrent(
  "exports the data of items named __proto__ and constructor",
  async ({ helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl) || !pl.hasCapability(WASM)) skip("the backend lacks a capability");
    const note = { kind: "Json", name: "test/note" };
    const render = await renderSpecs(helper, {
      tree: { ["__proto__"]: { constructor: note }, constructor: { ["__proto__"]: labels } },
      announcedData: {
        ["__proto__"]: { constructor: { day: 3 } },
        constructor: { ["__proto__"]: [{ key: ["s1"], value: "Day 0" }] },
      },
      data: {},
    });
    expect(await data(render, ["__proto__", "constructor"], testCancel)).toStrictEqual({ day: 3 });
    expect(await data(render, ["constructor", "__proto__"], testCancel)).toStrictEqual({
      keyLength: 1,
      data: { '["s1"]': "Day 0" },
    });
  },
);

tplTest.concurrent(
  "a second exports call exports the same data",
  async ({ helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl) || !pl.hasCapability(WASM)) skip("the backend lacks a capability");
    const render = await renderWorkflowV2(helper, "v2.spec-calls", {
      blockId: "calls-again",
      args: {
        mode: "again",
        tree: { samples: { labels } },
        announcedData: { samples: { labels: [{ key: ["s1"], value: "Day 0" }] } },
        data: {},
      },
    });
    expect(await data(render, ["samples", "labels"], testCancel)).toStrictEqual({
      keyLength: 1,
      data: { '["s1"]': "Day 0" },
    });
  },
);

tplTest.concurrent(
  "exports a column of 70,000 short rows, just under 3 MiB as announced",
  async ({ helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl) || !pl.hasCapability(WASM)) skip("the backend lacks a capability");
    const rows = 70_000;
    const render = await renderSpecs(helper, {
      tree: { samples: { labels } },
      data: {},
      shortLabels: rows,
    });
    const stored = await data(render, ["samples", "labels"], testCancel);
    expect(stored.keyLength).toBe(1);
    expect(Object.keys(stored.data)).toHaveLength(rows);
    expect(stored.data[`["s${rows - 1}"]`]).toBe(`Sample ${rows - 1}`);
  },
);

tplTest.concurrent.for([
  {
    kind: "data from the body for an item whose data the spec function gives",
    args: {
      announcedData: { samples: { labels: [{ key: ["s1"], value: "Day 0" }] } },
      data: { samples: { labels: [] } },
    },
    message: /samples\.labels: the spec function gives its data, so the body gives none/,
  },
  {
    kind: "null from the body for an item whose data the spec function gives",
    args: {
      announcedData: { samples: { labels: [{ key: ["s1"], value: "Day 0" }] } },
      data: { samples: { labels: null } },
    },
    message: /samples\.labels: the spec function gives its data, so the body gives none/,
  },
  {
    kind: "a key that does not fit the column's axes",
    args: { announcedData: { samples: { labels: [{ key: ["s1", "s2"], value: "Day 0" }] } } },
    message: /does not have one part for each axis/,
  },
  {
    kind: "a key given twice",
    args: {
      announcedData: {
        samples: {
          labels: [
            { key: ["s1"], value: "Day 0" },
            { key: ["s1"], value: "Day 7" },
          ],
        },
      },
    },
    message: /is given twice/,
  },
  {
    kind: "a name the specs do not have",
    args: { announcedData: { samples: { counts: [] } } },
    message: /names counts, which the specs do not have there/,
  },
  {
    kind: "a column over 3 MiB as announced, though under it as exported",
    args: { shortLabels: 100_000 },
    message: /bytes as announced, over the limit of 3145728/,
  },
  {
    kind: "a column over 3 MiB as exported, though under it as announced",
    args: { escapedKey: 800_000 },
    message: /bytes as exported, over the backend's limit of 3145728/,
  },
  {
    kind: "a column whose axes are not a list of axes",
    args: {
      tree: { samples: { labels: { ...labels, axes: [{ type: "String" }] } } },
      announcedData: { samples: { labels: [] } },
    },
    message: /the column's axes are not a list of axes as spec identity reads it/,
  },
  {
    kind: "a column with the same axis twice",
    args: {
      tree: { samples: { labels: { ...labels, axes: [sampleAxis, sampleAxis] } } },
      announcedData: { samples: { labels: [] } },
    },
    message: /the column's axes are not a list of axes as spec identity reads it/,
  },
  {
    kind: "both forms of one Long as two keys",
    args: {
      tree: {
        samples: { labels: { ...labels, axes: [{ name: "test/lane", type: "Long" }] } },
      },
      announcedData: {
        samples: {
          labels: [
            { key: [17], value: "a" },
            { key: ["17"], value: "b" },
          ],
        },
      },
    },
    message: /is given twice/,
  },
  {
    kind: "a Long beyond 2^53 - 1",
    args: {
      tree: { samples: { labels: { ...labels, type: "Long" } } },
      announcedData: { samples: { labels: [{ key: ["s1"], value: "9007199254740992" }] } },
    },
    message: /is not a Long/,
  },
  {
    kind: "a Float beyond binary32's range",
    args: {
      tree: { samples: { labels: { ...labels, type: "Float" } } },
      announcedData: { samples: { labels: [{ key: ["s1"], value: 3.5e38 }] } },
    },
    message: /is not a Float/,
  },
  {
    kind: "a row with a field besides key and value",
    args: {
      announcedData: { samples: { labels: [{ key: ["s1"], value: "x", extra: 0 }] } },
    },
    message: /a row is not exactly a key and a value/,
  },
  {
    kind: "a collection left out whose items do not all have data from the spec function",
    args: {
      tree: { samples: { labels, note: { kind: "Json", name: "test/note" } } },
      announcedData: { samples: { labels: [] } },
    },
    message: /samples\.note has no data/,
  },
  {
    kind: "a folder the body gives as null",
    args: {
      announcedData: { samples: { labels: [{ key: ["s1"], value: "Day 0" }] } },
      data: { samples: null },
    },
    message: /samples: expected a map with the data of/,
  },
  {
    kind: "a throw in data",
    args: { dataThrows: "data failed" },
    message: /data failed/,
  },
  {
    kind: "null as the whole data",
    args: { announcedData: null },
    message: /the data is not an object of folders and collections/,
  },
])(
  "the spec function's data with $kind fails the render",
  async ({ args, message }, { helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl) || !pl.hasCapability(WASM)) skip("the backend lacks a capability");
    const render = await renderSpecs(helper, {
      tree: { samples: { labels } },
      data: {},
      ...args,
    });
    await expect(exportsAt(render, [], describeNode, testCancel)).rejects.toThrow(message);
  },
);

tplTest.concurrent(
  "an error the spec function throws, and a reference nothing upstream exports, fail the render",
  async ({ helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl) || !pl.hasCapability(WASM)) skip("the backend lacks a capability");

    const refsThrew = await renderSpecs(helper, { refsThrow: "refs says no", tree: {}, data: {} });
    await expect(exportsAt(refsThrew, [], describeNode, testCancel)).rejects.toThrow(
      /refs says no/,
    );

    const thrown = await renderSpecs(helper, {
      throws: "the function says no",
      tree: {},
      data: {},
    });
    await expect(exportsAt(thrown, [], describeNode, testCancel)).rejects.toThrow(
      /the function says no/,
    );

    const missing = await renderSpecs(helper, {
      refs: [upstreamRef("nowhere", ["counts"])],
      tree: { c: { $spec: 0, name: "test/c" } },
      data: { c: 1 },
    });
    await expect(exportsAt(missing, [], describeNode, testCancel)).rejects.toThrow(
      /single resolve has 0 results/,
    );
  },
);

tplTest.concurrent(
  "the author's own wf.prepare and the spec function both get what they ask for",
  async ({ helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl) || !pl.hasCapability(WASM)) skip("the backend lacks a capability");

    const upstream = await renderWorkflowV2(helper, "v2.spec-items", {
      blockId: "prepared-upstream",
      args: { items: { counts: { spec: `{"kind":"Json","name":"test/counts"}`, data: [1, 2] } } },
    });
    const counts = upstreamRef("prepared-upstream", ["counts"]);
    const render = await renderWorkflowV2(helper, "v2.spec-calls", {
      blockId: "prepared-consumer",
      args: { mode: "prepared", refs: [counts], tree: { c: { $spec: 0 } }, data: { c: 3 } },
      upstream: [{ block: "prepared-upstream", render: upstream }],
    });
    expect(await resultJson(render, "upstream", testCancel)).toStrictEqual({
      ref: counts,
      name: "test/counts",
      data: [1, 2],
      args: "the author's",
    });
    expect(await spec(render, ["c"], testCancel)).toStrictEqual({
      kind: "Json",
      name: "test/counts",
    });
  },
);

tplTest.concurrent.for([
  { mode: "twice", what: "a second load", message: /load is called twice/ },
  {
    mode: "late",
    what: "a load in the body",
    message: /load of the spec function is called after wf\.body is defined/,
  },
  { mode: "outside", what: "the specs asked for outside the body", message: /inside wf\.body/ },
])(
  "$what fails the render",
  async ({ mode, message }, { helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl) || !pl.hasCapability(WASM)) skip("the backend lacks a capability");
    const render = await renderWorkflowV2(helper, "v2.spec-calls", {
      blockId: `calls-${mode}`,
      args: { mode, tree: {}, data: {} },
    });
    await expect(exportsAt(render, [], describeNode, testCancel)).rejects.toThrow(message);
  },
);

tplTest.concurrent(
  "several wf.prepare calls give the body the entries of all",
  async ({ helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl)) skip("the backend has no BContext/2 family");
    const render = await renderWorkflowV2(helper, "v2.prepare-calls", {
      blockId: "prepare-two",
      args: { mode: "two" },
    });
    expect(await resultJson(render, "prepared", testCancel)).toStrictEqual([
      { of: "first" },
      [1, 2],
    ]);
  },
);

tplTest.concurrent.for([
  {
    mode: "sameName",
    what: "two wf.prepare calls that return one name",
    message: /two prepare callbacks return the name "first"/,
  },
  {
    mode: "nested",
    what: "a wf.prepare call inside a prepare callback",
    message: /wf\.prepare is called inside a prepare callback/,
  },
  {
    mode: "late",
    what: "a wf.prepare call in the body",
    message: /wf\.prepare is called after wf\.body is defined/,
  },
])(
  "$what fails the render",
  async ({ mode, message }, { helper, pl, expect, skip, testCancel }) => {
    if (!hasValuesTree(pl)) skip("the backend has no BContext/2 family");
    const render = await renderWorkflowV2(helper, "v2.prepare-calls", {
      blockId: `prepare-${mode}`,
      args: { mode },
    });
    await expect(exportsAt(render, [], describeNode, testCancel)).rejects.toThrow(message);
  },
);
