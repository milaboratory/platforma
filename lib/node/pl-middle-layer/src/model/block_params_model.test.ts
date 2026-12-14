import { beforeAll, describe, expect, test } from "vitest";
import { getQuickJS } from "quickjs-emscripten";
import { asBlockId } from "@milaboratories/pl-model-common";
import { ModelAPIVersionMismatchError } from "@milaboratories/pl-errors";
import type { BlockConfig } from "@platforma-sdk/model";
import { BlockStorageFacadeCallbacks } from "@platforma-sdk/model";
import { ProjectHelper } from "./project_helper";
import {
  blockParamsCapabilities,
  requireBlockParamsModel,
  blockParamsModelOf,
  storedBlockData,
} from "./block_params_model";

/**
 * `requireBlockParamsModel` — `init(params)` and `templateParams(data)` of a block's model, run
 * in the VM. The model is hand-written, as in `project_helper_params_init.test.ts`: what is driven
 * here is what crosses the boundary (the versioned data out of the storage `init` builds, the data
 * wrapped into a storage for `templateParams`), not the SDK behind the callbacks.
 */

const DERIVE = BlockStorageFacadeCallbacks.InitializationParamsDerive;
const INIT = BlockStorageFacadeCallbacks.StorageInitialFromParams;
const APPLY = BlockStorageFacadeCallbacks.StorageApplyParams;

/** `templateParams`: the threshold, nothing of the view state. */
const deriveBody = `(storageJson) => {
  const storage = JSON.parse(storageJson);
  return { value: { threshold: storage.__data.threshold, version: storage.__dataVersion } };
}`;

/** `init`: the kind accepts a numeric threshold only; the data also holds view state. */
const initBody = `(paramsJson) => {
  const params = JSON.parse(paramsJson);
  if (typeof params.threshold !== "number") return { error: "threshold must be a number" };
  return {
    storageJson: JSON.stringify({
      __pl_a7f3e2b9__: "v1",
      __dataVersion: "v3",
      __data: { threshold: params.threshold, view: { sort: "asc" } },
      __pluginRegistry: {},
      __plugins: {},
    }),
  };
}`;

/**
 * `applyParams`: the threshold onto the data, the rest kept; the kind's check as in `init`; data
 * at another version than v3 refused.
 */
const applyBody = `(storageJson, paramsJson) => {
  const storage = JSON.parse(storageJson);
  const params = JSON.parse(paramsJson);
  if (storage.__dataVersion !== "v3") return { error: "the data waits for a migration" };
  if (typeof params.threshold !== "number") return { error: "threshold must be a number" };
  return {
    storageJson: JSON.stringify({
      ...storage,
      __data: { ...storage.__data, threshold: params.threshold },
    }),
  };
}`;

function configWith(callbacks: Record<string, string>): BlockConfig {
  const code = Object.entries(callbacks)
    .map(([h, body]) => `globalThis.cfgRenderCtx.callbackRegistry[${JSON.stringify(h)}] = ${body};`)
    .join("\n");
  return {
    configVersion: 4,
    modelAPIVersion: 2,
    sdkVersion: "1.0.0",
    renderingMode: "Heavy",
    sections: { __renderLambda: true, handle: "sections" },
    outputs: {},
    code: { type: "plain", content: code },
    blockLifecycleCallbacks: Object.fromEntries(
      Object.keys(callbacks).map((handle) => [handle, { __renderLambda: true, handle }]),
    ),
  };
}

/** A model of block API 1: no storage facade, no callbacks. */
const V1_CONFIG: BlockConfig = {
  configVersion: 3,
  modelAPIVersion: 1,
  sdkVersion: "1.0.0",
  renderingMode: "Heavy",
  initialArgs: {},
  initialUiState: {},
  inputsValid: { __renderLambda: true, handle: "inputsValid" },
  sections: { __renderLambda: true, handle: "sections" },
  outputs: {},
};

const blockId = asBlockId("b1");
let helper: ProjectHelper;

beforeAll(async () => {
  helper = new ProjectHelper(await getQuickJS());
});

