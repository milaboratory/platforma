import { describe, expect, it } from "vitest";
import type {
  ColumnUniversalId,
  PTableColumnId,
  PTableSorting,
  PlDataTableGridStateCore,
  PlTableColumnIdJson,
} from "@platforma-sdk/model";
import type { DefaultColumnLayout } from "./column-changes";
import type { PlDataTableGridFields } from "./grid-state";
import {
  UNTOUCHED_GRID_FIELDS,
  convertAgSortingToPTableSorting,
  createGridRestoreState,
  isStoredStateApplied,
  readGridReport,
} from "./grid-state";

const colA = '{"id":"a","type":"column"}' as PlTableColumnIdJson;
const colB = '{"id":"b","type":"column"}' as PlTableColumnIdJson;
const dropped = '{"id":"gone","type":"column"}' as PlTableColumnIdJson;

const grid = new Set<PlTableColumnIdJson>([colA, colB]);
const noColumns = new Set<PlTableColumnIdJson>();

const columnA: PTableColumnId = { type: "column", id: "a" as ColumnUniversalId };
const columnB: PTableColumnId = { type: "column", id: "b" as ColumnUniversalId };
const defaults: DefaultColumnLayout = { order: [colA, colB], hidden: [colB], locked: noColumns };

const order = (...ids: PlTableColumnIdJson[]): PlDataTableGridStateCore => ({
  columnOrder: { orderedColIds: ids },
});
const hidden = (...ids: PlTableColumnIdJson[]): PlDataTableGridStateCore => ({
  columnVisibility: { hiddenColIds: ids },
});
const ascendingBy = (column: PTableColumnId): PTableSorting => ({
  column,
  ascending: true,
  naAndAbsentAreLeastValues: true,
});
const sorted = (id: PlTableColumnIdJson): PlDataTableGridStateCore => ({
  sort: { sortModel: [{ colId: id, sort: "asc" }] },
});

describe("isStoredStateApplied", () => {
  // Every case below is one a rebuild could not satisfy, so counting it as a
  // disagreement makes the reload watch rebuild the grid forever.
  describe("does not ask for what a rebuild cannot deliver", () => {
    it("ignores a field the stored state says nothing about", () => {
      expect(
        isStoredStateApplied(hidden(colA), { ...hidden(colA), ...order(colA, colB) }, grid),
      ).toBe(true);
    });

    it("ignores a column order naming a column the grid no longer has", () => {
      expect(isStoredStateApplied(order(colA, dropped, colB), order(colA, colB), grid)).toBe(true);
    });

    it("ignores a hidden column the grid no longer has", () => {
      expect(isStoredStateApplied(hidden(colA, dropped), hidden(colA), grid)).toBe(true);
    });

    it("ignores a sort on a column the grid no longer has", () => {
      expect(isStoredStateApplied(sorted(dropped), {}, grid)).toBe(true);
    });

    it("asks for nothing while the grid has no columns at all", () => {
      expect(isStoredStateApplied({ ...order(colA, colB), ...hidden(colA) }, {}, noColumns)).toBe(
        true,
      );
    });

    it("asks for nothing when the stored state is empty", () => {
      expect(isStoredStateApplied({}, order(colA), grid)).toBe(true);
    });
  });

  describe("still asks for what a rebuild can deliver", () => {
    it("reloads for a different hidden set", () => {
      expect(isStoredStateApplied(hidden(colA), hidden(colB), grid)).toBe(false);
    });

    it("reloads for a different order of columns it knows", () => {
      expect(isStoredStateApplied(order(colA, colB), order(colB, colA), grid)).toBe(false);
    });

    it("reloads for a different sort", () => {
      expect(isStoredStateApplied(sorted(colA), sorted(colB), grid)).toBe(false);
    });

    it("ignores where the grid puts columns the stored order does not mention", () => {
      expect(isStoredStateApplied(order(colA, colB), order(colA, dropped, colB), grid)).toBe(true);
    });
  });

  describe("an explicitly cleared stored state is an opinion, not silence", () => {
    it("reloads when the stored state cleared the sorting and the grid is still sorted", () => {
      expect(isStoredStateApplied({ sort: { sortModel: [] } }, sorted(colA), grid)).toBe(false);
    });

    it("reloads when the stored state shows every column and the grid still hides one", () => {
      expect(isStoredStateApplied(hidden(), hidden(colA), grid)).toBe(false);
    });
  });

  describe("treats a state the grid reported as absent or empty alike", () => {
    it("for columnVisibility", () => {
      expect(isStoredStateApplied(hidden(), { columnVisibility: undefined }, grid)).toBe(true);
    });

    it("for sort", () => {
      expect(isStoredStateApplied({ sort: { sortModel: [] } }, { sort: undefined }, grid)).toBe(
        true,
      );
    });
  });
});

