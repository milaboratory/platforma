import type {
  AccessorHandle,
  AccessorLike,
  AnchorEntry,
  AxisQualification,
  CollectionHandle,
  ColumnEntriesProvider,
  ColumnUniversalId,
  ColumnsCollectionDriver,
  ColumnsCollectionDriverHost,
  ColumnsDiscoverOptions,
  ColumnsFilterOptions,
  DiscoverColumnsOptions,
  DiscoverColumnsResponse,
  DiscoverColumnsStepInfo,
  DiscoverRootsOptions,
  DiscoverRootsResponse,
  DiscoveredRootIds,
  MatchQualifications,
  NativePObjectId,
  PColumnIdAndSpec,
  PColumnSpec,
  PFrameSpecDriver,
  PObjectId,
  PoolEntry,
  SerializedColumnsSource,
  SpecFrameHandle,
  SpecOverrides,
} from "@milaboratories/pl-model-common";
import {
  AccessorEntriesProvider,
  ResultPoolEntriesProvider,
  convertColumnSelectorToMultiColumnSelector,
  createGlobalPObjectId,
  createColumnOverriddenId,
  dedupColumns,
  deriveNativeId,
  deriveSpecDelta,
  extractPObjectId,
  isPColumnSpec,
  isPlRef,
  isEmptySpecDelta,
  matchingModeToConstraints,
  reconstructSpecFromId,
  stringifyColumnDiscoveredId,
} from "@milaboratories/pl-model-common";
import { throwError } from "@milaboratories/helpers";
import { randomUUID } from "node:crypto";

/**
 * Single contribution to a collection's column set. Mirrors the shapes of
 * {@link SerializedColumnsSource} but keeps host-resolved references — the
 * driver never re-resolves an accessor handle after the initial deserialise.
 */
type SourceContribution<A extends AccessorLike<A>> =
  | { readonly type: "provider"; readonly provider: ColumnEntriesProvider<A> }
  | {
      readonly type: "ids";
      readonly ids: ReadonlyArray<ColumnUniversalId>;
      readonly isFinal: boolean;
    };

interface CollectionState<A extends AccessorLike<A>> {
  readonly contributions: ReadonlyArray<SourceContribution<A>>;
  refs: number;
  /** The columns of a final collection, read once for all its queries through one host. */
  columns?: CachedColumns;
}

/** The columns of a final collection as the engine sees them, and their spec frame once built. */
interface CachedColumns {
  /** The host they were read through; a query through another host reads them again. */
  readonly host: object;
  readonly specs: ReadonlyMap<ColumnUniversalId, PColumnSpec>;
  frame?: { readonly driver: PFrameSpecDriver; readonly entry: PoolEntry<SpecFrameHandle> };
}

/** The columns of a collection for one query; `cache` is present only for a final collection. */
interface CollectionColumns {
  readonly specs: ReadonlyMap<ColumnUniversalId, PColumnSpec>;
  readonly cache?: CachedColumns;
}

/**
 * Host-side `ColumnsCollectionDriver` implementation. Owns all
 * collection state addressable by opaque {@link CollectionHandle} strings;
 * the sandbox/UI bridge only ever sees those handles.
 *
 * Generic over the host's concrete accessor flavour: middle-layer passes
 * `PlTreeNodeAccessor` from `@milaboratories/pl-tree`; UI-side instances
 * (which never invoke `{kind:"accessor"}` / `{kind:"result_pool"}` sources)
 * default to `AccessorLike<any>`.
 *
 * Handle lifecycle is plain refcount: every minting method returns a fresh
 * {@link PoolEntry} with `unref` and `Symbol.dispose`.
 */
