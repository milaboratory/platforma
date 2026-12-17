import type {
  AxisFilterByIdx,
  AxisId,
  ColumnUniversalId,
  PTableColumnId,
  SpecOverrides,
} from "@milaboratories/pl-model-common";
import {
  Annotation,
  canonicalizeJson,
  createColumnDiscoveredId,
  createColumnFilteredId,
  createColumnOverriddenId,
  createGlobalPObjectId,
  stringifyColumnSplitId,
} from "@milaboratories/pl-model-common";
import { describe, expect, test } from "vitest";
import type {
  PlDataTableStateV2,
  PlDataTableStateV2V8,
  PlDataTableStateV2V9,
} from "./state-migration";
import {
  createDefaultPTableParams,
  upgradeLegacyColumnId,
  upgradePlDataTableStateV2,
  upgradeSplitColumnId,
} from "./state-migration";
import type { PlDataTableFiltersWithMeta, PlTableColumnIdJson } from "./typesV8";

// Leaf ids as a result-pool export names them; the form did not change in the rework.
const property = createGlobalPObjectId(
  "f9212394-932e-49ff-8366-017b840d47e9",
  "pf.chain_0/property_16",
);
const clusterLabel = createGlobalPObjectId(
  "d1efe0f6-9df0-43e4-8641-2777b88a5e7c",
  "pf.clusterLabel6",
);
const linker = createGlobalPObjectId("d1efe0f6-9df0-43e4-8641-2777b88a5e7c", "pf.link3");

// Discovered ids as saved before the column-access rework: no `__isDiscovered` marker.
const legacyDirect = JSON.stringify({ column: property }) as ColumnUniversalId;
const legacyLinked = JSON.stringify({
  column: clusterLabel,
  path: [{ column: linker, type: "linker" }],
}) as ColumnUniversalId;

// The same columns as the current recipes name them: a hit reached with no linker by
// its own id, a linked one wrapped with its path.
const currentDirect = property;
const currentLinked =
  `{"__isDiscovered":true,"column":${JSON.stringify(clusterLabel)},` +
  `"path":[{"column":${JSON.stringify(linker)},"type":"linker"}]}`;

// Pre-rework anchored and filtered ids: relative to an anchor the state does not hold.
const legacyAnchored = JSON.stringify({ anchor: "main", name: "x" }) as ColumnUniversalId;
const legacyFiltered = JSON.stringify({
  source: { anchor: "main", name: "x" },
  axisFilters: [[0, "a"]],
}) as ColumnUniversalId;

const col = (id: ColumnUniversalId): PTableColumnId => ({ type: "column", id });
const colIdJson = (id: ColumnUniversalId): PlTableColumnIdJson => canonicalizeJson(col(id));
const ROW_NUMBER: PlTableColumnIdJson = canonicalizeJson(
  "##RowNumberColumnId##",
) as PlTableColumnIdJson;

type StoredParams = PlDataTableStateV2V8["pTableParams"];

function params(over: Partial<Extract<StoredParams, { sourceId: string }>>): StoredParams {
  return {
    sourceId: '"static"',
    hiddenColIds: null,
    sorting: null,
    filters: null,
    defaultFilters: null,
    ...over,
  };
}

function v8(
  pTableParams: StoredParams,
  gridColIds: PlTableColumnIdJson[] = [],
  filtersState: null | PlDataTableFiltersWithMeta = null,
): PlDataTableStateV2V8 {
  return {
    version: 8,
    stateCache: [
      {
        sourceId: '"static"',
        gridState: {
          columnOrder: { orderedColIds: gridColIds },
          sort: { sortModel: gridColIds.slice(1, 2).map((colId) => ({ colId, sort: "desc" })) },
          columnVisibility: { hiddenColIds: gridColIds.slice(1) },
        },
        sheetsState: [],
        filtersState,
        defaultFiltersState: null,
      },
    ],
    pTableParams,
  };
}

