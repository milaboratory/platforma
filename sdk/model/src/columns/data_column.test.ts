import { afterEach, beforeEach, describe, expect, test } from "vitest";
import {
  createLocalPObjectId,
  parseColumnOverriddenId,
  SpecOverrides,
  type PColumnSpec,
  type PObjectId,
  type PObjectSpec,
} from "@milaboratories/pl-model-common";
import { DataColumnImpl } from "./data_column";
import { hasReachableData } from "./utils";
import { _ctxProvidersCache } from "./column_providers";
import { installStubRegistry, type StubDataField } from "./__test_helpers__/stub_registry";
import { TreeNodeAccessor } from "../render/accessor";

// --- Ambient ctx mock ------------------------------------------------------
// DataColumnImpl constructor pulls `getCfgRenderCtx()` from globalThis. A minimal
// mock with empty index is enough — these tests don't exercise resolve paths.

const mockCtx = {
  getAccessorHandleByName: () => undefined,
  getUpstreamBlockCtx: () => [],
} as unknown as never;

beforeEach(() => {
  (globalThis as { cfgRenderCtx?: unknown }).cfgRenderCtx = mockCtx;
});

afterEach(() => {
  delete (globalThis as { cfgRenderCtx?: unknown }).cfgRenderCtx;
});

// --- Helpers ----------------------------------------------------------------

const baseLeaf = createLocalPObjectId(["main", "out"], "col-1");

const stubSpec = { kind: "PColumn", name: "stub" } as unknown as PColumnSpec;

const fileSpec: PObjectSpec = { kind: "File", name: "library" };

function lazyOf(id: PObjectId, spec: PColumnSpec = stubSpec) {
  return DataColumnImpl.fromColumn({ id, spec, data: undefined });
}

// --- clone flattening -------------------------------------------------------

describe("DataColumnImpl.clone", () => {
  test("two successive clones produce flat wrap (no nesting)", () => {
    const c0 = lazyOf(baseLeaf);
    const c1 = c0.withSpecs({
      annotations: { a: "1" },
      domain: {},
      contextDomain: {},
      axesSpec: {},
    });
    const c2 = c1.withSpecs({
      annotations: { b: "2" },
      domain: {},
      contextDomain: {},
      axesSpec: {},
    });

    const parsed = parseColumnOverriddenId(c2.id);
    // source must be the canonical leaf — not a nested wrap
    expect(parsed.source).toBe(baseLeaf);
    expect(parsed.specOverrides.annotations).toEqual({ a: "1", b: "2" });
  });

  test("idempotent: clone with same overrides twice → same id", () => {
    const c0 = lazyOf(baseLeaf);
    const patch: SpecOverrides = {
      annotations: { x: "1" },
      domain: {},
      contextDomain: {},
      axesSpec: {},
    };
    const a = c0.withSpecs(patch);
    const b = c0.withSpecs(patch);
    expect(a.id).toBe(b.id);
  });
});

// --- spec() override application -------------------------------------------

describe("DataColumnImpl.spec — applySpecOverrides", () => {
  test("base spec with no overrides returns readers.spec verbatim", () => {
    const c = lazyOf(baseLeaf);
    expect(c.getSpec()).toBe(stubSpec);
  });

  test("fromId returns undefined when ctx has no handles", () => {
    // Empty registry — `isFinal()` returns true vacuously, so the leaf is absent.
    expect(DataColumnImpl.fromId(baseLeaf)).toBeUndefined();
  });

  test("appends axes at indices past base.axesSpec.length", () => {
    const base = {
      kind: "PColumn",
      name: "col",
      valueType: "String",
      axesSpec: [{ name: "group", type: "String" }],
      annotations: {},
    } as unknown as PColumnSpec;
    const c = lazyOf(baseLeaf, base).withSpecs({
      annotations: {},
      domain: {},
      contextDomain: {},
      axesSpec: { 1: { name: "name", type: "String" } },
    });
    expect(c.getSpec().axesSpec).toEqual([
      { name: "group", type: "String" },
      { name: "name", type: "String" },
    ]);
  });

  test("patch on existing axis merges annotations/domain (does not replace whole object)", () => {
    const base = {
      kind: "PColumn",
      name: "col",
      valueType: "String",
      axesSpec: [{ name: "group", type: "String", annotations: { k1: "v1" } }],
      annotations: {},
    } as unknown as PColumnSpec;
    const c = lazyOf(baseLeaf, base).withSpecs({
      annotations: {},
      domain: {},
      contextDomain: {},
      axesSpec: { 0: { annotations: { k2: "v2" } } },
    });
    expect(c.getSpec().axesSpec[0].annotations).toEqual({ k1: "v1", k2: "v2" });
  });
});

// --- resolution status / absent column --------------------------------------

