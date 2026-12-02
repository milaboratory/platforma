import {
  createColumnDiscoveredId,
  createColumnFilteredId,
  createColumnOverriddenId,
  createColumnValueId,
  createGlobalPObjectId,
  createLocalPObjectId,
} from "@milaboratories/pl-model-common";
import { describe, expect, test } from "vitest";
import { columnIdInput, frameColumnIdInput, parseColumnId } from "./ids";

const GLOBAL = createGlobalPObjectId("block1", "clones");
const LOCAL = createLocalPObjectId(["outputs", "frame"], "clones");
const DISCOVERED = createColumnDiscoveredId({
  column: GLOBAL,
  path: [{ type: "linker", column: createGlobalPObjectId("block2", "linker") }],
});
const FILTERED = createColumnFilteredId({ source: GLOBAL, axisFilters: [[0, "s1"]] });
const OVERRIDDEN = createColumnOverriddenId({
  source: GLOBAL,
  specOverrides: { annotations: { "pl7.app/label": "Clones" } },
});

describe("parseColumnId", () => {
  test("a canonical id is kept as it is", () => {
    for (const id of [GLOBAL, LOCAL]) expect(parseColumnId(id)).toBe(id);
  });

  test("other spacing or key order is canonicalised", () => {
    expect(parseColumnId('{ "name": "clones", "blockId": "block1", "__isRef": true }')).toBe(
      GLOBAL,
    );
    expect(parseColumnId(JSON.stringify(JSON.parse(LOCAL), null, 2))).toBe(LOCAL);
  });

  test("an id escaped once or twice is peeled", () => {
    expect(parseColumnId(JSON.stringify(GLOBAL))).toBe(GLOBAL);
    expect(parseColumnId(JSON.stringify(JSON.stringify(DISCOVERED)))).toBe(DISCOVERED);
  });

  test("a PlRef object, or one requiring enrichments, is its GlobalPObjectId", () => {
    const ref = { __isRef: true, blockId: "block1", name: "clones" } as const;
    expect(parseColumnId(ref)).toBe(GLOBAL);
    expect(parseColumnId({ ...ref, requireEnrichments: true })).toBe(GLOBAL);
    expect(parseColumnId(JSON.stringify({ ...ref, requireEnrichments: true }))).toBe(GLOBAL);
  });

  test("discovered, filtered and overridden ids stay canonical", () => {
    for (const id of [DISCOVERED, FILTERED, OVERRIDDEN]) expect(parseColumnId(id)).toBe(id);
  });

  test("ids nested at any depth are canonicalised too", () => {
    const spacedGlobal = '{ "name": "clones", "blockId": "block1", "__isRef": true }';
    const spacedLinker = '{"name":"linker","__isRef":true,"blockId":"block2"}';
    // Each nested id written with other spacing and key order, the outer key too.
    const discovered = JSON.stringify({
      queriesQualifications: {
        [spacedGlobal]: [{ contextDomain: { b: "2", a: "1" }, axis: { name: "sampleId" } }],
      },
      path: [{ column: spacedLinker, type: "linker" }],
      column: spacedGlobal,
      __isDiscovered: true,
    });
    expect(parseColumnId(discovered)).toBe(
      createColumnDiscoveredId({
        column: GLOBAL,
        path: [{ type: "linker", column: createGlobalPObjectId("block2", "linker") }],
        queriesQualifications: {
          [GLOBAL]: [{ axis: { name: "sampleId" }, contextDomain: { a: "1", b: "2" } }],
        },
      }),
    );
    const filtered = JSON.stringify({
      axisFilters: [
        [2, "b"],
        [0, "s1"],
      ],
      source: JSON.stringify(JSON.parse(DISCOVERED), null, 2),
      __isFiltered: true,
    });
    expect(parseColumnId(filtered)).toBe(
      createColumnFilteredId({
        source: DISCOVERED,
        axisFilters: [
          [0, "s1"],
          [2, "b"],
        ],
      }),
    );
    const overridden = JSON.stringify({
      specOverrides: { annotations: { "pl7.app/label": "Clones" } },
      source: filtered,
      __isOverridden: true,
    });
    expect(parseColumnId(overridden)).toBe(
      createColumnOverriddenId({
        source: createColumnFilteredId({
          source: DISCOVERED,
          axisFilters: [
            [0, "s1"],
            [2, "b"],
          ],
        }),
        specOverrides: { annotations: { "pl7.app/label": "Clones" } },
      }),
    );
  });

  test("a nested anchored id, or an id that is not a column id, is refused at any depth", () => {
    const anchored = JSON.stringify({ name: "clones", domainAnchor: "main", axes: [] });
    const value = createColumnValueId({ column: GLOBAL, value: "s1" });
    for (const nested of [anchored, value, "clones"]) {
      const ids = [
        createColumnFilteredId({ source: GLOBAL, axisFilters: [[0, "s1"]] }).replace(
          JSON.stringify(GLOBAL),
          JSON.stringify(nested),
        ),
        JSON.stringify({ __isDiscovered: true, column: nested }),
        JSON.stringify({
          __isDiscovered: true,
          column: GLOBAL,
          path: [{ type: "linker", column: nested }],
        }),
        JSON.stringify({
          __isDiscovered: true,
          column: GLOBAL,
          queriesQualifications: { [nested]: [] },
        }),
        JSON.stringify({ __isOverridden: true, source: nested, specOverrides: {} }),
        JSON.stringify({
          __isOverridden: true,
          source: FILTERED.replace(JSON.stringify(GLOBAL), JSON.stringify(nested)),
          specOverrides: {},
        }),
      ];
      for (const id of ids) expect(parseColumnId(id), id).toBeUndefined();
    }
  });

  test("nestings the SDK never builds are refused, at any depth", () => {
    const overriddenTwice = JSON.stringify({
      __isOverridden: true,
      source: OVERRIDDEN,
      specOverrides: { annotations: { "pl7.app/label": "Again" } },
    });
    for (const id of [
      // Filters merge into one filtered id.
      createColumnFilteredId({ source: FILTERED, axisFilters: [[1, "IGH"]] }),
      // An override wraps a filter, never the reverse.
      createColumnFilteredId({ source: OVERRIDDEN, axisFilters: [[0, "s1"]] }),
      // Overrides merge into one overridden id.
      overriddenTwice,
      // Deeper down, under forms that may nest.
      createColumnDiscoveredId({
        column: createColumnFilteredId({ source: OVERRIDDEN, axisFilters: [[0, "s1"]] }),
      }),
      JSON.stringify({
        __isDiscovered: true,
        column: GLOBAL,
        path: [{ type: "linker", column: overriddenTwice }],
      }),
    ])
      expect(parseColumnId(id), id).toBeUndefined();
  });

  test("nestings the SDK builds are kept: an override over anything else, a discovered id over an override", () => {
    const overriddenLinker = createColumnOverriddenId({
      source: createGlobalPObjectId("block2", "linker"),
      specOverrides: { domain: { "pl7.app/chain": "IGH" } },
    });
    for (const id of [
      createColumnOverriddenId({ source: FILTERED, specOverrides: { annotations: { a: "1" } } }),
      createColumnOverriddenId({ source: DISCOVERED, specOverrides: { annotations: { a: "1" } } }),
      createColumnFilteredId({ source: DISCOVERED, axisFilters: [[0, "s1"]] }),
      createColumnDiscoveredId({ column: FILTERED }),
      createColumnDiscoveredId({ column: DISCOVERED }),
      // Discovery keeps a column whose spec the engine reports differently as an override of it.
      createColumnDiscoveredId({
        column: OVERRIDDEN,
        path: [{ type: "linker", column: overriddenLinker }],
      }),
    ])
      expect(parseColumnId(id), id).toBe(id);
  });

  test("a key with only its marker, or with the markers of two forms, is refused", () => {
    for (const key of [
      { __isDiscovered: true },
      { __isFiltered: true },
      { __isOverridden: true },
      { __isFiltered: true, source: GLOBAL },
      { __isOverridden: true, source: GLOBAL },
      { __isFiltered: true, __isDiscovered: true, source: GLOBAL, column: GLOBAL, axisFilters: [] },
      { __isRef: true, blockId: "block1", name: "clones", resolvePath: [] },
      { __isFiltered: true, source: GLOBAL, axisFilters: [["0", "s1"]] },
    ]) {
      expect(parseColumnId(key), JSON.stringify(key)).toBeUndefined();
      expect(parseColumnId(JSON.stringify(key)), JSON.stringify(key)).toBeUndefined();
    }
  });

  test("anchored ids, column value ids and free text are refused", () => {
    const anchored = JSON.stringify({ name: "clones", domainAnchor: "main", axes: [] });
    const value = createColumnValueId({ column: GLOBAL, value: "s1" });
    for (const raw of [anchored, value, "clones", "", "{not json", 42, null])
      expect(parseColumnId(raw)).toBeUndefined();
  });
});

describe("columnIdInput", () => {
  test("gives the canonical id of a string or a PlRef object", () => {
    expect(columnIdInput.parse(JSON.stringify(FILTERED))).toBe(FILTERED);
    expect(columnIdInput.parse({ __isRef: true, blockId: "block1", name: "clones" })).toBe(GLOBAL);
  });

  test("refuses anything else, saying where ids come from without naming one tool", () => {
    const r = columnIdInput.safeParse("clones");
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toBe(
      "not a column id: copy `columnId` whole from the tool that listed the column",
    );
  });
});

describe("frameColumnIdInput", () => {
  test("keeps a string as written and turns a PlRef object into its GlobalPObjectId", () => {
    expect(frameColumnIdInput.parse("legacy-id")).toBe("legacy-id");
    expect(
      frameColumnIdInput.parse({
        __isRef: true,
        blockId: "block1",
        name: "clones",
        requireEnrichments: true,
      }),
    ).toBe(GLOBAL);
  });
});
