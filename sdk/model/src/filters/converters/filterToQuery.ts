import { assertNever } from "@milaboratories/pl-model-common";
import type {
  ColumnUniversalId,
  FilterSpec,
  FilterSpecLeaf,
  SingleAxisSelector,
  SpecQueryExpression,
} from "@milaboratories/pl-model-common";
import { traverseFilterSpec } from "../traverse";

export type QueryColumnIdAxis = {
  type: "axis";
  /**
   * The axis: a whole axis id (`AxisId`), or a selector the engine matches against the axes of the
   * query (it refuses a selector that matches no axis or several).
   */
  id: SingleAxisSelector;
};

export type QueryColumnIdColumn = {
  type: "column";
  /** May be a rich {@link ColumnUniversalId} (Discovered / Overridden / Filtered) or bare PObjectId. */
  id: ColumnUniversalId;
};

export type QueryColumnId = QueryColumnIdAxis | QueryColumnIdColumn;

/** Converts a QueryColumnId object into a SpecQueryExpression reference. */
function resolveColumnRef(col: QueryColumnId): SpecQueryExpression {
  return col.type === "axis"
    ? { type: "axisRef", value: col.id }
    : { type: "columnRef", value: col.id };
}

/** Converts a FilterSpec tree into a SpecQueryExpression. */
export function filterSpecToSpecQueryExpr<Leaf extends FilterSpecLeaf<QueryColumnId>>(
  filter: FilterSpec<Leaf>,
): SpecQueryExpression {
  return traverseFilterSpec(filter, {
    leaf: leafToSpecQueryExpr,
    and: (inputs) => {
      if (inputs.length === 0) {
        throw new Error("AND filter requires at least one operand");
      }
      return { type: "and", input: inputs };
    },
    or: (inputs) => {
      if (inputs.length === 0) {
        throw new Error("OR filter requires at least one operand");
      }
      return { type: "or", input: inputs };
    },
    not: (input) => ({ type: "not", input }),
  });
}

function leafToSpecQueryExpr<Leaf extends FilterSpecLeaf<QueryColumnId>>(
  filter: Leaf,
): SpecQueryExpression {
  switch (filter.type) {
    case "patternEquals":
      return {
        type: "stringEquals",
        input: resolveColumnRef(filter.column),
        value: filter.value,
        caseInsensitive: false,
      };
    case "patternNotEquals":
      return {
        type: "not",
        input: {
          type: "stringEquals",
          input: resolveColumnRef(filter.column),
          value: filter.value,
          caseInsensitive: false,
        },
      };
    case "patternContainSubsequence":
      return {
        type: "stringContains",
        input: resolveColumnRef(filter.column),
        value: filter.value,
        caseInsensitive: false,
      };
    case "patternNotContainSubsequence":
      return {
        type: "not",
        input: {
          type: "stringContains",
          input: resolveColumnRef(filter.column),
          value: filter.value,
          caseInsensitive: false,
        },
      };
    case "patternMatchesRegularExpression":
      return {
        type: "stringRegex",
        input: resolveColumnRef(filter.column),
        value: filter.value,
      };
    case "patternFuzzyContainSubsequence":
      return {
        type: "stringContainsFuzzy",
        input: resolveColumnRef(filter.column),
        value: filter.value,
        maxEdits: filter.maxEdits ?? 1,
        caseInsensitive: false,
        substitutionsOnly: filter.substitutionsOnly ?? false,
        wildcard: filter.wildcard ?? null,
      };

    case "equal":
      return {
        type: "numericComparison",
        operand: "eq",
        left: resolveColumnRef(filter.column),
        right: { type: "constant", value: filter.x },
      };
    case "notEqual":
      return {
        type: "numericComparison",
        operand: "ne",
        left: resolveColumnRef(filter.column),
        right: { type: "constant", value: filter.x },
      };
    case "lessThan":
      return {
        type: "numericComparison",
        operand: "lt",
        left: resolveColumnRef(filter.column),
        right: { type: "constant", value: filter.x },
      };
    case "greaterThan":
      return {
        type: "numericComparison",
        operand: "gt",
        left: resolveColumnRef(filter.column),
        right: { type: "constant", value: filter.x },
      };
    case "lessThanOrEqual":
      return {
        type: "numericComparison",
        operand: "le",
        left: resolveColumnRef(filter.column),
        right: { type: "constant", value: filter.x },
      };
    case "greaterThanOrEqual":
      return {
        type: "numericComparison",
        operand: "ge",
        left: resolveColumnRef(filter.column),
        right: { type: "constant", value: filter.x },
      };

    case "equalToColumn":
      return {
        type: "numericComparison",
        operand: "eq",
        left: resolveColumnRef(filter.column),
        right: resolveColumnRef(filter.rhs),
      };
    case "lessThanColumn": {
      const left = resolveColumnRef(filter.column);
      const right = resolveColumnRef(filter.rhs);
      if (filter.minDiff !== undefined && filter.minDiff !== 0) {
        return {
          type: "numericComparison",
          operand: "lt",
          left: {
            type: "numericBinary",
            operand: "add",
            left,
            right: { type: "constant", value: filter.minDiff },
          },
          right,
        };
      }
      return { type: "numericComparison", operand: "lt", left, right };
    }
    case "greaterThanColumn": {
      const left = resolveColumnRef(filter.column);
      const right = resolveColumnRef(filter.rhs);
      if (filter.minDiff !== undefined && filter.minDiff !== 0) {
        return {
          type: "numericComparison",
          operand: "gt",
          left: {
            type: "numericBinary",
            operand: "add",
            left,
            right: { type: "constant", value: filter.minDiff },
          },
          right,
        };
      }
      return { type: "numericComparison", operand: "gt", left, right };
    }
    case "lessThanColumnOrEqual": {
      const left = resolveColumnRef(filter.column);
      const right = resolveColumnRef(filter.rhs);
      if (filter.minDiff !== undefined && filter.minDiff !== 0) {
        return {
          type: "numericComparison",
          operand: "le",
          left: {
            type: "numericBinary",
            operand: "add",
            left,
            right: { type: "constant", value: filter.minDiff },
          },
          right,
        };
      }
      return { type: "numericComparison", operand: "le", left, right };
    }
    case "greaterThanColumnOrEqual": {
      const left = resolveColumnRef(filter.column);
      const right = resolveColumnRef(filter.rhs);
      if (filter.minDiff !== undefined && filter.minDiff !== 0) {
        return {
          type: "numericComparison",
          operand: "ge",
          left: {
            type: "numericBinary",
            operand: "add",
            left,
            right: { type: "constant", value: filter.minDiff },
          },
          right,
        };
      }
      return { type: "numericComparison", operand: "ge", left, right };
    }

    case "inSet":
      return {
        type: "isIn",
        input: resolveColumnRef(filter.column),
        set: filter.value,
        negate: false,
      };
    case "notInSet":
      return {
        type: "isIn",
        input: resolveColumnRef(filter.column),
        set: filter.value,
        negate: true,
      };

    case "isNA":
      return {
        type: "isNull",
        input: resolveColumnRef(filter.column),
      };
    case "isNotNA":
      return {
        type: "not",
        input: {
          type: "isNull",
          input: resolveColumnRef(filter.column),
        },
      };

    case "ifNa":
      return {
        type: "fillNull",
        input: resolveColumnRef(filter.column),
        replacement: { type: "constant", value: filter.replacement },
      };

    case "topN":
    case "bottomN":
      throw new Error(`Filter type "${filter.type}" is not supported in query expressions`);

    case undefined:
      throw new Error("Filter type is undefined");

    default:
      assertNever(filter);
  }
}
