import { isJsonEqual } from "@milaboratories/helpers";
import type {
  PTableColumnId,
  PlDataTableColumnChanges,
  PlDataTableStateV2CacheEntry,
  PlTableColumnIdJson,
} from "@platforma-sdk/model";
import { canonicalizeJson, parseJson } from "@platforma-sdk/model";

/** Order and visibility of the table's columns, the row number column left out. */
export type ColumnLayout = {
  /** All columns, hidden ones included */
  order: PlTableColumnIdJson[];
  hidden: PlTableColumnIdJson[];
};

/** What the table shows while the user changed nothing. */
export type DefaultColumnLayout = ColumnLayout & {
  /** Columns the grid keeps on the left; they come first in `order` */
  locked: ReadonlySet<PlTableColumnIdJson>;
};

/** The fields of a cache entry that say how the user arranged the columns. */
export type StoredColumnFields = Pick<
  PlDataTableStateV2CacheEntry,
  "gridState" | "hiddenColIds" | "columnChanges"
>;

/** The default layout with the user's changes. Changes of columns it lacks have no effect. */
export function applyColumnChanges(
  defaults: DefaultColumnLayout,
  changes: null | PlDataTableColumnChanges,
): ColumnLayout {
  if (changes === null) {
    return defaults;
  }
  const shown = new Set(changes.shown.map(toColId));
  const hidden = new Set([
    ...defaults.hidden.filter((colId) => !shown.has(colId)),
    ...changes.hidden.map(toColId),
  ]);
  return {
    order: [...defaults.locked, ...moveColumns(movableOrder(defaults), changes.moved)],
    hidden: defaults.order.filter((colId) => hidden.has(colId)),
  };
}

/**
 * What turns the default layout into `layout`, `null` when nothing does. A column the user
 * showed or hid stays listed while the defaults agree: they may change back. Changes of
 * columns that `layout` lacks are taken over from `previous`: they may come back. While a
 * move waits for such a column, the other moves stay too, because its place builds on them.
 */
export function diffColumnLayout({
  defaults,
  layout,
  previous,
}: {
  defaults: DefaultColumnLayout;
  layout: ColumnLayout;
  previous: null | PlDataTableColumnChanges;
}): null | PlDataTableColumnChanges {
  const inDefaults = new Set(defaults.order);
  const order = layout.order.filter((colId) => inDefaults.has(colId));
  const inLayout = new Set(order);
  const isAbsent = (id: PTableColumnId) => !inLayout.has(toColId(id));

  const hiddenByDefault = new Set(defaults.hidden);
  const hidden = new Set(layout.hidden);
  const shownBefore = new Set(previous?.shown.map(toColId));
  const hiddenBefore = new Set(previous?.hidden.map(toColId));

  const movable = movableOrder({ ...defaults, order });
  const movedBy = (moves: PlDataTableColumnChanges["moved"]) =>
    moveColumns(movableOrder(defaults), moves).filter((colId) => inLayout.has(colId));
  const previousMoves = previous?.moved ?? [];
  const movableBefore = movedBy(previousMoves);
  const isWaiting = previousMoves.some(
    ({ column, after }) => isAbsent(column) || (after !== null && isAbsent(after)),
  );
  // Of two swapped neighbors, either may be the dragged one: each direction names one.
  const movedNow = new Set(
    [...findMoves(movableBefore, movable), ...findMoves(movable, movableBefore)].map(({ column }) =>
      toColId(column),
    ),
  );
  const keptMoves = isWaiting
    ? previousMoves.filter(({ column }) => !movedNow.has(toColId(column)))
    : [];

  return nullIfEmpty({
    shown: mergeIds(
      order.filter(
        (colId) => !hidden.has(colId) && (hiddenByDefault.has(colId) || shownBefore.has(colId)),
      ),
      previous?.shown.filter(isAbsent),
    ),
    hidden: mergeIds(
      order.filter(
        (colId) => hidden.has(colId) && (!hiddenByDefault.has(colId) || hiddenBefore.has(colId)),
      ),
      previous?.hidden.filter(isAbsent),
    ),
    moved: isJsonEqual(movable, movableBefore)
      ? previousMoves
      : [...keptMoves, ...findMoves(movedBy(keptMoves), movable)],
  });
}

/**
 * The user's changes as an entry stores them. An entry of an earlier version, or one a
 * block wrote, lists all columns instead; it is compared with the default layout, and an
 * optional column that its order does not know keeps its default visibility. A list wins
 * over the changes stored next to it.
 */
