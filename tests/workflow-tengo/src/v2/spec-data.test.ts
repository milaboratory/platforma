import { expect, test } from "vitest";
import {
  exportedData,
  prepareData,
  type DataTree,
  type ExportedData,
} from "../../../../sdk/workflow-tengo/src/v2/spec-data";
import type { Json, JsonObject } from "../../../../sdk/workflow-tengo/src/v2/spec-names";

const note = { kind: "Json", name: "note" };
const sample = { name: "sample", type: "String" };
const lane = { name: "lane", type: "Long" };
const column = (type: string, axes: Json = [sample]) => ({
  kind: "PColumn",
  name: "x",
  type,
  axes,
});
const row = (value: Json, key: Json = ["s"]) => ({ key, value });
const isItem = (value: DataTree | ExportedData): value is ExportedData => Array.isArray(value);

function exportTree(tree: DataTree): JsonObject {
  return Object.fromEntries(
    Object.entries(tree).map(([name, child]): [string, Json] => [
      name,
      isItem(child) ? [child[0], exportedData(child[1])] : exportTree(child),
    ]),
  );
}

test("only supplied items and their ancestors remain, including null and prototype names", () => {
  const specs = {
    empty: { note },
    omitted: { note },
    constructor: { ["__proto__"]: note, x: column("Int"), missing: note },
  };
  expect(prepareData(specs, {})).toStrictEqual({});
  const tree = prepareData(specs, { empty: {}, constructor: { ["__proto__"]: null, x: [] } });
  expect(exportTree(tree)).toEqual({
    constructor: {
      ["__proto__"]: ["json", null],
      x: ["column", { keyLength: 1, data: {} }],
    },
  });
});

test("exportedData gives each item once, in the order requested", () => {
  const data = { a: false, b: { n: 1e20, list: [null, "β"] } };
  const { a, b } = prepareData({ a: note, b: note }, data);
  if (!isItem(a) || !isItem(b)) throw new Error("expected two items");
  expect(exportedData(b[1])).toStrictEqual(data.b);
  expect(() => exportedData(b[1])).toThrow(/no data/);
  expect(exportedData(a[1])).toBe(false);
});

const valid: [string, JsonObject, Json, JsonObject][] = [
  ["scalar", column("Int", []), [row(0, [])], { keyLength: 0, data: { "[]": 0 } }],
  [
    "String and null",
    column("String"),
    [row("β"), row(null, ["t"])],
    { keyLength: 1, data: { '["s"]': "β", '["t"]': null } },
  ],
  [
    "Int limits",
    column("Int", [{ name: "id", type: "Int" }]),
    [row(2147483647, [-2147483648]), row(-2147483648, [2147483647])],
    { keyLength: 1, data: { "[-2147483648]": 2147483647, "[2147483647]": -2147483648 } },
  ],
  [
    "Long keys and values become integers",
    column("Long", [sample, { ...lane, parents: [0] }]),
    [row("-9007199254740991", ["x", "9007199254740991"]), row(9007199254740991, ["y", -2])],
    {
      keyLength: 2,
      data: { '["x",9007199254740991]': -9007199254740991, '["y",-2]': 9007199254740991 },
    },
  ],
  [
    "Float retains its digits through the binary32 boundary",
    column("Float", []),
    [row(3.4028234663852886e38, [])],
    { keyLength: 0, data: { "[]": 3.4028234663852886e38 } },
  ],
  ["Long zero", column("Long", []), [row("0", [])], { keyLength: 0, data: { "[]": 0 } }],
  [
    "Double",
    column("Double", []),
    [row(-1.25e200, [])],
    { keyLength: 0, data: { "[]": -1.25e200 } },
  ],
];

test.each(valid)("exports %s", (_, spec, rows, expected) => {
  expect(exportTree(prepareData({ x: spec }, { x: rows }))).toStrictEqual({
    x: ["column", expected],
  });
});

const invalidTrees: [string, Json, RegExp][] = [
  ["null", null, /data is not an object/],
  ["array", [], /data is not an object/],
  ["unknown root key", { other: {} }, /data names other/],
  ["unknown nested key", { a: { x: 1 } }, /data at a names x/],
  ["inherited key", { a: { toString: 1 } }, /data at a names toString/],
  ["missing folder level", { a: 1 }, /data at a is not an object/],
  ["unsupported kind", { a: { file: "x" } }, /a\.file: .*"File" carries no announced data/],
];

test.each(invalidTrees)("rejects %s", (_, data, reason) => {
  const specs = { a: { note, file: { kind: "File", name: "f" } } };
  expect(() => prepareData(specs, data)).toThrow(reason);
});

const invalidRows: [string, Json, RegExp][] = [
  ["object", {}, /not a list of rows/],
  ["null row", [null], /not exactly a key and a value/],
  ["missing value", [{ key: ["s"] }], /not exactly a key and a value/],
  ["wrong field", [{ id: ["s"], value: 1 }], /not exactly a key and a value/],
  ["extra field", [{ ...row(1), other: 2 }], /not exactly a key and a value/],
  ["scalar key", [row(1, "s")], /one part for each axis/],
  ["short key", [row(1, [])], /one part for each axis/],
  ["long key", [row(1, ["s", "t"])], /one part for each axis/],
  ["duplicate", [row(null), row(2)], /key .* given twice/],
];

