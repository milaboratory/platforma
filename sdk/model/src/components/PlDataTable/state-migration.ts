import type {
  AxisId,
  AxisQualification,
  CanonicalizedJson,
  ColumnOverriddenKey,
  ColumnUniversalId,
  Metadata,
  PObjectId,
  PTableColumnId,
  PTableColumnSpec,
  PTableRecordFilter,
  PTableSorting,
  SpecOverrides,
} from "@milaboratories/pl-model-common";
import {
  Annotation,
  SPLIT_TRACE_TYPE_PREFIX,
  canonicalizeJson,
  createColumnOverriddenId,
  getPTableColumnId,
  isColumnDiscoveredKey,
  isColumnFilteredKey,
  isColumnOverriddenKey,
  isColumnUniversalKey,
  isEmptySpecDelta,
  parseColumnIdSafely,
  parseJsonSafely,
  stringifyColumnDiscoveredId,
  stringifyColumnFilteredId,
  stringifyColumnSplitId,
} from "@milaboratories/pl-model-common";
import { isNil, omit } from "es-toolkit";
import { distillFilterSpec } from "../../filters";
import type { PlDataTableFilterState, PlTableFilter } from "./typesV4";
import type {
  PlDataTableFilters,
  PlDataTableFiltersWithMeta,
  PlDataTableGridStateCore,
  PlDataTableStateV2CacheEntry,
  PlDataTableStateV2Normalized,
  PlTableColumnIdJson as PlTableColumnIdJsonV8,
  PTableParamsV2,
} from "./typesV8";
import type {
  PlDataTableFilters as PlDataTableFiltersV7,
  PlDataTableFiltersWithMeta as PlDataTableFiltersWithMetaV7,
  PlDataTableGridStateCore as PlDataTableGridStateCoreV7,
  PlDataTableSheetState as PlDataTableSheetStateV7,
  PlDataTableStateV2CacheEntry as PlDataTableStateV2V7CacheEntry,
  PlDataTableStateV2Normalized as PlDataTableStateV2V7,
  PlTableColumnIdJson,
  PTableParamsV2 as PTableParamsV2V7,
} from "./typesV7";
import type {
  PlDataTableGridStateV6,
  PlDataTableStateV2V6,
  PlDataTableStateV2V6CacheEntry,
  PlDataTableV6ColIdJson,
} from "./typesV6";
import type {
  PlDataTableGridStateV5,
  PlDataTableV5ColIdJson,
  PlDataTableV5ColIdWrapper,
} from "./typesV5";

/**
 * PlDataTableV2 persisted state
 */
export type PlDataTableStateV2 =
  // Old versions of the state
  | {
      // no version
      gridState: {
        columnOrder?: {
          orderedColIds: CanonicalizedJson<PTableColumnSpec>[];
        };
        sort?: {
          sortModel: {
            colId: CanonicalizedJson<PTableColumnSpec>;
            sort: "asc" | "desc";
          }[];
        };
        columnVisibility?: {
          hiddenColIds: CanonicalizedJson<PTableColumnSpec>[];
        };
        sourceId?: string;
        sheets?: Record<CanonicalizedJson<AxisId>, string | number>;
      };
      pTableParams?: {
        sorting?: PTableSorting[];
        filters?: PTableRecordFilter[];
      };
    }
  | {
      version: 2;
      stateCache: {
        sourceId: string;
        gridState: {
          columnOrder?: {
            orderedColIds: CanonicalizedJson<PTableColumnSpec>[];
          };
          sort?: {
            sortModel: {
              colId: CanonicalizedJson<PTableColumnSpec>;
              sort: "asc" | "desc";
            }[];
          };
          columnVisibility?: {
            hiddenColIds: CanonicalizedJson<PTableColumnSpec>[];
          };
        };
        sheetsState: PlDataTableSheetStateV7[];
      }[];
      pTableParams: {
        hiddenColIds: PObjectId[] | null;
        filters: PTableRecordFilter[];
        sorting: PTableSorting[];
      };
    }
  | {
      version: 3;
      stateCache: {
        sourceId: string;
        gridState: {
          columnOrder?: {
            orderedColIds: CanonicalizedJson<PTableColumnSpec>[];
          };
          sort?: {
            sortModel: {
              colId: CanonicalizedJson<PTableColumnSpec>;
              sort: "asc" | "desc";
            }[];
          };
          columnVisibility?: {
            hiddenColIds: CanonicalizedJson<PTableColumnSpec>[];
          };
        };
        sheetsState: PlDataTableSheetStateV7[];
        filtersState: PlDataTableFilterState[];
      }[];
      pTableParams: PTableParamsV2V7;
    }
  | {
      version: 4;
      stateCache: {
        sourceId: string;
        gridState: PlDataTableGridStateV6;
        sheetsState: PlDataTableSheetStateV7[];
        filtersState: PlDataTableFilterState[];
      }[];
      /** Old format; only fields used in migration are typed */
      pTableParams: {
        sourceId: string | null;
        hiddenColIds: PObjectId[] | null;
        sorting: PTableSorting[];
      };
    }
  // v5 stored colIds as `{source, labeled}` wrappers; only the gridState shape differs.
  | {
      version: 5;
      stateCache: {
        sourceId: string;
        gridState: PlDataTableGridStateV5;
        sheetsState: PlDataTableSheetStateV7[];
        filtersState: null | PlDataTableFiltersWithMetaV7;
        defaultFiltersState: null | PlDataTableFiltersWithMetaV7;
        searchString?: string;
      }[];
      pTableParams: PTableParamsV2V7;
    }
  // v6 stored colIds as canonicalized full `PTableColumnSpec` (including
  // annotations + `pl7.app/trace`). v7 strips down to `PTableColumnId`.
  | PlDataTableStateV2V6
  // v7 still had filter leaves serialised as `CanonicalizedJson<PTableColumnId>`
  // strings and `sorting: []` for the "untouched" case.
  | PlDataTableStateV2V7
  // v8 may still hold column ids written before the column-access rework (see
  // `upgradeLegacyColumnId`).
  | PlDataTableStateV2V8
  // v9 may still name split columns with their label and trace in the id (see
  // `upgradeSplitColumnId`), and, as stored before the model read the source's
  // entry itself, hold that entry's settings also translated into pTableParams.
  | PlDataTableStateV2V9
  // Normalized state
  | PlDataTableStateV2Normalized;

