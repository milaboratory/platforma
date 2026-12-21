import type {
  AnnotationDataStatus,
  AxisId,
  AxisSpec,
  CanonicalizedJson,
  ColumnUniversalId,
  ListOptionBase,
  PTableSorting,
  PColumnIdAndSpec,
  PTableHandle,
  RootFilterSpec,
  PTableColumnId,
  PFrameHandle,
  PObjectId,
} from "@milaboratories/pl-model-common";
import type { FilterSpecLeaf } from "../../filters";
import { Nil } from "@milaboratories/helpers";

export type PlTableColumnIdJson = CanonicalizedJson<PTableColumnId>;

export type PlDataTableGridStateCore = {
  /** Includes column ordering */
  columnOrder?: {
    /** All colIds in order */
    orderedColIds: PlTableColumnIdJson[];
  };
  /** Includes current sort columns and direction */
  sort?: {
    /** Sorted columns and directions in order */
    sortModel: {
      /** Column Id to apply the sort to. */
      colId: PlTableColumnIdJson;
      /** Sort direction */
      sort: "asc" | "desc";
    }[];
  };
  /** Includes column visibility */
  columnVisibility?: {
    /** All colIds which were hidden */
    hiddenColIds: PlTableColumnIdJson[];
  };
};

export type PlDataTableSheet = {
  /** spec of the axis to use */
  axis: AxisSpec;
  /** options to show in the filter dropdown */
  options: ListOptionBase<string | number>[];
  /** default (selected) value */
  defaultValue?: string | number;
  /** Whether the user picks one value of the axis at a time, or any number of them */
  selection: "single" | "multiple";
};

/**
 * The values picked on a sheet. A sheet with `selection: "single"` stores one
 * `value`; a sheet with `selection: "multiple"` stores the picked `values`, or
 * `allValues` to take every value the sheet offers, including ones that appear
 * later.
 */
export type PlDataTableSheetState =
  | {
      /** id of the axis */
      axisId: AxisId;
      /** selected value */
      value: string | number;
    }
  | {
      /** id of the axis */
      axisId: AxisId;
      /** selected values */
      values: (string | number)[];
    }
  | {
      /** id of the axis */
      axisId: AxisId;
      /** every value of the sheet, including ones that appear later */
      allValues: true;
    };

/** Tree-based filter state compatible with PlAdvancedFilter's RootFilter */
export type PlDataTableFilterMeta = {
  id: number;
  source?: "table-filter" | "table-search";
  isExpanded?: boolean;
  isSuppressed?: boolean;
};
export type PlDataTableFilterSpecLeaf = FilterSpecLeaf<PTableColumnId>;
export type PlDataTableFilters = RootFilterSpec<PlDataTableFilterSpecLeaf>;
export type PlDataTableFiltersWithMeta = RootFilterSpec<
  PlDataTableFilterSpecLeaf,
  PlDataTableFilterMeta
>;

/**
 * What the user changed about the columns, relative to what the table shows by
 * default. Its size follows the user's actions, not the number of columns, and a
 * column that appears later comes with its default place and visibility.
 */
export type PlDataTableColumnChanges = {
  /** Columns the user showed although they were optional */
  shown: PTableColumnId[];
  /** Columns the user hid although they were shown by default */
  hidden: PTableColumnId[];
  /**
   * Columns the user moved, each right after the named one, or first when it is `null`.
   * Axes and label columns always stay before them, so they are never named.
   */
  moved: { column: PTableColumnId; after: null | PTableColumnId }[];
};

export type PlDataTableStateV2CacheEntry = {
  /** DataSource identifier for state management */
  sourceId: string;
  /**
   * Sorting, order and visibility of all columns, as earlier versions stored them.
   * The UI reads them once, and stores `{}` from then on.
   */
  gridState: PlDataTableGridStateCore;
  /** Sorting the user set; `null` while untouched, so the block's default applies, `[]` once cleared */
  sorting: null | PTableSorting[];
  /**
   * The exact set of hidden columns, for an entry written by a block or an earlier
   * version; wins over `columnChanges`. The UI turns it into `columnChanges`.
   */
  hiddenColIds: null | PTableColumnId[];
  /** `null` or absent while the user changed nothing, so optional columns stay hidden */
  columnChanges?: null | PlDataTableColumnChanges;
  /** Sheets state */
  sheetsState: PlDataTableSheetState[];
  /** User filters state (tree-based, compatible with PlAdvancedFilter) */
  filtersState: null | PlDataTableFiltersWithMeta;
  /** Default filters state from model (snapshot of defaults) */
  defaultFiltersState: null | PlDataTableFiltersWithMeta;
  /** Fast search string */
  searchString?: string;
};