/** The upgraded settings of the source the state points at. */
const shownEntryOf = (state: PlDataTableStateV2) => upgradePlDataTableStateV2(state).stateCache[0];

const sortingOf = (state: PlDataTableStateV2) => shownEntryOf(state).sorting;

describe("upgradeLegacyColumnId", () => {
  test("a pre-rework direct hit takes its own id", () => {
    expect(upgradeLegacyColumnId(legacyDirect)).toBe(currentDirect);
  });

  test("a pre-rework direct hit with qualifications stays wrapped", () => {
    const columnQualifications = [
      { axis: { name: "pl7.app/sampleId" }, contextDomain: { a: "b" } },
    ];
    const legacy = JSON.stringify({ column: property, columnQualifications });
    expect(upgradeLegacyColumnId(legacy)).toBe(
      `{"__isDiscovered":true,"column":${JSON.stringify(property)},` +
        `"columnQualifications":${JSON.stringify(columnQualifications)}}`,
    );
  });

  test("its linker path is carried over", () => {
    expect(upgradeLegacyColumnId(legacyLinked)).toBe(currentLinked);
  });

  test("a current id is left as it is", () => {
    expect(upgradeLegacyColumnId(currentLinked)).toBe(currentLinked);
    expect(upgradeLegacyColumnId(property)).toBe(property);
  });

  test("ids relative to an unstored anchor cannot be carried over", () => {
    expect(upgradeLegacyColumnId(legacyAnchored)).toBeUndefined();
    expect(upgradeLegacyColumnId(legacyFiltered)).toBeUndefined();
  });

  test("a string that is no id at all cannot be carried over", () => {
    expect(upgradeLegacyColumnId("not json")).toBeUndefined();
  });
});

describe("v8 -> v9", () => {
  test("the user's sorting on a pre-rework id survives", () => {
    // The state that broke the lead-selection table: sorting saved before the rework.
    const state = v8(
      params({
        sorting: [
          { column: col(legacyDirect), ascending: false, naAndAbsentAreLeastValues: false },
        ],
      }),
    );
    const upgraded = upgradePlDataTableStateV2(state);
    expect(upgraded.version).toBe(10);
    expect(sortingOf(state)).toEqual([
      {
        column: col(currentDirect as ColumnUniversalId),
        ascending: false,
        naAndAbsentAreLeastValues: false,
      },
    ]);
  });

  test("a sorting left empty by dropped entries falls back to the default", () => {
    const state = v8(
      params({
        sorting: [
          { column: col(legacyAnchored), ascending: true, naAndAbsentAreLeastValues: false },
        ],
      }),
    );
    expect(sortingOf(state)).toBeNull();
  });

  test("a sorting the user cleared stays cleared", () => {
    expect(sortingOf(v8(params({ sorting: [] })))).toEqual([]);
  });

  test("hidden columns are rewritten and unconvertible ones dropped", () => {
    const state = v8(params({ hiddenColIds: [col(legacyLinked), col(legacyFiltered)] }));
    expect(shownEntryOf(state).hiddenColIds).toEqual([col(currentLinked as ColumnUniversalId)]);
  });

  test("grid column ids are rewritten, the row-number column kept", () => {
    const state = v8(params({}), [ROW_NUMBER, colIdJson(legacyDirect), colIdJson(legacyAnchored)]);
    const grid = upgradePlDataTableStateV2(state).stateCache[0].gridState;
    const expected = colIdJson(currentDirect as ColumnUniversalId);
    expect(grid.columnOrder?.orderedColIds).toEqual([ROW_NUMBER, expected]);
    expect(grid.sort?.sortModel).toEqual([{ colId: expected, sort: "desc" }]);
    expect(grid.columnVisibility?.hiddenColIds).toEqual([expected]);
  });

  test("filter leaves are rewritten; a group emptied by dropped leaves goes", () => {
    const filtersState: PlDataTableFiltersWithMeta = {
      id: 1,
      type: "and",
      filters: [
        { id: 2, type: "isNA", column: col(legacyDirect) },
        { id: 3, type: "or", filters: [{ id: 4, type: "isNotNA", column: col(legacyAnchored) }] },
      ],
    };
    expect(shownEntryOf(v8(params({}), [], filtersState)).filtersState).toEqual({
      id: 1,
      type: "and",
      filters: [{ id: 2, type: "isNA", column: col(currentDirect as ColumnUniversalId) }],
    });
  });

  test("a state with current ids comes through unchanged", () => {
    const hiddenColIds = [col(currentLinked as ColumnUniversalId)];
    const sorting = [{ column: col(property), ascending: true, naAndAbsentAreLeastValues: false }];
    const state = v8(params({ hiddenColIds, sorting }), [
      ROW_NUMBER,
      colIdJson(currentDirect as ColumnUniversalId),
    ]);
    expect(shownEntryOf(state)).toEqual({
      ...state.stateCache[0],
      sorting,
      hiddenColIds,
      columnChanges: null,
    });
  });
});

