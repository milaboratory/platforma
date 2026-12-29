import { expect, test } from "vitest";
import {
  resolved,
  stored,
  type JsonObject,
} from "../../../../sdk/workflow-tengo/src/v2/spec-names";

const column = { kind: "PColumn", name: "count" };
const note = { kind: "Json", name: "note" };

const examples: { name: string; spec: JsonObject; text: string; forTengo?: string }[] = [
  {
    name: "column fields and only the parents of an axis",
    spec: {
      ...column,
      type: "Long",
      axes: [{ type: "Int" }, { type: "String", parents: [0], valueType: "keep" }, null, "odd"],
      parents: [1],
      extra: { type: "keep", parentAxes: [3] },
    },
    text:
      '{"kind":"PColumn","name":"count","valueType":"Long","axesSpec":[{"type":"Int"},' +
      '{"type":"String","parentAxes":[0],"valueType":"keep"},null,"odd"],' +
      '"parentAxes":[1],"extra":{"type":"keep","parentAxes":[3]}}',
  },
  {
    name: "a non-column keeps both sets of names",
    spec: { ...note, type: 1, valueType: 2, axes: [{ parents: [] }], parentAxes: false },
    text:
      '{"kind":"Json","name":"note","type":1,"valueType":2,' +
      '"axes":[{"parents":[]}],"parentAxes":false}',
  },
  {
    name: "only integers at or beyond either limit change for Tengo",
    spec: { ...note, 'a"b': [1.5, 9e18, 2 ** 63, -(2 ** 63), { n: 1e20 }] },
    text:
      '{"kind":"Json","name":"note","a\\"b":[1.5,9000000000000000000,' +
      '9223372036854776000,-9223372036854776000,{"n":100000000000000000000}]}',
    forTengo:
      '{"kind":"Json","name":"note","a\\"b":[1.5,9000000000000000000,' +
      '9.223372036854776e+18,-9.223372036854776e+18,{"n":1e+20}]}',
  },
];

test.each(examples)("$name", ({ spec, text, forTengo }) => {
  expect(stored({ empty: {}, folder: { item: spec } })).toStrictEqual({
    empty: {},
    folder: { item: [text, forTengo ?? text] },
  });
  expect(resolved(["item"], [text])).toStrictEqual([{ ref: "item", spec }]);
});

test("resolved keeps ref order and prefers backend names even for null and empty values", () => {
  const ref = { path: ["b"] };
  const both = {
    ...column,
    valueType: null,
    type: "Int",
    axes: [],
    axesSpec: [{ parents: [1], parentAxes: [] }],
    parentAxes: [],
    parents: [0],
  };
  expect(resolved([ref, "a"], [JSON.stringify(both), JSON.stringify(note)])).toStrictEqual([
    { ref, spec: { ...column, type: null, axes: [{ parents: [] }], parents: [] } },
    { ref: "a", spec: note },
  ]);
});

test("resolved reports which reference has no spec", () => {
  expect(() => resolved(["a", "b"], [JSON.stringify(note)])).toThrow(/no spec.*reference 2/);
});

const invalid: [string, JsonObject, RegExp][] = [
  ["a lone spec", note, /not a folder or a collection/],
  ["mixed root", { note, folder: {} }, /root holds specs beside folders/],
  ["mixed folder", { a: { note, b: { note } } }, /a holds specs beside folders/],
  ["array", { a: { b: [] } }, /a\.b is neither a spec nor a folder/],
  ["null", { a: null }, /a is neither a spec nor a folder/],
  ["missing name", { a: { kind: "Json" } }, /a\.kind is neither a spec nor a folder/],
  ["missing kind", { a: { name: "x" } }, /a\.name is neither a spec nor a folder/],
];

test.each(invalid)("stored rejects %s", (_, tree, reason) => {
  expect(() => stored(tree)).toThrow(reason);
});

test.each([
  ["valueType", "type"],
  ["axesSpec", "axes"],
  ["parentAxes", "parents"],
])("stored rejects a column with %s even without its alias", (key, alias) => {
  const tree = { a: { b: { ...column, [key]: null } } };
  const reason = `a.b: a spec function gives this field as ${alias}, not ${key}`;
  expect(() => stored(tree)).toThrow(reason);
});

test("stored reports the axis with a backend field even when both names are present", () => {
  const axes = [{ name: "x" }, { name: "y", parents: [0], parentAxes: [0] }];
  const tree = { a: { b: { ...column, axes } } };
  expect(() => stored(tree)).toThrow(/a\.b\.axis 2: .*parents, not parentAxes/);
});
