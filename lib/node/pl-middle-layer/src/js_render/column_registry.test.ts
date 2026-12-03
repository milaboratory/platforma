import {
  createColumnDiscoveredId,
  createColumnFilteredId,
  createColumnOverriddenId,
  createGlobalPObjectId,
  type PColumnSpec,
} from "@milaboratories/pl-model-common";
import { describe, expect, test } from "vitest";
import { pFrameColumnSpec } from "./column_registry";

const leafSpec: PColumnSpec = {
  kind: "PColumn",
  name: "pl7.app/metadata/age",
  valueType: "Int",
  annotations: { "pl7.app/label": "Age" },
  axesSpec: [
    { type: "String", name: "pl7.app/sampleId", domain: { "pl7.app/blockId": "b1" } },
    { type: "String", name: "pl7.app/other" },
  ],
};

const leaf = createGlobalPObjectId("block-1", "age");

const leftSide = {
  axesSpec: { 0: { domain: { "pl7.app/blockId": "b1", "pl7.app/overlap": "left" } } },
  annotations: { "pl7.app/label": "Age / left" },
};

describe("pFrameColumnSpec", () => {
  test("a bare id registers the leaf spec", () => {
    expect(pFrameColumnSpec(leafSpec, leaf)).toEqual(leafSpec);
  });

  test("an overridden id registers the overridden spec", () => {
    const id = createColumnOverriddenId({ source: leaf, specOverrides: leftSide });

    const spec = pFrameColumnSpec(leafSpec, id);

    expect(spec.axesSpec[0].domain).toEqual({ "pl7.app/blockId": "b1", "pl7.app/overlap": "left" });
    expect(spec.annotations?.["pl7.app/label"]).toBe("Age / left");
    expect(spec.axesSpec[1]).toEqual(leafSpec.axesSpec[1]);
  });

  test("overrides over a discovered id are applied too", () => {
    const discovered = createColumnDiscoveredId({ column: leaf });
    const id = createColumnOverriddenId({ source: discovered, specOverrides: leftSide });

    expect(pFrameColumnSpec(leafSpec, id).axesSpec[0].domain).toEqual({
      "pl7.app/blockId": "b1",
      "pl7.app/overlap": "left",
    });
  });

  test("two overridden views of one column register different specs", () => {
    const rightSide = {
      axesSpec: { 0: { domain: { "pl7.app/blockId": "b1", "pl7.app/overlap": "right" } } },
    };
    const left = pFrameColumnSpec(
      leafSpec,
      createColumnOverriddenId({ source: leaf, specOverrides: leftSide }),
    );
    const right = pFrameColumnSpec(
      leafSpec,
      createColumnOverriddenId({ source: leaf, specOverrides: rightSide }),
    );

    expect(left.axesSpec[0]).not.toEqual(right.axesSpec[0]);
  });

  test("an id carrying an axis filter keeps the leaf spec, since the data is not sliced", () => {
    const filtered = createColumnFilteredId({ source: leaf, axisFilters: [[1, "x"]] });
    const id = createColumnOverriddenId({ source: filtered, specOverrides: leftSide });

    expect(pFrameColumnSpec(leafSpec, id)).toEqual(leafSpec);
  });
});
