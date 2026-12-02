import { describe, expect, test } from "vitest";
import {
  blockView,
  deepEqual,
  diffValues,
  missingTopLevelKeys,
  pluginOf,
  readStorageView,
} from "./block-storage";
import { asPluginHandle } from "./ids";
import { outlineValue, stripBytes } from "./value-outline";

/** Raw block storage of a BlockModelV3 block, in the format the SDK writes. */
function storage(data: unknown, plugins: Record<string, { name: string; data: unknown }> = {}) {
  return {
    __pl_a7f3e2b9__: "v1",
    __dataVersion: "v3",
    __data: data,
    __pluginRegistry: Object.fromEntries(Object.entries(plugins).map(([h, p]) => [h, p.name])),
    __plugins: Object.fromEntries(
      Object.entries(plugins).map(([h, p]) => [h, { __dataVersion: "v1", __data: p.data }]),
    ),
  };
}

describe("readStorageView", () => {
  test("reads data, version and registered plugins", () => {
    const view = readStorageView(
      storage({ a: 1 }, { counter: { name: "counterPlugin", data: { count: 10 } } }),
    );
    expect(view).toEqual({
      dataVersion: "v3",
      data: { a: 1 },
      plugins: { counter: { name: "counterPlugin", dataVersion: "v1", data: { count: 10 } } },
    });
  });

  test("a numeric data version of early storage is kept as it is", () => {
    const view = readStorageView({
      __pl_a7f3e2b9__: "v1",
      __dataVersion: 1,
      __data: { a: 1 },
      __pluginRegistry: { counter: "counterPlugin" },
      __plugins: { counter: { __dataVersion: 2, __data: { count: 1 } } },
    });
    expect(view.dataVersion).toBe(1);
    expect(view.data).toEqual({ a: 1 });
    expect(view.plugins[asPluginHandle("counter")]).toEqual({
      name: "counterPlugin",
      dataVersion: 2,
      data: { count: 1 },
    });
  });

  test("storage without plugin fields has no plugins", () => {
    expect(
      readStorageView({ __pl_a7f3e2b9__: "v1", __dataVersion: "v1", __data: 5 }).plugins,
    ).toEqual({});
  });

  test("a plugin handle that is a prototype key is a plugin like any other", () => {
    const raw = JSON.parse(
      '{"__pl_a7f3e2b9__":"v1","__dataVersion":"v3","__data":{},' +
        '"__pluginRegistry":{"__proto__":"protoPlugin","toString":"strPlugin"},' +
        '"__plugins":{"__proto__":{"__dataVersion":"v1","__data":{"n":1}}}}',
    );
    const view = readStorageView(raw);
    expect(Object.keys(view.plugins)).toEqual(["__proto__", "toString"]);
    expect(pluginOf(view, asPluginHandle("__proto__"))).toEqual({
      name: "protoPlugin",
      dataVersion: "v1",
      data: { n: 1 },
    });
    // `__plugins` has no `toString` entry of its own: its data is not the inherited function.
    expect(pluginOf(view, asPluginHandle("toString"))).toEqual({
      name: "strPlugin",
      dataVersion: undefined,
      data: undefined,
    });
    expect(pluginOf(view, asPluginHandle("constructor"))).toBeUndefined();
  });

  test("storage in another format is the data itself", () => {
    expect(readStorageView({ x: 1 })).toEqual({
      dataVersion: undefined,
      data: { x: 1 },
      plugins: {},
    });
  });
});