describe("requireBlockParamsModel", () => {
  test("init gives the data and its version, without the storage around it", () => {
    const model = requireBlockParamsModel(
      helper,
      blockId,
      configWith({ [DERIVE]: deriveBody, [INIT]: initBody }),
    );
    expect(model.givesParams).toBe(true);
    expect(model.dataOf({ threshold: 2 })).toEqual({
      value: { dataVersion: "v3", data: { threshold: 2, view: { sort: "asc" } } },
    });
  });

  test("templateParams sees the given data at the given version", () => {
    const model = requireBlockParamsModel(
      helper,
      blockId,
      configWith({ [DERIVE]: deriveBody, [INIT]: initBody }),
    );
    expect(
      model.paramsOf({ dataVersion: "v3", data: { threshold: 5, view: { sort: "desc" } } }),
    ).toEqual({ value: { threshold: 5, version: "v3" } });
  });

  test("params the kind rejects come back as an error in the block's words", () => {
    const model = requireBlockParamsModel(
      helper,
      blockId,
      configWith({ [DERIVE]: deriveBody, [INIT]: initBody }),
    );
    const result = model.dataOf({ threshold: "high" });
    expect(result.error?.message).toContain("threshold must be a number");
  });

  test("a model without the callbacks gives no params", () => {
    const model = requireBlockParamsModel(helper, blockId, configWith({}));
    expect(model.givesParams).toBe(false);
    expect(model.paramsOf({ dataVersion: "v1", data: {} }).error?.message).toContain(
      "cannot be written to a template",
    );
    expect(model.dataOf({}).error).toBeDefined();
  });

  test("a model with only one of the two callbacks gives no params either", () => {
    expect(
      requireBlockParamsModel(helper, blockId, configWith({ [DERIVE]: deriveBody })).givesParams,
    ).toBe(false);
  });

  test("applyParams puts the params onto the given data and keeps the rest", () => {
    const model = requireBlockParamsModel(
      helper,
      blockId,
      configWith({ [DERIVE]: deriveBody, [INIT]: initBody, [APPLY]: applyBody }),
    );
    expect(model.appliesParams).toBe(true);
    expect(
      model.applyParams(
        { dataVersion: "v3", data: { threshold: 5, view: { sort: "desc" } } },
        { threshold: 2 },
      ),
    ).toEqual({ value: { dataVersion: "v3", data: { threshold: 2, view: { sort: "desc" } } } });
  });

  test("applyParams answers the block's refusals as errors", () => {
    const model = requireBlockParamsModel(
      helper,
      blockId,
      configWith({ [DERIVE]: deriveBody, [INIT]: initBody, [APPLY]: applyBody }),
    );
    const data = { dataVersion: "v3", data: { threshold: 5 } };
    expect(model.applyParams(data, { threshold: "high" }).error?.message).toContain(
      "threshold must be a number",
    );
    expect(
      model.applyParams({ ...data, dataVersion: "v2" }, { threshold: 1 }).error?.message,
    ).toContain("waits for a migration");
  });

  test("a model without the applyParams callback does not apply params", () => {
    const model = requireBlockParamsModel(
      helper,
      blockId,
      configWith({ [DERIVE]: deriveBody, [INIT]: initBody }),
    );
    expect(model.givesParams).toBe(true);
    expect(model.appliesParams).toBe(false);
    expect(
      model.applyParams({ dataVersion: "v3", data: {} }, { threshold: 1 }).error?.message,
    ).toContain("does not put params onto its data itself");
  });

  test("a block on block API 1 is refused", () => {
    expect(() => requireBlockParamsModel(helper, blockId, V1_CONFIG)).toThrow(
      ModelAPIVersionMismatchError,
    );
    expect(blockParamsModelOf(helper, V1_CONFIG)).toBeUndefined();
  });
});

describe("blockParamsCapabilities", () => {
  test("name the params callbacks the model has", () => {
    expect(
      blockParamsCapabilities(
        configWith({ [DERIVE]: deriveBody, [INIT]: initBody, [APPLY]: applyBody }),
      ),
    ).toEqual({ givesParams: true, createsFromParams: true, appliesParams: true });
    expect(blockParamsCapabilities(configWith({ [INIT]: initBody }))).toEqual({
      givesParams: false,
      createsFromParams: true,
      appliesParams: false,
    });
    expect(blockParamsCapabilities(configWith({}))).toEqual({
      givesParams: false,
      createsFromParams: false,
      appliesParams: false,
    });
  });

  test("a model on block API 1 has none", () => {
    expect(blockParamsCapabilities(V1_CONFIG)).toBeUndefined();
  });
});

describe("storedBlockData", () => {
  const DATA = { threshold: 1, view: { sort: "asc" } };

  test("reads the data and its version out of a block storage", () => {
    const storage = {
      __pl_a7f3e2b9__: "v1",
      __dataVersion: "v2",
      __data: DATA,
      __pluginRegistry: {},
      __plugins: {},
    };
    expect(storedBlockData(JSON.stringify(storage))).toEqual({ dataVersion: "v2", data: DATA });
    expect(storedBlockData(JSON.stringify({ ...storage, __dataVersion: 1 }))).toEqual({
      dataVersion: 1,
      data: DATA,
    });
  });

  test("storage in another format is the data itself, with no version", () => {
    expect(storedBlockData(JSON.stringify({ args: {} }))).toEqual({
      dataVersion: undefined,
      data: { args: {} },
    });
    expect(storedBlockData(undefined)).toEqual({ dataVersion: undefined, data: undefined });
  });
});
