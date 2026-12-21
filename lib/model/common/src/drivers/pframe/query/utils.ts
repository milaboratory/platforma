import { canonicalizeJson } from "../../../json";
import { assertNever } from "../../../util";
import type { DataQuery } from "./query_data";
import type {
  SpecQueryBooleanExpression,
  SpecQueryExpression,
  SpecQuery,
  SpecQueryJoinEntry,
} from "./query_spec";

const BOOLEAN_TYPES = new Set<SpecQueryBooleanExpression["type"]>([
  "numericComparison",
  "stringEquals",
  "stringContains",
  "stringContainsFuzzy",
  "stringRegex",
  "isNull",
  "not",
  "and",
  "or",
  "isIn",
  // "isInPolygon",  -- disabled until the Rust executor wires it up
]);

export function isBooleanExpression(expr: SpecQueryExpression): expr is SpecQueryBooleanExpression {
  return BOOLEAN_TYPES.has(
    // @ts-expect-error -- TypeScript doesn't understand the discriminated union here, but we do at runtime
    expr.type,
  );
}

/**
 * Recursively traverses a SpecQuery tree bottom-up, applying visitor callbacks.
 *
 * Traversal order:
 * 1. Recurse into child queries
 * 2. Apply `column` to transform column references in leaf nodes
 * 3. Apply `joinEntry` to each join entry (with inner query already traversed)
 * 4. Assemble node with transformed children
 * 5. Apply `node` to the assembled node
 */
export function traverseQuerySpec<C1, C2>(
  query: SpecQuery<C1>,
  visitor: {
    /** Transform column references in leaf nodes (column, sparseToDenseColumn). */
    column: (c: C1) => C2;
    /** Visit a node after its children have been traversed. */
    node?: (node: SpecQuery<C2>) => SpecQuery<C2>;
    /** Visit a join entry after its inner query has been traversed. */
    joinEntry?: (entry: SpecQueryJoinEntry<C2>) => SpecQueryJoinEntry<C2>;
  },
): SpecQuery<C2> {
  const traverseEntry = (entry: SpecQueryJoinEntry<C1>): SpecQueryJoinEntry<C2> => {
    const traversed: SpecQueryJoinEntry<C2> = {
      ...entry,
      entry: traverseQuerySpec(entry.entry, visitor),
    };
    return visitor.joinEntry ? visitor.joinEntry(traversed) : traversed;
  };

  let result: SpecQuery<C2>;
  switch (query.type) {
    case "column":
      result = { type: "column", column: visitor.column(query.column) };
      break;
    case "sparseToDenseColumn":
      result = { ...query, column: visitor.column(query.column) };
      break;
    case "inlineColumn":
      result = query;
      break;
    case "innerJoin":
    case "fullJoin":
      result = { ...query, entries: query.entries.map(traverseEntry) };
      break;
    case "outerJoin":
      result = {
        ...query,
        primary: traverseEntry(query.primary),
        secondary: query.secondary.map(traverseEntry),
      };
      break;
    case "linkerJoin": {
      // Back-compat: pre-#c7309fc8 blocks emit `linker` as `{ column }` without
      // a `type` — tag it as a `column` node so recursion handles it normally.
      const linker =
        "type" in query.linker
          ? query.linker
          : ({ type: "column", column: (query.linker as { column: C1 }).column } as SpecQuery<C1>);
      result = {
        ...query,
        linker: traverseQuerySpec(linker, visitor),
        secondary: query.secondary.map(traverseEntry),
      };
      break;
    }
    case "filter":
    case "sort":
    case "sliceAxes":
    case "transformColumns":
    case "specOverride":
      result = { ...query, input: traverseQuerySpec(query.input, visitor) };
      break;
    default:
      assertNever(query);
  }

  return visitor.node ? visitor.node(result) : result;
}

/**
 * Recursively traverses a DataQuery tree top-down. `visit` gets each node with the context its
 * parent passed down, and returns the context for the node's children.
 *
 * The linker of a `linkerJoin` is a column reference, not a node: it is read on the join itself.
 */
