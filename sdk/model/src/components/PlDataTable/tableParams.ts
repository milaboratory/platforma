import type {
  AxisId,
  AxisSpec,
  CanonicalizedJson,
  ColumnUniversalId,
  FilterSpecNode,
  PColumnSpec,
  PTableColumnId,
  PTableSorting,
} from "@milaboratories/pl-model-common";
import {
  canonicalizeJson,
  getAxisId,
  isLabelColumn,
  isLinkerColumn,
  matchAxisId,
  ValueType,
} from "@milaboratories/pl-model-common";
import { isNil } from "es-toolkit";
import { distillFilterSpec } from "../../filters";
import type {
  PlDataTableFilters,
  PlDataTableFiltersWithMeta,
  PlDataTableFilterSpecLeaf,
  PlDataTableSheetState,
  PlDataTableStateV2CacheEntry,
  PlDataTableStateV2Normalized,
} from "./typesV8";

/** What the user set up for the table of the source the UI shows. */
export type PlDataTableUserParams = {
  /** Source the UI shows; `null` until the UI has shown one. */
  sourceId: null | string;
  /** The value picked on each sheet. */
  sheetsState: PlDataTableSheetState[];
  /** The user's own filters without the suppressed ones; `null` when there are none. */
  userFilters: null | PlDataTableFilters;
  /**
   * The user's edit of the default filters: `null` while untouched, so the block's
   * defaults apply, and an empty group once every default is suppressed.
   */
  defaultFilters: null | PlDataTableFilters;
  /** Fast-search text, trimmed; `null` when empty. */
  searchString: null | string;
  /** `null` while untouched, so the block's default sorting applies; `[]` once cleared. */
  sorting: null | PTableSorting[];
} & PlDataTableUserVisibility;

/** What the stored state says about hidden columns, see {@link resolveHiddenColIds}. */
export type PlDataTableUserVisibility = Pick<
  PlDataTableStateV2CacheEntry,
  "hiddenColIds" | "columnChanges"
>;

/** A column the fast search looks into. */
export type PlDataTableSearchColumn = {
  id: PTableColumnId;
  valueType: ValueType;
};

/** A column of the table as the fast search sees it. */
export type PlDataTableSearchCandidate = {
  id: ColumnUniversalId;
  spec: PColumnSpec;
  visibility: "default" | "optional" | "hidden";
};

/** Read the user's settings for the source the stored state points at. */
export function readPlDataTableUserParams(
  state: PlDataTableStateV2Normalized,
): PlDataTableUserParams {
  const sourceId = state.pTableParams.sourceId;
  const entry = findEntry(state, sourceId);
  if (isNil(entry)) {
    return {
      sourceId,
      sheetsState: [],
      userFilters: null,
      defaultFilters: null,
      searchString: null,
      sorting: null,
      hiddenColIds: null,
      columnChanges: null,
    };
  }

  return {
    sourceId,
    sheetsState: entry.sheetsState,
    userFilters: isNil(entry.filtersState)
      ? null
      : distillFilterSpec(stripSuppressedFilters(entry.filtersState)),
    defaultFilters: isNil(entry.defaultFiltersState)
      ? null
      : (distillFilterSpec(stripSuppressedFilters(entry.defaultFiltersState)) ?? emptyGroup()),
    searchString: entry.searchString?.trim() || null,
    sorting: entry.sorting,
    hiddenColIds: entry.hiddenColIds,
    columnChanges: entry.columnChanges ?? null,
  };
}

/** The columns hidden by the user's choice, or by default while the user made none about them. */
export function resolveHiddenColIds(
  optionalColIds: PTableColumnId[],
  { hiddenColIds, columnChanges }: PlDataTableUserVisibility,
): PTableColumnId[] {
  // An entry that a block without type checks wrote may lack the field.
  if (!isNil(hiddenColIds)) {
    return hiddenColIds;
  }
  if (isNil(columnChanges)) {
    return optionalColIds;
  }
  const shown = new Set(columnChanges.shown.map((id) => canonicalizeJson<PTableColumnId>(id)));
  return [
    ...optionalColIds.filter((id) => !shown.has(canonicalizeJson<PTableColumnId>(id))),
    ...columnChanges.hidden,
  ];
}

