import type { AxisId, Metadata, TraceEntry } from "@milaboratories/pl-model-common";
import { Annotation, canonicalizeAxisId, parseJsonSafely } from "@milaboratories/pl-model-common";

/** Starts the trace entry type of a split column; the canonical id of the split axis follows. */
export const SPLIT_TRACE_TYPE_PREFIX = "split:";

/** The trace entries as they are stored, also those that lack a required field. */
export function readStoredTrace({
  annotations,
}: {
  annotations?: Metadata;
}): (null | { type?: unknown })[] {
  const entries = parseJsonSafely<unknown>(annotations?.[Annotation.Trace] ?? "");
  return Array.isArray(entries) ? entries : [];
}

/** Trace entry that puts the value a split fixes into the column's label, ahead of other entries. */
export function splitTraceEntry(axisId: AxisId, label: string): TraceEntry {
  return {
    type: `${SPLIT_TRACE_TYPE_PREFIX}${canonicalizeAxisId(axisId)}`,
    label,
    importance: 1_000_000,
  };
}
