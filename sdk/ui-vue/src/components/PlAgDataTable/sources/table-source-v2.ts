import type {
  AnnotationDataStatus,
  AxesSpec,
  PlDataTableColumnsMeta,
  PTableColumnId,
  PTableColumnSpecAxis,
  PTableColumnSpecColumn,
  PFrameHandle,
  PTableHandle,
  PTableValue,
} from "@platforma-sdk/model";
import {
  canonicalizeJson,
  getAxisId,
  pTableValue,
  type PFrameDriver,
  type PlDataTableSheet,
  type PlDataTableSheetState,
  type PTableVector,
  type AxisId,
  type PTableColumnSpec,
  type PTableKey,
  type PlTableColumnIdJson,
  isLabelColumn as isLabelColumnSpec,
  isLinkerColumn as isLinkerColumnSpec,
  isColumnHidden,
  isColumnOptional,
  isSheetFixedToOneValue,
  matchAxisId,
  readAnnotation,
  readAnnotationJson,
  Annotation,
  ValueType,
  getPTableColumnId,
  peerLinkedLast,
} from "@platforma-sdk/model";
import type {
  CellStyle,
  ColDef,
  GridApi,
  ICellRendererParams,
  IServerSideDatasource,
  IServerSideGetRowsParams,
  ManagedGridOptions,
} from "ag-grid-enterprise";
import type { PlAgHeaderComponentParams, PlAgHeaderComponentType } from "../../PlAgColumnHeader";
import { PlAgColumnHeader } from "../../PlAgColumnHeader";
import { PlAgTextAndButtonCell } from "../../PlAgTextAndButtonCell";
import type { PlAgDataTableV2Row, PlTableRowId } from "../types";
import type { DefaultColumnLayout, StoredColumnFields } from "./column-changes";
import { readColumnLayout } from "./column-changes";
import { PTableHidden } from "./common";
import { defaultMainMenuItems } from "./menu-items";
import { makeRowNumberColDef, PlAgDataTableRowNumberColId } from "./row-number";
import { getColumnRenderingSpec } from "./value-rendering";
import { resolveColumnLabels } from "./column-labels";
import type { Ref } from "vue";
import { isJsonEqual } from "@milaboratories/helpers";
import type { DeferredCircular } from "./focus-row";
import { isNil, uniq } from "es-toolkit";

/** Convert columnar data from the driver to rows, used by ag-grid */
function columns2rows(
  fields: number[],
  columns: PTableVector[],
  fieldResultMapping: number[],
  axesResultIndices: number[],
): PlAgDataTableV2Row[] {
  const rowData: PlAgDataTableV2Row[] = [];
  for (let rowIdx = 0; rowIdx < columns[0].data.length; ++rowIdx) {
    const axesKey: PTableKey = axesResultIndices.map((ri) => pTableValue(columns[ri], rowIdx));
    const id = canonicalizeJson<PlTableRowId>(axesKey);
    const row = fields.reduce<PlAgDataTableV2Row>(
      (acc, field, colIdx) => {
        acc[field.toString() as `${number}`] =
          fieldResultMapping[colIdx] === -1
            ? PTableHidden
            : pTableValue(columns[fieldResultMapping[colIdx]], rowIdx);
        return acc;
      },
      { id, axesKey },
    );

    rowData.push(row);
  }
  return rowData;
}

