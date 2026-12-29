import type { Branded } from "@milaboratories/helpers";
import type { CanonicalizedJson } from "../../../json";
import { canonicalizeJson, parseJsonSafely } from "../../../json";
import type { AxisFilterByIdx, AxisFilterValue } from "./filtered_column";
import { applyAxisFilters } from "./filtered_column";
import type { ColumnUniversalId } from "./ids";
import type { AxisId, PColumnSpec, TraceEntry } from "./spec";
import { Annotation, canonicalizeAxisId, getAxisId } from "./spec";

/** One axis that a split column fixes, by its index in the source spec. */
export interface ColumnSplitAxis {
  idx: number;
  value: AxisFilterValue;
}

/**
 * One column of a split by axes: `source` with each axis of `axes` fixed to its value. Its spec
 * follows from the id and the source spec alone ({@link splitColumnSpec}). The id holds no label,
 * so it stays the same when a label changes.
 */
export interface ColumnSplitKey {
  __isSplit: true;
  source: ColumnUniversalId;
  /** In axis order. */
  axes: ColumnSplitAxis[];
}

/** The canonical JSON of a {@link ColumnSplitKey}. */
export type ColumnSplitId = Branded<CanonicalizedJson<ColumnSplitKey>, "ColumnSplitId">;

/** Whether a parsed column key is a {@link ColumnSplitKey}. */
export function isColumnSplitKey(obj: unknown): obj is ColumnSplitKey {
  return typeof obj === "object" && obj !== null && "__isSplit" in obj;
}

/** Whether a column id is a {@link ColumnSplitId}. */
export function isColumnSplitId(id: unknown): id is ColumnSplitId {
  return typeof id === "string" && isColumnSplitKey(parseJsonSafely(id));
}

/** The canonical id of a {@link ColumnSplitKey}, with its axes in axis order. */
export function stringifyColumnSplitId(props: {
  source: ColumnUniversalId;
  axes: readonly ColumnSplitAxis[];
}): ColumnSplitId {
  const key: ColumnSplitKey = {
    __isSplit: true,
    source: props.source,
    axes: props.axes
      .toSorted((left, right) => left.idx - right.idx)
      .map(({ idx, value }) => ({ idx, value })),
  };
  return canonicalizeJson<ColumnSplitKey>(key) as ColumnSplitId;
}

/** The axis filters of a split column. */
export function splitAxisFilters(axes: readonly ColumnSplitAxis[]): AxisFilterByIdx[] {
  return axes.map(({ idx, value }) => [idx, value]);
}

/** Starts the trace entry type of a split column; the canonical id of the split axis follows. */
export const SPLIT_TRACE_TYPE_PREFIX = "split:";

/** The type of the trace entry that names the value a split fixes on `axisId`. */
export function splitTraceType(axisId: AxisId): string {
  return `${SPLIT_TRACE_TYPE_PREFIX}${canonicalizeAxisId(axisId)}`;
}

/** The trace entry that names the value a split fixes on `axisId`, ahead of other entries. */
export function splitTraceEntry(axisId: AxisId, label: string): TraceEntry {
  return { type: splitTraceType(axisId), label, importance: 1_000_000 };
}

/** The domain entries of a split column: each fixed value under the name of its axis. */
export function splitColumnDomain(
  spec: PColumnSpec,
  axes: readonly ColumnSplitAxis[],
): Record<string, string> {
  return Object.fromEntries(
    axes
      .filter(({ idx }) => spec.axesSpec[idx] !== undefined)
      .map(({ idx, value }) => [spec.axesSpec[idx].name, String(value)]),
  );
}

/**
 * The trace of a split column: the source's trace, then one entry per fixed axis that names the
 * raw value. A label for the value is display data, given apart from the spec.
 */
export function splitColumnTrace(spec: PColumnSpec, axes: readonly ColumnSplitAxis[]): string {
  const stored = parseJsonSafely<unknown>(spec.annotations?.[Annotation.Trace] ?? "");
  const entries = axes
    .filter(({ idx }) => spec.axesSpec[idx] !== undefined)
    .map(({ idx, value }) => splitTraceEntry(getAxisId(spec.axesSpec[idx]), String(value)));
  return JSON.stringify([...(Array.isArray(stored) ? stored : []), ...entries]);
}

/**
 * The spec of one column of a split, from the source spec and the id alone: the fixed axes
 * dropped, their values in the domain, and one `split:` trace entry per fixed axis.
 */
export function splitColumnSpec(spec: PColumnSpec, axes: readonly ColumnSplitAxis[]): PColumnSpec {
  return {
    ...applyAxisFilters(spec, splitAxisFilters(axes)),
    domain: { ...spec.domain, ...splitColumnDomain(spec, axes) },
    annotations: { ...spec.annotations, [Annotation.Trace]: splitColumnTrace(spec, axes) },
  };
}
