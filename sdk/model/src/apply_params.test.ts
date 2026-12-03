import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { BlockConfigContainer, PlRef } from "@milaboratories/pl-model-common";
import { createPlRef, isPlRef, stringifyJson } from "@milaboratories/pl-model-common";
import { assertParamsObject, defineBlockKind } from "@platforma-sdk/block-kind";
import type { PluginName } from "./block_storage";
import { createBlockStorage } from "./block_storage";
import type { PluginHandle } from "./plugin_handle";
import { applyParamsToStorage } from "./block_storage_callbacks";
import { BlockStorageFacadeCallbacks } from "./block_storage_facade";
import { DataModelBuilder } from "./block_migrations";
import { BlockModelV3 } from "./block_model";
import { extractConfig } from "./bconfig/normalization";

/**
 * `BlockModelV3.applyParams(data, params)`: the block puts its kind's params onto live data
 * itself (D-045), declared next to `templateParams`, its inverse.
 *
 * The block here holds a list of samples matched by `id`. Each sample also carries what the
 * params do not describe — a file and view state — and the data holds view state of its own;
 * `applyParams` keeps all of it, as the JSDoc example does. The laws are checked on it.
 */

type SampleParams = { id: string; label: string; threshold?: number };
type Params = { samples?: SampleParams[]; sources?: PlRef[] };

function isSampleParams(value: unknown): value is SampleParams {
  if (typeof value !== "object" || value === null) return false;
  const { id, label, threshold } = value as Record<string, unknown>;
  return (
    typeof id === "string" &&
    typeof label === "string" &&
    (threshold === undefined || typeof threshold === "number")
  );
}

/** The kind's check: samples with a string id and label, references in their stored form. */
function parseInitializationParams(value: unknown): Params {
  assertParamsObject(value);
  const { samples, sources } = value;
  if (samples !== undefined && !(Array.isArray(samples) && samples.every(isSampleParams)))
    throw new Error("'samples' must be samples with an id and a label");
  if (sources !== undefined && !(Array.isArray(sources) && sources.every(isPlRef)))
    throw new Error("'sources' must be references");
  return {
    samples: samples?.map(({ id, label, threshold }) => ({ id, label, threshold })),
    sources,
  };
}

const kind = defineBlockKind<Params>({
  name: "@platforma-open/milaboratories.apply-params-demo.kind",
  version: "1.0.0",
  parseInitializationParams,
});

type Sample = {
  id: string;
  label: string;
  threshold: number;
  /** An uploaded file: does not travel in params. */
  file?: string;
  /** View state: not in params. */
  expanded: boolean;
};

type BlockData = {
  samples: Sample[];
  sources: PlRef[];
  view: { sort: string };
};

const DEFAULT_THRESHOLD = 1;

const defaults = (): BlockData => ({ samples: [], sources: [], view: { sort: "asc" } });

/**
 * Whole params: the sample list is the params', each sample keeps its own file and view state,
 * an absent key is the kind's "unset" and is written as the default.
 */
const applyParams = (data: BlockData, params: Params): BlockData => {
  const current = new Map(data.samples.map((s) => [s.id, s]));
  return {
    ...data,
    samples: (params.samples ?? []).map((p): Sample => {
      const kept = current.get(p.id);
      return {
        id: p.id,
        label: p.label,
        threshold: p.threshold ?? DEFAULT_THRESHOLD,
        ...(kept?.file !== undefined ? { file: kept.file } : {}),
        expanded: kept?.expanded ?? false,
      };
    }),
    sources: params.sources ?? [],
  };
};

const templateParams = (data: BlockData): Params => ({
  samples: data.samples.map(({ id, label, threshold }) => ({ id, label, threshold })),
  sources: data.sources,
});

const dataModel = new DataModelBuilder({ kind }).from<BlockData>("v1").init(defaults);

/** Init seen with params: the same block, configured the way a block without applyParams is. */
const initWithParams = new DataModelBuilder({ kind })
  .from<BlockData>("v1")
  .init(({ params }) => applyParams(defaults(), params ?? {}));

const upstream = "3f1c2b7a-0000-4000-8000-000000000001";

/** Live data a user has edited: files, view state and a reordered list. */
const edited: BlockData = {
  samples: [
    { id: "s2", label: "Second", threshold: 4, file: "upload://s2.fastq", expanded: true },
    { id: "s1", label: "First", threshold: 3, file: "upload://s1.fastq", expanded: false },
  ],
  sources: [createPlRef(upstream, "reads")],
  view: { sort: "desc" },
};