/** Calculate GridOptions for selected p-table data source */
export async function calculateGridOptions({
  generation,
  pfDriver,
  sheets,
  sheetsState,
  fullTableHandle,
  visibleTableHandle,
  fullPframeHandle,
  columnsMeta: modelColumnsMeta,
  dataRenderedTracker,
  saveAndGetColumnFields,
  cellButtonAxisParams,
}: {
  sheets: PlDataTableSheet[];
  /** Values picked on the sheets */
  sheetsState: PlDataTableSheetState[];
  pfDriver: PFrameDriver;
  generation: Ref<number>;
  fullTableHandle: PTableHandle;
  visibleTableHandle: PTableHandle;
  /** The frame of the table; the labels of values named in column labels are read from it. */
  fullPframeHandle?: PFrameHandle;
  /** Sidecar display metadata (label/visibility/order/status/hidden axes) from the model. */
  columnsMeta?: PlDataTableColumnsMeta;
  dataRenderedTracker: DeferredCircular<GridApi<PlAgDataTableV2Row>>;
  /** Stores what the grid has yet to report, and returns how the user arranged the columns; called once the specs are there */
  saveAndGetColumnFields: () => StoredColumnFields;
  cellButtonAxisParams?: PlAgCellButtonAxisParams;
}): Promise<
  Pick<ManagedGridOptions<PlAgDataTableV2Row>, "columnDefs" | "serverSideDatasource"> & {
    axesSpec: AxesSpec;
    defaultLayout: DefaultColumnLayout;
    /** The metadata the columns were built from: the model's, with its column labels as text. */
    columnsMeta: PlDataTableColumnsMeta<string> | undefined;
  }
> {
  const stateGeneration = generation.value;

  // get specs of the full table, and the labels of the values named in the column labels
  const [rawTableSpecs, rawVisibleTableSpecs, columnsMeta] = await Promise.all([
    pfDriver.getSpec(fullTableHandle),
    pfDriver.getSpec(visibleTableHandle),
    resolveColumnLabels(fullPframeHandle, modelColumnsMeta),
  ]);

  if (stateGeneration !== generation.value) throw new Error("table state generation changed");

  // Engine specs flow through untouched; readers below merge `columnsMeta` at
  // their use sites via the `effective*` helpers — keeps spec === what the
  // engine produced (matters for `colDef.context` consumers).
  const tableSpecs = rawTableSpecs;
  const visibleTableSpecs = rawVisibleTableSpecs;

  // index mapping from full specs to visible subset (hidden columns → -1)
  const specsToVisibleSpecsMapping = buildSpecsToVisibleSpecsMapping(tableSpecs, visibleTableSpecs);

  const isPartitionedAxis = createPartitionedAxisPredicate(sheets, sheetsState);

  // label columns indexed by labeled axis (used for displayability filter)
  const getLabelColumnIndex = collectLabelColumnsByAxis(tableSpecs, isPartitionedAxis);

  // displayable column indices ordered: axes first, then columns by OrderPriority
  const fields = sortIndicesByTypeAndPriority(
    selectDisplayableIndices(tableSpecs, isPartitionedAxis, getLabelColumnIndex, columnsMeta),
    tableSpecs,
    columnsMeta,
  );

  const defaultLayout = computeDefaultLayout(
    fields.map((field) => tableSpecs[field]),
    columnsMeta,
  );
  const layout = readColumnLayout(defaultLayout, saveAndGetColumnFields());
  const hidden = new Set(layout.hidden);
  const fieldsByColId = new Map(fields.map((field) => [colIdOf(tableSpecs[field]), field]));
  const orderedFields = layout.order
    .map((colId) => fieldsByColId.get(colId))
    .filter((field) => field !== undefined);

  const columnDefs: ColDef<PlAgDataTableV2Row, PTableValue | PTableHidden>[] = [
    makeRowNumberColDef(),
    ...orderedFields.map((field) => {
      const spec = tableSpecs[field];
      // Only visible columns get a status (hidden columns → undefined → no
      // "computing/absent" placeholder rendering).
      const visible = (specsToVisibleSpecsMapping.get(field) ?? -1) >= 0;
      const status =
        visible && spec.type === "column" ? columnsMeta?.columns[spec.id]?.status : undefined;
      return makeColDef({
        iCol: field,
        spec,
        dataStatus: status,
        hide: hidden.has(colIdOf(spec)),
        cellButtonAxisParams,
        columnsMeta,
      });
    }),
  ];

  // axes — taken directly from visible table (always present as part of join)
  const visibleAxes = collectVisibleAxes(visibleTableSpecs);

  // request indices: display fields + visible axes for row selection keys.
  const { requestIndices, axesResultIndices, fieldResultMapping } = buildRequestIndices(
    fields,
    visibleAxes.map(([idx]) => idx),
    specsToVisibleSpecsMapping,
  );

  let rowCount = -1;
  let lastParams: IServerSideGetRowsParams | undefined = undefined;
  const serverSideDatasource: IServerSideDatasource<PlAgDataTableV2Row> = {
    getRows: async (params: IServerSideGetRowsParams) => {
      if (stateGeneration !== generation.value) return params.fail();
      try {
        if (rowCount === -1) {
          const ptShape = await pfDriver.getShape(visibleTableHandle);
          if (stateGeneration !== generation.value || params.api.isDestroyed())
            return params.fail();
          rowCount = ptShape.rows;
        }

        if (rowCount == 0) {
          params.success({ rowData: [], rowCount });
          // Warning: AgGrid cannot show two overlays at once,
          // so first hide loading overlay, then show no rows overlay
          params.api.setGridOption("loading", false);
          params.api.showNoRowsOverlay();
          return;
        }

        // If sort has changed - show skeletons instead of data
        if (lastParams && !isJsonEqual(lastParams.request.sortModel, params.request.sortModel)) {
          return params.success({ rowData: [], rowCount });
        }
        lastParams = params;

        let length = 0;
        let rowData: PlAgDataTableV2Row[] = [];
        if (
          rowCount > 0 &&
          params.request.startRow !== undefined &&
          params.request.endRow !== undefined
        ) {
          length = Math.min(rowCount, params.request.endRow) - params.request.startRow;
          if (length > 0) {
            const data = await pfDriver.getData(visibleTableHandle, requestIndices, {
              offset: params.request.startRow,
              length,
            });
            if (stateGeneration !== generation.value || params.api.isDestroyed())
              return params.fail();
            rowData = columns2rows(fields, data, fieldResultMapping, axesResultIndices);
          }
        }

        params.success({ rowData, rowCount });
        params.api.autoSizeColumns(
          params.api
            .getAllDisplayedColumns()
            .filter((column) => column.getColId() !== PlAgDataTableRowNumberColId),
        );
        params.api.setGridOption("loading", false);
        dataRenderedTracker.resolve(params.api);
      } catch (error: unknown) {
        if (stateGeneration !== generation.value || params.api.isDestroyed()) return params.fail();
        params.api.setGridOption("loading", true);
        params.fail();
        console.trace(error);
      }
    },
  };

  return {
    axesSpec: visibleAxes.map(([, { spec }]) => spec),
    defaultLayout,
    columnsMeta,
    columnDefs,
    serverSideDatasource,
  };
}

