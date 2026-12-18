import type { SpecQuery } from "../query";
import { mapSpecQueryColumns } from "../query";
import type { PObjectId } from "../../../pool";
import { isColumnDiscoveredKey } from "./discovered_column";
import type { AxisFilterByIdx } from "./filtered_column";
import { isColumnFilteredKey } from "./filtered_column";
import {
  extractPObjectId,
  parseColumnIdSafely,
  reconstructSpecFromId,
  type ColumnUniversalId,
} from "./ids";
import { isColumnOverriddenKey, type SpecOverrides } from "./overridden";
import type { SingleAxisSelector } from "./selectors";
import type { AxisSpec, PColumnSpec } from "./spec";
import type { ColumnSplitAxis } from "./split_column";
import { isColumnSplitKey, splitAxisFilters, splitColumnDomain } from "./split_column";

/**
 * The rules by which a column id stands for a query: one function per layer of an id, each
 * building the layer's query from the query of what the layer wraps. A block's column recipes
 * (`getQuery` of the sdk/model recipes) and the host ({@link columnIdQuery}) both build with them.
 *
 * In every layer the leaf that carries the data is named by the id of that layer, so the leaf of
 * the whole query is named by the outermost id: a filter or sort of a table refers to the column by
 * that id. Linker columns keep their own ids.
 */

/**
 * `query` with its column leaf named `from` named `to`; other column leaves (linkers, sub-anchors)
 * keep their ids.
 */
export function rebrandQueryLeaf(
  query: SpecQuery,
  from: ColumnUniversalId,
  to: ColumnUniversalId,
): SpecQuery {
  if (from === to) return query;
  return mapSpecQueryColumns(query, { column: (c) => (c === from ? to : c) });
}

/**
 * The query of a filtered column `id`: the query of its source (`sourceId`) with the axes of
 * `axisFilters` sliced (`sliceAxes`, axes named from the source's spec); the source's query itself
 * when there are no filters, and then `sourceSpec` is not read.
 *
 * @throws when a filter names an axis the source's spec does not have
 */
export function filteredColumnQuery(
  source: SpecQuery,
  sourceId: ColumnUniversalId,
  id: ColumnUniversalId,
  sourceSpec: () => PColumnSpec,
  axisFilters: readonly AxisFilterByIdx[],
): SpecQuery {
  const input = rebrandQueryLeaf(source, sourceId, id);
  if (axisFilters.length === 0) return input;
  const { axesSpec } = sourceSpec();
  return {
    type: "sliceAxes",
    input,
    axisFilters: axisFilters.map(([index, constant]) => {
      const axis = axesSpec[index];
      if (axis === undefined)
        throw new Error(`Column ${id} filters axis ${index}, which its source does not have.`);
      return { axisSelector: axisSelectorOf(axis), constant };
    }),
  };
}

/**
 * The query of the split column `id`: its source sliced, with the fixed values in the domain. It
 * carries no trace, which would repeat the source's trace for every column: the host adds the
 * `split:` trace entries when it resolves the column by `id`.
 */
export function splitColumnQuery({
  source,
  sourceId,
  id,
  sourceSpec,
  axes,
}: {
  source: SpecQuery;
  sourceId: ColumnUniversalId;
  id: ColumnUniversalId;
  sourceSpec: PColumnSpec;
  axes: readonly ColumnSplitAxis[];
}): SpecQuery {
  const sliced = filteredColumnQuery(
    source,
    sourceId,
    id,
    () => sourceSpec,
    splitAxisFilters(axes),
  );
  return overriddenColumnQuery(sliced, id, id, { domain: splitColumnDomain(sourceSpec, axes) });
}

/** The query of an overridden column `id`: the query of its source patched by `override`. */
export function overriddenColumnQuery(
  source: SpecQuery,
  sourceId: ColumnUniversalId,
  id: ColumnUniversalId,
  override: SpecOverrides,
): SpecQuery {
  return {
    type: "specOverride",
    input: rebrandQueryLeaf(source, sourceId, id),
    override,
  };
}

/**
 * The query of a discovered column `id`: its hit (`hitId`), joined through each linker of its path
 * (`linkerJoin`), `linkers[0]` outermost.
 */
export function discoveredColumnQuery(
  hit: SpecQuery,
  hitId: ColumnUniversalId,
  id: ColumnUniversalId,
  linkers: readonly SpecQuery[],
): SpecQuery {
  let query = rebrandQueryLeaf(hit, hitId, id);
  for (let i = linkers.length - 1; i >= 0; i--)
    query = { type: "linkerJoin", linker: linkers[i], secondary: [{ entry: query }] };
  return query;
}

/** The selector of one axis, with its domains when it has any. */
function axisSelectorOf(axis: AxisSpec): SingleAxisSelector {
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

/** The spec of an exported column, by its id; `undefined` when it has none (yet). */
export type LeafSpecOf = (leaf: PObjectId) => PColumnSpec | undefined;

/**
 * The query of the column `id` stands for, built from the id alone, with the specs of the exported
 * columns it reads from `specOf`:
 * - a leaf (local or global id) is the column itself;
 * - a filtered id slices the axes of its source ({@link filteredColumnQuery});
 * - a split id slices them and adds the fixed values to its domain ({@link splitColumnQuery});
 * - an overridden id patches the spec of its source ({@link overriddenColumnQuery});
 * - a discovered id is its hit, joined through each linker of its `path`
 *   ({@link discoveredColumnQuery}).
 *
 * @throws when a filtered id's source has no spec in `specOf`, or filters an axis it does not have
 */
export function columnIdQuery(id: ColumnUniversalId, specOf: LeafSpecOf): SpecQuery {
  const key = parseColumnIdSafely(id);
  if (isColumnFilteredKey(key))
    return filteredColumnQuery(
      columnIdQuery(key.source, specOf),
      key.source,
      id,
      () => specOfId(key.source, specOf),
      key.axisFilters,
    );
  if (isColumnSplitKey(key))
    return splitColumnQuery({
      source: columnIdQuery(key.source, specOf),
      sourceId: key.source,
      id,
      sourceSpec: specOfId(key.source, specOf),
      axes: key.axes,
    });
  if (isColumnOverriddenKey(key))
    return overriddenColumnQuery(
      columnIdQuery(key.source, specOf),
      key.source,
      id,
      key.specOverrides,
    );
  if (isColumnDiscoveredKey(key))
    return discoveredColumnQuery(
      columnIdQuery(key.column, specOf),
      key.column,
      id,
      (key.path ?? []).map((step) => columnIdQuery(step.column, specOf)),
    );
  return { type: "column", column: id };
}

/** The spec the column `id` stands for. */
function specOfId(id: ColumnUniversalId, specOf: LeafSpecOf): PColumnSpec {
  const leaf = extractPObjectId(id);
  const spec = specOf(leaf);
  if (spec === undefined) throw new Error(`Column ${leaf} has no spec.`);
  return reconstructSpecFromId(spec, id);
}
