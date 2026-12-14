import type { PlTreeNodeAccessor } from "@milaboratories/pl-tree";
import {
  AccessorEntriesProvider,
  applySpecOverrides,
  ColumnRegistry,
  extractPObjectId,
  isColumnDiscoveredKey,
  isColumnFilteredKey,
  isColumnOverriddenKey,
  isPObjectId,
  parseColumnIdSafely,
  PColumnValues,
  readLeafData,
  reconstructSpecFromId,
  ResultPoolEntriesProvider,
  SpecOverrides,
  type ColumnEntriesProvider,
  type ColumnUniversalId,
  type ColumnUniversalKey,
  type PColumn,
  type PColumnSpec,
  type PObjectId,
  type PObjectSpec,
  type UpstreamBlockCtx,
} from "@milaboratories/pl-model-common";

export interface ColumnRegistryRoots {
  /** Main `outputs` accessor (if available) — usually `MainAccessorName`. */
  readonly outputs?: PlTreeNodeAccessor;
  /** Prerun `staging` accessor (if available) — usually `StagingAccessorName`. */
  readonly prerun?: PlTreeNodeAccessor;
  /** Upstream-block ctx accessors (as `collectUpstreamBlockCtxes` returns). */
  readonly upstreamBlockCtxes: ReadonlyArray<UpstreamBlockCtx<PlTreeNodeAccessor>>;
}

/**
 * Build a host-side {@link ColumnRegistry} mirroring the sandbox layout:
 * `outputs` precedes `prerun` precedes `rawResultPool`, first-wins on conflict.
 *
 * Uses raw {@link PlTreeNodeAccessor}s directly — both `TreeNodeAccessor`
 * (sandbox) and `PlTreeNodeAccessor` (host) satisfy the `AccessorLike`
 * traversal surface, so no host-side adapter is required.
 */
export function buildColumnRegistry(
  roots: ColumnRegistryRoots,
): ColumnRegistry<PlTreeNodeAccessor> {
  const providers: ColumnEntriesProvider<PlTreeNodeAccessor>[] = [];

  if (roots.outputs !== undefined) {
    providers.push(new AccessorEntriesProvider(roots.outputs, ["main"]));
  }
  if (roots.prerun !== undefined) {
    providers.push(new AccessorEntriesProvider(roots.prerun, ["staging"]));
  }

  providers.push(new ResultPoolEntriesProvider<PlTreeNodeAccessor>(roots.upstreamBlockCtxes));

  return new ColumnRegistry<PlTreeNodeAccessor>(providers);
}

/**
 * The spec of a leaf column of the registry, read from its `.spec` field; `undefined` when the id
 * is not in the registry or its spec is not readable yet.
 */
export function resolveColumnSpec(
  registry: ColumnRegistry<PlTreeNodeAccessor>,
  id: PObjectId,
): PObjectSpec | undefined {
  const leaf = registry.resolve(id);
  if (leaf === undefined) return undefined;
  const specNode = leaf.accessor.traverse({
    field: `${leaf.name}.spec`,
    assertFieldType: "Input",
    ignoreError: true,
  });
  return specNode?.getDataAsJson<PObjectSpec>();
}

/**
 * Resolve a column id to a materialised {@link PColumn} backed by the
 * underlying {@link PlTreeNodeAccessor} for the `.data` resource. Returns the
 * bare leaf spec (via {@link extractPObjectId}): filters / overrides encoded in
 * a rich id are NOT reconstructed here — they are applied by the query nodes
 * (`sliceAxes` / `specOverride`) that wrap this leaf in the def, so reconstructing
 * would double-apply them. Only the explicit `overrides` argument is folded in.
 * The column keeps `id` as given, a rich id included: the PFrame driver takes it as the column's id.
 *
 * Throws when the id is not in the registry or the column has no resolved spec.
 * A `.data` field that has not yet materialised yields an empty value list — the
 * column refills on a later recomputation, mirroring the sandbox-side
 * `finalizePColumnData` behaviour rather than blocking the whole PFrame. A
 * `.data` field that holds an error yields an empty value list too: one failed
 * column leaves the other columns of the PFrame readable.
 */
export function resolvePColumnById(
  registry: ColumnRegistry<PlTreeNodeAccessor>,
  id: ColumnUniversalId,
  overrides?: SpecOverrides,
): PColumn<PColumnValues | PlTreeNodeAccessor> {
  const pid = extractPObjectId(id);
  const leaf = registry.resolve(pid);
  if (leaf === undefined) {
    throw new Error(`column id ${String(pid)} not found in host column registry`);
  }
  const specNode = leaf.accessor.traverse({
    field: `${leaf.name}.spec`,
    assertFieldType: "Input",
    ignoreError: true,
  });
  const spec = specNode?.getDataAsJson<PColumnSpec>();
  if (spec === undefined) {
    throw new Error(`column ${String(pid)} has no resolved spec`);
  }

  const data = readLeafData(leaf);

  return {
    id: id as PObjectId,
    spec: applySpecOverrides(spec, overrides),
    data: data.type === "resource" ? data.resource : [],
  };
}

/**
 * {@link resolvePColumnById} for `createPFrame`. A PFrame has no query nodes to
 * apply an id's spec overrides with, so they are folded in here: a column
 * registered under an overridden id carries the spec that id describes, not
 * the bare leaf spec. Without this, two overridden views of one column (say,
 * the same metadata column qualified for each side of a pair of axes) register
 * with identical specs.
 *
 * Axis filters are not reconstructed: a PFrame cannot slice the data to match
 * a spec with fewer axes, so an id carrying a filter keeps the leaf spec, as
 * before.
 */
export function resolvePFrameColumnById(
  registry: ColumnRegistry<PlTreeNodeAccessor>,
  id: ColumnUniversalId,
): PColumn<PColumnValues | PlTreeNodeAccessor> {
  const column = resolvePColumnById(registry, id);
  return { ...column, spec: pFrameColumnSpec(column.spec, id) };
}

/**
 * The spec a PFrame registers for `id` over the leaf column's `leafSpec`: the
 * overrides the id encodes applied, unless the id also carries an axis filter.
 */
export function pFrameColumnSpec(leafSpec: PColumnSpec, id: ColumnUniversalId): PColumnSpec {
  return hasAxisFilters(id) ? leafSpec : reconstructSpecFromId(leafSpec, id);
}

/** Whether a layer of the id filters an axis of the column under it. */
export function hasAxisFilters(id: ColumnUniversalId | ColumnUniversalKey): boolean {
  const key = typeof id !== "string" ? id : isPObjectId(id) ? undefined : parseColumnIdSafely(id);
  if (key === undefined) return false;
  if (isColumnFilteredKey(key)) return true;
  if (isColumnOverriddenKey(key)) return hasAxisFilters(key.source);
  if (isColumnDiscoveredKey(key)) return hasAxisFilters(key.column);
  return false;
}
