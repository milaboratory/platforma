import type { Nil } from "@milaboratories/helpers";
import { getField } from "@milaboratories/helpers";
import type {
  AnnotationDataStatus,
  ColumnSelector,
  ColumnUniversalId,
  MatchQualifications,
  PColumnSpec,
  PObjectId,
  PTableSorting,
} from "@milaboratories/pl-model-common";
import { Annotation, readAnnotation } from "@milaboratories/pl-model-common";
import { isNil, uniqBy } from "es-toolkit";
import type { ColumnRecipe } from "../../../columns";
import { ColumnsCollection, getColumnDataState } from "../../../columns";
import { collectFilterSpecColumns } from "../../../filters/traverse";
import type { DeriveLabelsOptions } from "../../../labels/derive_distinct_labels";
import { deriveDistinctLabels } from "../../../labels/derive_distinct_labels";
import type { TooltipEntry } from "../../../labels/derive_distinct_tooltips";
import { deriveDistinctTooltips } from "../../../labels/derive_distinct_tooltips";
import type { GlobalCfgRenderCtx } from "../../../render/internal";
import type { PlDataTableFilters } from "../typesV8";
import type {
  ColumnOrderRule,
  ColumnVisibilityRule,
  ColumnsDisplayOptions,
} from "./createPlDataTableV3";

/** The ids of the columns that the sorting or the filters use; the table keeps them visible. */
export function collectPreservedColumnIds(
  sorting: Nil | PTableSorting[],
  filters: Nil | PlDataTableFilters,
): Set<ColumnUniversalId> {
  return new Set(
    [
      ...(sorting ?? []).map(({ column }) => column),
      ...(isNil(filters) ? [] : collectFilterSpecColumns(filters)),
    ]
      .map((column) => (column.type === "column" ? column.id : undefined))
      .filter((id) => id !== undefined),
  );
}

/** Adapt a {@link ColumnRecipe} to the plain {@link RuleColumn} shape. */
export function toRuleColumn(col: ColumnRecipe): RuleColumn {
  return { id: col.id, spec: col.getSpec() };
}

/** Check if column should be omitted from the table */
export function isColumnHidden(spec: { annotations?: Annotation }): boolean {
  return readAnnotation(spec, Annotation.Table.Visibility) === "hidden";
}

/** Check if column is hidden by default */
export function isColumnOptional(spec: { annotations?: Annotation }): boolean {
  return readAnnotation(spec, Annotation.Table.Visibility) === "optional";
}

/** Column shape consumed by rule evaluation. */
export type RuleColumn = { readonly id: ColumnUniversalId; readonly spec: PColumnSpec };

/** Get effective visibility for a column. Rule map lookup first, then annotation fallback. */
export function getEffectiveVisibility(
  col: RuleColumn,
  visibilityByColId?: Map<ColumnUniversalId, ColumnVisibilityRule>,
): undefined | "default" | "optional" | "hidden" {
  const rule = visibilityByColId?.get(col.id);
  if (rule !== undefined) return rule.visibility;
  if (isColumnHidden(col.spec)) return "hidden";
  if (isColumnOptional(col.spec)) return "optional";
  return undefined;
}

/** Get ordering priority for a column. Rule map lookup first, then annotation fallback. */
export function getOrderPriority(
  col: RuleColumn,
  orderByColId?: Map<ColumnUniversalId, ColumnOrderRule>,
): undefined | number {
  const rule = orderByColId?.get(col.id);
  if (rule !== undefined) return rule.priority;
  const annotation = Number(readAnnotation(col.spec, Annotation.Table.OrderPriority));
  return isNaN(annotation) ? undefined : annotation;
}

/**
 * Evaluate the visibility and ordering rules against a set of columns and return, per rule kind,
 * a map of `column id → winning rule` (first-match-wins, preserving original rule order). Each
 * column is matched on its own spec, so a rule that selects one value of a split matches that
 * column only.
 *
 * Selector-based rules (`ColumnSelector`) are matched via the
 * `columnsCollection` service — the inline column ids must be resolvable in
 * the active render ctx for the host to read their specs.
 */
export function evaluateRules(
  columns: ColumnRecipe[],
  rules: ColumnsDisplayOptions,
): {
  visibility: Map<ColumnUniversalId, ColumnVisibilityRule>;
  ordering: Map<ColumnUniversalId, ColumnOrderRule>;
} {
  const visibility = selectorRules(rules.visibility ?? []);
  const ordering = selectorRules(rules.ordering ?? []);
  if (columns.length === 0 || visibility.length + ordering.length === 0) {
    return { visibility: new Map(), ordering: new Map() };
  }

  const collection = ColumnsCollection([
    { columns: uniqBy(columns, ({ id }) => id), isFinal: true },
  ]);
  return {
    visibility: matchRules(collection, visibility),
    ordering: matchRules(collection, ordering),
  };
}

function selectorRules<R extends { match: ColumnSelector }>(rules: R[]): R[] {
  return rules.filter((rule) => typeof rule.match !== "function");
}