/** v8 state: column ids not yet checked for the pre-rework form. */
export type PlDataTableStateV2V8 = StoredStateV8<8>;

/** v9 state: ids of split columns not yet checked for the form with a label and trace. */
export type PlDataTableStateV2V9 = StoredStateV8<9>;

/**
 * The v8 shape as SDK versions before the model read the source's entry itself
 * stored it: `pTableParams` also holds that entry's settings as table parameters.
 */
type StoredStateV8<V extends 8 | 9> = {
  version: V;
  stateCache: StoredCacheEntry[];
  pTableParams: StoredPTableParams;
};

type StoredPTableParams =
  | {
      sourceId: null;
      hiddenColIds: null;
      sorting: null;
      filters: null;
      defaultFilters: null;
    }
  | {
      sourceId: string;
      hiddenColIds: null | PTableColumnId[];
      sorting: null | PTableSorting[];
      filters: null | PlDataTableFilters;
      defaultFilters: null | PlDataTableFilters;
    };

/** Upgrade PlDataTableStateV2 to the latest version */
export function upgradePlDataTableStateV2(
  state: PlDataTableStateV2 | undefined,
): PlDataTableStateV2Normalized {
  // Block just added, had no state, model started earlier than the UI
  if (!state) {
    return createPlDataTableStateV2();
  }
  // v1 -> v2
  if (!("version" in state)) {
    // Non upgradeable as sourceId calculation algorithm has changed, resetting state to default
    state = createPlDataTableStateV2();
  }
  // v2 -> v3
  if (state.version === 2) {
    state = {
      version: 3,
      stateCache: state.stateCache.map((entry) => ({
        ...entry,
        filtersState: [],
      })),
      pTableParams: createDefaultPTableParamsV7(),
    };
  }
  // v3 -> v4
  if (state.version === 3) {
    // Non upgradeable as column ids calculation algorithm has changed, resetting state to default
    state = createPlDataTableStateV2();
  }
  // v4 -> v6: migrate per-column filters to tree-based format (skips v5).
  // v4 gridState already used bare PTableColumnSpec colIds, so we jump
  // straight to v6 without going through the v5 wrapper format.
  if (state.version === 4) {
    state = migrateV4toV6(state);
  }
  // v5 -> v6: unwrap `{source, labeled}` colIds in gridState.
  if (state.version === 5) {
    state = migrateV5toV6(state);
  }
  // v6 -> v7: shrink colIds from full PTableColumnSpec to PTableColumnId.
  if (state.version === 6) {
    state = migrateV6toV7(state);
  }
  // v7 -> v8: parse CanonicalizedJson<PTableColumnId> filter leaves into object
  // form; translate `sorting: []` into `sorting: null`.
  if (state.version === 7) {
    state = migrateV7toV8(state);
  }
  // v8 -> v9: rewrite column ids written before the column-access rework.
  if (state.version === 8) {
    state = migrateV8toV9(state);
  }
  // v9 -> v10: shorten the ids of split columns; move the settings kept in
  // pTableParams into the entry of their source.
  if (state.version === 9) {
    state = adoptLegacyTableParams(upgradeStateColumnIds(state, upgradeSplitColumnId));
  }
  return state;
}