describe("v9 -> v10", () => {
  const sampleAxis: AxisId = { name: "pl7.app/sampleId", type: "String", domain: { run: "r1" } };
  const splitEntry = (label: string) => ({
    type: `split:${canonicalizeJson<AxisId>(sampleAxis)}`,
    label,
    importance: 1_000_000,
  });

  /** A split column's id as `splitByAxes` built it before v10. */
  const oldSplit = (sample: string, extra: SpecOverrides = {}): ColumnUniversalId =>
    createColumnOverriddenId({
      source: createColumnFilteredId({ source: property, axisFilters: [[0, sample]] }),
      specOverrides: {
        domain: { [sampleAxis.name]: sample, ...extra.domain },
        annotations: {
          [Annotation.Trace]: JSON.stringify([
            { type: "import", label: "Import" },
            splitEntry(`Label of ${sample}`),
          ]),
          ...extra.annotations,
        },
      },
    });
  const newSplit = (sample: string): ColumnUniversalId =>
    stringifyColumnSplitId({ source: property, axes: [{ idx: 0, value: sample }] });

  test("an old split id keeps its source and fixed value only", () => {
    expect(upgradeSplitColumnId(oldSplit("s1"))).toBe(newSplit("s1"));
  });

  test("a split over a numeric value is recognized", () => {
    const filter = { source: property, axisFilters: [[0, 7]] satisfies AxisFilterByIdx[] };
    const old = createColumnOverriddenId({
      source: createColumnFilteredId(filter),
      specOverrides: {
        domain: { [sampleAxis.name]: "7" },
        annotations: { [Annotation.Trace]: JSON.stringify([splitEntry("Seven")]) },
      },
    });
    expect(upgradeSplitColumnId(old)).toBe(
      stringifyColumnSplitId({ source: property, axes: [{ idx: 0, value: 7 }] }),
    );
  });

  test("a split whose upstream trace has an entry without a label is rewritten", () => {
    const upstream = { type: "import" };
    const old = createColumnOverriddenId({
      source: createColumnFilteredId({ source: property, axisFilters: [[0, "s1"]] }),
      specOverrides: {
        domain: { [sampleAxis.name]: "s1" },
        annotations: { [Annotation.Trace]: JSON.stringify([upstream, splitEntry("One")]) },
      },
    });
    expect(upgradeSplitColumnId(old)).toBe(newSplit("s1"));
  });

  test.each<SpecOverrides>([
    { domain: { unit: "reads" }, annotations: { [Annotation.Label]: "Reads" } },
    { domain: { unit: "reads" } },
    { annotations: { [Annotation.Label]: "Reads" } },
  ])("overrides a block put on a split column stay: %j", (extra) => {
    expect(upgradeSplitColumnId(oldSplit("s1", extra))).toBe(
      createColumnOverriddenId({ source: newSplit("s1"), specOverrides: extra }),
    );
  });

  test("a split under another layer is rewritten", () => {
    const path = [{ type: "linker" as const, column: linker }];
    expect(upgradeSplitColumnId(createColumnDiscoveredId({ column: oldSplit("s1"), path }))).toBe(
      createColumnDiscoveredId({ column: newSplit("s1"), path }),
    );
    const specOverrides = { annotations: { [Annotation.Label]: "Reads" } };
    const relabeled = (column: ColumnUniversalId) =>
      createColumnOverriddenId({
        source: createColumnDiscoveredId({ column, path }),
        specOverrides,
      });
    expect(upgradeSplitColumnId(relabeled(oldSplit("s1")))).toBe(relabeled(newSplit("s1")));
  });

  test.each<[string, ColumnUniversalId]>([
    ["a leaf", property],
    ["a split in the current form", newSplit("s1")],
    ["a plain filter", createColumnFilteredId({ source: property, axisFilters: [[0, "s1"]] })],
    [
      "an override of a plain filter",
      createColumnOverriddenId({
        source: createColumnFilteredId({ source: property, axisFilters: [[0, "s1"]] }),
        specOverrides: {
          domain: { [sampleAxis.name]: "s1" },
          annotations: {
            [Annotation.Trace]: JSON.stringify([{ type: "import", label: "Import" }]),
          },
        },
      }),
    ],
  ])("%s stays as it is", (_name, id) => {
    expect(upgradeSplitColumnId(id)).toBe(id);
  });

  test("every column id of the state is rewritten", () => {
    const sorting = (id: ColumnUniversalId) => [
      { column: col(id), ascending: true, naAndAbsentAreLeastValues: false },
    ];
    const entry = (splitId: (sample: string) => ColumnUniversalId) => {
      const filtersState: PlDataTableFiltersWithMeta = {
        id: 1,
        type: "and",
        filters: [
          { id: 2, type: "isNA", column: col(splitId("s1")) },
          {
            id: 3,
            type: "not",
            filter: {
              id: 4,
              type: "equalToColumn",
              column: col(property),
              rhs: col(splitId("s2")),
            },
          },
        ],
      };
      return {
        sourceId: '"static"',
        gridState: {
          columnOrder: { orderedColIds: [ROW_NUMBER, colIdJson(splitId("s1"))] },
          sort: { sortModel: [{ colId: colIdJson(splitId("s1")), sort: "asc" as const }] },
          columnVisibility: { hiddenColIds: [colIdJson(splitId("s2"))] },
        },
        sorting: sorting(splitId("s1")),
        hiddenColIds: [col(splitId("s2")), col(property)],
        sheetsState: [],
        filtersState,
        defaultFiltersState: filtersState,
      };
    };
    const pTableParams = { ...createDefaultPTableParams(), sourceId: '"static"' };

    expect(
      upgradePlDataTableStateV2({ version: 9, stateCache: [entry(oldSplit)], pTableParams }),
    ).toEqual({
      version: 10,
      stateCache: [{ ...entry(newSplit), columnChanges: null }],
      pTableParams,
    });
  });

  test("settings kept only in the table parameters are rewritten and adopted", () => {
    const state: PlDataTableStateV2V9 = {
      ...v8(params({ hiddenColIds: [col(oldSplit("s1"))] })),
      version: 9,
    };
    expect(shownEntryOf(state).hiddenColIds).toEqual([col(newSplit("s1"))]);
  });

  test("a filter group the user emptied stays", () => {
    const state: PlDataTableStateV2V9 = {
      ...v8(params({}), [], { id: 1, type: "and", filters: [] }),
      version: 9,
    };
    expect(shownEntryOf(state).filtersState).toEqual({ id: 1, type: "and", filters: [] });
  });

  test("a fresh state is already v10", () => {
    expect(upgradePlDataTableStateV2(undefined).version).toBe(10);
  });
});
