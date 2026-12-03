import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { BlockConfigContainer, PlRef } from "@milaboratories/pl-model-common";
import { createPlRef, isPlRef, stringifyJson } from "@milaboratories/pl-model-common";
import { assertParamsObject, defineBlockKind } from "@platforma-sdk/block-kind";
import type { PluginName } from "./block_storage";
import { createBlockStorage } from "./block_storage";
import type { PluginHandle } from "./plugin_handle";
import { applyParamsToStorage, createInitialStorageFromParams } from "./block_storage_callbacks";
import { BlockStorageFacadeCallbacks } from "./block_storage_facade";
import { DataModelBuilder } from "./block_migrations";
import { BlockModelV3 } from "./block_model";
import { extractConfig } from "./bconfig/normalization";

/**
 * `applyParams(data, params)`: the block puts its kind's params onto live data itself (D-045).
 *
 * The block here keeps what its params do not describe — per-sample values and view state — and
 * projects back only what they do, as a real block would. The laws are checked on it.
 */

type Params = { threshold?: number; sources?: PlRef[] };

/** The kind's check: a numeric threshold, references in their stored form, nothing else kept. */
function parseInitializationParams(value: unknown): Params {
  assertParamsObject(value);
  const { threshold, sources } = value;
  if (threshold !== undefined && typeof threshold !== "number")
    throw new Error("'threshold' must be a number");
  if (sources !== undefined && !(Array.isArray(sources) && sources.every(isPlRef)))
    throw new Error("'sources' must be references");
  return { threshold, sources };
}

const kind = defineBlockKind<Params>({
  name: "@platforma-open/milaboratories.apply-params-demo.kind",
  version: "1.0.0",
  parseInitializationParams,
});

type BlockData = {
  threshold: number;
  sources: PlRef[];
  perSample: Record<string, number>;
  view: { sort: string };
};

const DEFAULT_THRESHOLD = 1;

const defaults = (): BlockData => ({
  threshold: DEFAULT_THRESHOLD,
  sources: [],
  perSample: {},
  view: { sort: "asc" },
});

/** Whole params: an absent key is the kind's "unset", written as the default. */
const applyParams = (data: Readonly<BlockData>, params: Params): BlockData => ({
  ...data,
  threshold: params.threshold ?? DEFAULT_THRESHOLD,
  sources: params.sources ?? [],
});

const templateParams = (data: BlockData): Params => ({
  threshold: data.threshold,
  sources: data.sources,
});

const applying = new DataModelBuilder({ kind }).from<BlockData>("v1").init(defaults, {
  applyParams,
});

/** The same block without `applyParams`: its factory reads the params. */
const initOnly = new DataModelBuilder({ kind })
  .from<BlockData>("v1")
  .init(({ params }) => applyParams(defaults(), params ?? {}));

const upstream = "3f1c2b7a-0000-4000-8000-000000000001";

/** Live data a user has edited: per-sample values and view state the params do not describe. */
const edited: BlockData = {
  threshold: 3,
  sources: [createPlRef(upstream, "reads")],
  perSample: { s1: 0.5 },
  view: { sort: "desc" },
};

const noPlugins = {
  getPluginRegistry: () => ({}),
  createPluginData: () => {
    throw new Error("no plugins registered");
  },
};

/** `__pl_storage_applyParams` of the applying block, as `BlockModelV3.done()` wires it. */
function apply(storageJson: string, params: unknown) {
  return applyParamsToStorage(storageJson, JSON.stringify(params), {
    dataVersion: applying.version,
    applyParams: (data, p) => applying.applyParams(data, p),
    parseInitializationParams,
  });
}

/** Storage the callback produced, parsed back. Fails the test if it errored. */
function storageOf(result: { error: string } | { error?: undefined; storageJson: string }) {
  if (result.error !== undefined) throw new Error(`expected storage, got: ${result.error}`);
  return JSON.parse(result.storageJson) as Record<string, unknown>;
}

describe("DataModel with applyParams", () => {
  test("data from params is applyParams over the defaults", () => {
    expect(applying.appliesParams).toBe(true);
    expect(applying.getDataFromParams({ threshold: 2 })).toEqual({
      version: "v1",
      data: { ...defaults(), threshold: 2 },
    });
  });

  test("the defaults factory is called without params", () => {
    const seen: unknown[] = [];
    const model = new DataModelBuilder({ kind }).from<BlockData>("v1").init(
      (args) => {
        seen.push(args);
        return defaults();
      },
      { applyParams },
    );
    model.getDataFromParams({ threshold: 2 });
    expect(seen).toEqual([{}]);
  });

  test("absent params give the defaults", () => {
    expect(applying.getDataFromParams(undefined)).toEqual(applying.getDefaultData());
  });

  test("a model without applyParams builds data from params with its factory, as before", () => {
    expect(initOnly.appliesParams).toBe(false);
    expect(initOnly.getDataFromParams({ threshold: 2 }).data).toEqual({
      ...defaults(),
      threshold: 2,
    });
    expect(() => initOnly.applyParams(edited, {})).toThrow("declares no applyParams");
  });

  test("a builder without a kind cannot declare applyParams", () => {
    const kindless = new DataModelBuilder().from<BlockData>("v1");
    // @ts-expect-error -- no kind, no params to apply
    kindless.init(defaults, { applyParams: (data: BlockData) => data });
    expect(kindless.init(defaults).appliesParams).toBe(false);
  });
});