test.each(invalidRows)("prepareData rejects %s", (_, rows, reason) => {
  expect(() => prepareData({ x: column("Int") }, { x: rows })).toThrow(reason);
});

test("Long keys must be unique after conversion", () => {
  const rows = [row(1, ["17"]), row(2, [17])];
  expect(() => prepareData({ x: column("Int", [lane]) }, { x: rows })).toThrow(/given twice/);
});

const invalidValues: [string, Json[]][] = [
  ["String", [1, false]],
  ["Int", [-2147483649, 2147483648, 1.5, "1"]],
  ["Long", [1.5, 2 ** 53, "-9007199254740992", "01", "-0", "+1", "1.0", "1e2", " 1"]],
  ["Float", [3.5e38, -3.5e38, "1", NaN]],
  ["Double", ["1", Infinity, NaN]],
];

for (const [type, values] of invalidValues) {
  test.for(values)(`rejects %o as a ${type} cell`, (value) => {
    expect(() => prepareData({ x: column(type) }, { x: [row(value)] })).toThrow(
      new RegExp(`value .* is not a ${type}`),
    );
  });
  if (type === "Float" || type === "Double") continue;
  test.for([...values, null])(`rejects %o as a ${type} key`, (part) => {
    const spec = column("String", [{ name: "id", type }]);
    expect(() => prepareData({ x: spec }, { x: [row("v", [part])] })).toThrow(
      new RegExp(`key part .* is not a ${type}`),
    );
  });
}

test("an unsupported column type fails even without rows", () => {
  expect(() => prepareData({ x: column("Bytes") }, { x: [] })).toThrow(/column of type "Bytes"/);
});

test.each(["Double", "Float", "Bytes"])("rejects a %s axis", (type) => {
  const spec = column("Int", [{ name: "id", type }]);
  expect(() => prepareData({ x: spec }, { x: [] })).toThrow(/axis of type/);
});

const invalidAxes: [string, Json][] = [
  ["non-list", {}],
  ["null axis", [null]],
  ["missing name", [{ type: "Int" }]],
  ["missing type", [{ name: "x" }]],
  ["domain value", [{ ...sample, domain: { a: 1 } }]],
  ["context domain", [{ ...sample, contextDomain: [] }]],
  ["non-list parents", [{ ...sample, parents: 0 }]],
  ["self parent", [{ ...sample, parents: [0] }]],
  ["negative parent", [sample, { ...lane, parents: [-1] }]],
  ["fractional parent", [sample, { ...lane, parents: [0.5] }]],
  ["repeated parent", [sample, { ...lane, parents: [0, 0] }]],
  ["same identity", [sample, { ...sample, domain: {}, parents: [] }]],
  [
    "reordered domain",
    [
      { ...sample, domain: { a: "1", b: "2" } },
      { ...sample, domain: { b: "2", a: "1" } },
    ],
  ],
  [
    "reordered parents",
    [sample, lane, { ...sample, parents: [0, 1] }, { ...sample, parents: [1, 0] }],
  ],
];

test.each(invalidAxes)("rejects invalid axes (%s)", (_, axes) => {
  expect(() => prepareData({ x: column("Int", axes) }, { x: [] })).toThrow(/not a list of axes/);
});

test("type, domains and parents distinguish axes with the same name", () => {
  const axes = [
    sample,
    { ...sample, type: "Long" },
    { ...sample, domain: { a: "x" } },
    { ...sample, contextDomain: { a: "x" } },
    { ...sample, parents: [1, 0] },
  ];
  expect(exportTree(prepareData({ x: column("Int", axes) }, { x: [] }))).toStrictEqual({
    x: ["column", { keyLength: 5, data: {} }],
  });
});

const limit = 3 * 1024 * 1024;

test("the 3 MiB limit counts UTF-8 bytes per item including the quotes", () => {
  const value = "😀".repeat(limit / 4 - 1) + "é";
  const tree = prepareData({ a: note, b: note }, { a: value, b: true });
  expect(exportTree(tree)).toStrictEqual({ a: ["json", value], b: ["json", true] });
  expect(() => prepareData({ a: note }, { a: value + "x" })).toThrow(/3145729 bytes as announced/);
});

test("a Long may fit as exported but exceed 3 MiB as announced", () => {
  const rows = Array.from({ length: 100_000 }, (_, i) => row("123456789", [String(i)]));
  expect(() => prepareData({ x: column("Long") }, { x: rows })).toThrow(/bytes as announced/);
});

test("escaping a key twice can put only the exported column over 3 MiB", () => {
  const rows = [row(1, ["\\".repeat(800_000)])];
  expect(() => prepareData({ x: column("Int") }, { x: rows })).toThrow(/bytes as exported/);
});
