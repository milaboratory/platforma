import type {
  AxisId,
  ColumnSplitAxis,
  ColumnSplitId,
  PColumnSpec,
  PObjectId,
  SpecOverrides,
  SpecQuery,
} from "@milaboratories/pl-model-common";
import {
  getAxisId,
  splitColumnQuery,
  splitColumnSpec,
  splitTraceType,
  stringifyColumnSplitId,
} from "@milaboratories/pl-model-common";
import { ColumnFilteredRecipe } from "./column_filtered_recipe";
import { ColumnOverriddenRecipe } from "./column_overrided_recipe";
import type { ColumnRecipe } from "./index";
import type { ColumnFieldStatus } from "./types";

/**
 * One column of a split by axes: `inner` with each axis of `axes` fixed to its value. The spec
 * follows from the id and the inner spec alone ({@link splitColumnSpec}); its `split:` trace
 * entries name the raw values. The labels of the values are display data: the recipe keeps them
 * apart from the spec ({@link getValueLabels}).
 */
export class ColumnSplitRecipe implements ColumnRecipe<ColumnSplitId> {
  /**
   * @param labels Label of each entry of `axes`, by position; `undefined` where no label is known.
   * @throws when an axis index is out of range for `inner`, or the axes fix all of its axes
   */
  static wrap(
    inner: ColumnRecipe,
    axes: readonly ColumnSplitAxis[],
    labels: readonly (string | undefined)[] = [],
  ): ColumnSplitRecipe {
    const { axesSpec } = inner.getSpec();
    const missing = axes.find(({ idx }) => axesSpec[idx] === undefined);
    if (missing !== undefined) {
      throw new Error(
        `ColumnSplitRecipe.wrap: axis index ${missing.idx} out of range (inner has ${axesSpec.length} axes)`,
      );
    }
    if (axes.length === 0 || new Set(axes.map(({ idx }) => idx)).size >= axesSpec.length) {
      throw new Error(
        `ColumnSplitRecipe.wrap: ${axes.length} split axes for ${axesSpec.length} axes — at least one of each is needed`,
      );
    }
    return new ColumnSplitRecipe(inner, axes, labels);
  }

  readonly id: ColumnSplitId;
  readonly #inner: ColumnRecipe;
  readonly #axes: readonly ColumnSplitAxis[];
  readonly #labels: readonly (string | undefined)[];
  #spec?: PColumnSpec;
  #query?: SpecQuery;
  #dataStatus?: ColumnFieldStatus;

  /** Prefer {@link wrap}, which checks the axes. Takes the axes in any order; `labels` by position. */
  constructor(
    inner: ColumnRecipe,
    axes: readonly ColumnSplitAxis[],
    labels: readonly (string | undefined)[] = [],
  ) {
    const byIndex = axes
      .map((axis, position) => ({ axis, label: labels[position] }))
      .sort((left, right) => left.axis.idx - right.axis.idx);
    this.#inner = inner;
    this.#axes = byIndex.map(({ axis }) => axis);
    this.#labels = byIndex.map(({ label }) => label);
    this.id = stringifyColumnSplitId({ source: inner.id, axes: this.#axes });
  }

  /** Wrapped recipe — exposed so external walkers can descend. */
  getInner(): ColumnRecipe {
    return this.#inner;
  }

  /** A split adds no references to other columns. */
  getReferencedIds(): PObjectId[] {
    return this.#inner.getReferencedIds();
  }

  getDataStatus(): ColumnFieldStatus {
    this.#dataStatus ??= this.#inner.getDataStatus();
    return this.#dataStatus;
  }

  getSpec(): PColumnSpec {
    this.#spec ??= splitColumnSpec(this.#inner.getSpec(), this.#axes);
    return this.#spec;
  }

  getQuery(): SpecQuery {
    this.#query ??= splitColumnQuery({
      source: this.#inner.getQuery(),
      sourceId: this.#inner.id,
      id: this.id,
      sourceSpec: this.#inner.getSpec(),
      axes: this.#axes,
    });
    return this.#query;
  }

  /** The label of each fixed value whose label is known, with the axis it fixes. */
  getValueLabels(): { axis: AxisId; label: string }[] {
    const { axesSpec } = this.#inner.getSpec();
    return this.#axes
      .map(({ idx }, position) => {
        const label = this.#labels[position];
        if (label === undefined) {
          return undefined;
        }
        return { axis: getAxisId(axesSpec[idx]), label };
      })
      .filter((entry) => entry !== undefined);
  }

  withSpecs(overrides: SpecOverrides): ColumnRecipe {
    return ColumnOverriddenRecipe.wrap(this, overrides);
  }
}

/**
 * The labels of the values that the split layers of `recipe` fix, by the type of the trace entry
 * that names each value raw ({@link ColumnSplitRecipe.getValueLabels}); `undefined` when it has
 * none. Label derivation takes them as `traceLabels`.
 */
export function splitTraceLabels(recipe: ColumnRecipe): ReadonlyMap<string, string> | undefined {
  if (recipe instanceof ColumnOverriddenRecipe || recipe instanceof ColumnFilteredRecipe) {
    return splitTraceLabels(recipe.getInner());
  }
  if (!(recipe instanceof ColumnSplitRecipe)) {
    return undefined;
  }
  const labels = new Map([
    ...(splitTraceLabels(recipe.getInner()) ?? []),
    ...recipe.getValueLabels().map(({ axis, label }) => [splitTraceType(axis), label] as const),
  ]);
  if (labels.size === 0) {
    return undefined;
  }
  return labels;
}
