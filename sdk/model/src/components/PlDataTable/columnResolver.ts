import type {
  ColumnUniversalId,
  PTableColumnId,
  PTableColumnIdColumn,
} from "@milaboratories/pl-model-common";
import {
  getAxisId,
  isColumnDiscoveredKey,
  isColumnFilteredKey,
  isColumnOverriddenKey,
  isColumnSplitKey,
  matchAxisId,
  parseColumnIdSafely,
  splitAxisFilters,
} from "@milaboratories/pl-model-common";
import { once } from "es-toolkit";
import type { ColumnRecipe } from "../../columns";

/**
 * Where a reference comes from, which decides what an id stands for when no column has it:
 * - `"block"`: a setting of the block. The id of a column that others are built on, such as
 *   the source of a split, stands for the first of them. Any other id stands for the only
 *   column of its source with the same fixed axis values.
 * - `"saved-filter"`: a filter the user saved. It moves only to a column with the same
 *   fixed axis values, and only when one column fits, so it never picks a sample.
 * - `"saved-sorting"`: a sorting the user saved. It needs a column with exactly this id.
 * - `"deprecated-v2"`: as `"block"`, but any other id stands for the first column of its
 *   source.
 */
export type ColumnRefOrigin = "block" | "saved-filter" | "saved-sorting" | "deprecated-v2";

/**
 * Resolves a user-supplied PTableColumnId against the discovered set of
 * columns and axes, and returns a ref carrying the recipe's full id — the same
 * id that appears as the leaf in the emitted SpecQuery, so engine-side dedup is
 * consistent with the resolver's view. {@link ColumnRefOrigin} says what an id
 * that no column has stands for.
 * Axis refs are checked against the union of axes spanned by the columns and
 * pass through unchanged on hit.
 * Returns `undefined` when the reference cannot be matched.
 */
export type ColumnResolver = (
  ref: PTableColumnId,
  origin: ColumnRefOrigin,
) => PTableColumnId | undefined;

export function createColumnResolver(columns: ColumnRecipe[]): ColumnResolver {
  const axisIds = columns.flatMap((column) => column.getSpec().axesSpec.map(getAxisId));
  const ids = new Set(columns.map((column) => column.id));
  const getIndex = once(() => indexColumnIds(ids));

  const resolveId = (
    id: ColumnUniversalId,
    origin: ColumnRefOrigin,
  ): ColumnUniversalId | undefined => {
    if (ids.has(id)) {
      return id;
    }
    if (origin === "saved-sorting") {
      return undefined;
    }
    const { builtOn, bySourceAndValues } = getIndex();
    const builtOnId = builtOn.get(id) ?? [];
    if (builtOnId.length > 0 && origin !== "saved-filter") {
      return builtOnId[0];
    }
    const { source, fixedValues } = parseLayers(id);
    if (origin === "deprecated-v2") {
      return builtOn.get(source)?.[0];
    }
    const sameValues = bySourceAndValues.get(source + fixedValues) ?? [];
    // The renamed form of the column itself wins over another path to its source.
    const renamed = sameValues.filter((match) => builtOnId.includes(match));
    return [renamed, sameValues].find(({ length }) => length === 1)?.[0];
  };

  return (ref, origin) => {
    if (ref.type === "axis") {
      if (!axisIds.some((axisId) => matchAxisId(ref.id, axisId))) {
        return undefined;
      }
      return ref;
    }
    const id = resolveId(ref.id, origin);
    if (id === undefined) {
      return undefined;
    }
    return { type: "column", id } satisfies PTableColumnIdColumn;
  };
}

function indexColumnIds(ids: Iterable<ColumnUniversalId>) {
  const parsed = Array.from(ids, (id) => ({ id, ...parseLayers(id) }));
  const layers = parsed.flatMap(({ id, layers }) => layers.map((layer) => ({ layer, id })));
  return {
    builtOn: groupIds(layers, ({ layer }) => layer),
    bySourceAndValues: groupIds(parsed, ({ source, fixedValues }) => source + fixedValues),
  };
}

function groupIds<T extends { id: ColumnUniversalId }, K>(
  items: T[],
  getKey: (item: T) => K,
): Map<K, ColumnUniversalId[]> {
  return new Map(
    Array.from(Map.groupBy(items, getKey), ([key, group]) => [key, group.map(({ id }) => id)]),
  );
}

type ColumnIdLayers = {
  /** The id, the id it wraps, the id that one wraps, and so on down to `source`. */
  layers: ColumnUniversalId[];
  source: ColumnUniversalId;
  /** The filters of each filter layer, the outermost first, in comparable form. */
  fixedValues: string;
};

function parseLayers(id: ColumnUniversalId): ColumnIdLayers {
  const key = parseColumnIdSafely(id);
  if (isColumnFilteredKey(key)) {
    const inner = parseLayers(key.source);
    return {
      layers: [id, ...inner.layers],
      source: inner.source,
      fixedValues: JSON.stringify(key.axisFilters) + inner.fixedValues,
    };
  }
  if (isColumnSplitKey(key)) {
    const inner = parseLayers(key.source);
    return {
      layers: [id, ...inner.layers],
      source: inner.source,
      fixedValues: JSON.stringify(splitAxisFilters(key.axes)) + inner.fixedValues,
    };
  }
  if (isColumnOverriddenKey(key) || isColumnDiscoveredKey(key)) {
    const inner = parseLayers(isColumnOverriddenKey(key) ? key.source : key.column);
    return { ...inner, layers: [id, ...inner.layers] };
  }
  return { layers: [id], source: id, fixedValues: "" };
}