export class ColumnsCollectionDriverImpl<A extends AccessorLike<A> = AccessorLike<any>>
  implements ColumnsCollectionDriver, AsyncDisposable
{
  private readonly registry = new Map<CollectionHandle, CollectionState<A>>();

  create(
    sources: ReadonlyArray<SerializedColumnsSource>,
    host: ColumnsCollectionDriverHost<A>,
  ): PoolEntry<CollectionHandle> {
    const contributions = sources.map((src) => this.materialiseSource(src, host));
    return this.mint(contributions);
  }

  isEmpty(handle: CollectionHandle, host: ColumnsCollectionDriverHost<A>): boolean {
    const state = this.requireState(handle);
    for (const c of state.contributions) {
      switch (c.type) {
        case "provider":
          if (
            c.provider
              .getPObjectEntries()
              .keys()
              .some((id) => isColumn(id, host))
          ) {
            return false;
          }
          break;
        case "ids":
          if (c.ids.some((id) => isColumn(id, host))) return false;
          break;
      }
    }
    return true;
  }

  isFinal(handle: CollectionHandle): boolean {
    const state = this.requireState(handle);
    for (const c of state.contributions) {
      switch (c.type) {
        case "provider":
          if (!c.provider.isFinal()) return false;
          break;
        case "ids":
          if (!c.isFinal) return false;
          break;
      }
    }
    return true;
  }

  /**
   * Returns the deduplicated id list for `handle`: only ids whose spec is
   * readable and is a column spec. Dedup semantics are shared with sandbox-side
   * `extractColumns` via {@link dedupColumns} — the same physical column
   * reached via outputs vs. result_pool collapses to one (provider order
   * decides which id is canonical).
   */
  getColumns(handle: CollectionHandle, host: ColumnsCollectionDriverHost<A>): ColumnUniversalId[] {
    return this.columnSpecs(handle, host).map(({ id }) => id);
  }

  /** The columns of {@link getColumns}, each with its spec as the engine must see it. */
  private columnSpecs(
    handle: CollectionHandle,
    host: ColumnsCollectionDriverHost<A>,
  ): { id: ColumnUniversalId; spec: PColumnSpec }[] {
    const state = this.requireState(handle);
    const all = state.contributions.flatMap((contribution) => {
      switch (contribution.type) {
        case "provider":
          return contribution.provider.getPObjectEntries().keys().toArray();
        case "ids":
          return contribution.ids;
      }
    });
    const columns = all
      .map((id) => {
        const spec = host.resolveSpec(extractPObjectId(id));
        if (spec === undefined || !isPColumnSpec(spec)) {
          return undefined;
        }
        return { id, spec: reconstructSpecFromId(spec, id) };
      })
      .filter((column) => column !== undefined);
    return dedupColumns(
      columns,
      ({ id }) => id,
      ({ spec }) => spec,
    );
  }

  addSource(
    handle: CollectionHandle,
    sources: ReadonlyArray<SerializedColumnsSource>,
    host: ColumnsCollectionDriverHost<A>,
  ): PoolEntry<CollectionHandle> {
    const state = this.requireState(handle);
    const next = [
      ...state.contributions,
      ...sources.map((src) => this.materialiseSource(src, host)),
    ];
    return this.mint(next);
  }

  discover(
    handle: CollectionHandle,
    options: ColumnsDiscoverOptions,
    host: ColumnsCollectionDriverHost<A>,
  ): PoolEntry<CollectionHandle> {
    return this.runDiscovery(handle, options, host);
  }

  filter(
    handle: CollectionHandle,
    options: ColumnsFilterOptions,
    host: ColumnsCollectionDriverHost<A>,
  ): PoolEntry<CollectionHandle> {
    return this.runDiscovery(handle, { ...options, maxHops: 0 }, host);
  }

  discoverRoots(
    handle: CollectionHandle,
    options: DiscoverRootsOptions,
    host: ColumnsCollectionDriverHost<A>,
  ): DiscoveredRootIds[] {
    const columns = this.readColumns(handle, host);
    if (columns.specs.size === 0) {
      return [];
    }

    const specDriver = host.getSpecDriver();
    const specMap = columns.specs;
    // Leaves resolve like anchors; their position stands in for an anchor's
    // name in error messages.
    const named = Object.fromEntries(
      options.leaves.map((leaf, index) => [`leaves[${index}]`, leaf]),
    );
    const leaves = Object.values(resolveAnchors(named, specMap, specDriver));
    if (leaves.length === 0) {
      return [];
    }

    using specFrame = specFrameOf(columns, specDriver);

    const response = specDriver.discoverRoots(specFrame.key, {
      columns: leaves,
      includeColumns: options.include
        ? convertColumnSelectorToMultiColumnSelector(options.include)
        : undefined,
      excludeColumns: options.exclude
        ? convertColumnSelectorToMultiColumnSelector(options.exclude)
        : undefined,
      constraints: matchingModeToConstraints(options.mode ?? "enrichment"),
      maxHops: options.maxHops ?? 4,
    });

    return mapRootHits(response, specMap);
  }

  /** Drops all collections. Their cached spec frames stay with the spec driver, which disposes them. */
  async dispose(): Promise<void> {
    this.registry.clear();
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.dispose();
  }

  /** Number of currently-held handles. Test-facing. */
  size(): number {
    return this.registry.size;
  }

  private materialiseSource(
    src: SerializedColumnsSource,
    host: ColumnsCollectionDriverHost<A>,
  ): SourceContribution<A> {
    switch (src.kind) {
      case "ids":
        return { type: "ids", ids: src.ids, isFinal: src.isFinal };

      case "collection":
        return {
          type: "ids",
          ids: this.getColumns(src.handle, host),
          isFinal: this.isFinal(src.handle),
        };

      case "accessor": {
        const accessor = host.resolveAccessor(src.accessor as AccessorHandle);
        return {
          type: "provider",
          provider: new AccessorEntriesProvider<A>(accessor, src.path),
        };
      }

      case "result_pool":
        return {
          type: "provider",
          provider: new ResultPoolEntriesProvider<A>(host.getUpstreamBlockCtxes()),
        };
    }
  }

  private mint(contributions: ReadonlyArray<SourceContribution<A>>): PoolEntry<CollectionHandle> {
    const key = randomUUID() as CollectionHandle;
    const state: CollectionState<A> = { contributions, refs: 1 };
    this.registry.set(key, state);

    let released = false;
    const unref = (): void => {
      if (released) return;
      released = true;
      state.refs--;
      // After `dispose` the registry no longer holds the handle, and the frame is the spec driver's.
      if (state.refs <= 0 && this.registry.delete(key)) {
        state.columns?.frame?.entry.unref();
      }
    };

    return {
      key,
      resource: state as unknown as {},
      unref,
      [Symbol.dispose]: unref,
    };
  }

  private requireState(handle: CollectionHandle): CollectionState<A> {
    const state = this.registry.get(handle);
    if (state === undefined) {
      throw new Error(
        `ColumnsCollectionDriverImpl: unknown CollectionHandle "${handle}" (handle expired or never minted)`,
      );
    }
    return state;
  }

  /**
   * The columns of `handle`, read once per host for a final collection and on every call
   * otherwise. One host stands for one render, which resolves each id to one spec.
   */
  private readColumns(
    handle: CollectionHandle,
    host: ColumnsCollectionDriverHost<A>,
  ): CollectionColumns {
    const state = this.requireState(handle);
    if (state.columns?.host === host) {
      return { specs: state.columns.specs, cache: state.columns };
    }
    const specs = new Map(this.columnSpecs(handle, host).map(({ id, spec }) => [id, spec]));
    if (!this.isFinal(handle)) {
      return { specs };
    }
    state.columns?.frame?.entry.unref();
    state.columns = { host, specs };
    return { specs, cache: state.columns };
  }

  private runDiscovery(
    handle: CollectionHandle,
    options: DiscoverColumnsOptions,
    host: ColumnsCollectionDriverHost<A>,
  ): PoolEntry<CollectionHandle> {
    const columns = this.readColumns(handle, host);
    const sourceIsFinal = columns.cache !== undefined;
    if (columns.specs.size === 0) {
      return this.mint([{ type: "ids", ids: [], isFinal: sourceIsFinal }]);
    }

    const specDriver = host.getSpecDriver();
    const specMap = columns.specs;

    const anchors = options.anchors;
    const hasAnchors = anchors !== undefined && Object.keys(anchors).length > 0;
    const anchorsRec = hasAnchors ? resolveAnchors(anchors, specMap, specDriver) : undefined;
    const anchorsList = anchorsRec ? Object.values(anchorsRec) : [];

    // Anchors requested but none resolved yet — return empty, preserving finality (as zero-ids does).
    if (hasAnchors && anchorsList.length === 0) {
      return this.mint([{ type: "ids", ids: [], isFinal: sourceIsFinal }]);
    }

    using specFrame = specFrameOf(columns, specDriver);

    const response = specDriver.discoverColumns(specFrame.key, {
      includeColumns: options.include
        ? convertColumnSelectorToMultiColumnSelector(options.include)
        : undefined,
      excludeColumns: options.exclude
        ? convertColumnSelectorToMultiColumnSelector(options.exclude)
        : undefined,
      constraints: matchingModeToConstraints(options.mode ?? "enrichment"),
      maxHops: options.maxHops ?? (hasAnchors ? 4 : 0),
      axes: anchorsList.map((anchorId) => {
        const spec =
          specMap.get(anchorId) ??
          throwError(`ColumnsCollectionDriverImpl: anchor "${anchorId}" lost from effective specs`);
        return { axesSpec: spec.axesSpec, qualifications: [] };
      }),
    });

    const resultIds = hasAnchors
      ? mapHitsWithDiscovery(response, specMap, anchorsList)
      : mapHitsDirect(response, specMap);

    return this.mint([{ type: "ids", ids: resultIds, isFinal: sourceIsFinal }]);
  }
}