/** Storage the callback produced, parsed back. Fails the test if it errored. */
function storageOf(result: unknown) {
  const r = result as { error?: string; storageJson?: string };
  if (r.error !== undefined || r.storageJson === undefined)
    throw new Error(`expected storage, got: ${r.error}`);
  return JSON.parse(r.storageJson) as Record<string, unknown>;
}

/** `__pl_storage_applyParams` hooks for the example block, as `BlockModelV3.done()` wires them. */
const hooks = {
  dataVersion: "v1",
  applyParams: (data: unknown, p: unknown) => ({
    version: "v1",
    data: applyParams(data as BlockData, p as Params),
  }),
  parseInitializationParams,
};

describe("laws of applyParams, on the example block", () => {
  const samples: Params[] = [
    {},
    { samples: [{ id: "s1", label: "One" }] },
    {
      samples: [
        { id: "s1", label: "One", threshold: 5 },
        { id: "s3", label: "Three" },
      ],
      sources: [createPlRef(upstream, "counts")],
    },
  ];

  test("params put onto any data project back as they do onto the defaults", () => {
    for (const p of samples) {
      const fromDefaults = templateParams(applyParams(defaults(), p));
      for (const d of [defaults(), edited]) {
        expect(templateParams(applyParams(d, p))).toEqual(fromDefaults);
      }
    }
  });

  test("a block's own params put onto its data change nothing", () => {
    for (const d of [defaults(), edited]) {
      expect(applyParams(d, templateParams(d))).toEqual(d);
    }
  });

  test("per-item state the params do not describe is kept by id", () => {
    const next = applyParams(edited, {
      samples: [
        { id: "s1", label: "Renamed" },
        { id: "s3", label: "New" },
      ],
    });
    expect(next.samples).toEqual([
      {
        id: "s1",
        label: "Renamed",
        threshold: DEFAULT_THRESHOLD,
        file: "upload://s1.fastq",
        expanded: false,
      },
      { id: "s3", label: "New", threshold: DEFAULT_THRESHOLD, expanded: false },
    ]);
    expect(next.view).toEqual(edited.view);
  });

  test("a shallow spread of params breaks the second law: it drops what params do not describe", () => {
    const shallow = (data: BlockData, params: Params) => ({ ...data, ...params });
    expect(shallow(edited, templateParams(edited))).not.toEqual(edited);
    expect(shallow(edited, templateParams(edited)).samples?.[0]).not.toHaveProperty("file");
  });
});