export type PlAgCellButtonAxisParams = {
  showCellButtonForAxisId?: AxisId;
  cellButtonInvokeRowsOnDoubleClick?: boolean;
  trigger: (key?: PTableKey) => void;
};

/**
 * Calculates column definition for a given p-table column
 */
export function makeColDef({
  iCol,
  spec,
  dataStatus,
  hide,
  cellButtonAxisParams,
  columnsMeta,
}: {
  iCol: number;
  spec: PTableColumnSpec;
  /** Per-column rendering status from the model; `undefined` for hidden cols. */
  dataStatus: AnnotationDataStatus | undefined;
  hide: boolean;
  cellButtonAxisParams?: PlAgCellButtonAxisParams;
  /** Sidecar meta used to resolve the effective header label. */
  columnsMeta?: PlDataTableColumnsMeta<string>;
}): ColDef<PlAgDataTableV2Row, PTableValue | PTableHidden> {
  const colId = colIdOf(spec);
  const valueType = spec.type === "axis" ? spec.spec.type : spec.spec.valueType;
  const columnRenderingSpec = getColumnRenderingSpec(spec, dataStatus);
  const cellStyle: CellStyle = {};
  if (columnRenderingSpec.fontFamily) {
    if (columnRenderingSpec.fontFamily === "monospace") {
      cellStyle.fontFamily = "Spline Sans Mono";
      cellStyle.fontWeight = 300;
    } else {
      cellStyle.fontFamily = columnRenderingSpec.fontFamily;
    }
  }
  const headerName = effectiveLabel(spec, columnsMeta)?.trim() ?? `Unlabeled ${spec.type} ${iCol}`;

  return {
    colId,
    mainMenuItems: defaultMainMenuItems,
    context: spec,
    field: `${iCol}`,
    headerName,
    lockPosition: isPositionLocked(spec),
    hide,
    valueFormatter: columnRenderingSpec.valueFormatter,
    headerComponent: PlAgColumnHeader,
    cellRendererSelector: cellButtonAxisParams?.showCellButtonForAxisId
      ? () => {
          const axisId =
            spec.type === "axis"
              ? spec.id
              : isLabelColumnSpec(spec.spec) && spec.spec.axesSpec.length === 1
                ? getAxisId(spec.spec.axesSpec[0])
                : undefined;
          if (axisId && isJsonEqual(axisId, cellButtonAxisParams.showCellButtonForAxisId)) {
            return {
              component: PlAgTextAndButtonCell,
              params: {
                invokeRowsOnDoubleClick: cellButtonAxisParams.cellButtonInvokeRowsOnDoubleClick,
                onClick: (params: ICellRendererParams<PlAgDataTableV2Row>) => {
                  cellButtonAxisParams.trigger(params.data?.axesKey);
                },
              },
            };
          }
        }
      : undefined,
    cellStyle,
    headerComponentParams: {
      type: ((): PlAgHeaderComponentType => {
        switch (valueType) {
          case ValueType.Int:
          case ValueType.Long:
          case ValueType.Float:
          case ValueType.Double:
            return "Number";
          case ValueType.String:
          case ValueType.Bytes:
            return "Text";
          default:
            throw Error(`unsupported data type: ${valueType}`);
        }
      })(),
      tooltip: readAnnotation(spec.spec, Annotation.Description)?.trim(),
      // info: readAnnotation(spec.spec, Annotation.Table.Info)?.trim(),
      linkHint: effectiveLinkHint(spec, columnsMeta),
    } satisfies PlAgHeaderComponentParams,
    cellDataType: (() => {
      switch (valueType) {
        case ValueType.Int:
        case ValueType.Long:
        case ValueType.Float:
        case ValueType.Double:
          return "number";
        case ValueType.String:
        case ValueType.Bytes:
          return "text";
        default:
          throw Error(`unsupported data type: ${valueType}`);
      }
    })(),
  };
}