/**
 * The spec frame of `columns` in `specDriver`. The frame of a final collection's columns stays
 * with them until the collection is released or a query comes through another host, so the
 * queries of one render share one frame; any other frame is released after the query.
 */
function specFrameOf(
  { specs, cache }: CollectionColumns,
  specDriver: PFrameSpecDriver,
): { readonly key: SpecFrameHandle } & Disposable {
  if (cache === undefined) {
    return specDriver.createSpecFrame(Object.fromEntries(specs.entries()));
  }
  if (cache.frame?.driver !== specDriver) {
    const entry = specDriver.createSpecFrame(Object.fromEntries(specs.entries()));
    cache.frame?.entry.unref();
    cache.frame = { driver: specDriver, entry };
  }
  return { key: cache.frame.entry.key, [Symbol.dispose]: () => {} };
}

/**
 * One entry per root, leaf, path and mapping variant. The leaf is encoded the
 * way {@link mapHitsWithDiscovery} encodes a hit of `discover` anchored on the
 * root, with the root standing in as the only anchor.
 */
function mapRootHits(
  response: DiscoverRootsResponse,
  specs: ReadonlyMap<ColumnUniversalId, PColumnSpec>,
): DiscoveredRootIds[] {
  const out: DiscoveredRootIds[] = [];
  for (const hit of response.hits) {
    const root = engineColumnId(hit.root, specs);
    const path = hit.path.map((step) => buildLinkerStep(step, specs));
    const linkers = path.map((step) => step.column);

    for (const variant of hit.mappingVariants) {
      const quals = remapAnchorQualifications(variant.qualifications, [hit.root.columnId]);
      const leaf =
        path.length === 0 && quals === undefined ? hit.leaf : applyDiscovery(hit.leaf, path, quals);
      out.push({ root, leaf, path: linkers });
    }
  }
  return out;
}

