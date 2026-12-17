import type { PColumnSpec, PObjectId } from "@milaboratories/pl-model-common";
import {
  columnIdQuery,
  createColumnFilteredId,
  createGlobalPObjectId,
  mapPTableDefV2,
} from "@milaboratories/pl-model-common";
import { expect, test } from "vitest";
import { collapseSpecOverrideNode } from "./spec_override_collapse";

const column = createGlobalPObjectId("block", "reads");
const spec: PColumnSpec = {
  kind: "PColumn",
  name: "reads",
  valueType: "Int",
  axesSpec: [
    { name: "sample", type: "String" },
    { name: "clonotype", type: "String" },
  ],
};

test("the slice of a split column stays right above the column", () => {
  const splitId = createColumnFilteredId({
    source: column,
    axisFilters: [[0, "sample-0001"]],
    valuesInDomain: true,
  });

  const { query } = mapPTableDefV2(
    { query: columnIdQuery(splitId, () => spec) },
    {
      column: (id) => ({ id: id as PObjectId, spec, data: [] }),
      node: collapseSpecOverrideNode,
    },
  );

  // The PFrame driver narrows partitions only for a slice in this place.
  expect(query).toMatchObject({
    type: "sliceAxes",
    axisFilters: [{ constant: "sample-0001" }],
    input: { type: "column", column: { id: splitId, spec: { domain: { sample: "sample-0001" } } } },
  });
});