describe("applyParamsToStorage", () => {
  const editedStorage = stringifyJson(createBlockStorage(edited, "v1"));
  const apply = (storageJson: string, params: unknown) =>
    applyParamsToStorage(storageJson, JSON.stringify(params), hooks);

  test("puts the params onto live data and keeps what they do not describe", () => {
    const storage = storageOf(apply(editedStorage, { samples: [{ id: "s2", label: "Two" }] }));
    expect(storage.__dataVersion).toBe("v1");
    expect(storage.__data).toEqual({
      ...edited,
      samples: [
        {
          id: "s2",
          label: "Two",
          threshold: DEFAULT_THRESHOLD,
          file: "upload://s2.fastq",
          expanded: true,
        },
      ],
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
    const storage = storageOf(apply(withPlugin, {}));
    expect(storage.__pluginRegistry).toEqual({ [handle]: "plTable" });
    expect(storage.__plugins).toEqual({ [handle]: { __dataVersion: "p1", __data: { state: 1 } } });
  });

  test("runs the kind's check, and applyParams gets its output", () => {
    const rejected = apply(editedStorage, { samples: [{ id: 1 }] });
    expect(rejected.error).toContain("params do not match this block's kind");
    expect(rejected.error).toContain("'samples' must be samples");

    // The parser drops keys it does not declare; applyParams never sees them.
    let seen: unknown;
    const result = applyParamsToStorage(editedStorage, JSON.stringify({ samples: [], typo: 1 }), {
      ...hooks,
      applyParams: (data, p) => {
        seen = p;
        return hooks.applyParams(data, p);
      },
    });
    expect(result.error).toBeUndefined();
    expect(seen).toEqual({ samples: [], sources: undefined });
  });

  test("expands the readable reference spelling before the check", () => {
    const storage = storageOf(apply(editedStorage, { sources: [{ block: upstream, name: "x" }] }));
    expect((storage.__data as BlockData).sources).toEqual([createPlRef(upstream, "x")]);
  });

  test("refuses data waiting for a migration", () => {
    const old = stringifyJson(createBlockStorage(edited, "v0"));
    expect(apply(old, {}).error).toContain("waits for a migration");
  });

  test("reports an applyParams that throws, and params that are not JSON", () => {
    const throwing = applyParamsToStorage(editedStorage, "{}", {
      ...hooks,
      applyParams: () => {
        throw new Error("boom");
      },
    });
    expect(throwing.error).toBe("applyParams() threw on the given params: boom");

    const notJson = applyParamsToStorage(editedStorage, "{not json", hooks);
    expect(notJson.error).toMatch(/params are not valid JSON/);
  });
});

describe("BlockModelV3.applyParams", () => {
  let callbackRegistry: Record<string, (...args: string[]) => unknown>;

  beforeEach(() => {
    callbackRegistry = {};
    Object.assign(globalThis, { cfgRenderCtx: { callbackRegistry } });
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, "cfgRenderCtx");
  });

  const APPLY = BlockStorageFacadeCallbacks.StorageApplyParams;
  const FROM_PARAMS = BlockStorageFacadeCallbacks.StorageInitialFromParams;
  const DERIVE = BlockStorageFacadeCallbacks.InitializationParamsDerive;

  const applying = (model = dataModel) =>
    BlockModelV3.create({ dataModel: model, kind })
      .args((data) => data)
      .templateParams(templateParams)
      .applyParams(applyParams)
      .done();

  const initOnly = () =>
    BlockModelV3.create({ dataModel: initWithParams, kind })
      .args((data) => data)
      .templateParams(templateParams)
      .done();

  /** Data the from-params callback builds, as template apply and creation with params do. */
  const fromParams = (params: unknown) =>
    storageOf(callbackRegistry[FROM_PARAMS](JSON.stringify(params), "{}"));

  test("registers the callback and lists its handle in the config", () => {
    const model = applying();
    expect(lifecycleCallbacks(model)).toContain(APPLY);

    const result = callbackRegistry[APPLY](
      stringifyJson(createBlockStorage(edited, "v1")),
      JSON.stringify({ samples: [{ id: "s1", label: "One", threshold: 9 }] }),
    );
    expect(storageOf(result).__data).toEqual({
      ...edited,
      samples: [
        { id: "s1", label: "One", threshold: 9, file: "upload://s1.fastq", expanded: false },
      ],
      sources: [],
    });
  });

  test("data from params is applyParams over the defaults", () => {
    applying();
    const params = { samples: [{ id: "s1", label: "One" }], sources: [createPlRef(upstream, "x")] };
    const storage = fromParams(params);
    expect(storage.__dataVersion).toBe("v1");
    expect(storage.__data).toEqual(applyParams(defaults(), params));
  });

  test("the defaults are the data model's init called without params", () => {
    const seen: unknown[] = [];
    const spying = new DataModelBuilder({ kind }).from<BlockData>("v1").init((args) => {
      seen.push(args);
      return { ...defaults(), view: { sort: "custom" } };
    });
    applying(spying);
    const storage = fromParams({ samples: [{ id: "s1", label: "One" }] });
    expect(seen).toEqual([{}]);
    expect((storage.__data as BlockData).view).toEqual({ sort: "custom" });
  });

  test("the first law holds through the callbacks: projected params do not depend on the data", () => {
    applying();
    const p = { samples: [{ id: "s1", label: "One", threshold: 2 }] };
    const derive = (storageJson: string) =>
      (callbackRegistry[DERIVE](storageJson) as { value: unknown }).value;
    const onDefaults = derive(stringifyJson(fromParams(p)));
    const applied = storageOf(
      callbackRegistry[APPLY](stringifyJson(createBlockStorage(edited, "v1")), JSON.stringify(p)),
    );
    const onEdited = derive(stringifyJson(applied));
    expect(onEdited).toEqual(onDefaults);
    expect(onEdited).toEqual({ samples: [{ id: "s1", label: "One", threshold: 2 }], sources: [] });
  });

  test("a block without applyParams has neither the callback nor its handle, and inits from params", () => {
    const model = initOnly();
    expect(lifecycleCallbacks(model)).not.toContain(APPLY);
    expect(callbackRegistry[APPLY]).toBeUndefined();
    expect(lifecycleCallbacks(model)).toContain(FROM_PARAMS);
    // The data model's init gets the params, as before.
    const params = { samples: [{ id: "s1", label: "One" }] };
    expect(fromParams(params).__data).toEqual(applyParams(defaults(), params));
  });

  test("applyParams is typed by the kind's params and the data model's data", () => {
    const model = BlockModelV3.create({ dataModel, kind })
      .args((data) => data)
      .templateParams(templateParams);
    // @ts-expect-error -- params are the kind's, which have no `other`
    model.applyParams((data, _params: { other: string }) => data);
    // @ts-expect-error -- the result must be the block's data
    model.applyParams(() => ({ wrong: 1 }));
    expect(true).toBe(true);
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