function mapHitsDirect(
  response: DiscoverColumnsResponse,
  effectiveSpecs: ReadonlyMap<ColumnUniversalId, PColumnSpec>,
): ColumnUniversalId[] {
  const known = new Set(effectiveSpecs.keys());
  const out: ColumnUniversalId[] = [];
  for (const hit of response.hits) {
    const id = hit.hit.columnId;
    if (known.has(id)) out.push(id);
  }
  return out;
}

function mapHitsWithDiscovery(
  response: DiscoverColumnsResponse,
  specs: ReadonlyMap<ColumnUniversalId, PColumnSpec>,
  anchors: ColumnUniversalId[],
): ColumnUniversalId[] {
  const out: ColumnUniversalId[] = [];
  for (const hit of response.hits) {
    const baseId = engineColumnId(hit.hit, specs);
    const path = hit.path.map((step) => buildLinkerStep(step, specs));

    for (const variant of hit.mappingVariants) {
      const quals = remapAnchorQualifications(variant.qualifications, anchors);
      out.push(
        path.length === 0 && quals === undefined ? baseId : applyDiscovery(baseId, path, quals),
      );
    }
  }
  return out;
}

/**
 * Collection id for a column the engine returned. The engine may report a spec
 * that differs from the collection's (e.g. normalised), and that difference is
 * kept as an override on top of the original id.
 */