export function traverseQueryData<Context>(
  query: DataQuery,
  {
    context,
    visit,
  }: {
    /** Context of the root node. */
    context: Context;
    /** Visit a node before its children. */
    visit: (node: DataQuery, context: Context) => Context;
  },
): void {
  const childContext = visit(query, context);
  const traverseChild = (child: DataQuery) =>
    traverseQueryData(child, { context: childContext, visit });

  switch (query.type) {
    case "column":
    case "sparseToDenseColumn":
    case "inlineColumn":
      return;
    case "innerJoin":
    case "fullJoin":
      for (const { entry } of query.entries) traverseChild(entry);
      return;
    case "outerJoin":
      for (const { entry } of [query.primary, ...query.secondary]) traverseChild(entry);
      return;
    case "linkerJoin":
      for (const { entry } of query.secondary) traverseChild(entry);
      return;
    case "sliceAxes":
    case "sort":
    case "filter":
    case "transformColumns":
      traverseChild(query.input);
      return;
    default:
      assertNever(query);
  }
}

/** Recursively maps all column references in a SpecQuery tree. */
export function mapSpecQueryColumns<C1, C2>(
  query: SpecQuery<C1>,
  visitor: {
    /** Transform column references in leaf nodes (column, sparseToDenseColumn). */
    column: (c: C1) => C2;
    /** Visit a node after its children have been traversed. */
    node?: (node: SpecQuery<C2>) => SpecQuery<C2>;
    /** Visit a join entry after its inner query has been traversed. */
    joinEntry?: (entry: SpecQueryJoinEntry<C2>) => SpecQueryJoinEntry<C2>;
  },
): SpecQuery<C2> {
  return traverseQuerySpec(query, visitor);
}

/** Collects all column references from a SpecQuery tree. */
export function collectSpecQueryColumns<C>(query: SpecQuery<C>): C[] {
  const result: C[] = [];
  traverseQuerySpec(query, {
    column: (c: C) => {
      result.push(c);
      return c;
    },
  });
  return result;
}

export function sortSpecQuery(query: SpecQuery): SpecQuery {
  return traverseQuerySpec(query, {
    column: (c) => c,
    node: (node) => {
      switch (node.type) {
        case "sparseToDenseColumn":
          return {
            ...node,
            // toSorted preserves array length but the type system widens
            // the non-empty tuple back to a plain array, so re-narrow.
            axes: node.axes.toSorted((a, b) =>
              canonicalizeJson(a).localeCompare(canonicalizeJson(b)),
            ) as typeof node.axes,
          };
        case "innerJoin":
        case "fullJoin": {
          const sorted = [...node.entries].sort(cmpQueryJoinEntrySpec);
          return { ...node, entries: sorted };
        }
        case "outerJoin": {
          const sorted = [...node.secondary].sort(cmpQueryJoinEntrySpec);
          return { ...node, secondary: sorted };
        }
        case "linkerJoin": {
          const sorted = [...node.secondary].sort(cmpQueryJoinEntrySpec);
          return { ...node, secondary: sorted };
        }
        case "sliceAxes":
          return {
            ...node,
            axisFilters: node.axisFilters.toSorted((a, b) => {
              const ak = canonicalizeJson(a.axisSelector);
              const bk = canonicalizeJson(b.axisSelector);
              return ak < bk ? -1 : ak === bk ? 0 : 1;
            }),
          };
        default:
          return node;
      }
    },
    joinEntry: (entry) => {
      // Preserve absence of `qualifications` (absent == `[]`) so canonical
      // output is stable across both input forms.
      if (entry.qualifications === undefined || entry.qualifications.length === 0) {
        return entry;
      }
      return {
        ...entry,
        qualifications: entry.qualifications.toSorted((a, b) => {
          const ak = canonicalizeJson(a.axis);
          const bk = canonicalizeJson(b.axis);
          return ak < bk ? -1 : ak === bk ? 0 : 1;
        }),
      };
    },
  });
}