describe("DataColumnImpl resolution: fromId / fromAccessor / getStatus", () => {
  test("fromId returns undefined when registry is unfinalized and id not found", () => {
    // `isFinal: false` → resolver can't tell yet → resolving → undefined.
    installStubRegistry(mockCtx, {}, { isFinal: false });
    expect(DataColumnImpl.fromId(baseLeaf)).toBeUndefined();
  });

  test("fromId returns undefined when leaf has no spec field on locked accessor", () => {
    // Leaf entry present, no spec field, accessor locked → absent.
    installStubRegistry(mockCtx, { [baseLeaf]: { accessorLocked: true } });
    expect(DataColumnImpl.fromId(baseLeaf)).toBeUndefined();
  });

  test("fromId returns undefined when leaf has no spec field on unlocked accessor", () => {
    // Leaf entry present, no spec field, accessor unlocked → spec may still arrive.
    installStubRegistry(mockCtx, { [baseLeaf]: { accessorLocked: false } });
    expect(DataColumnImpl.fromId(baseLeaf)).toBeUndefined();
  });

  test("fromId returns undefined when spec accessor exists but hasData is false", () => {
    // Spec resource present, bytes not yet written — transient resolving.
    installStubRegistry(mockCtx, { [baseLeaf]: { spec: stubSpec, specHasData: false } });
    expect(DataColumnImpl.fromId(baseLeaf)).toBeUndefined();
  });

  test("fromAccessor returns undefined when accessor is locked without spec", () => {
    installStubRegistry(mockCtx, { [baseLeaf]: { accessorLocked: true } });
    const entry = pluckLeafEntry(baseLeaf);
    expect(DataColumnImpl.fromAccessor(entry)).toBeUndefined();
  });

  test("fromAccessor returns undefined when accessor is unlocked without spec", () => {
    installStubRegistry(mockCtx, { [baseLeaf]: { accessorLocked: false } });
    const entry = pluckLeafEntry(baseLeaf);
    expect(DataColumnImpl.fromAccessor(entry)).toBeUndefined();
  });

  test("an export that is not a column: fromId and fromAccessor return undefined, status tracks only resolution", () => {
    installStubRegistry(mockCtx, { [baseLeaf]: { spec: fileSpec } });
    expect(DataColumnImpl.fromId(baseLeaf)).toBeUndefined();
    expect(DataColumnImpl.fromAccessor(pluckLeafEntry(baseLeaf))).toBeUndefined();
    expect(DataColumnImpl.getStatusById(baseLeaf)).toBe("present");
  });

  test("getStatusById returns 'absent' / 'resolving' / 'present' across configurations", () => {
    // present — spec with data on a locked, populated leaf.
    installStubRegistry(mockCtx, { [baseLeaf]: stubSpec });
    expect(DataColumnImpl.getStatusById(baseLeaf)).toBe("present");

    // resolving — same leaf id, spec bytes not yet written.
    installStubRegistry(mockCtx, { [baseLeaf]: { spec: stubSpec, specHasData: false } });
    expect(DataColumnImpl.getStatusById(baseLeaf)).toBe("resolving");

    // resolving — leaf entry exists but spec field missing on an unlocked accessor.
    installStubRegistry(mockCtx, { [baseLeaf]: { accessorLocked: false } });
    expect(DataColumnImpl.getStatusById(baseLeaf)).toBe("resolving");

    // absent — leaf entry exists with no spec field on a locked accessor.
    installStubRegistry(mockCtx, { [baseLeaf]: { accessorLocked: true } });
    expect(DataColumnImpl.getStatusById(baseLeaf)).toBe("absent");

    // absent — id not in any provider and registry is final.
    installStubRegistry(mockCtx, {}, { isFinal: true });
    expect(DataColumnImpl.getStatusById(baseLeaf)).toBe("absent");

    // resolving — id not in any provider but registry still enumerating.
    installStubRegistry(mockCtx, {}, { isFinal: false });
    expect(DataColumnImpl.getStatusById(baseLeaf)).toBe("resolving");
  });
});

// --- data of a leaf ---------------------------------------------------------

describe("DataColumnImpl data of a leaf", () => {
  /** The leaf of a column whose spec is there and whose `.data` field is in the given state. */
  function leafWithData(data: StubDataField): DataColumnImpl {
    installStubRegistry(mockCtx, { [baseLeaf]: { spec: stubSpec, data } });
    const leaf = DataColumnImpl.fromId(baseLeaf);
    if (!(leaf instanceof DataColumnImpl)) throw new Error("leafWithData: no leaf");
    return leaf;
  }

  test("gives the data resource of a field that has a value and no error", () => {
    const leaf = leafWithData("ready");
    expect(leaf.getData()).toBeInstanceOf(TreeNodeAccessor);
    expect(leaf.hasDataError()).toBe(false);
  });

  test("gives no data for a field without a value yet, and no error", () => {
    const leaf = leafWithData("unset");
    expect(leaf.getData()).toBeUndefined();
    expect(leaf.hasDataError()).toBe(false);
  });

  test.each<StubDataField>(["errored", "erroredWithValue"])(
    "gives no data and reports the error of a field in state %s",
    (data) => {
      const leaf = leafWithData(data);
      expect(leaf.getData()).toBeUndefined();
      expect(leaf.hasDataError()).toBe(true);
      // The status tells only that the field is there; it does not read the field.
      expect(leaf.getDataStatus()).toBe("present");
    },
  );

  test("a spec override over a leaf reports the data error of the leaf", () => {
    const overridden = leafWithData("errored").withSpecs({
      annotations: { a: "1" },
      domain: {},
      contextDomain: {},
      axesSpec: {},
    });
    if (!hasReachableData(overridden)) throw new Error("the override lost the leaf's data");

    expect(overridden.getData()).toBeUndefined();
    expect(overridden.hasDataError()).toBe(true);
  });

  test("a materialised column has no data error", () => {
    const leaf = lazyOf(baseLeaf);
    if (!(leaf instanceof DataColumnImpl)) throw new Error("no leaf");
    expect(leaf.hasDataError()).toBe(false);
  });
});

/** Pull the `LeafEntry` planted by the stub registry for a given id. */
function pluckLeafEntry(id: PObjectId) {
  const entry = _ctxProvidersCache.get(mockCtx)?.[0]?.getPObjectEntries().get(id);
  if (entry === undefined) throw new Error(`pluckLeafEntry: no entry for ${id}`);
  return entry;
}
