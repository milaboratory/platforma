import {
  columnIdQuery,
  isColumnDiscoveredKey,
  isColumnFilteredKey,
  isColumnOverriddenKey,
  isColumnSplitKey,
  parseColumnIdSafely,
  type AxisQualification,
  type ColumnDiscoveredKey,
  type ColumnUniversalId,
  type LeafSpecOf,
  type PTableDefV2,
  type SpecQuery,
  type SpecQueryJoinEntry,
} from "@milaboratories/pl-model-common";

/**
 * The query of the column `id` stands for, built on the host from the id alone by the rules a
 * block's model builds it with (`getQuery` of the sdk/model recipes): see `columnIdQuery`.
 */
export { columnIdQuery as richColumnQuery, type LeafSpecOf } from "@milaboratories/pl-model-common";

/**
 * The ids whose exported columns the query of `id` reads: `id` itself, standing for its leaf, then
 * the linker columns of every discovered layer, each with the columns its own query reads.
 */
export function richColumnReferences(id: ColumnUniversalId): ColumnUniversalId[] {
  const key = parseColumnIdSafely(id);
  if (isColumnFilteredKey(key) || isColumnSplitKey(key) || isColumnOverriddenKey(key))
    return [id, ...richColumnReferences(key.source).slice(1)];
  if (isColumnDiscoveredKey(key))
    return [
      id,
      ...richColumnReferences(key.column).slice(1),
      ...(key.path ?? []).flatMap((step) => richColumnReferences(step.column)),
    ];
  return [id];
}

/**
 * The qualifications of the join entry of a discovered column: those of its hit, from the
 * outermost discovered layer of `id` (under overrides and filters); none for other ids.
 */
export function hitQualifications(id: ColumnUniversalId): readonly AxisQualification[] {
  return discoveredKey(id)?.columnQualifications ?? [];
}

/**
 * The qualifications a discovered column puts on the primary columns of a table it is joined
 * onto, keyed by the leaf id of each primary column; none for other ids.
 */
export function queriesQualifications(
  id: ColumnUniversalId,
): Readonly<Record<string, readonly AxisQualification[]>> {
  return discoveredKey(id)?.queriesQualifications ?? {};
}

/**
 * `def` with each column of a join entry, of the root or under a filter or sort, made the query
 * its id stands for (`columnIdQuery`), and the qualifications a block's
 * `createPTableDefV3` gives discovered columns: a secondary column of an outer join gets its
 * {@link hitQualifications}, and the primary entry gets each secondary column's
 * {@link queriesQualifications} of the primary columns. Primary columns get none of their own.
 * Other nodes are taken as already built and kept as they are.
 */
export function richTableDef(
  def: PTableDefV2<ColumnUniversalId>,
  specOf: LeafSpecOf,
): PTableDefV2<ColumnUniversalId> {
  const expand = (node: SpecQuery): SpecQuery => {
    switch (node.type) {
      case "column":
        return columnIdQuery(node.column, specOf);
      case "innerJoin":
      case "fullJoin":
        return { ...node, entries: node.entries.map((e) => ({ ...e, entry: expand(e.entry) })) };
      case "outerJoin": {
        const primaryIds = topColumns(node.primary.entry);
        // Per secondary column, then per primary column in primary order, as createPTableDefV3.
        const fromSecondary = node.secondary.flatMap((s) => {
          if (s.entry.type !== "column") return [];
          const byPrimary = queriesQualifications(s.entry.column);
          return primaryIds.flatMap((p) => byPrimary[p] ?? []);
        });
        return {
          ...node,
          primary: withQualifications(
            { ...node.primary, entry: expand(node.primary.entry) },
            fromSecondary,
          ),
          secondary: node.secondary.map((s) =>
            s.entry.type !== "column"
              ? s
              : withQualifications(
                  { ...s, entry: expand(s.entry) },
                  hitQualifications(s.entry.column),
                ),
          ),
        };
      }
      case "filter":
      case "sort":
        return { ...node, input: expand(node.input) };
      default:
        return node;
    }
  };
  return { query: expand(def.query) };
}

function withQualifications(
  entry: SpecQueryJoinEntry,
  added: readonly AxisQualification[],
): SpecQueryJoinEntry {
  if (added.length === 0) return entry;
  return { ...entry, qualifications: [...(entry.qualifications ?? []), ...added] };
}

/** The columns a join entry joins at its top: its column, or those of a symmetric join. */
function topColumns(node: SpecQuery): ColumnUniversalId[] {
  if (node.type === "column") return [node.column];
  if (node.type === "innerJoin" || node.type === "fullJoin")
    return node.entries.flatMap((e) => topColumns(e.entry));
  return [];
}

/** The outermost discovered layer of `id`, under overrides and filters. */
function discoveredKey(id: ColumnUniversalId): ColumnDiscoveredKey | undefined {
  const key = parseColumnIdSafely(id);
  if (isColumnDiscoveredKey(key)) return key;
  if (isColumnFilteredKey(key) || isColumnSplitKey(key) || isColumnOverriddenKey(key))
    return discoveredKey(key.source);
  return undefined;
}
