import {
  createColumnDiscoveredId,
  createColumnFilteredId,
  createColumnOverriddenId,
  createColumnValueId,
  createGlobalPObjectId,
  createLocalPObjectId,
} from "@milaboratories/pl-model-common";
import { describe, expect, test } from "vitest";
import { columnIdFromAgent, columnIdInput, frameColumnIdInput } from "./ids";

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

describe("columnIdFromAgent", () => {
  test("a canonical id is kept as it is", () => {
    for (const id of [GLOBAL, LOCAL]) expect(columnIdFromAgent(id)).toBe(id);
  });

  test("other spacing or key order is canonicalised", () => {
    expect(columnIdFromAgent('{ "name": "clones", "blockId": "block1", "__isRef": true }')).toBe(
      GLOBAL,
    );
    expect(columnIdFromAgent(JSON.stringify(JSON.parse(LOCAL), null, 2))).toBe(LOCAL);
  });

  test("an id escaped once or twice is peeled", () => {
    expect(columnIdFromAgent(JSON.stringify(GLOBAL))).toBe(GLOBAL);
    expect(columnIdFromAgent(JSON.stringify(JSON.stringify(DISCOVERED)))).toBe(DISCOVERED);
  });

  test("a PlRef object, or one requiring enrichments, is its GlobalPObjectId", () => {
    const ref = { __isRef: true, blockId: "block1", name: "clones" } as const;
    expect(columnIdFromAgent(ref)).toBe(GLOBAL);
    expect(columnIdFromAgent({ ...ref, requireEnrichments: true })).toBe(GLOBAL);
    expect(columnIdFromAgent(JSON.stringify({ ...ref, requireEnrichments: true }))).toBe(GLOBAL);
  });

  test("discovered, filtered and overridden ids stay canonical", () => {
    for (const id of [DISCOVERED, FILTERED, OVERRIDDEN]) expect(columnIdFromAgent(id)).toBe(id);
  });

  test("anchored ids, column value ids and free text are refused", () => {
    const anchored = JSON.stringify({ name: "clones", domainAnchor: "main", axes: [] });
    const value = createColumnValueId({ column: GLOBAL, value: "s1" });
    for (const raw of [anchored, value, "clones", "", "{not json", 42, null])
      expect(columnIdFromAgent(raw)).toBeUndefined();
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
