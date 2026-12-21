import type {
  ColumnSplitAxis,
  ColumnSplitId,
  PColumnSpec,
  PObjectId,
  SpecOverrides,
  SpecQuery,
} from "@milaboratories/pl-model-common";
import {
  splitColumnQuery,
  splitColumnSpec,
  stringifyColumnSplitId,
} from "@milaboratories/pl-model-common";
import { ColumnOverriddenRecipe } from "./column_overrided_recipe";
import type { ColumnRecipe } from "./index";
import type { ColumnFieldStatus } from "./types";

/**
 * One column of a split by axes: `inner` with each axis of `axes` fixed to its value. The spec
 * follows from the id and the inner spec alone ({@link splitColumnSpec}); its `split:` trace
 * entries name the raw values. The recipe holds nothing that its id does not: the labels of the
 * values are display data, looked up where they are shown.
 */
export class ColumnSplitRecipe implements ColumnRecipe<ColumnSplitId> {
  /** @throws when an axis index is out of range for `inner`, or the axes fix all of its axes */
  static wrap(inner: ColumnRecipe, axes: readonly ColumnSplitAxis[]): ColumnSplitRecipe {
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
    return new ColumnSplitRecipe(inner, axes);
  }

  readonly id: ColumnSplitId;
  readonly #inner: ColumnRecipe;
  readonly #axes: readonly ColumnSplitAxis[];
  #spec?: PColumnSpec;
  #query?: SpecQuery;
  #dataStatus?: ColumnFieldStatus;

  /** Prefer {@link wrap}, which checks the axes. Takes the axes in any order. */
  constructor(inner: ColumnRecipe, axes: readonly ColumnSplitAxis[]) {
    this.#inner = inner;
    this.#axes = [...axes].sort((left, right) => left.idx - right.idx);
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

  /** The axes this split fixes and their values, in axis order. */
  getAxes(): readonly ColumnSplitAxis[] {
    return this.#axes;
  }

  withSpecs(overrides: SpecOverrides): ColumnRecipe {
    return ColumnOverriddenRecipe.wrap(this, overrides);
  }
}