/**
 * Earlier SDK versions kept the sorting and hidden columns of the source on
 * screen only in `pTableParams`, next to the pointer to that source. They move
 * into that source's entry, other entries start untouched, and `pTableParams`
 * keeps only the pointer.
 */
function adoptLegacyTableParams(
  state: Pick<PlDataTableStateV2V9, "stateCache" | "pTableParams">,
): PlDataTableStateV2Normalized {
  const legacy = state.pTableParams;
  return {
    version: 10,
    stateCache: state.stateCache.map((entry) => {
      const isShown = entry.sourceId === legacy.sourceId;
      return {
        ...entry,
        sorting: entry.sorting !== undefined ? entry.sorting : isShown ? legacy.sorting : null,
        hiddenColIds:
          entry.hiddenColIds !== undefined
            ? entry.hiddenColIds
            : isShown
              ? legacy.hiddenColIds
              : null,
        columnChanges: null,
      };
    }),
    pTableParams: { ...createDefaultPTableParams(), sourceId: legacy.sourceId },
  };
}

/** A cache entry as stored before v10, possibly by an SDK version without the sorting fields. */
type StoredCacheEntry = Omit<
  PlDataTableStateV2CacheEntry,
  "sorting" | "hiddenColIds" | "columnChanges"
> &
  Partial<Pick<PlDataTableStateV2CacheEntry, "sorting" | "hiddenColIds">>;

/** Migrate v5 to v6: unwrap `{source, labeled}` colIds in gridState. */
function migrateV5toV6(state: Extract<PlDataTableStateV2, { version: 5 }>): PlDataTableStateV2V6 {
  // pTableParams reset: v5 stored ColumnDiscoveredId-based hiddenColIds with
  // empty-array fields (e.g. `{column, path: [], columnQualifications: [], ...}`).
  // v6 distills empty fields, so the same logical column serialises differently
  // and lookups would silently miss every previously-hidden discovered column.
  // gridState colIds are derived from PTableColumnSpec and unaffected.
  return {
    version: 6,
    stateCache: state.stateCache.map((entry) => ({
      ...entry,
      gridState: unwrapV5GridState(entry.gridState),
    })),
    pTableParams: createDefaultPTableParamsV7(),
  };
}

/** Convert v5 wrapped colId JSON to bare PTableColumnSpec JSON, taking `.source`.
 * gridState colIds may include the row-number sentinel (a JSON-stringified
 * literal, not a wrapped spec) — those pass through unchanged. */
function unwrapV5ColId(json: string): string {
  const parsed: unknown = parseJsonSafely(json as CanonicalizedJson<unknown>);
  return !isNil(parsed) && typeof parsed === "object" && "source" in parsed
    ? canonicalizeJson((parsed as PlDataTableV5ColIdWrapper).source)
    : json;
}

function unwrapV5GridState(gridState: PlDataTableGridStateV5): PlDataTableGridStateV6 {
  const unwrapAs = (json: PlDataTableV5ColIdJson) => unwrapV5ColId(json) as PlDataTableV6ColIdJson;
  return {
    columnOrder: gridState.columnOrder
      ? { orderedColIds: gridState.columnOrder.orderedColIds.map(unwrapAs) }
      : undefined,
    sort: gridState.sort
      ? {
          sortModel: gridState.sort.sortModel.map((s) => ({
            colId: unwrapAs(s.colId),
            sort: s.sort,
          })),
        }
      : undefined,
    columnVisibility: gridState.columnVisibility
      ? { hiddenColIds: gridState.columnVisibility.hiddenColIds.map(unwrapAs) }
      : undefined,
  };
}

/** Migrate v6 to v7: rewrite each colId from a full PTableColumnSpec to its
 * compact PTableColumnId (drops annotations/spec body, ~16× smaller per column). */
function migrateV6toV7(state: PlDataTableStateV2V6): PlDataTableStateV2V7 {
  return {
    version: 7,
    stateCache: state.stateCache.map((entry): PlDataTableStateV2V7CacheEntry => ({
      ...entry,
      gridState: shrinkV6GridState(entry.gridState),
    })),
    pTableParams: state.pTableParams,
  };
}

/** Convert a v6 fat colId (canonicalized PTableColumnSpec) to a v7 compact colId
 * (canonicalized PTableColumnId). The row-number sentinel is a string literal,
 * not a spec — pass it through unchanged. */