export function readColumnChanges(
  defaults: DefaultColumnLayout,
  { gridState, hiddenColIds, columnChanges }: StoredColumnFields,
): null | PlDataTableColumnChanges {
  const storedOrder = gridState.columnOrder?.orderedColIds;
  const storedHidden = hiddenColIds?.map(toColId) ?? gridState.columnVisibility?.hiddenColIds;
  if (storedOrder === undefined && storedHidden === undefined) {
    return columnChanges ?? null;
  }

  const changed = applyColumnChanges(defaults, columnChanges ?? null);
  const hidden = storedHidden ?? changed.hidden;
  const hiddenByDefault = new Set(defaults.hidden);
  return diffColumnLayout({
    defaults,
    layout: { order: storedOrder ?? changed.order, hidden },
    previous: {
      shown: columnChanges?.shown ?? [],
      // Keeps the hidden columns that the table lacks now.
      hidden: mergeIds(
        hidden.filter((colId) => !hiddenByDefault.has(colId)),
        columnChanges?.hidden,
      ),
      moved: columnChanges?.moved ?? [],
    },
  });
}

/** The layout an entry asks for. */
export function readColumnLayout(
  defaults: DefaultColumnLayout,
  fields: StoredColumnFields,
): ColumnLayout {
  return applyColumnChanges(defaults, readColumnChanges(defaults, fields));
}

function toColId(id: PTableColumnId): PlTableColumnIdJson {
  return canonicalizeJson<PTableColumnId>(id);
}

function nullIfEmpty(changes: PlDataTableColumnChanges): null | PlDataTableColumnChanges {
  return Object.values(changes).some((part) => part.length > 0) ? changes : null;
}

/** One list in a fixed order, so that equal sets of columns compare equal. */
function mergeIds(colIds: PlTableColumnIdJson[], others: PTableColumnId[] = []): PTableColumnId[] {
  return new Set([...colIds, ...others.map(toColId)])
    .values()
    .toArray()
    .sort()
    .map((colId) => parseJson<PTableColumnId>(colId));
}

/** The order without the locked columns: they stay first, and no move names them. */
function movableOrder({ order, locked }: DefaultColumnLayout): PlTableColumnIdJson[] {
  return order.filter((colId) => !locked.has(colId));
}

/**
 * `order` with the columns moved one after another. A move has no effect when `order` lacks
 * its column or the one before it.
 */
function moveColumns(
  order: PlTableColumnIdJson[],
  moves: PlDataTableColumnChanges["moved"],
): PlTableColumnIdJson[] {
  // A linked list; `null` is both of its ends.
  const next = new Map<null | PlTableColumnIdJson, null | PlTableColumnIdJson>();
  const previous = new Map<null | PlTableColumnIdJson, null | PlTableColumnIdJson>();
  const link = (left: null | PlTableColumnIdJson, right: null | PlTableColumnIdJson) => {
    next.set(left, right);
    previous.set(right, left);
  };
  for (const [index, colId] of order.entries()) {
    link(index === 0 ? null : order[index - 1], colId);
  }
  link(order.at(-1) ?? null, null);

  for (const { column, after } of moves) {
    const colId = toColId(column);
    const target = after === null ? null : toColId(after);
    if (colId !== target && next.has(colId) && next.has(target)) {
      link(previous.get(colId) ?? null, next.get(colId) ?? null);
      link(colId, next.get(target) ?? null);
      link(target, colId);
    }
  }

  const moved: PlTableColumnIdJson[] = [];
  for (let colId = next.get(null) ?? null; colId !== null; colId = next.get(colId) ?? null) {
    moved.push(colId);
  }
  return moved;
}

/**
 * The fewest moves that turn `from` into `to`, two orders of the same columns. The
 * columns outside a longest run that both orders share are the ones that moved.
 */
function findMoves(
  from: PlTableColumnIdJson[],
  to: PlTableColumnIdJson[],
): PlDataTableColumnChanges["moved"] {
  const positions = new Map(from.map((colId, position) => [colId, position]));
  const kept = longestIncreasingRun(to.map((colId) => positions.get(colId) ?? -1));
  return to
    .map((colId, index) => ({ index, colId, after: index === 0 ? null : to[index - 1] }))
    .filter(({ index }) => !kept.has(index))
    .map(({ colId, after }) => ({
      column: parseJson<PTableColumnId>(colId),
      after: after === null ? null : parseJson<PTableColumnId>(after),
    }));
}

/** Indices of a longest increasing subsequence of `values`, by patience sorting with a binary search. */
function longestIncreasingRun(values: number[]): Set<number> {
  /** For each length, the index of the smallest value that ends a run of that length */
  const ends: number[] = [];
  const previous: (number | undefined)[] = [];
  for (const index of values.keys()) {
    let length = 0;
    let upper = ends.length;
    while (length < upper) {
      const middle = (length + upper) >>> 1;
      if (values[ends[middle]] < values[index]) {
        length = middle + 1;
      } else {
        upper = middle;
      }
    }
    previous.push(ends[length - 1]);
    ends[length] = index;
  }
  const run = new Set<number>();
  for (let index = ends.at(-1); index !== undefined; index = previous[index]) {
    run.add(index);
  }
  return run;
}