export function isLabelColumn(column: PTableColumnSpec): column is PTableColumnSpecColumn {
  return column.type === "column" && isLabelColumnSpec(column.spec);
}

/** Link icon hover text for a column reached through a peer link; axes have none. */
export function effectiveLinkHint(
  spec: PTableColumnSpec,
  meta: PlDataTableColumnsMeta<string> | undefined,
): string | undefined {
  return spec.type === "column" ? meta?.columns[spec.id]?.linkHint : undefined;
}

/**
 * Effective column label: sidecar override wins over intrinsic spec
 * annotation. Axes have no label override in the sidecar — they fall through
 * to `pl7.app/label` on the axis spec.
 */
export function effectiveLabel(
  spec: PTableColumnSpec,
  meta: PlDataTableColumnsMeta<string> | undefined,
): string | undefined {
  if (spec.type === "column") {
    const override = meta?.columns[spec.id]?.label;
    if (override !== undefined) return override;
  }
  return readAnnotation(spec.spec, Annotation.Label);
}

/**
 * Effective visibility. For columns: sidecar override wins over the intrinsic
 * `pl7.app/table/visibility` annotation. For axes: `meta.axes[id].hidden`
 * forces hidden; otherwise the intrinsic axis annotation rules.
 *
 * Kept out of the spec on purpose — baking visibility into a column spec via
 * override changes its `ColumnUniversalId`, so the same physical column reached
 * two ways (e.g. as primary and as a discovered label) would diverge into two
 * ids and render twice. The sidecar preserves identity; readers apply this at
 * use sites.
 */
function effectiveVisibility(
  spec: PTableColumnSpec,
  meta: PlDataTableColumnsMeta<string> | undefined,
): "default" | "optional" | "hidden" {
  if (spec.type === "axis") {
    if (meta?.axes[canonicalizeJson<AxisId>(getAxisId(spec.id))]?.hidden === true) return "hidden";
  } else {
    const override = meta?.columns[spec.id]?.visibility;
    if (override !== undefined) return override;
  }
  if (isColumnHidden(spec.spec)) return "hidden";
  if (isColumnOptional(spec.spec)) return "optional";
  return "default";
}