function engineColumnId(
  column: PColumnIdAndSpec,
  specs: ReadonlyMap<ColumnUniversalId, PColumnSpec>,
): ColumnUniversalId {
  const originalId = column.columnId;
  const originalSpec =
    specs.get(originalId) ??
    throwError(`ColumnsCollectionDriverImpl: column "${originalId}" not found in collection`);
  const delta = deriveSpecDelta(originalSpec, column.spec);
  return isEmptySpecDelta(delta) ? originalId : applyOverride(originalId, delta);
}

function buildLinkerStep(
  step: DiscoverColumnsStepInfo,
  specs: ReadonlyMap<ColumnUniversalId, PColumnSpec>,
): { type: "linker"; column: ColumnUniversalId } {
  if (step.type !== "linker") {
    throw new Error(`Unexpected discover-columns step type: ${step.type}`);
  }
  const linkerOrigId = step.linker.columnId;
  const linkerSpec =
    specs.get(linkerOrigId) ??
    throwError(
      `ColumnsCollectionDriverImpl: linker column "${linkerOrigId}" not found in collection`,
    );
  const linkerDelta = deriveSpecDelta(linkerSpec, step.linker.spec);
  const linkerId = isEmptySpecDelta(linkerDelta)
    ? linkerOrigId
    : applyOverride(linkerOrigId, linkerDelta);
  return { type: "linker", column: linkerId };
}

function applyDiscovery(
  baseId: ColumnUniversalId,
  path?: ReadonlyArray<{ type: "linker"; column: ColumnUniversalId }>,
  quals?: MatchQualifications,
): ColumnUniversalId {
  return stringifyColumnDiscoveredId({
    column: baseId,
    path: path?.map((p) => ({ type: "linker", column: p.column })),
    columnQualifications: quals?.forHit,
    queriesQualifications: quals?.forQueries,
  });
}

function applyOverride(id: ColumnUniversalId, delta: SpecOverrides): ColumnUniversalId {
  return createColumnOverriddenId({ source: id, specOverrides: delta });
}

function remapAnchorQualifications(
  qualifications: { forQueries: AxisQualification[][]; forHit: AxisQualification[] },
  anchors: ColumnUniversalId[],
): undefined | MatchQualifications {
  const forQueries: Record<PObjectId, AxisQualification[]> = {};
  let hasForQueries = false;
  qualifications.forQueries.forEach((qs, i) => {
    const anchor = anchors[i];
    if (anchor === undefined || qs.length === 0) return;
    forQueries[extractPObjectId(anchor)] = qs;
    hasForQueries = true;
  });
  return !hasForQueries && qualifications.forHit.length === 0
    ? undefined
    : {
        forQueries,
        forHit: qualifications.forHit,
      };
}

