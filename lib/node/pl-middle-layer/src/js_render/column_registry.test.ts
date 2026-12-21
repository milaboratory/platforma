import { Computable } from "@milaboratories/computable";
import type {
  FieldData,
  OptionalSignedResourceId,
  ResourceType,
  SignedResourceId,
} from "@milaboratories/pl-client";
import {
  createSignedResourceId,
  DefaultFinalResourceDataPredicate,
  NullSignedResourceId,
} from "@milaboratories/pl-client";
import type { PColumnSpec, PObjectId } from "@milaboratories/pl-model-common";
import {
  Annotation,
  ResourceTypeName,
  applyAxisFilters,
  columnIdQuery,
  createColumnDiscoveredId,
  createColumnFilteredId,
  createColumnOverriddenId,
  createGlobalPObjectId,
  createLocalPObjectId,
  mapPTableDefV2,
  reconstructSpecFromId,
  splitAxisFilters,
  stringifyColumnSplitId,
} from "@milaboratories/pl-model-common";
import type { ExtendedResourceData, PlTreeEntry } from "@milaboratories/pl-tree";
import { isPlTreeNodeAccessor, PlTreeState } from "@milaboratories/pl-tree";
import { describe, expect, it, test } from "vitest";
import { buildColumnRegistry, pFrameColumnSpec, resolvePColumnById } from "./column_registry";
import { collapseSpecOverrideNode } from "./spec_override_collapse";

describe("resolvePColumnById", () => {
  it("returns the data resource of a column whose data is there", async () => {
    const result = await resolveData(frameTree([inputField("col.data", DataId)]), column);

    expect(result.value).toEqual({ spec, data: "resource" });
    expect(result.stable).toBe(true);
  });

  it("returns no values for a data field that holds an error and no value", async () => {
    const result = await resolveData(
      frameTree([inputField("col.data", NullSignedResourceId, ErrorId)]),
      column,
    );

    expect(result.value).toEqual({ spec, data: [] });
    expect(result.stable).toBe(true);
  });

  it("returns no values for a data field that holds an error and a value", async () => {
    const result = await resolveData(frameTree([inputField("col.data", DataId, ErrorId)]), column);

    expect(result.value).toEqual({ spec, data: [] });
    expect(result.stable).toBe(true);
  });

  it("returns no values for a data field without a value yet, and is not stable", async () => {
    const result = await resolveData(
      frameTree([inputField("col.data", NullSignedResourceId)], {
        frameState: { resourceReady: false, final: false },
      }),
      column,
    );

    expect(result.value).toEqual({ spec, data: [] });
    expect(result.stable).toBe(false);
  });

  it("throws the error of a spec field that holds an error and no value", async () => {
    const entry = frameTree([inputField("col.data", DataId)], {
      specField: inputField("col.spec", NullSignedResourceId, ErrorId),
    });

    await expect(resolveData(entry, column)).rejects.toThrow(/ptabler ran out of memory/);
  });

  it("gives a split column of a table query the spec its id describes, trace included", async () => {
    const sourceSpec: PColumnSpec = {
      kind: "PColumn",
      name: "col",
      valueType: "Int",
      domain: { "pl7.app/chain": "IGH" },
      axesSpec: [
        { name: "pl7.app/sampleId", type: "String" },
        { name: "id", type: "String" },
      ],
      annotations: {
        [Annotation.Label]: "Reads",
        [Annotation.Trace]: JSON.stringify([{ type: "import", label: "Import" }]),
      },
    };
    const axes = [{ idx: 0, value: "sample-0001" }];
    const splitId = stringifyColumnSplitId({ source: column, axes });
    const entry = frameTree([inputField("col.data", DataId)], { columnSpec: sourceSpec });

    const { value: query } = await Computable.make((ctx) => {
      const registry = buildColumnRegistry({
        outputs: ctx.accessor(entry).node(),
        upstreamBlockCtxes: [],
      });
      return mapPTableDefV2(
        { query: columnIdQuery(splitId, () => sourceSpec) },
        {
          // The data resource stays behind: the result leaves the computable.
          column: (id) => ({ ...resolvePColumnById(registry, id), data: [] }),
          node: collapseSpecOverrideNode,
        },
      ).query;
    }).getFullValue();

    if (query.type !== "sliceAxes" || query.input.type !== "column") {
      throw new Error(`expected a slice right above the column, got ${JSON.stringify(query)}`);
    }
    expect(query.axisFilters).toMatchObject([{ constant: "sample-0001" }]);
    expect(applyAxisFilters(query.input.column.spec, splitAxisFilters(axes))).toEqual(
      reconstructSpecFromId(sourceSpec, splitId),
    );
  });
});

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