/** {@link resolveHiddenColIds} for a table whose axes cannot be hidden. */
export function resolveHiddenColumns(
  optionalColumns: ColumnUniversalId[],
  userVisibility: PlDataTableUserVisibility,
): ColumnUniversalId[] {
  return resolveHiddenColIds(
    optionalColumns.map((id) => ({ type: "column", id })),
    userVisibility,
  )
    .map((colId) => (colId.type === "column" ? colId.id : undefined))
    .filter((id) => id !== undefined);
}

/**
 * One filter per sheet, selecting the values picked on it. A sheet that takes
 * all its values filters nothing, and so does one with no value picked: that
 * choice is unfinished, and the UI never saves it but falls back to the
 * sheet's default.
 */
export function createSheetFilters(sheetsState: PlDataTableSheetState[]): PlDataTableFilterNode[] {
  return sheetsState.flatMap((sheet): PlDataTableFilterNode[] => {
    const column: PTableColumnId = { type: "axis", id: sheet.axisId };
    if ("value" in sheet) return [singleValueFilter(column, sheet.value)];
    if ("allValues" in sheet) return [];
    return multiValueFilter(column, sheet.values);
  });
}

/**
 * Whether the sheet shows a single value. Every row then holds the same value
 * of the sheet's axis, so the axis is neither shown nor searched.
 */
export function isSheetFixedToOneValue(sheet: PlDataTableSheetState): boolean {
  return "value" in sheet || ("values" in sheet && sheet.values.length === 1);
}

/**
 * The sorting the table is built with: the block's fixed sorting first, then the
 * rest, which is the user's sorting or the block's default while the user has
 * not sorted. Entries of the rest on a column the fixed sorting already orders
 * by are left out.
 */
export function joinSorting(fixed: PTableSorting[], rest: PTableSorting[]): PTableSorting[] {
  const fixedColumns = new Set(fixed.map((s) => canonicalizeJson<PTableColumnId>(s.column)));
  return [
    ...fixed,
    ...rest.filter((s) => !fixedColumns.has(canonicalizeJson<PTableColumnId>(s.column))),
  ];
}

/**
 * The columns the fast search looks into: the visible ones, and the visible axes
 * except those a sheet fixes to a single value, where every row would match, and
 * those the table shows through their label column, whose raw values are never
 * on screen. The label column of an axis a sheet fixes to a single value is not
 * shown either, for the same reason as the axis. Hidden are columns the block's
 * rules hide, linker columns, and those {@link resolveHiddenColIds} names.
 */
export function collectSearchColumns(params: {
  columns: PlDataTableSearchCandidate[];
  isAxisHidden: (axis: AxisSpec) => boolean;
  /** Axes a sheet fixes to one value */
  sheetAxes: AxisId[];
  userVisibility: PlDataTableUserVisibility;
}): PlDataTableSearchColumn[] {
  const { columns, isAxisHidden, sheetAxes, userVisibility } = params;
  const sheetAxisKeys = new Set(sheetAxes.map(axisKey));
  const labeledAxes = columns
    .filter((column) => isLabelColumn(column.spec))
    .flatMap((column) => column.spec.axesSpec.map(getAxisId));
  const shownAxes = uniqueAxes(columns.flatMap((column) => column.spec.axesSpec)).filter((axis) => {
    const id = getAxisId(axis);
    return (
      !sheetAxisKeys.has(axisKey(id)) &&
      !isAxisHidden(axis) &&
      !labeledAxes.some((labeled) => matchAxisId(labeled, id))
    );
  });
  const shownColumns = columns.filter(
    (column) =>
      column.visibility !== "hidden" &&
      !isLinkerColumn(column.spec) &&
      !(
        isLabelColumn(column.spec) &&
        column.spec.axesSpec.some((axis) => sheetAxisKeys.has(axisKey(getAxisId(axis))))
      ),
  );

  const optionalColIds = shownColumns
    .filter((column) => column.visibility === "optional")
    .map((column): PTableColumnId => ({ type: "column", id: column.id }));
  const hidden = new Set(
    resolveHiddenColIds(optionalColIds, userVisibility).map((id) =>
      canonicalizeJson<PTableColumnId>(id),
    ),
  );

  return [
    ...shownAxes.map((axis): PlDataTableSearchColumn => ({
      id: { type: "axis", id: getAxisId(axis) },
      valueType: axis.type,
    })),
    ...shownColumns.map((column): PlDataTableSearchColumn => ({
      id: { type: "column", id: column.id },
      valueType: column.spec.valueType,
    })),
  ].filter((column) => !hidden.has(canonicalizeJson<PTableColumnId>(column.id)));
}