describe("blockView", () => {
  test("a BlockModelV3 block shows data, plugins and an output summary", () => {
    const view = blockView({
      blockStorage: storage({ a: 1 }, { counter: { name: "counterPlugin", data: { count: 1 } } }),
      outputs: { x: { ok: true, value: 5, stable: true } },
    });
    expect(view).toEqual({
      dataVersion: "v3",
      data: { a: 1 },
      plugins: { counter: { name: "counterPlugin", dataVersion: "v1", data: { count: 1 } } },
      outputs: [{ key: "x", status: "ok", ok: true, hasValue: true, tokensEstimate: 1 }],
    });
  });

  test("failed outputs carry no error text; one note counts them and says where to read one", () => {
    const failed = { ok: false, errors: [{ message: "run failed\ncaused by: out of memory" }] };
    const view = blockView({
      blockStorage: storage({ a: 1 }),
      outputs: { x: { ok: true, value: 5, stable: true }, main: failed, table: failed },
    });
    expect(view.outputs).toEqual([
      { key: "x", status: "ok", ok: true, hasValue: true, tokensEstimate: 1 },
      { key: "main", status: "error", ok: false, hasValue: false },
      { key: "table", status: "error", ok: false, hasValue: false },
    ]);
    expect(JSON.stringify(view)).not.toContain("out of memory");
    expect(view.outputsNote).toBe(
      '2 outputs failed; get_block_outputs with `keys: ["main"]` gives its error.',
    );
  });

  test("no output failed: no note", () => {
    const view = blockView({
      blockStorage: storage({}),
      outputs: { x: { ok: true, value: 5, stable: false } },
    });
    expect(view).not.toHaveProperty("outputsNote");
  });

  test("large data comes as an outline with a hint", () => {
    const big = { rows: Array.from({ length: 5000 }, (_, i) => `row-${i}-with-some-text`) };
    const view = blockView({ blockStorage: storage(big), outputs: {} });
    expect(view).not.toHaveProperty("data");
    expect(view).toMatchObject({
      dataOutline: { type: "object", keys: 1, fields: { rows: { type: "array", length: 5000 } } },
    });
    expect("dataHint" in view && view.dataHint).toContain("transform");
  });
});

describe("deepEqual and missingTopLevelKeys", () => {
  test("key order does not matter, undefined keys are no keys", () => {
    expect(deepEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true);
    expect(deepEqual({ a: 1, u: undefined }, { a: 1 })).toBe(true);
    expect(deepEqual([1, 2], [2, 1])).toBe(false);
    expect(deepEqual({ a: [] }, { a: {} })).toBe(false);
  });

  test("lists the dropped top-level keys", () => {
    expect(missingTopLevelKeys({ a: 1, b: 2, c: 3 }, { a: 1 })).toEqual(["b", "c"]);
    expect(missingTopLevelKeys({ a: 1 }, { a: 2, d: 4 })).toEqual([]);
    expect(missingTopLevelKeys(undefined, { a: 1 })).toEqual([]);
  });

  test("a dropped key named like a prototype key is still dropped", () => {
    expect(missingTopLevelKeys({ toString: 1, constructor: 2, a: 3 }, { a: 3 })).toEqual([
      "toString",
      "constructor",
    ]);
  });
});

describe("diffValues", () => {
  test("reports added, removed and replaced paths with small values", () => {
    expect(
      diffValues(
        { numbers: [1, 2], label: "x", gone: true, "odd key": 1 },
        { numbers: [1, 3, 4], label: "x", fresh: { y: 1 }, "odd key": 2 },
      ),
    ).toEqual({
      changes: [
        { path: "numbers[1]", op: "replace", from: 2, to: 3 },
        { path: "numbers[2]", op: "add", to: 4 },
        { path: "gone", op: "remove", from: true },
        { path: '["odd key"]', op: "replace", from: 1, to: 2 },
        { path: "fresh", op: "add", to: { y: 1 } },
      ],
    });
  });

  test("a large value is given by its size", () => {
    const long = "x".repeat(500);
    expect(diffValues({ a: "s" }, { a: long }).changes).toEqual([
      { path: "a", op: "replace", from: "s", to: { chars: 502 } },
    ]);
  });

  test("stops at 50 paths and counts the rest", () => {
    const before = { list: Array.from({ length: 80 }, () => 0) };
    const after = { list: Array.from({ length: 80 }, () => 1) };
    const diff = diffValues(before, after);
    expect(diff.changes).toHaveLength(50);
    expect(diff.moreChanges).toBe(30);
  });

  test("a key named like a prototype key is compared as its own value only", () => {
    expect(diffValues({ a: 1 }, { a: 1, constructor: 1 })).toEqual({
      changes: [{ path: "constructor", op: "add", to: 1 }],
    });
    expect(diffValues({ toString: "x" }, {})).toEqual({
      changes: [{ path: "toString", op: "remove", from: "x" }],
    });
  });

  test("a whole replaced value is the root path", () => {
    expect(diffValues(1, 2)).toEqual({
      changes: [{ path: "(root)", op: "replace", from: 1, to: 2 }],
    });
  });
});