/**
 * Effective order priority — number suitable for left-to-right comparison
 * (higher = further left). Sidecar override on columns wins over the
 * intrinsic `pl7.app/table/orderPriority`; axes have no override.
 * `undefined` when neither source supplied a value (consumer decides default).
 */
export function effectiveOrder(
  spec: PTableColumnSpec,
  meta: PlDataTableColumnsMeta<string> | undefined,
): number | undefined {
  if (spec.type === "column") {
    const override = meta?.columns[spec.id]?.order;
    if (override !== undefined) return override;
  }
  const raw = readAnnotationJson(spec.spec, Annotation.Table.OrderPriority);
  return raw as number | undefined;
}

/** Build index mapping from full tableSpecs to their position in visibleTableSpecs (missing → -1). */
function buildSpecsToVisibleSpecsMapping(
  tableSpecs: PTableColumnSpec[],
  visibleTableSpecs: PTableColumnSpec[],
): Map<number, number> {
  const specId = (spec: PTableColumnSpec) =>
    canonicalizeJson<PTableColumnId>(getPTableColumnId(spec));
  const visibleSpecsMap = new Map(
    visibleTableSpecs.entries().map(([i, spec]) => [specId(spec), i] as const),
  );
  return new Map(
    tableSpecs.entries().map(([i, spec]) => {
      const visibleSpecIdx = visibleSpecsMap.get(specId(spec));
      return [i, isNil(visibleSpecIdx) ? -1 : visibleSpecIdx];
    }),
  );
}

/**
 * Predicate that returns true when an axis is the axis of a sheet showing one
 * value. Every row then holds that value, so neither the axis nor its label
 * column is shown; a sheet showing several values leaves both in view, so rows
 * of different values can be told apart.
 */
function createPartitionedAxisPredicate(
  sheets: PlDataTableSheet[],
  sheetsState: PlDataTableSheetState[],
): (axisId: AxisId) => boolean {
  const fixedAxesIds = sheets
    .map((sheet) => getAxisId(sheet.axis))
    .filter((axisId) => {
      const state = sheetsState.find((s) => matchAxisId(s.axisId, axisId));
      return state === undefined || isSheetFixedToOneValue(state);
    });
  return (axisId) => fixedAxesIds.some((id) => matchAxisId(id, axisId));
}

/**
 * Collect label columns (skipping partitioned axes and duplicates) and return a
 * lookup function that resolves labeled axisId → label column index (or -1).
 */
function collectLabelColumnsByAxis(
  tableSpecs: PTableColumnSpec[],
  isPartitionedAxis: (axisId: AxisId) => boolean,
): (axisId: AxisId) => number {
  const labelColumns: { axisId: AxisId; labelColumnIdx: number }[] = [];
  for (const [i, spec] of tableSpecs.entries()) {
    if (spec.type !== "column" || !isLabelColumnSpec(spec.spec)) continue;
    const labeledAxisId = getAxisId(spec.spec.axesSpec[0]);
    if (isPartitionedAxis(labeledAxisId)) continue;
    if (labelColumns.some((info) => matchAxisId(info.axisId, labeledAxisId))) {
      console.warn(`multiple label columns match axisId: ${JSON.stringify(labeledAxisId)}`);
      continue;
    }
    labelColumns.push({ axisId: labeledAxisId, labelColumnIdx: i });
  }
  return (axisId) =>
    labelColumns.find((info) => matchAxisId(info.axisId, axisId))?.labelColumnIdx ?? -1;
}

/**
 * Indices of columns to display: drop the axes of sheets showing one value and
 * their label columns, axes shown through their label column, linker columns
 * and hidden columns.
 */