function matchRules<R extends { match: ColumnSelector }>(
  collection: ColumnsCollection,
  rules: R[],
): Map<ColumnUniversalId, R> {
  const result = new Map<ColumnUniversalId, R>();
  for (const rule of rules) {
    for (const id of collection.filter({ include: rule.match }).getColumnIds()) {
      if (!result.has(id)) {
        result.set(id, rule);
      }
    }
  }
  return result;
}

/**
 * Build a sidecar map `columnId → AnnotationDataStatus` derived from each
 * recipe's own status. This is *rendering* metadata — kept out of the spec
 * so it cannot perturb column identity (id-bearing spec overrides would
 * diverge the visible PTable's column ids from the full table / pframe).
 *
 * Mapping `ColumnFieldStatus` × the state of the data → `AnnotationDataStatus`:
 *   - `absent`                       → `"absent"`
 *   - `resolving`                    → `"computing"`
 *   - `present` + bytes are there    → `"ready"`
 *   - `present` + no bytes yet       → `"computing"`
 *   - `present` + the data failed    → `"error"`
 *
 * Intentionally scoped to visible columns — the probe is meaningful only for
 * what the user will actually see.
 */
export function buildDataStatusMap(
  columns: ColumnRecipe[],
  opts: { ctx?: GlobalCfgRenderCtx } = {},
): Record<ColumnUniversalId, AnnotationDataStatus> {
  return columns.reduce(
    (acc, c) => ((acc[c.id] = deriveDataStatus(c, opts)), acc),
    {} as Record<ColumnUniversalId, AnnotationDataStatus>,
  );
}

function deriveDataStatus(
  column: ColumnRecipe,
  opts: { ctx?: GlobalCfgRenderCtx },
): AnnotationDataStatus {
  const field = column.getDataStatus();
  if (field === "absent") return "absent";
  if (field === "resolving") return "computing";
  switch (getColumnDataState(column, opts)) {
    case "ready":
      return "ready";
    case "pending":
      return "computing";
    case "errored":
      return "error";
  }
}

/** Column shape required by label derivation. */
export type LabelableColumn = {
  readonly id: ColumnUniversalId;
  readonly spec: PColumnSpec;
  /** Labels of the values that the trace names raw, by trace entry type. */
  readonly traceLabels?: ReadonlyMap<string, string>;
  readonly linkerPath?: ReadonlyArray<{ readonly linker: { readonly spec: PColumnSpec } }>;
  readonly qualifications?: MatchQualifications;
  /** Columns with different markers are told apart without a "via" postfix. */
  readonly marker?: string;
};

/** Derive labels for all table elements: columns via deriveDistinctLabels, axes from label columns. */
export function deriveAllLabels(options: {
  columns: LabelableColumn[];
  deriveLabelsOptions?: DeriveLabelsOptions;
}): Record<string, string> {
  const { columns, deriveLabelsOptions } = options;
  const entries = columns.map((column) => ({
    spec: column.spec,
    traceLabels: column.traceLabels,
    linkerPath: column.linkerPath?.map((step) => ({ spec: step.linker.spec })),
    qualifications: column.qualifications,
    marker: column.marker,
  }));
  const columnLabels = deriveDistinctLabels(entries, deriveLabelsOptions).reduce(
    (acc, label, index) => ((acc[columns[index].id] = label), acc),
    {} as Record<string, string>,
  );
  return columnLabels;
}

/** Column shape required by tooltip derivation. */
export type TooltipableColumn = {
  readonly id: ColumnUniversalId;
  readonly spec: PColumnSpec;
  readonly originalId?: PObjectId;
  readonly linkerPath?: ReadonlyArray<{ readonly linker: { readonly spec: PColumnSpec } }>;
  readonly qualifications?: MatchQualifications;
};

/** Derive origin tooltips for columns whose qualifications or linker path carry info. */
export function deriveAllTooltips(options: {
  columns: TooltipableColumn[];
}): Record<ColumnUniversalId, string> {
  const { columns } = options;

  const variantCountByOriginal = columns.reduce<Map<ColumnUniversalId, number>>((acc, c) => {
    return acc.set(getField(c, "originalId") ?? c.id, (acc.get(c.originalId ?? c.id) ?? 0) + 1);
  }, new Map());

  const { entries } = columns.reduce(
    ({ entries, variantSeen }, c) => {
      const id = getField(c, "originalId") ?? c.id;
      const variantCount = variantCountByOriginal.get(id);
      const variantIndex =
        (variantSeen.set(id, (variantSeen.get(id) ?? 0) + 1), variantSeen.get(id));

      entries.push({
        spec: c.spec,
        linkerPath: c.linkerPath,
        qualifications: c.qualifications,
        variantIndex,
        variantCount,
      });

      return { entries, variantSeen };
    },
    { entries: [] as TooltipEntry[], variantSeen: new Map<ColumnUniversalId, number>() },
  );

  const tooltips = deriveDistinctTooltips(entries);

  return Object.fromEntries(
    tooltips.flatMap((t, i) => (isNil(t) ? [] : [[columns[i].id, t] as const])),
  );
}