/**
 * The fast search as a filter: a row matches when any searched column holds the
 * text exactly, or, for a number, holds that number.
 */
export function createSearchFilter(
  searchString: null | string,
  columns: PlDataTableSearchColumn[],
): null | PlDataTableFilters {
  if (isNil(searchString)) return null;
  const number = Number(searchString);
  const isNumber = searchString.length > 0 && Number.isFinite(number);

  const parts = columns.flatMap((c): PlDataTableFilterNode[] => {
    if (c.valueType === ValueType.String) {
      return [{ type: "patternEquals", column: c.id, value: searchString }];
    }
    if (isNumericValueType(c.valueType) && isNumber) {
      return [{ type: "equal", column: c.id, x: number }];
    }
    return [];
  });

  return parts.length === 0 ? null : { type: "or", filters: parts };
}

/** AND of the given filter trees, `null` when none is left. */
export function joinFilters(
  filters: (null | undefined | PlDataTableFilterNode)[],
): null | PlDataTableFilters {
  const operands = filters.flatMap((f): PlDataTableFilterNode[] => {
    if (isNil(f)) return [];
    return f.type === "and" ? f.filters : [f];
  });
  return operands.length === 0 ? null : { type: "and", filters: operands };
}

export type PlDataTableFilterNode = FilterSpecNode<PlDataTableFilterSpecLeaf>;

// Internals

function singleValueFilter(column: PTableColumnId, value: string | number): PlDataTableFilterNode {
  return typeof value === "number"
    ? { type: "equal", column, x: value }
    : { type: "patternEquals", column, value };
}

function multiValueFilter(
  column: PTableColumnId,
  values: (string | number)[],
): PlDataTableFilterNode[] {
  const texts = values.filter((v): v is string => typeof v === "string");
  const parts: PlDataTableFilterNode[] = [
    ...(texts.length > 0 ? [{ type: "inSet" as const, column, value: texts }] : []),
    ...values.flatMap((v): PlDataTableFilterNode[] =>
      typeof v === "number" ? [{ type: "equal", column, x: v }] : [],
    ),
  ];
  return parts.length > 1 ? [{ type: "or", filters: parts }] : parts;
}

function findEntry(
  state: PlDataTableStateV2Normalized,
  sourceId: null | string,
): undefined | PlDataTableStateV2CacheEntry {
  if (isNil(sourceId)) return undefined;
  return state.stateCache.find((entry) => entry.sourceId === sourceId);
}

function stripSuppressedFilters(node: PlDataTableFiltersWithMeta): PlDataTableFiltersWithMeta {
  return {
    ...node,
    filters: node.filters
      .filter((child) => !("isSuppressed" in child && child.isSuppressed === true))
      .map((child) =>
        (child.type === "and" || child.type === "or") && "filters" in child
          ? stripSuppressedFilters(child)
          : child,
      ),
  };
}

function emptyGroup(): PlDataTableFilters {
  return { type: "and", filters: [] };
}

function isNumericValueType(valueType: ValueType): boolean {
  return (
    valueType === ValueType.Int ||
    valueType === ValueType.Long ||
    valueType === ValueType.Float ||
    valueType === ValueType.Double
  );
}

function axisKey(axisId: AxisId): CanonicalizedJson<AxisId> {
  return canonicalizeJson<AxisId>(axisId);
}

function uniqueAxes(axes: AxisSpec[]): AxisSpec[] {
  const seen = new Set<CanonicalizedJson<AxisId>>();
  return axes.filter((axis) => {
    const key = axisKey(getAxisId(axis));
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