function selectDisplayableIndices(
  tableSpecs: PTableColumnSpec[],
  isPartitionedAxis: (axisId: AxisId) => boolean,
  getLabelColumnIndex: (axisId: AxisId) => number,
  meta: PlDataTableColumnsMeta<string> | undefined,
): number[] {
  return tableSpecs
    .entries()
    .filter(([, spec]) => {
      switch (spec.type) {
        case "axis":
          return (
            !(getLabelColumnIndex(spec.id) > -1
              ? true
              : effectiveVisibility(spec, meta) === "hidden") && !isPartitionedAxis(spec.id)
          );
        case "column":
          return (
            effectiveVisibility(spec, meta) !== "hidden" &&
            !isLinkerColumnSpec(spec.spec) &&
            !(isLabelColumnSpec(spec.spec) && isPartitionedAxis(getAxisId(spec.spec.axesSpec[0])))
          );
      }
    })
    .map(([i]) => i)
    .toArray();
}

/**
 * Sort: peer-linked columns after all others. Within each group, axes and label columns first, then
 * by OrderPriority (higher = further left). Label columns stay pinned left, so a peer-linked label
 * still sits right after the row's own.
 */
function sortIndicesByTypeAndPriority(
  indices: number[],
  tableSpecs: PTableColumnSpec[],
  meta: PlDataTableColumnsMeta<string> | undefined,
): number[] {
  const priorityOf = (i: number): number => {
    const spec = tableSpecs[i];
    if (spec.type === "axis" || isLabelColumnSpec(spec.spec)) return Infinity;
    const prior = Number(effectiveOrder(spec, meta));
    return isNaN(prior) ? 0 : prior;
  };
  const byPriority = [...indices].sort((a, b) => priorityOf(b) - priorityOf(a));
  return peerLinkedLast(byPriority, (i) => effectiveLinkHint(tableSpecs[i], meta) !== undefined);
}

function colIdOf(spec: PTableColumnSpec): PlTableColumnIdJson {
  return canonicalizeJson<PTableColumnId>(getPTableColumnId(spec));
}

function isPositionLocked(spec: PTableColumnSpec): boolean {
  return spec.type === "axis" || isLabelColumn(spec);
}

/** The order of `specs` with the locked columns first, as the grid puts them, and the optional columns hidden. */
function computeDefaultLayout(
  specs: PTableColumnSpec[],
  meta: PlDataTableColumnsMeta<string> | undefined,
): DefaultColumnLayout {
  const locked = specs.filter(isPositionLocked);
  const movable = specs.filter((spec) => !isPositionLocked(spec));
  return {
    order: [...locked, ...movable].map(colIdOf),
    hidden: specs
      .filter((spec) => spec.type === "column" && effectiveVisibility(spec, meta) === "optional")
      .map(colIdOf),
    locked: new Set(locked.map(colIdOf)),
  };
}

/** Extract axis indices and specs from the visible table (always present as part of join). */
function collectVisibleAxes(
  visibleTableSpecs: PTableColumnSpec[],
): [number, PTableColumnSpecAxis][] {
  return visibleTableSpecs
    .entries()
    .filter((entry): entry is [number, PTableColumnSpecAxis] => entry[1].type === "axis")
    .toArray();
}

/**
 * Compose request indices for the visible table:
 * non-hidden display fields first, then visible axes (deduplicated).
 * Returns fieldResultMapping (display field → position in requestIndices, -1 if not requested)
 * and axesResultIndices (visible axis → position in requestIndices).
 */
function buildRequestIndices(
  indices: number[],
  visibleAxesIndices: number[],
  specsToVisibleSpecsMapping: Map<number, number>,
): {
  requestIndices: number[];
  axesResultIndices: number[];
  fieldResultMapping: number[];
} {
  const resolved = indices.map((displayField) => {
    const idx = specsToVisibleSpecsMapping.get(displayField);
    return isNil(idx) || idx === -1 ? null : idx;
  });
  const requestIndices = uniq([
    ...resolved.filter((v): v is number => v !== null),
    ...visibleAxesIndices,
  ]);
  const fieldResultMapping = resolved.map((v) => (v === null ? -1 : requestIndices.indexOf(v)));
  const axesResultIndices = visibleAxesIndices.map((vi) => requestIndices.indexOf(vi));

  return { requestIndices, axesResultIndices, fieldResultMapping };
}
