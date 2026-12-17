import { isJsonEqual } from "@milaboratories/helpers";
import {
  canonicalizeJson,
  parseJson,
  type PlDataTableGridStateCore,
  type PlDataTableStateV2CacheEntry,
  type PlTableColumnIdJson,
  type PTableColumnId,
  type PTableSorting,
} from "@platforma-sdk/model";
import { isNil } from "es-toolkit";
import type { DefaultColumnLayout, StoredColumnFields } from "./column-changes";
import { diffColumnLayout, readColumnChanges, readColumnLayout } from "./column-changes";

/** The fields of a cache entry that the grid's state report determines. */
export type PlDataTableGridFields = StoredColumnFields &
  Pick<PlDataTableStateV2CacheEntry, "sorting">;

/** The fields of a source whose table the user did not sort or arrange. */
export const UNTOUCHED_GRID_FIELDS: PlDataTableGridFields = {
  gridState: {},
  sorting: null,
  hiddenColIds: null,
  columnChanges: null,
};

/**
 * Read what a grid state report means for the entry of the source the grid
 * shows: its sorting, and how its columns differ from the default layout.
 *
 * AG Grid leaves out what carries no information. The grid reports the sorting of
 * its own columns, and no `sort` means "cleared". A stored sorting entry of a column
 * the grid lacks stays at its priority, so it applies again when the column comes
 * back, and an untouched sorting keeps the block's default. No `columnVisibility`
 * means that every column is shown. No
 * `columnOrder` means that the grid does not have its columns yet, so the report
 * says nothing about them.
 */
export function readGridReport(
  reported: PlDataTableGridStateCore,
  { previous, defaults }: { previous: PlDataTableGridFields; defaults: DefaultColumnLayout },
): PlDataTableGridFields {
  const previousChanges = readColumnChanges(defaults, previous);
  return {
    gridState: {},
    sorting: readSorting(),
    hiddenColIds: null,
    columnChanges: isNil(reported.columnOrder)
      ? previousChanges
      : diffColumnLayout({
          defaults,
          layout: {
            order: reported.columnOrder.orderedColIds,
            hidden: reported.columnVisibility?.hiddenColIds ?? [],
          },
          previous: previousChanges,
        }),
  };

  function readSorting(): null | PTableSorting[] {
    const reportedSorting = isNil(reported.sort)
      ? null
      : convertAgSortingToPTableSorting(reported.sort);
    if (isNil(previous.sorting) || isNil(reported.columnOrder)) {
      return reportedSorting ?? previous.sorting;
    }
    const gridColIds = new Set(reported.columnOrder.orderedColIds);
    return previous.sorting
      .map((entry, priority) => ({ entry, priority }))
      .filter(({ entry }) => !gridColIds.has(convertPTableSortingToAgSortItem(entry).colId))
      .reduce(
        (sorting, { entry, priority }) => sorting.toSpliced(priority, 0, entry),
        reportedSorting ?? [],
      );
  }
}

/**
 * The state to restore the grid from. It spells out a cleared sorting and an
 * all-shown column set, which AG Grid omits from its reports: without them, a
 * grid still showing an older choice, such as one open in another view, would
 * keep it and report it back. Without `defaults` the grid has no columns to
 * arrange, and only the sorting is restored.
 */
export function createGridRestoreState(
  fields: PlDataTableGridFields,
  defaults: null | DefaultColumnLayout,
): PlDataTableGridStateCore {
  const { gridState, sorting } = fields;
  const sortModel = gridState.sort?.sortModel ?? sorting?.map(convertPTableSortingToAgSortItem);
  const layout = defaults === null ? null : readColumnLayout(defaults, fields);
  return {
    ...(sortModel !== undefined && { sort: { sortModel } }),
    ...(layout !== null && {
      columnOrder: { orderedColIds: layout.order },
      columnVisibility: { hiddenColIds: layout.hidden },
    }),
  };
}

/** AG Grid's sort model as table sorting; the least values are the NA ones when ascending. */
export function convertAgSortingToPTableSorting(
  sort: NonNullable<PlDataTableGridStateCore["sort"]>,
): PTableSorting[] {
  return sort.sortModel.map((item) => ({
    column: parseJson<PTableColumnId>(item.colId),
    ascending: item.sort === "asc",
    naAndAbsentAreLeastValues: item.sort === "asc",
  }));
}

