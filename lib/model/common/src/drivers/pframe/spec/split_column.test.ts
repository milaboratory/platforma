import { describe, expect, test } from "vitest";
import { createGlobalPObjectId } from "../../../pool/spec";
import { createColumnFilteredId } from "./filtered_column";
import { hasColumnSplitLayer, reconstructSpecFromId } from "./ids";
import { createColumnOverriddenId } from "./overridden";
import type { PColumnSpec } from "./spec";
import { Annotation } from "./spec";
import {
  isColumnSplitId,
  splitColumnSpec,
  splitTraceType,
  stringifyColumnSplitId,
} from "./split_column";

const SOURCE = createGlobalPObjectId("block", "reads");
const SPEC: PColumnSpec = {
  kind: "PColumn",
  name: "reads",
  valueType: "Int",
  domain: { "pl7.app/chain": "A" },
  axesSpec: [
    { name: "sample", type: "String" },
    { name: "round", type: "Int", domain: { "pl7.app/run": "1" } },
    { name: "key", type: "String" },
  ],
  annotations: {
    [Annotation.Trace]: JSON.stringify([{ type: "step", label: "Step", importance: 10 }]),
  },
};

describe("stringifyColumnSplitId", () => {
  test("gives one id whatever the order of the axes", () => {
    const forward = stringifyColumnSplitId({
      source: SOURCE,
      axes: [
        { idx: 0, value: "sample-0001" },
        { idx: 1, value: 7 },
      ],
    });
    const backward = stringifyColumnSplitId({
      source: SOURCE,
      axes: [
        { idx: 1, value: 7 },
        { idx: 0, value: "sample-0001" },
      ],
    });
    expect(forward).toBe(backward);
    expect(isColumnSplitId(forward)).toBe(true);
    expect(isColumnSplitId(SOURCE)).toBe(false);
  });
});

describe("splitColumnSpec", () => {
  test("drops the fixed axes, puts their values in the domain and names them in the trace", () => {
    const spec = splitColumnSpec(SPEC, [
      { idx: 0, value: "sample-0001" },
      { idx: 1, value: 7 },
    ]);
    expect(spec.axesSpec).toEqual([SPEC.axesSpec[2]]);
    expect(spec.domain).toEqual({ "pl7.app/chain": "A", sample: "sample-0001", round: "7" });
    expect(JSON.parse(spec.annotations?.[Annotation.Trace] ?? "")).toEqual([
      { type: "step", label: "Step", importance: 10 },
      {
        type: splitTraceType({ name: "sample", type: "String" }),
        label: "sample-0001",
        importance: 1_000_000,
      },
      {
        type: splitTraceType({ name: "round", type: "Int", domain: { "pl7.app/run": "1" } }),
        label: "7",
        importance: 1_000_000,
      },
    ]);
  });

  test("is the spec that the id gives", () => {
    const axes = [{ idx: 0, value: "sample-0001" }];
    expect(reconstructSpecFromId(SPEC, stringifyColumnSplitId({ source: SOURCE, axes }))).toEqual(
      splitColumnSpec(SPEC, axes),
    );
  });
});

describe("hasColumnSplitLayer", () => {
  const split = stringifyColumnSplitId({
    source: SOURCE,
    axes: [{ idx: 0, value: "sample-0001" }],
  });

  test("finds a split under other layers", () => {
    expect(hasColumnSplitLayer(split)).toBe(true);
    expect(
      hasColumnSplitLayer(
        createColumnOverriddenId({ source: split, specOverrides: { annotations: { a: "b" } } }),
      ),
    ).toBe(true);
  });

  test("finds none in a leaf or a filtered column", () => {
    expect(hasColumnSplitLayer(SOURCE)).toBe(false);
    expect(
      hasColumnSplitLayer(createColumnFilteredId({ source: SOURCE, axisFilters: [[0, "x"]] })),
    ).toBe(false);
  });
});