function cmpQuerySpec(lhs: SpecQuery, rhs: SpecQuery): number {
  if (lhs.type !== rhs.type) {
    return lhs.type < rhs.type ? -1 : 1;
  }
  switch (lhs.type) {
    case "column":
      return lhs.column < (rhs as typeof lhs).column
        ? -1
        : lhs.column === (rhs as typeof lhs).column
          ? 0
          : 1;
    case "inlineColumn":
      return lhs.spec.columnId < (rhs as typeof lhs).spec.columnId
        ? -1
        : lhs.spec.columnId === (rhs as typeof lhs).spec.columnId
          ? 0
          : 1;
    case "sparseToDenseColumn":
      return lhs.column < (rhs as typeof lhs).column
        ? -1
        : lhs.column === (rhs as typeof lhs).column
          ? 0
          : 1;
    case "innerJoin":
    case "fullJoin": {
      const rhsJoin = rhs as typeof lhs;
      if (lhs.entries.length !== rhsJoin.entries.length) {
        return lhs.entries.length - rhsJoin.entries.length;
      }
      for (let i = 0; i < lhs.entries.length; i++) {
        const cmp = cmpQueryJoinEntrySpec(lhs.entries[i], rhsJoin.entries[i]);
        if (cmp !== 0) return cmp;
      }
      return 0;
    }
    case "outerJoin": {
      const rhsOuter = rhs as typeof lhs;
      const cmp = cmpQueryJoinEntrySpec(lhs.primary, rhsOuter.primary);
      if (cmp !== 0) return cmp;
      if (lhs.secondary.length !== rhsOuter.secondary.length) {
        return lhs.secondary.length - rhsOuter.secondary.length;
      }
      for (let i = 0; i < lhs.secondary.length; i++) {
        const cmp = cmpQueryJoinEntrySpec(lhs.secondary[i], rhsOuter.secondary[i]);
        if (cmp !== 0) return cmp;
      }
      return 0;
    }
    case "linkerJoin": {
      const rhsLinker = rhs as typeof lhs;
      const cmp = cmpQuerySpec(lhs.linker, rhsLinker.linker);
      if (cmp !== 0) return cmp;
      if (lhs.secondary.length !== rhsLinker.secondary.length) {
        return lhs.secondary.length - rhsLinker.secondary.length;
      }
      for (let i = 0; i < lhs.secondary.length; i++) {
        const cmp = cmpQueryJoinEntrySpec(lhs.secondary[i], rhsLinker.secondary[i]);
        if (cmp !== 0) return cmp;
      }
      return 0;
    }
    case "sliceAxes":
      return cmpQuerySpec(lhs.input, (rhs as typeof lhs).input);
    case "sort":
      return cmpQuerySpec(lhs.input, (rhs as typeof lhs).input);
    case "filter":
      return cmpQuerySpec(lhs.input, (rhs as typeof lhs).input);
    case "specOverride": {
      const rhsSo = rhs as typeof lhs;
      const cmp = cmpQuerySpec(lhs.input, rhsSo.input);
      if (cmp !== 0) return cmp;
      return canonicalizeJson(lhs.override).localeCompare(canonicalizeJson(rhsSo.override));
    }
    case "transformColumns": {
      const rhsTc = rhs as typeof lhs;
      const cmp = cmpQuerySpec(lhs.input, rhsTc.input);
      if (cmp !== 0) return cmp;
      const modeCmp = lhs.mode.localeCompare(rhsTc.mode);
      if (modeCmp !== 0) return modeCmp;
      // Column entries are positional; compare by canonical JSON.
      return canonicalizeJson(lhs.columns).localeCompare(canonicalizeJson(rhsTc.columns));
    }
    default:
      assertNever(lhs);
  }
}

function cmpQueryJoinEntrySpec(lhs: SpecQueryJoinEntry, rhs: SpecQueryJoinEntry): number {
  const cmp = cmpQuerySpec(lhs.entry, rhs.entry);
  if (cmp !== 0) return cmp;
  // Absent `qualifications` is equivalent to an empty list.
  const lhsQ = lhs.qualifications ?? [];
  const rhsQ = rhs.qualifications ?? [];
  if (lhsQ.length !== rhsQ.length) {
    return lhsQ.length - rhsQ.length;
  }
  for (let i = 0; i < lhsQ.length; i++) {
    const l = canonicalizeJson(lhsQ[i]);
    const r = canonicalizeJson(rhsQ[i]);
    if (l !== r) return l < r ? -1 : 1;
  }
  return 0;
}