/**
 * Whether the grid already shows everything the stored state asks for that it
 * could possibly show.
 *
 * The answer decides whether to destroy and rebuild the grid around the stored
 * state, so it must only ever ask for things a rebuild can deliver. Two kinds of
 * request cannot be delivered, and asking anyway is how this comparison became an
 * engine for endless rebuilds:
 *
 * - a field the stored state does not express. AG Grid always reports its whole
 *   state, and a state saved while the grid had no columns carries no
 *   `columnOrder` at all; demanding equality there asks the grid to unreport
 *   something.
 * - an id the grid does not have. State outlives column sets — a sort on a
 *   column a later run dropped, hidden ids saved against different columns — and
 *   no rebuild brings those columns back.
 *
 * Both are dropped before comparing rather than guarded against afterwards.
 */
export function isStoredStateApplied(
  desired: PlDataTableGridStateCore,
  actual: PlDataTableGridStateCore,
  gridColIds: ReadonlySet<PlTableColumnIdJson>,
): boolean {
  const {
    orderedColIds: desiredOrder,
    hiddenColIds: desiredHidden,
    sortModel: desiredSort,
  } = dropColumnsTheGridDoesNotHave(desired, gridColIds);
  const {
    orderedColIds: actualOrder,
    hiddenColIds: actualHidden,
    sortModel: actualSort,
  } = normalizeReportedState(actual);

  if (desiredHidden !== undefined && !isJsonEqual(desiredHidden, actualHidden)) return false;

  if (desiredSort !== undefined && !isJsonEqual(desiredSort, actualSort)) return false;

  if (desiredOrder !== undefined) {
    // Only the relative order of the columns it names: the grid may hold others,
    // and where it puts them is not being asked about.
    const desiredColumns = new Set(desiredOrder);
    const actualOrderOfThose = actualOrder.filter((id) => desiredColumns.has(id));
    if (!isJsonEqual(desiredOrder, actualOrderOfThose)) return false;
  }

  return true;
}

/**
 * Read a state the grid reported the way the grid means it.
 *
 * AG Grid leaves out what carries no information — no `sort` while nothing is
 * sorted, no `columnVisibility` while every column is shown — so absent and
 * empty mean the same thing coming from it, and hidden ids arrive in whatever
 * order it happens to hold them.
 *
 * The stored state is deliberately NOT read this way: there an empty list is the
 * user having cleared the sorting or shown every column, and the grid has to be
 * made to match it.
 */
function normalizeReportedState(state: PlDataTableGridStateCore) {
  return {
    orderedColIds: state.columnOrder?.orderedColIds ?? [],
    hiddenColIds: sortIds(state.columnVisibility?.hiddenColIds ?? []),
    sortModel: state.sort?.sortModel ?? [],
  };
}

/**
 * Strike out every column the stored state names that the grid does not have, so
 * what is left is what the grid can still be asked about.
 */
function dropColumnsTheGridDoesNotHave(
  state: PlDataTableGridStateCore,
  gridColIds: ReadonlySet<PlTableColumnIdJson>,
) {
  const inGrid = (id: PlTableColumnIdJson) => gridColIds.has(id);
  const hidden = keepColumnsInGrid(state.columnVisibility?.hiddenColIds, inGrid);
  return {
    orderedColIds: keepColumnsInGrid(state.columnOrder?.orderedColIds, inGrid),
    hiddenColIds: hidden && sortIds(hidden),
    sortModel: keepColumnsInGrid(state.sort?.sortModel, (item) => inGrid(item.colId)),
  };
}

/**
 * The entries naming a column the grid has, or `undefined` when there is nothing
 * left to ask about: either the field was never expressed, or every column it
 * named is gone and no rebuild brings those back. An explicitly empty list is an
 * opinion — "sorted by nothing", "every column visible" — and survives as one.
 */
function keepColumnsInGrid<T>(
  entries: T[] | undefined,
  inGrid: (entry: T) => boolean,
): T[] | undefined {
  if (entries === undefined) return undefined;
  const kept = entries.filter(inGrid);
  if (entries.length > 0 && kept.length === 0) return undefined;
  return kept;
}

/** Hidden columns are a set; put them in one order so either side compares alike. */
function sortIds(ids: PlTableColumnIdJson[]): PlTableColumnIdJson[] {
  return [...ids].sort();
}

function convertPTableSortingToAgSortItem(
  sorting: PTableSorting,
): NonNullable<PlDataTableGridStateCore["sort"]>["sortModel"][number] {
  return {
    colId: canonicalizeJson<PTableColumnId>(sorting.column),
    sort: sorting.ascending ? "asc" : "desc",
  };
}