describe("readGridReport", () => {
  const readReport = (reported: PlDataTableGridStateCore, previous: PlDataTableGridFields) =>
    readGridReport(reported, { previous, defaults });

  it("stores nothing for a report of the default layout", () => {
    const reported = { ...order(colA, colB), ...hidden(colB) };
    expect(readReport(reported, UNTOUCHED_GRID_FIELDS)).toEqual(UNTOUCHED_GRID_FIELDS);
  });

  it("reads a missing sort as untouched until the user has sorted, and as cleared after", () => {
    const sortingA = [ascendingBy(columnA)];
    expect(readReport(order(colA, colB), UNTOUCHED_GRID_FIELDS).sorting).toBeNull();
    expect(
      readReport(order(colA, colB), { ...UNTOUCHED_GRID_FIELDS, sorting: [] }).sorting,
    ).toEqual([]);
    expect(
      readReport(order(colA, colB), { ...UNTOUCHED_GRID_FIELDS, sorting: sortingA }).sorting,
    ).toEqual([]);
  });

  it("keeps a sorting on columns the grid lacks, so it applies again when they come back", () => {
    const sortingGone = [ascendingBy({ type: "column", id: "gone" as ColumnUniversalId })];
    const previous = { ...UNTOUCHED_GRID_FIELDS, sorting: sortingGone };
    expect(readReport(order(colA, colB), previous).sorting).toEqual(sortingGone);
    expect(readReport({}, previous).sorting).toEqual(sortingGone);
  });

  it("keeps a sorting on a column the grid lacks at its priority next to the reported sort", () => {
    const gone = ascendingBy({ type: "column", id: "gone" as ColumnUniversalId });
    const previous = { ...UNTOUCHED_GRID_FIELDS, sorting: [gone, ascendingBy(columnA)] };
    const reported = { ...order(colA, colB), ...sorted(colB) };
    expect(readReport(reported, previous).sorting).toEqual([gone, ascendingBy(columnB)]);
    expect(readReport(order(colA, colB), previous).sorting).toEqual([gone]);
  });

  it("reads a missing visibility as every column shown", () => {
    expect(readReport(order(colA, colB), UNTOUCHED_GRID_FIELDS).columnChanges).toEqual({
      shown: [columnB],
      hidden: [],
      moved: [],
    });
  });

  it("keeps the stored changes when the report comes from a grid without columns", () => {
    const columnChanges = { shown: [columnB], hidden: [], moved: [] };
    expect(readReport({}, { ...UNTOUCHED_GRID_FIELDS, columnChanges }).columnChanges).toEqual(
      columnChanges,
    );
  });

  it("turns the full lists of an earlier version into changes", () => {
    const stored = {
      ...UNTOUCHED_GRID_FIELDS,
      gridState: { ...order(colA, colB), ...hidden(colA, colB) },
      hiddenColIds: [columnA, columnB],
    };
    const reported = { ...order(colA, colB), ...hidden(colA, colB) };
    expect(readReport(reported, stored)).toEqual({
      ...UNTOUCHED_GRID_FIELDS,
      columnChanges: { shown: [], hidden: [columnA], moved: [] },
    });
  });

  it("takes the reported sorting as it is", () => {
    const reported: PlDataTableGridStateCore = {
      sort: { sortModel: [{ colId: colA, sort: "desc" }] },
    };
    expect(readReport(reported, UNTOUCHED_GRID_FIELDS).sorting).toEqual([
      { column: columnA, ascending: false, naAndAbsentAreLeastValues: false },
    ]);
  });
});

describe("createGridRestoreState", () => {
  it("spells out the whole layout and a cleared sorting", () => {
    const columnChanges = {
      shown: [columnB],
      hidden: [],
      moved: [{ column: columnB, after: null }],
    };
    expect(
      createGridRestoreState({ ...UNTOUCHED_GRID_FIELDS, sorting: [], columnChanges }, defaults),
    ).toEqual({ ...order(colB, colA), ...hidden(), sort: { sortModel: [] } });
  });

  it("restores only the sorting while the grid has no columns", () => {
    const sorting = [{ column: columnA, ascending: false, naAndAbsentAreLeastValues: false }];
    expect(createGridRestoreState({ ...UNTOUCHED_GRID_FIELDS, sorting }, null)).toEqual({
      sort: { sortModel: [{ colId: colA, sort: "desc" }] },
    });
    expect(createGridRestoreState(UNTOUCHED_GRID_FIELDS, null)).toEqual({});
  });

  it("makes a grid still sorted elsewhere drop the sorting the user cleared", () => {
    const restore = createGridRestoreState({ ...UNTOUCHED_GRID_FIELDS, sorting: [] }, defaults);
    expect(isStoredStateApplied(restore, sorted(colA), grid)).toBe(false);
  });
});

describe("convertAgSortingToPTableSorting", () => {
  it("takes NA and absent values as the least ones only when ascending", () => {
    const column = { type: "column", id: "a" as ColumnUniversalId } as const;
    expect(
      convertAgSortingToPTableSorting({
        sortModel: [
          { colId: colA, sort: "asc" },
          { colId: colA, sort: "desc" },
        ],
      }),
    ).toEqual([
      { column, ascending: true, naAndAbsentAreLeastValues: true },
      { column, ascending: false, naAndAbsentAreLeastValues: false },
    ]);
  });
});
