/**
 * Test-only: plant a stub provider into `_ctxProvidersCache` so that
 * `ColumnRegistry.resolve(id)` returns a `LeafEntry` whose spec accessor
 * reports `hasData() === true` and `getDataAsJson()` returns the supplied
 * spec. Sufficient for code that goes through
 * `getCtxProviders` / `readLeafSpecAccessor` (e.g. `DataColumnRecipe.fromId`,
 * `ColumnDiscoveredRecipe.fromKey`).
 *
 * Two leaf shapes:
 *  - `PColumnSpec` (shorthand) — spec present, accessor locked, `hasData`
 *    true. Discriminated at runtime by the presence of a `kind` field.
 *  - {@link StubLeafConfig} — fine-grained control: omit `spec` to simulate
 *    "no spec field reachable from this leaf"; set `accessorLocked: false`
 *    to simulate a still-resolving leaf accessor; set `specHasData: false`
 *    to simulate "spec resource exists but bytes not yet written"; set `data`
 *    to plant a `.data` field with a data resource, an error, or both.
 *
 * Registry-wide `isFinal` is also configurable — pass `{ isFinal: false }`
 * to simulate a still-enumerating registry where missing ids should report
 * `resolving` rather than `absent`.
 */
import type {
  ColumnEntriesProvider,
  LeafEntry,
  PColumnSpec,
  PObjectId,
  PObjectSpec,
} from "@milaboratories/pl-model-common";
import { isPColumnSpec } from "@milaboratories/pl-model-common";
import type { AccessorHandle, GlobalCfgRenderCtx } from "../../render/internal";
import { TreeNodeAccessor } from "../../render/accessor";
import { _ctxProvidersCache } from "../column_providers";
import type { ColumnsProvider } from "../column_providers";
import { DataColumn, type DataColumnRecipe } from "../data_column";

/** Fine-grained per-leaf stub config. Defaults match the shorthand form. */
export type StubLeafConfig = {
  /** Spec returned by `${id}.spec` traverse. Omit to simulate a missing field. */
  spec?: PObjectSpec;
  /** Drives `leaf.accessor.getInputsLocked()`. Default `true`. */
  accessorLocked?: boolean;
  /** Drives `spec.hasData()` (ignored when `spec` is omitted). Default `true`. */
  specHasData?: boolean;
  /** The `${id}.data` field. Omit to simulate a missing field. */
  data?: StubDataField;
};

/**
 * State of a stubbed `.data` field:
 *  - `ready`:            a data resource with bytes
 *  - `pending`:          a data resource without bytes yet
 *  - `unset`:            the field is there without a value
 *  - `errored`:          the field holds an error and no value
 *  - `erroredWithValue`: the field holds an error and a data resource
 */
export type StubDataField = "ready" | "pending" | "unset" | "errored" | "erroredWithValue";

/** Either the shorthand `PColumnSpec` or a {@link StubLeafConfig}. */
export type StubLeafInput = PColumnSpec | StubLeafConfig;

export function installStubRegistry(
  ctx: GlobalCfgRenderCtx,
  leaves: ReadonlyMap<PObjectId, StubLeafInput> | Record<PObjectId, StubLeafInput>,
  { isFinal = true }: { isFinal?: boolean } = {},
): void {
  const map =
    leaves instanceof Map
      ? leaves
      : new Map(Object.entries(leaves) as [PObjectId, StubLeafInput][]);
  _ctxProvidersCache.set(ctx, [buildStubProvider(map, isFinal)]);
}

/** A leaf over a stub accessor, for code that takes the leaf itself and needs no registry. */
export function stubLeafEntry(id: PObjectId, leaf: StubLeafInput): LeafEntry<TreeNodeAccessor> {
  return { accessor: stubAccessorFor(id, normalizeLeafInput(leaf)), name: id, id };
}

function buildStubProvider(
  leaves: ReadonlyMap<PObjectId, StubLeafInput>,
  isFinal: boolean,
): ColumnEntriesProvider<TreeNodeAccessor> & ColumnsProvider {
  const { entries, columns } = [...leaves].reduce(
    (acc, [id, raw]) => {
      const cfg = normalizeLeafInput(raw);
      acc.entries.set(id, { accessor: stubAccessorFor(id, cfg), name: id, id });
      if (cfg.spec !== undefined && cfg.specHasData && isPColumnSpec(cfg.spec)) {
        acc.columns.push(DataColumn.fromColumn({ id, spec: cfg.spec, data: undefined as never }));
      }
      return acc;
    },
    {
      entries: new Map<PObjectId, LeafEntry<TreeNodeAccessor>>(),
      columns: [] as DataColumnRecipe<PObjectId>[],
    },
  );
  return {
    getPObjectEntries: () => entries,
    isFinal: () => isFinal,
    getColumns: () => columns,
  };
}

type NormalizedLeafConfig = {
  spec?: PObjectSpec;
  accessorLocked: boolean;
  specHasData: boolean;
  data?: StubDataField;
};

function normalizeLeafInput(raw: StubLeafInput): NormalizedLeafConfig {
  if ("kind" in raw) {
    return { spec: raw, accessorLocked: true, specHasData: true };
  }
  return {
    spec: raw.spec,
    accessorLocked: raw.accessorLocked ?? true,
    specHasData: raw.specHasData ?? true,
    data: raw.data,
  };
}

/** A data resource that answers `hasData()` without a render ctx. */
class StubDataAccessor extends TreeNodeAccessor {
  constructor(
    handle: AccessorHandle,
    private readonly bytes: boolean,
  ) {
    super(handle, []);
  }

  override hasData(): boolean {
    return this.bytes;
  }
}

let stubAccessorSeq = 0;

function stubAccessorFor(id: PObjectId, cfg: NormalizedLeafConfig): TreeNodeAccessor {
  const specField = `${id}.spec`;
  const specHolder =
    cfg.spec === undefined
      ? undefined
      : {
          getDataAsJson: <T>() => cfg.spec as unknown as T,
          hasData: () => cfg.specHasData,
        };
  // Per-installation unique handle. The module-level `readSpecAccessor` LRU
  // cache keys by `${accessor.handle}:${name}`, and reinstalling the stub
  // for the same id should produce a fresh cache lookup (otherwise tests
  // that vary leaf state for the same id see stale spec accessors).
  const handle = `${id}#${++stubAccessorSeq}`;
  const dataField = `${id}.data`;
  const dataValue =
    cfg.data === undefined || cfg.data === "unset" || cfg.data === "errored"
      ? undefined
      : new StubDataAccessor(`${handle}:data` as AccessorHandle, cfg.data !== "pending");
  const dataError =
    cfg.data === "errored" || cfg.data === "erroredWithValue"
      ? new TreeNodeAccessor(`${handle}:data-error` as AccessorHandle, [])
      : undefined;
  const stub = {
    handle,
    resolvePath: [],
    traverse: (step: { field?: string } | string) => {
      const field = typeof step === "string" ? step : step?.field;
      return field === specField ? specHolder : undefined;
    },
    getField: (step: { field: string }) =>
      step.field === dataField && cfg.data !== undefined
        ? { value: dataValue, error: dataError }
        : undefined,
    getDataAsJson: <T>() => cfg.spec as unknown as T,
    listInputFields: () => [
      ...(cfg.spec !== undefined ? [specField] : []),
      ...(cfg.data !== undefined ? [dataField] : []),
    ],
    getInputsLocked: () => cfg.accessorLocked,
  };
  return stub as unknown as TreeNodeAccessor;
}