function shrinkV6ColId(json: PlDataTableV6ColIdJson): PlTableColumnIdJson {
  const parsed: unknown = parseJsonSafely(json);
  if (!isNil(parsed) && typeof parsed === "object" && "type" in parsed && "id" in parsed) {
    return canonicalizeJson(getPTableColumnId(parsed as PTableColumnSpec));
  }
  return json as unknown as PlTableColumnIdJson;
}

function shrinkV6GridState(gridState: PlDataTableGridStateV6): PlDataTableGridStateCoreV7 {
  return {
    columnOrder: gridState.columnOrder
      ? { orderedColIds: gridState.columnOrder.orderedColIds.map(shrinkV6ColId) }
      : undefined,
    sort: gridState.sort
      ? {
          sortModel: gridState.sort.sortModel.map((s) => ({
            colId: shrinkV6ColId(s.colId),
            sort: s.sort,
          })),
        }
      : undefined,
    columnVisibility: gridState.columnVisibility
      ? { hiddenColIds: gridState.columnVisibility.hiddenColIds.map(shrinkV6ColId) }
      : undefined,
  };
}

/** Migrate v4 state to v6: convert per-column filters to tree-based format (skips v5). */
function migrateV4toV6(state: Extract<PlDataTableStateV2, { version: 4 }>): PlDataTableStateV2V6 {
  let idCounter = 0;
  const nextId = () => ++idCounter;

  const migratedCache: PlDataTableStateV2V6CacheEntry[] = state.stateCache.map((entry) => {
    const leaves: PlDataTableFiltersWithMetaV7["filters"] = [];
    for (const f of entry.filtersState) {
      if (f.filter !== null && !f.filter.disabled) {
        leaves.push(migrateTableFilter(canonicalizeJson(f.id), f.filter.value, nextId));
      }
    }
    const filtersState: PlDataTableFiltersWithMetaV7 | null =
      leaves.length > 0 ? { id: nextId(), type: "and", filters: leaves } : null;

    return {
      sourceId: entry.sourceId,
      gridState: entry.gridState,
      sheetsState: entry.sheetsState,
      filtersState,
      defaultFiltersState: null,
    };
  });

  const oldSourceId = state.pTableParams.sourceId;
  const currentCache = oldSourceId
    ? migratedCache.find((e) => e.sourceId === oldSourceId)
    : undefined;

  return {
    version: 6,
    stateCache: migratedCache,
    pTableParams:
      currentCache && oldSourceId
        ? {
            sourceId: oldSourceId,
            hiddenColIds:
              state.pTableParams.hiddenColIds?.map((id) => ({ type: "column" as const, id })) ??
              null,
            filters: distillFilterSpec(currentCache.filtersState),
            defaultFilters: null,
            sorting: state.pTableParams.sorting,
          }
        : createDefaultPTableParamsV7(),
  };
}

/** Migrate a single per-column PlTableFilter to a v7-form tree node (legacy
 *  string column ids). v7 → v8 later converts these to object form. */
function migrateTableFilter(
  column: CanonicalizedJson<PTableColumnId>,
  filter: PlTableFilter,
  nextId: () => number,
): PlDataTableFiltersWithMetaV7["filters"][number] {
  const id = nextId();
  switch (filter.type) {
    case "isNA":
      return { id, type: "isNA", column };
    case "isNotNA":
      return { id, type: "isNotNA", column };
    case "number_equals":
      return { id, type: "equal", column, x: filter.reference };
    case "number_notEquals":
      return { id, type: "notEqual", column, x: filter.reference };
    case "number_greaterThan":
      return { id, type: "greaterThan", column, x: filter.reference };
    case "number_greaterThanOrEqualTo":
      return { id, type: "greaterThanOrEqual", column, x: filter.reference };
    case "number_lessThan":
      return { id, type: "lessThan", column, x: filter.reference };
    case "number_lessThanOrEqualTo":
      return { id, type: "lessThanOrEqual", column, x: filter.reference };
    case "number_between":
      return {
        id,
        type: "and",
        filters: [
          filter.includeLowerBound
            ? { id: nextId(), type: "greaterThanOrEqual" as const, column, x: filter.lowerBound }
            : { id: nextId(), type: "greaterThan" as const, column, x: filter.lowerBound },
          filter.includeUpperBound
            ? { id: nextId(), type: "lessThanOrEqual" as const, column, x: filter.upperBound }
            : { id: nextId(), type: "lessThan" as const, column, x: filter.upperBound },
        ],
      };
    case "string_equals":
      return { id, type: "patternEquals", column, value: filter.reference };
    case "string_notEquals":
      return { id, type: "patternNotEquals", column, value: filter.reference };
    case "string_contains":
      return { id, type: "patternContainSubsequence", column, value: filter.reference };
    case "string_doesNotContain":
      return { id, type: "patternNotContainSubsequence", column, value: filter.reference };
    case "string_matches":
      return { id, type: "patternMatchesRegularExpression", column, value: filter.reference };
    case "string_doesNotMatch":
      return {
        id,
        type: "not",
        filter: {
          id: nextId(),
          type: "patternMatchesRegularExpression",
          column,
          value: filter.reference,
        },
      };
    case "string_containsFuzzyMatch":
      return {
        id,
        type: "patternFuzzyContainSubsequence",
        column,
        value: filter.reference,
        maxEdits: filter.maxEdits,
        substitutionsOnly: filter.substitutionsOnly,
        ...(filter.wildcard !== undefined ? { wildcard: filter.wildcard } : {}),
      };
  }
}

