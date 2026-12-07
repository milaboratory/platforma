import {
  extractPObjectId,
  isColumnDiscoveredKey,
  isColumnFilteredKey,
  isColumnOverriddenKey,
  mapSpecQueryColumns,
  parseColumnIdSafely,
  reconstructSpecFromId,
  type AxisQualification,
  type AxisSpec,
  type ColumnDiscoveredKey,
  type ColumnUniversalId,
  type PColumnSpec,
  type PObjectId,
  type PTableDefV2,
  type SingleAxisSelector,
  type SpecQuery,
  type SpecQueryJoinEntry,
} from "@milaboratories/pl-model-common";

/** The spec of an exported column, by its id; `undefined` when it has none (yet). */
export type LeafSpecOf = (leaf: PObjectId) => PColumnSpec | undefined;

/**
 * The query of the column `id` stands for, built on the host the way the sdk/model recipes'
 * `getQuery` builds it in a block's model, without running them:
 * - a leaf (local or global id) is the column itself;
 * - a filtered id slices the axes of its source (`sliceAxes`, axes named from the source's spec);
 * - an overridden id patches the spec of its source (`specOverride`);
 * - a discovered id is its hit, joined through each linker of its `path` (`linkerJoin`, the
 *   first linker outermost).
 *
 * In every layer the leaf that carries the data is named by the id of that layer, so the leaf of
 * the whole query is named by `id`: a filter or sort of a table refers to the column by `id`.
 * Linker columns keep their own ids.
 *
 * @throws when a filtered id's source has no spec in `specOf`, or filters an axis it does not have
 */
export function richColumnQuery(id: ColumnUniversalId, specOf: LeafSpecOf): SpecQuery {
  const key = parseColumnIdSafely(id);
  if (isColumnFilteredKey(key)) {
    const input = rebrand(richColumnQuery(key.source, specOf), key.source, id);
    if (key.axisFilters.length === 0) return input;
    const sourceSpec = specOfId(key.source, specOf);
    return {
      type: "sliceAxes",
      input,
      axisFilters: key.axisFilters.map(([index, constant]) => {
        const axis = sourceSpec.axesSpec[index];
        if (axis === undefined)
          throw new Error(`Column ${id} filters axis ${index}, which its source does not have.`);
        return { axisSelector: axisSelector(axis), constant };
      }),
    };
  }
  if (isColumnOverriddenKey(key))
    return {
      type: "specOverride",
      input: rebrand(richColumnQuery(key.source, specOf), key.source, id),
      override: key.specOverrides,
    };
  if (isColumnDiscoveredKey(key)) {
    let query = rebrand(richColumnQuery(key.column, specOf), key.column, id);
    const path = key.path ?? [];
    for (let i = path.length - 1; i >= 0; i--)
      query = {
        type: "linkerJoin",
        linker: richColumnQuery(path[i].column, specOf),
        secondary: [{ entry: query }],
      };
    return query;
  }
  return { type: "column", column: id };
}

/**
 * The ids whose exported columns the query of `id` reads: `id` itself, standing for its leaf, then
 * the linker columns of every discovered layer, each with the columns its own query reads.
 */
export function richColumnReferences(id: ColumnUniversalId): ColumnUniversalId[] {
  const key = parseColumnIdSafely(id);
  if (isColumnFilteredKey(key) || isColumnOverriddenKey(key))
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
 * its id stands for ({@link richColumnQuery}), and the qualifications a block's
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
        return richColumnQuery(node.column, specOf);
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
  if (isColumnFilteredKey(key) || isColumnOverriddenKey(key)) return discoveredKey(key.source);
  return undefined;
}

/** `query` with its leaf named `from` named `to`; linker columns keep their ids. */
function rebrand(query: SpecQuery, from: ColumnUniversalId, to: ColumnUniversalId): SpecQuery {
  if (from === to) return query;
  return mapSpecQueryColumns(query, { column: (c) => (c === from ? to : c) });
}

/** The spec the column `id` stands for. */
function specOfId(id: ColumnUniversalId, specOf: LeafSpecOf): PColumnSpec {
  const leaf = extractPObjectId(id);
  const spec = specOf(leaf);
  if (spec === undefined) throw new Error(`Column ${leaf} has no spec.`);
  return reconstructSpecFromId(spec, id);
}

/** The selector of one axis, with its domains when it has any, as the recipes write it. */
function axisSelector(axis: AxisSpec): SingleAxisSelector {
  return {
    name: axis.name,
    type: axis.type,
    ...(axis.domain !== undefined && Object.keys(axis.domain).length > 0
      ? { domain: axis.domain }
      : {}),
    ...(axis.contextDomain !== undefined && Object.keys(axis.contextDomain).length > 0
      ? { contextDomain: axis.contextDomain }
      : {}),
  };
}
