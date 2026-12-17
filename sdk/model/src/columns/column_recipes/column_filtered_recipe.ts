import type {
  AxisFilterByIdx,
  ColumnFilteredId,
  ColumnFilteredKey,
  PColumnSpec,
  PObjectId,
  SpecOverrides,
  SpecQuery,
} from "@milaboratories/pl-model-common";
import {
  Annotation,
  applyAxisFilters,
  filteredColumnQuery,
  getAxisId,
  overriddenColumnQuery,
  splitColumnDomain,
  splitColumnSpec,
  stringifyColumnFilteredId,
} from "@milaboratories/pl-model-common";
import { uniqBy } from "es-toolkit";
import type { GlobalCfgRenderCtx } from "../../render/internal";
import { readStoredTrace, splitTraceEntry } from "../split_trace";
import type { ColumnFieldStatus, ColumnResolutionStatus } from "./types";
import { ColumnRecipe } from "./index";
import { ColumnOverriddenRecipe } from "./column_overrided_recipe";

/**
 * Recipe wrapper that fixes the values of selected axes of an inner recipe
 * (axis slicing). The id is `FilteredPColumnId { source: inner.id,
 * axisFilters }`.
 *
 * Flat-merge invariant: `inner` is never another plain {@link ColumnFilteredRecipe}.
 * Repeated {@link wrap} concatenates `axisFilters` at the current level.
 *
 * Layering: `withSpecs` on a Filtered recipe yields
 * `Overridden<Filtered<inner>>` — Overridden is always the outermost layer.
 * The reverse layering (`Filtered<Overridden<...>>`) is not reachable via
 * the public interface.
 */
export class ColumnFilteredRecipe implements ColumnRecipe<ColumnFilteredId> {
  /**
   * Wrap any recipe with axis filters. If `inner` is already a
   * {@link ColumnFilteredRecipe}, concatenates `axisFilters` and returns a
   * new Filtered sharing the original `inner`.
   *
   * Validates every axis index against `inner.getSpec().axesSpec` at
   * construction — throws on an out-of-range index. After {@link wrap}, the
   * recipe is guaranteed to be spec-complete.
   *
   * Order semantics: new filters are appended after existing ones, preserving
   * their relative order. AND composition is otherwise commutative; order
   * only affects canonicalize/equality.
   */
  static wrap(col: ColumnRecipe, axisFilters: AxisFilterByIdx[]): ColumnFilteredRecipe {
    // A split column names its fixed values in its domain; filters added on top must not.
    const isMergeable = col instanceof ColumnFilteredRecipe && !(col instanceof ColumnSplitRecipe);
    const combined = isMergeable ? [...col.axisFilters, ...axisFilters] : axisFilters;
    const base = isMergeable ? col.inner : col;
    return new ColumnFilteredRecipe(
      base,
      combined,
      stringifyColumnFilteredId({ source: base.id, axisFilters: combined }),
    );
  }

  /**
   * Static counterpart to {@link wrap}: returns the resolution status of a
   * {@link ColumnFilteredKey} without constructing the recipe. Axis filters
   * do not add references — status collapses to the source's status.
   */
  static getStatusByKey(
    key: ColumnFilteredKey,
    opts: { ctx?: GlobalCfgRenderCtx } = {},
  ): ColumnResolutionStatus {
    if (typeof key.source !== "string") {
      throw new Error(
        "ColumnFilteredRecipe.getStatusByKey: filtered column with non-string source",
      );
    }
    return ColumnRecipe.getStatus(key.source, opts);
  }

  private specCache?: { readonly value: PColumnSpec };
  private queryCache?: { readonly value: SpecQuery };
  private dataStatusCache?: { readonly value: ColumnFieldStatus };

  protected constructor(
    protected readonly inner: ColumnRecipe,
    protected readonly axisFilters: AxisFilterByIdx[],
    readonly id: ColumnFilteredId,
  ) {
    assertFiltersFitSpec(inner.getSpec(), axisFilters);
  }

  /** Wrapped recipe — exposed so external walkers can descend. */
  getInner(): ColumnRecipe {
    return this.inner;
  }

  /** Axis filters do not introduce references to other columns. */
  getReferencedIds(): PObjectId[] {
    return this.inner.getReferencedIds();
  }

  getDataStatus(): ColumnFieldStatus {
    if (this.dataStatusCache === undefined) {
      this.dataStatusCache = { value: this.inner.getDataStatus() };
    }
    return this.dataStatusCache.value;
  }

  /**
   * Final spec — the inner spec with fixed axes removed. Indices in
   * `axisFilters` are positional against `inner.getSpec().axesSpec` and were
   * validated at {@link wrap} time.
   */
  getSpec(): PColumnSpec {
    if (this.specCache === undefined) {
      this.specCache = { value: this.buildSpec() };
    }
    return this.specCache.value;
  }