/** Default pTableParams in the v7 shape (sorting: []). Used by intermediate
 *  migration steps that produce v6/v7 state before the v7 → v8 conversion. */
function createDefaultPTableParamsV7(): PTableParamsV2V7 {
  return {
    sourceId: null,
    hiddenColIds: null,
    filters: null,
    defaultFilters: null,
    sorting: [],
  };
}

export function createDefaultPTableParams(): PTableParamsV2 {
  return {
    sourceId: null,
    hiddenColIds: null,
    filters: null,
    defaultFilters: null,
    sorting: null,
  };
}

export function createPlDataTableStateV2(): PlDataTableStateV2Normalized {
  return {
    version: 10,
    stateCache: [],
    pTableParams: createDefaultPTableParams(),
  };
}

// --- v7 -> v8 migration ----------------------------------------------------
// Parses CanonicalizedJson<PTableColumnId> filter leaves into the new object
// form. Malformed leaves are dropped; groups that become empty after pruning
// are dropped; cache entries whose tree fully prunes get filtersState: null.
// Also translates `sorting: []` (legacy "untouched") into `sorting: null`.

function migrateV7toV8(state: PlDataTableStateV2V7): PlDataTableStateV2V8 {
  const newCache: StoredCacheEntry[] = state.stateCache.map((entry) => ({
    sourceId: entry.sourceId,
    gridState: entry.gridState,
    sheetsState: entry.sheetsState,
    filtersState: convertFiltersWithMeta(entry.filtersState),
    defaultFiltersState: convertFiltersWithMeta(entry.defaultFiltersState),
    searchString: entry.searchString,
  }));

  const params = state.pTableParams;
  let pTableParams: StoredPTableParams;
  if (params.sourceId === null) {
    pTableParams = createDefaultPTableParams();
  } else {
    pTableParams = {
      sourceId: params.sourceId,
      hiddenColIds: params.hiddenColIds,
      // Empty array in legacy state means "not touched" — translate to null so the
      // model falls back to default sorting; non-empty stays as user's explicit value.
      sorting: params.sorting.length === 0 ? null : params.sorting,
      filters: convertFiltersPlain(params.filters),
      defaultFilters: convertFiltersPlain(params.defaultFilters),
    };
  }

  return { version: 8, stateCache: newCache, pTableParams };
}

function convertFiltersWithMeta(
  node: null | PlDataTableFiltersWithMetaV7,
): null | PlDataTableFiltersWithMeta {
  if (node === null) return null;
  const result = pruneFilterNode(node as unknown);
  if (result === undefined) return null;
  return result as PlDataTableFiltersWithMeta;
}

function convertFiltersPlain(node: null | PlDataTableFiltersV7): null | PlDataTableFilters {
  if (node === null) return null;
  const result = pruneFilterNode(node as unknown);
  if (result === undefined) return null;
  return result as PlDataTableFilters;
}

/** Recursively converts and prunes a legacy v7 filter tree. Preserves meta
 *  fields (id/isExpanded/source/isSuppressed) on non-leaf nodes. Returns
 *  `undefined` when the subtree is empty after pruning. */
function pruneFilterNode(node: unknown): unknown | undefined {
  if (!node || typeof node !== "object") return undefined;
  const n = node as { type?: unknown };
  if (n.type === "and" || n.type === "or") {
    const filters = (n as { filters?: unknown[] }).filters ?? [];
    const kept = filters.map((f) => pruneFilterNode(f)).filter((f): f is object => f !== undefined);
    if (kept.length === 0) return undefined;
    return { ...(n as object), type: n.type, filters: kept };
  }
  if (n.type === "not") {
    const inner = pruneFilterNode((n as { filter?: unknown }).filter);
    if (inner === undefined) return undefined;
    return { ...(n as object), type: "not", filter: inner };
  }
  return convertLegacyLeaf(n);
}