//
// Internals
//

const RootId = createSignedResourceId(1n);
const FrameId = createSignedResourceId(2n);
const SpecId = createSignedResourceId(3n);
const DataId = createSignedResourceId(4n);
const ErrorId = createSignedResourceId(5n);

const spec: PColumnSpec = {
  kind: "PColumn",
  name: "col",
  valueType: "Int",
  axesSpec: [{ name: "id", type: "String" }],
};

const column = createLocalPObjectId(["main", "frame"], "col");

type ResourceState = Partial<
  Pick<ExtendedResourceData, "inputsLocked" | "outputsLocked" | "resourceReady" | "final">
>;

function inputField(
  name: string,
  value: OptionalSignedResourceId,
  error: OptionalSignedResourceId = NullSignedResourceId,
): FieldData {
  return {
    name,
    type: "Input",
    value,
    error,
    status: value === NullSignedResourceId ? "Assigned" : "Resolved",
    valueIsFinal: false,
  };
}

function resource(
  id: SignedResourceId,
  type: ResourceType,
  fields: FieldData[],
  data?: unknown,
  state: ResourceState = {},
): ExtendedResourceData {
  return {
    id,
    type,
    kind: data === undefined ? "Structural" : "Value",
    originalResourceId: NullSignedResourceId,
    canonicalId: new Uint8Array(0),
    error: NullSignedResourceId,
    inputsLocked: true,
    outputsLocked: true,
    resourceReady: true,
    final: true,
    ...state,
    fields,
    kv: [],
    ...(data !== undefined && { data: Buffer.from(JSON.stringify(data)) }),
  };
}

/** The outputs of a block: a map with one result list `frame` holding the column `col`. */
function frameTree(
  dataFields: FieldData[],
  {
    frameState = {},
    specField = inputField("col.spec", SpecId),
    columnSpec = spec,
  }: { frameState?: ResourceState; specField?: FieldData; columnSpec?: PColumnSpec } = {},
): PlTreeEntry {
  const tree = new PlTreeState(RootId, DefaultFinalResourceDataPredicate);
  tree.updateFromResourceData([
    resource(RootId, { name: ResourceTypeName.StdMap, version: "1" }, [
      inputField("frame", FrameId),
    ]),
    resource(
      FrameId,
      { name: ResourceTypeName.PFrame, version: "1" },
      [specField, ...dataFields],
      undefined,
      frameState,
    ),
    resource(SpecId, { name: "json/object", version: "1" }, [], columnSpec),
    resource(DataId, { name: "PColumnData/Json", version: "1" }, [], { keyLength: 1, data: {} }),
    resource(ErrorId, { name: "json/resourceError", version: "1" }, [], {
      message: "ptabler ran out of memory",
    }),
  ]);
  return tree.entry();
}

/** The column `id` as a frame is given it; `data` tells a data resource from a value list. */
function resolveData(entry: PlTreeEntry, id: PObjectId) {
  return Computable.make((c) => {
    const registry = buildColumnRegistry({
      outputs: c.accessor(entry).node(),
      upstreamBlockCtxes: [],
    });
    const resolved = resolvePColumnById(registry, id);
    return {
      spec: resolved.spec,
      data: isPlTreeNodeAccessor(resolved.data) ? "resource" : resolved.data,
    };
  }).getFullValue();
}