  protected buildSpec(): PColumnSpec {
    return applyAxisFilters(this.inner.getSpec(), this.axisFilters);
  }

  /**
   * Wraps the inner query in `SpecQuerySliceAxes`. Index→selector resolution
   * goes through the inner spec — guaranteed available since {@link wrap}
   * validated all indices at construction.
   */
  getQuery(): SpecQuery {
    if (this.queryCache === undefined) {
      this.queryCache = { value: this.buildQuery() };
    }
    return this.queryCache.value;
  }

  protected buildQuery(): SpecQuery {
    // The inner leaf is rebranded to this.id, so wrappers in the chain don't
    // reintroduce the inner's id at the leaf — keeps the resolver/leaf-id
    // contract uniform. Without filters the inner query passes through.
    return filteredColumnQuery(
      this.inner.getQuery(),
      this.inner.id,
      this.id,
      () => this.inner.getSpec(),
      this.axisFilters,
    );
  }

  /**
   * Filtered + overrides → Overridden<Filtered>. Overridden is always the
   * outermost layer.
   */
  withSpecs(overrides: SpecOverrides): ColumnRecipe {
    return ColumnOverriddenRecipe.wrap(this, overrides);
  }
}

/**
 * One column of a split by axes: a filtered recipe whose domain holds the fixed
 * values and whose trace holds their labels.
 *
 * The id holds the source and the values only. It stays the same when a label
 * changes or values are added, so state saved with it keeps pointing at the column.
 */
export class ColumnSplitRecipe extends ColumnFilteredRecipe {
  /**
   * @param labels Label of each entry of `axisFilters`; the raw value stands in for
   *   a missing one, as in a recipe built from an id.
   */
  static override wrap(
    col: ColumnRecipe,
    axisFilters: AxisFilterByIdx[],
    labels: readonly (string | undefined)[] = [],
  ): ColumnSplitRecipe {
    return new ColumnSplitRecipe(col, axisFilters, labels);
  }

  readonly #labels: readonly (string | undefined)[];

  constructor(
    inner: ColumnRecipe,
    axisFilters: AxisFilterByIdx[],
    labels: readonly (string | undefined)[],
  ) {
    super(
      inner,
      axisFilters,
      stringifyColumnFilteredId({ source: inner.id, axisFilters, valuesInDomain: true }),
    );
    this.#labels = labels;
  }

  /** The same for all columns of one split: the source and the split axes, without the values. */
  getSplitKey(): string {
    return JSON.stringify([this.inner.id, this.axisFilters.map(([index]) => index)]);
  }

  override buildSpec(): PColumnSpec {
    const innerSpec = this.inner.getSpec();
    const splitTrace = this.axisFilters.map(([index, value], position) =>
      splitTraceEntry(
        getAxisId(innerSpec.axesSpec[index]),
        this.#labels[position] ?? String(value),
      ),
    );
    const spec = splitColumnSpec(innerSpec, this.axisFilters);
    return {
      ...spec,
      annotations: {
        ...spec.annotations,
        [Annotation.Trace]: JSON.stringify([...readStoredTrace(innerSpec), ...splitTrace]),
      },
    };
  }

  override buildQuery(): SpecQuery {
    const domain = splitColumnDomain(this.inner.getSpec(), this.axisFilters);
    return overriddenColumnQuery(super.buildQuery(), this.id, this.id, { domain });
  }
}

/**
 * Distinct `columns`, with only the first column of each split. Columns with spec
 * overrides on top of a split all stay: the overrides may differ.
 */
export function onePerSplit(columns: ColumnRecipe[]): ColumnRecipe[] {
  return uniqBy(columns, (column) =>
    column instanceof ColumnSplitRecipe ? column.getSplitKey() : column.id,
  );
}

function assertFiltersFitSpec({ axesSpec }: PColumnSpec, axisFilters: AxisFilterByIdx[]): void {
  if (axisFilters.length === 0) {
    throw new Error("ColumnFilteredRecipe.wrap: at least one axis filter must be provided");
  }
  const missing = axisFilters.find(([index]) => axesSpec[index] === undefined);
  if (missing !== undefined) {
    throw new Error(
      `ColumnFilteredRecipe.wrap: axis index ${missing[0]} out of range (inner has ${axesSpec.length} axes)`,
    );
  }
  if (new Set(axisFilters.map(([index]) => index)).size >= axesSpec.length) {
    throw new Error(
      `ColumnFilteredRecipe.wrap: filters fix all ${axesSpec.length} axes — at least one axis must remain`,
    );
  }
}