function convertLegacyLeaf(leaf: {
  type?: unknown;
  column?: unknown;
  rhs?: unknown;
}): unknown | undefined {
  if (leaf.type === undefined) return leaf;
  const result: Record<string, unknown> = { ...leaf };
  if ("column" in result) {
    const c = parseLegacyLeafColumn(result.column);
    if (c === undefined) return undefined;
    result.column = c;
  }
  if ("rhs" in result) {
    const c = parseLegacyLeafColumn(result.rhs);
    if (c === undefined) return undefined;
    result.rhs = c;
  }
  return result;
}

function parseLegacyLeafColumn(s: unknown): PTableColumnId | undefined {
  if (typeof s !== "string") return undefined;
  const parsed = parseJsonSafely(s as CanonicalizedJson<PTableColumnId>);
  if (!parsed || typeof parsed !== "object") return undefined;
  if (!("type" in parsed) || !("id" in parsed)) return undefined;
  const t = (parsed as { type: unknown }).type;
  if (t !== "axis" && t !== "column") return undefined;
  return parsed as PTableColumnId;
}

// --- v8 -> v9 migration ----------------------------------------------------
// The column-access rework (July 2026) marked discovered column ids with
// `__isDiscovered`. Ids saved before it — user sorting, hidden columns, column
// order, filter leaves — came through the v6 -> v8 steps unchanged, and the
// current id parser rejects them. Legacy discovered ids are rewritten to the
// current form, so the user's choices survive. Legacy anchored and filtered
// ids name a column relative to an anchor the state does not hold; entries
// using them are dropped.

function migrateV8toV9(state: PlDataTableStateV2V8): PlDataTableStateV2V9 {
  return { version: 9, ...upgradeStateColumnIds(state, upgradeLegacyColumnId) };
}

/** Keys a pre-rework discovered column id could carry; it had no marker. */
const LEGACY_DISCOVERED_KEYS = new Set([
  "column",
  "path",
  "columnQualifications",
  "queriesQualifications",
]);

type LegacyDiscoveredKey = {
  column: string;
  path?: { type: "linker"; column: string }[];
  columnQualifications?: AxisQualification[];
  queriesQualifications?: Record<PObjectId, AxisQualification[]>;
};

function isLegacyDiscoveredKey(value: unknown): value is LegacyDiscoveredKey {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  if (!Object.keys(value).every((key) => LEGACY_DISCOVERED_KEYS.has(key))) return false;
  const { column, path } = value as { column?: unknown; path?: unknown };
  if (typeof column !== "string") return false;
  if (path === undefined) return true;
  return (
    Array.isArray(path) &&
    path.every(
      (item: unknown) =>
        typeof item === "object" &&
        item !== null &&
        (item as { type?: unknown }).type === "linker" &&
        typeof (item as { column?: unknown }).column === "string",
    )
  );
}

/**
 * A stored column id in its current form: unchanged when already current,
 * rewritten when it is a pre-rework discovered id, `undefined` when it cannot be
 * carried over (a pre-rework anchored or filtered id, or not an id at all).
 */
export function upgradeLegacyColumnId(id: string): ColumnUniversalId | undefined {
  const key: unknown = parseJsonSafely(id);
  if (isColumnUniversalKey(key)) return id as ColumnUniversalId;
  if (!isLegacyDiscoveredKey(key)) return undefined;

  const column = upgradeLegacyColumnId(key.column);
  if (column === undefined) return undefined;
  const path: { type: "linker"; column: ColumnUniversalId }[] = [];
  for (const item of key.path ?? []) {
    const linker = upgradeLegacyColumnId(item.column);
    if (linker === undefined) return undefined;
    path.push({ type: "linker", column: linker });
  }
  // Discovery names a hit reached with no linker and no qualifications by its own id
  // and wraps only the rest; the pre-rework form wrapped every hit.
  const hasQualifications =
    (key.columnQualifications?.length ?? 0) > 0 ||
    Object.keys(key.queriesQualifications ?? {}).length > 0;
  if (path.length === 0 && !hasQualifications) return column;
  return stringifyColumnDiscoveredId({
    column,
    path,
    columnQualifications: key.columnQualifications,
    queriesQualifications: key.queriesQualifications,
  });
}

// --- v9 -> v10 migration ---------------------------------------------------
// Before v10, the id of a split column was an override over a filter; the override
// held the domain and the whole trace, label included.