/**
 * Which source the UI shows. The model builds the table from that source's cache
 * entry; the remaining fields stay `null`, so a block version built against an
 * earlier SDK reads the state as untouched.
 */
export type PTableParamsV2 = {
  sourceId: null | string;
  hiddenColIds: null;
  sorting: null;
  filters: null;
  defaultFilters: null;
};

export type PlDataTableStateV2Normalized = {
  /** Version for upgrades. v9 and v10 mark column ids rewritten to the current form. */
  version: 10;
  /** Internal states, LRU cache for 5 sourceId-s */
  stateCache: PlDataTableStateV2CacheEntry[];
  /** Which source the UI shows */
  pTableParams: PTableParamsV2;
};

/** PlAgDataTable model */
export type PlDataTableModel = {
  /** DataSource identifier for state management */
  sourceId: null | string;
  /** p-table including all columns, used to show the full specification of the table */
  fullTableHandle?: PTableHandle;
  /** p-frame handle */
  fullPframeHandle?: PFrameHandle;
  /** p-table including only visible columns, used to get the data */
  visibleTableHandle?: PTableHandle;
  /** Default filters from model options, surfaced for UI display */
  defaultFilters?: Nil | PlDataTableFilters;
  /**
   * Sidecar rendering metadata kept out of the column specs: baking
   * label/visibility/order/status into a spec via overrides changes the
   * recipe's `ColumnUniversalId`, so the same physical column reached two ways
   * (e.g. as a primary column and as a discovered axis label) would diverge
   * into two ids and render twice. The UI overlays this onto the
   * engine-emitted specs at render time.
   */
  columnsMeta?: PlDataTableColumnsMeta;
};

/**
 * A part of a column label: text shown as it is, or a value that a split fixes an axis to, shown
 * as the label that the label column of the axis holds for it.
 */
export type PlDataTableLabelPart =
  | string
  | {
      /** The value of the split axis; shown raw while the label column holds no label for it. */
      value: string | number;
      /** The `pl7.app/label` column of the split axis, a column of the table's `fullPframeHandle`. */
      labelColumn: PObjectId;
    };

/** Display metadata for one column, applied by the UI over the emitted spec. */
export type PlDataTableColumnMeta = {
  /**
   * Disambiguated label (overrides the spec's intrinsic `pl7.app/label`). It names the values of
   * split axes raw; see `labelParts`.
   */
  label?: string;
  /**
   * `label` in parts, set when it names a value of a split axis that has a label column. The model
   * reads no labels: the UI reads them from the label columns and shows the parts joined.
   */
  labelParts?: PlDataTableLabelPart[];
  /** Effective visibility from rules + intrinsic annotations. */
  visibility?: "default" | "optional" | "hidden";
  /** Effective order priority (higher = further left). */
  order?: number;
  /** Per-column data status (set for visible columns only). */
  status?: AnnotationDataStatus;
  /** Link icon hover text, for a column reached through a peer link. */
  linkHint?: string;
};

/** Display metadata for one axis, applied by the UI over the emitted spec. */
export type PlDataTableAxisMeta = {
  /** Whether the UI must hide this axis (axes introduced only by secondary columns). */
  hidden: boolean;
};

/** Sidecar display metadata for a table, keyed by emitted column/axis identity. */
export type PlDataTableColumnsMeta = {
  /** Per-column metadata keyed by the emitted `ColumnUniversalId`. */
  columns: Record<ColumnUniversalId, PlDataTableColumnMeta>;
  /** Per-axis metadata keyed by the canonicalized `AxisId`. */
  axes: Record<CanonicalizedJson<AxisId>, PlDataTableAxisMeta>;
};

export type CreatePlDataTableOps = {
  /** Filters for columns and non-partitioned axes */
  filters?: PlDataTableFilters;

  /** Sorting to columns hidden from user */
  sorting?: PTableSorting[];

  /**
   * Selects columns for which will be inner-joined to the table.
   *
   * Default behaviour: all columns are considered to be core
   */
  coreColumnPredicate?: (spec: PColumnIdAndSpec) => boolean;

  /**
   * Determines how core columns should be joined together:
   *   inner - so user will only see records present in all core columns
   *   full - so user will only see records present in any of the core columns
   *
   * All non-core columns will be left joined to the table produced by the core
   * columns, in other words records form the pool of non-core columns will only
   * make their way into the final table if core table contains corresponding key.
   *
   * Default: 'full'
   */
  coreJoinType?: "inner" | "full";
};