describe("stripBytes", () => {
  test("replaces typed arrays, Buffers and ArrayBuffers with their size", () => {
    const value = {
      logo: { type: "explicit-bytes", mimeType: "image/png", content: new Uint8Array(24439) },
      buf: Buffer.from("hello"),
      ab: new ArrayBuffer(8),
      kept: [1, 2, 3],
    };
    expect(stripBytes(value)).toEqual({
      logo: { type: "explicit-bytes", mimeType: "image/png", content: { bytes: 24439 } },
      buf: { bytes: 5 },
      ab: { bytes: 8 },
      kept: [1, 2, 3],
    });
  });

  test("replaces the JSON forms of bytes", () => {
    const bytes = new Uint8Array(32).fill(7);
    const viaJson: unknown = JSON.parse(JSON.stringify({ a: bytes, b: Buffer.from(bytes) }));
    expect(stripBytes(viaJson)).toEqual({ a: { bytes: 32 }, b: { bytes: 32 } });
  });

  test("leaves data alone: number arrays, short index-keyed objects, values over 255", () => {
    const value = {
      numbers: [10, 20, 30],
      short: { "0": 1, "1": 2 },
      big: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [String(i), 1000])),
    };
    expect(stripBytes(value)).toBe(value);
  });

  test("keeps `__proto__` and `constructor` keys in the copy", () => {
    const value: unknown = JSON.parse(
      '{"__proto__": {"a": 1, "blob": {"type": "Buffer", "data": [1, 2]}}, "constructor": 2}',
    );
    const stripped = stripBytes(value);
    expect(stripped).not.toBe(value);
    expect(Object.keys(stripped as object)).toEqual(["__proto__", "constructor"]);
    expect(Object.getPrototypeOf(stripped)).toBe(Object.prototype);
    expect(JSON.stringify(stripped)).toBe(
      '{"__proto__":{"a":1,"blob":{"bytes":2}},"constructor":2}',
    );
  });
});

describe("outlineValue", () => {
  test("gives types, sizes and keys down to the depth", () => {
    expect(outlineValue({ a: "xy", b: [1, 2], c: { d: { e: 1 } } }, { maxDepth: 2 })).toEqual({
      type: "object",
      chars: 38,
      keys: 3,
      fields: {
        a: { type: "string", chars: 4 },
        b: { type: "array", chars: 5, length: 2, first: { type: "number", chars: 1 } },
        c: {
          type: "object",
          chars: 13,
          keys: 1,
          fields: { d: { type: "object", chars: 7, keys: 1 } },
        },
      },
    });
  });

  test("bounds the number of keys shown", () => {
    const wide = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`k${i}`, i]));
    const outline = outlineValue(wide, { maxKeys: 10 });
    expect(outline).toMatchObject({ type: "object", keys: 100, moreKeys: 90 });
  });

  test("keeps `__proto__` and `constructor` keys among the fields", () => {
    const outline = outlineValue(JSON.parse('{"__proto__": {"a": 1}, "constructor": 2}'));
    expect(outline.type).toBe("object");
    const fields = outline.type === "object" ? outline.fields : undefined;
    expect(Object.keys(fields ?? {})).toEqual(["__proto__", "constructor"]);
    expect(Object.getPrototypeOf(fields)).toBe(Object.prototype);
    expect(JSON.stringify(fields)).toBe(
      '{"__proto__":{"type":"object","chars":7,"keys":1,"fields":{"a":{"type":"number","chars":1}}},' +
        '"constructor":{"type":"number","chars":1}}',
    );
  });
});