/** A stored column id with every split column in it in its current form. */
export function upgradeSplitColumnId(id: ColumnUniversalId): ColumnUniversalId {
  const key = parseColumnIdSafely(id);
  if (isColumnOverriddenKey(key)) {
    const split = upgradeOverriddenSplitKey(key);
    if (split !== undefined) {
      return split;
    }
    const source = upgradeSplitColumnId(key.source);
    return source === key.source ? id : createColumnOverriddenId({ ...key, source });
  }
  if (isColumnFilteredKey(key)) {
    const source = upgradeSplitColumnId(key.source);
    return source === key.source ? id : stringifyColumnFilteredId({ ...key, source });
  }
  if (isColumnDiscoveredKey(key)) {
    const column = upgradeSplitColumnId(key.column);
    return column === key.column ? id : stringifyColumnDiscoveredId({ ...key, column });
  }
  return id;
}

/** `undefined` when `key` is not a split column in the old form. Overrides a block added on top stay. */
function upgradeOverriddenSplitKey(key: ColumnOverriddenKey): ColumnUniversalId | undefined {
  const filtered = parseColumnIdSafely(key.source);
  if (!isColumnFilteredKey(filtered) || filtered.axisFilters.length === 0) {
    return undefined;
  }
  const splitAxes = readStoredTrace(key.specOverrides)
    .slice(-filtered.axisFilters.length)
    .map((entry) => parseSplitTraceType(entry?.type))
    .filter((axis) => axis !== undefined);
  if (splitAxes.length !== filtered.axisFilters.length) {
    return undefined;
  }

  const split = stringifyColumnSplitId({
    source: filtered.source,
    axes: filtered.axisFilters.map(([idx, value]) => ({ idx, value })),
  });
  const splitDomain = Object.fromEntries(
    splitAxes.map(({ name }, position) => [name, String(filtered.axisFilters[position][1])]),
  );
  const domain = Object.fromEntries(
    Object.entries(key.specOverrides.domain ?? {}).filter(
      ([name, value]) => splitDomain[name] !== value,
    ),
  );
  const annotations = omit(key.specOverrides.annotations ?? {}, [Annotation.Trace]);
  const overrides: SpecOverrides = {
    ...omit(key.specOverrides, ["domain", "annotations"]),
    ...(Object.keys(domain).length > 0 && { domain }),
    ...(Object.keys(annotations).length > 0 && { annotations }),
  };
  return isEmptySpecDelta(overrides)
    ? split
    : createColumnOverriddenId({ source: split, specOverrides: overrides });
}

/** The trace entries as they are stored, also those that lack a required field. */
function readStoredTrace({
  annotations,
}: {
  annotations?: Metadata;
}): (null | { type?: unknown })[] {
  const entries = parseJsonSafely<unknown>(annotations?.[Annotation.Trace] ?? "");
  return Array.isArray(entries) ? entries : [];
}

function parseSplitTraceType(type: unknown): AxisId | undefined {
  if (typeof type !== "string" || !type.startsWith(SPLIT_TRACE_TYPE_PREFIX)) {
    return undefined;
  }
  return parseJsonSafely(type.slice(SPLIT_TRACE_TYPE_PREFIX.length) as CanonicalizedJson<AxisId>);
}

/** The current form of a stored column id, `undefined` when it cannot be carried over. */
type UpgradeColumnId = (id: ColumnUniversalId) => ColumnUniversalId | undefined;

function upgradeStateColumnIds(
  state: PlDataTableStateV2V8 | PlDataTableStateV2V9,
  upgradeId: UpgradeColumnId,
): Pick<PlDataTableStateV2V9, "stateCache" | "pTableParams"> {
  return {
    stateCache: state.stateCache.map((entry) => ({
      ...entry,
      gridState: upgradeGridStateColumnIds(entry.gridState, upgradeId),
      ...(entry.sorting !== undefined && { sorting: upgradeSorting(entry.sorting, upgradeId) }),
      ...(entry.hiddenColIds !== undefined && {
        hiddenColIds: upgradeHiddenColIds(entry.hiddenColIds, upgradeId),
      }),
      filtersState: upgradeFilterColumnIds(entry.filtersState, upgradeId),
      defaultFiltersState: upgradeFilterColumnIds(entry.defaultFiltersState, upgradeId),
    })),
    pTableParams: upgradeParamsColumnIds(state.pTableParams, upgradeId),
  };
}

function upgradeColumnRef(
  ref: PTableColumnId,
  upgradeId: UpgradeColumnId,
): PTableColumnId | undefined {
  if (ref.type !== "column") {
    return ref;
  }
  const id = upgradeId(ref.id);
  if (id === undefined) {
    return undefined;
  }
  return { type: "column", id };
}

function upgradeParamsColumnIds(
  params: StoredPTableParams,
  upgradeId: UpgradeColumnId,
): StoredPTableParams {
  if (params.sourceId === null) {
    return params;
  }
  return {
    ...params,
    hiddenColIds: upgradeHiddenColIds(params.hiddenColIds, upgradeId),
    sorting: upgradeSorting(params.sorting, upgradeId),
    filters: upgradeFilterColumnIds(params.filters, upgradeId),
    defaultFilters: upgradeFilterColumnIds(params.defaultFilters, upgradeId),
  };
}