function resolveAnchors(
  anchors: Record<string, AnchorEntry>,
  specs: ReadonlyMap<ColumnUniversalId, PColumnSpec>,
  specDriver: PFrameSpecDriver,
): Record<string, ColumnUniversalId> {
  const result: Record<string, ColumnUniversalId> = {};
  const resolvedIds = new Set<ColumnUniversalId>();
  const duplicateError = (key: string) =>
    `Anchor "${key}": selector matched a column that was already matched by another anchor; please refine the selector to match a different column`;

  let specFrame: undefined | PoolEntry<SpecFrameHandle>;
  const discoverColumns: AnchorDiscover = (request) => {
    specFrame ??= specDriver.createSpecFrame(Object.fromEntries(specs.entries()));
    return specDriver.discoverColumns(specFrame.key, request);
  };

  // O(1) lookup map built lazily — only when a spec-based anchor is
  // encountered. Avoids O(anchors × columns) `deriveNativeId` calls.
  let byNativeId: Map<NativePObjectId, ColumnUniversalId> | undefined;
  const getByNativeId: AnchorNativeIdLookup = () => {
    if (byNativeId === undefined) {
      byNativeId = new Map();
      for (const [id, spec] of specs) byNativeId.set(deriveNativeId(spec), id);
    }
    return byNativeId;
  };

  try {
    for (const [name, anchor] of Object.entries(anchors)) {
      const found = matchAnchor(name, anchor, specs, discoverColumns, getByNativeId);
      if (found === undefined) continue;
      if (resolvedIds.has(found)) throwError(duplicateError(name));
      result[name] = found;
      resolvedIds.add(found);
    }
  } finally {
    specFrame?.unref();
  }

  // Zero resolved anchors is transient (anchors not published yet); runDiscovery handles it.
  return result;
}

type AnchorDiscover = (
  request: Parameters<PFrameSpecDriver["discoverColumns"]>[1],
) => DiscoverColumnsResponse;

type AnchorNativeIdLookup = () => ReadonlyMap<NativePObjectId, ColumnUniversalId>;

function matchAnchor(
  name: string,
  anchor: AnchorEntry,
  specs: ReadonlyMap<ColumnUniversalId, PColumnSpec>,
  discoverColumns: AnchorDiscover,
  getByNativeId: AnchorNativeIdLookup,
): undefined | ColumnUniversalId {
  if (isPlRef(anchor)) {
    const id = createGlobalPObjectId(anchor.blockId, anchor.name);
    return findById(specs, id);
  }
  if (typeof anchor === "string") {
    const id = anchor;
    return findById(specs, id);
  }
  if ("kind" in anchor) {
    if (!isPColumnSpec(anchor)) throwError(`Anchor "${name}": invalid PColumnSpec`);
    return getByNativeId().get(deriveNativeId(anchor));
  }

  // RelaxedColumnSelector
  const matched = discoverColumns({
    includeColumns: convertColumnSelectorToMultiColumnSelector(anchor),
    excludeColumns: undefined,
    axes: [],
    maxHops: 0,
    constraints: matchingModeToConstraints("exact"),
  });
  if (matched.hits.length === 0) return undefined;
  if (matched.hits.length > 1) {
    throwError(
      `Anchor "${name}": selector is ambiguous and matched multiple columns; please refine the selector to match exactly one column`,
    );
  }
  return matched.hits[0].hit.columnId;
}

function findById(
  specs: ReadonlyMap<ColumnUniversalId, PColumnSpec>,
  needle: ColumnUniversalId,
): ColumnUniversalId | undefined {
  return specs.has(needle) ? needle : undefined;
}

function isColumn<A extends AccessorLike<A>>(
  id: ColumnUniversalId,
  host: ColumnsCollectionDriverHost<A>,
): boolean {
  const spec = host.resolveSpec(extractPObjectId(id));
  return spec !== undefined && isPColumnSpec(spec);
}