describe("laws of applyParams, on the example block", () => {
  const samples: Params[] = [
    {},
    { threshold: 2 },
    { threshold: 5, sources: [createPlRef(upstream, "counts")] },
  ];

  test("params put onto any data project back as they do onto the defaults", () => {
    for (const p of samples) {
      const fromDefaults = templateParams(applying.getDataFromParams(p).data);
      for (const d of [defaults(), edited]) {
        expect(templateParams(applying.applyParams(d, p).data)).toEqual(fromDefaults);
      }
    }
  });

  test("a block's own params put onto its data change nothing", () => {
    for (const d of [defaults(), edited]) {
      expect(applying.applyParams(d, templateParams(d)).data).toEqual(d);
    }
  });
});

describe("applyParamsToStorage", () => {
  const editedStorage = stringifyJson(createBlockStorage(edited, "v1"));

  test("puts the params onto live data and keeps what they do not describe", () => {
    const storage = storageOf(apply(editedStorage, { threshold: 7 }));
    expect(storage.__dataVersion).toBe("v1");
    expect(storage.__data).toEqual({
      ...edited,
      threshold: 7,
      sources: [],
    });
  });

  test("keeps the plugins and the registry", () => {
    const handle = "table" as PluginHandle;
    const withPlugin = stringifyJson({
      ...createBlockStorage(edited, "v1"),
      __pluginRegistry: { [handle]: "plTable" as PluginName },
      __plugins: { [handle]: { __dataVersion: "p1", __data: { state: 1 } } },
    });
    const storage = storageOf(apply(withPlugin, { threshold: 7 }));
    expect(storage.__pluginRegistry).toEqual({ [handle]: "plTable" });
    expect(storage.__plugins).toEqual({ [handle]: { __dataVersion: "p1", __data: { state: 1 } } });
  });

  test("runs the kind's check, and applyParams gets its output", () => {
    const rejected = apply(editedStorage, { threshold: "high" });
    expect(rejected.error).toContain("params do not match this block's kind");
    expect(rejected.error).toContain("'threshold' must be a number");

    // The parser drops keys it does not declare; applyParams never sees them.
    let seen: unknown;
    const result = applyParamsToStorage(editedStorage, JSON.stringify({ threshold: 2, typo: 1 }), {
      dataVersion: "v1",
      applyParams: (data, p) => {
        seen = p;
        return applying.applyParams(data, p);
      },
      parseInitializationParams,
    });
    expect(result.error).toBeUndefined();
    expect(seen).toEqual({ threshold: 2, sources: undefined });
  });

  test("expands the readable reference spelling before the check", () => {
    const storage = storageOf(apply(editedStorage, { sources: [{ block: upstream, name: "x" }] }));
    expect((storage.__data as BlockData).sources).toEqual([createPlRef(upstream, "x")]);
  });

  test("refuses data waiting for a migration", () => {
    const old = stringifyJson(createBlockStorage(edited, "v0"));
    expect(apply(old, { threshold: 2 }).error).toContain("waits for a migration");
  });

  test("reports an applyParams that throws, and params that are not JSON", () => {
    const throwing = applyParamsToStorage(editedStorage, "{}", {
      dataVersion: "v1",
      applyParams: () => {
        throw new Error("boom");
      },
      parseInitializationParams,
    });
    expect(throwing.error).toBe("applyParams() threw on the given params: boom");

    const notJson = applyParamsToStorage(editedStorage, "{not json", {
      dataVersion: "v1",
      applyParams: (data, p) => applying.applyParams(data, p),
      parseInitializationParams,
    });
    expect(notJson.error).toMatch(/params are not valid JSON/);
  });

  test("the from-params path of an applying block is applyParams over the defaults", () => {
    const storage = storageOf(
      createInitialStorageFromParams(JSON.stringify({ threshold: 4 }), "{}", {
        getBlockDataFromParams: (p) => applying.getDataFromParams(p),
        parseInitializationParams,
        ...noPlugins,
      }),
    );
    expect(storage.__data).toEqual({ ...defaults(), threshold: 4 });
  });
});

describe("BlockModelV3 with applyParams", () => {
  let callbackRegistry: Record<string, (...args: string[]) => unknown>;

  beforeEach(() => {
    callbackRegistry = {};
    Object.assign(globalThis, { cfgRenderCtx: { callbackRegistry } });
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, "cfgRenderCtx");
  });

  const build = (dataModel: typeof applying) =>
    BlockModelV3.create({ dataModel, kind })
      .args((data) => data)
      .templateParams(templateParams)
      .done();

  test("registers the callback and lists its handle in the config", () => {
    const model = build(applying);
    const handle = BlockStorageFacadeCallbacks.StorageApplyParams;
    expect(lifecycleCallbacks(model)).toContain(handle);

    const callback = callbackRegistry[handle];
    expect(callback).toBeDefined();
    const result = callback(stringifyJson(createBlockStorage(edited, "v1")), '{"threshold":9}');
    expect(storageOf(result as { storageJson: string }).__data).toEqual({
      ...edited,
      threshold: 9,
      sources: [],
    });
  });

  test("a block without applyParams has neither the callback nor its handle", () => {
    const model = build(initOnly);
    const handle = BlockStorageFacadeCallbacks.StorageApplyParams;
    expect(lifecycleCallbacks(model)).not.toContain(handle);
    expect(callbackRegistry[handle]).toBeUndefined();
    // The other callbacks are all there.
    expect(lifecycleCallbacks(model)).toContain(
      BlockStorageFacadeCallbacks.StorageInitialFromParams,
    );
  });
});

/** The callback handles the config `done()` returns outside a UI lists. */
function lifecycleCallbacks(model: unknown): string[] {
  if (typeof model !== "object" || model === null || !("config" in model))
    throw new Error("done() returned no block config");
  const config = extractConfig(model.config as BlockConfigContainer);
  if (config.modelAPIVersion !== 2) throw new Error("not a BlockModelV3 config");
  return Object.keys(config.blockLifecycleCallbacks);
}