function upgradeHiddenColIds(
  hiddenColIds: null | PTableColumnId[],
  upgradeId: UpgradeColumnId,
): null | PTableColumnId[] {
  if (hiddenColIds === null) {
    return null;
  }
  return hiddenColIds
    .map((ref) => upgradeColumnRef(ref, upgradeId))
    .filter((ref) => ref !== undefined);
}

/** `[]` is the user's cleared sorting and stays. A sorting emptied by dropped
 *  entries falls back to the default (`null`) instead of reading as cleared. */
function upgradeSorting(
  sorting: null | PTableSorting[],
  upgradeId: UpgradeColumnId,
): null | PTableSorting[] {
  if (sorting === null || sorting.length === 0) {
    return sorting;
  }
  const kept = sorting
    .map((entry) => {
      const column = upgradeColumnRef(entry.column, upgradeId);
      if (column === undefined) {
        return undefined;
      }
      return { ...entry, column };
    })
    .filter((entry) => entry !== undefined);
  return kept.length === 0 ? null : kept;
}

function upgradeGridColId(
  colId: PlTableColumnIdJsonV8,
  upgradeId: UpgradeColumnId,
): PlTableColumnIdJsonV8 | undefined {
  const parsed: unknown = parseJsonSafely(colId);
  // Not a column id: the row-number sentinel passes through unchanged.
  if (typeof parsed !== "object" || parsed === null || !("type" in parsed) || !("id" in parsed)) {
    return colId;
  }
  const ref = upgradeColumnRef(parsed as PTableColumnId, upgradeId);
  if (ref === undefined) return undefined;
  return ref === parsed ? colId : canonicalizeJson<PTableColumnId>(ref);
}

function upgradeGridStateColumnIds(
  gridState: PlDataTableGridStateCore,
  upgradeId: UpgradeColumnId,
): PlDataTableGridStateCore {
  const upgradeAll = (colIds: PlTableColumnIdJsonV8[]) =>
    colIds
      .map((colId) => upgradeGridColId(colId, upgradeId))
      .filter((colId) => colId !== undefined);
  return {
    ...gridState,
    ...(!isNil(gridState.columnOrder) && {
      columnOrder: { orderedColIds: upgradeAll(gridState.columnOrder.orderedColIds) },
    }),
    ...(!isNil(gridState.sort) && {
      sort: {
        sortModel: gridState.sort.sortModel
          .map((sort) => {
            const colId = upgradeGridColId(sort.colId, upgradeId);
            if (colId === undefined) {
              return undefined;
            }
            return { ...sort, colId };
          })
          .filter((sort) => sort !== undefined),
      },
    }),
    ...(!isNil(gridState.columnVisibility) && {
      columnVisibility: { hiddenColIds: upgradeAll(gridState.columnVisibility.hiddenColIds) },
    }),
  };
}

function upgradeFilterColumnIds<T extends PlDataTableFilters | PlDataTableFiltersWithMeta>(
  node: null | T,
  upgradeId: UpgradeColumnId,
): null | T {
  if (node === null) return null;
  const result = upgradeFilterNode(node, upgradeId);
  return result === undefined ? null : (result as T);
}

/** Rewrites the column ids in a filter tree. A leaf whose id cannot be carried
 *  over is dropped, and a group left empty with it. */
function upgradeFilterNode(stored: unknown, upgradeId: UpgradeColumnId): unknown | undefined {
  if (!stored || typeof stored !== "object") {
    return undefined;
  }
  const node = stored as { type?: unknown; filters?: unknown[]; filter?: unknown };
  if (node.type === "and" || node.type === "or") {
    const storedFilters = node.filters ?? [];
    const filters = storedFilters
      .map((filter) => upgradeFilterNode(filter, upgradeId))
      .filter((filter) => filter !== undefined);
    if (filters.length === 0 && storedFilters.length > 0) {
      return undefined;
    }
    return { ...node, filters };
  }
  if (node.type === "not") {
    const filter = upgradeFilterNode(node.filter, upgradeId);
    if (filter === undefined) {
      return undefined;
    }
    return { ...node, filter };
  }
  const leaf: Record<string, unknown> = { ...node };
  for (const field of ["column", "rhs"]) {
    if (!(field in leaf)) continue;
    const ref = upgradeColumnRef(leaf[field] as PTableColumnId, upgradeId);
    if (ref === undefined) return undefined;
    leaf[field] = ref;
  }
  return leaf;
}
