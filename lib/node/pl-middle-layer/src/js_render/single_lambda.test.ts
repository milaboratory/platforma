import type { BlockConfig } from "@platforma-sdk/model";
import { BlockStorageFacadeCallbacks, extractCodeWithInfo } from "@platforma-sdk/model";
import type { QuickJSWASMModule } from "quickjs-emscripten";
import { getQuickJS } from "quickjs-emscripten";
import { beforeAll, describe, expect, test } from "vitest";
import { ProjectHelper } from "../model/project_helper";
import { executeSingleLambda } from "./index";

let quickJs: QuickJSWASMModule;

beforeAll(async () => {
  quickJs = await getQuickJS();
});

/** A block config whose model code registers `body` as the callback `handle`. */
function configWith(handle: string, body: string): BlockConfig {
  return {
    configVersion: 4,
    modelAPIVersion: 2,
    sdkVersion: "1.0.0",
    renderingMode: "Heavy",
    sections: { __renderLambda: true, handle: "sections" },
    outputs: {},
    code: {
      type: "plain",
      content: `globalThis.cfgRenderCtx.callbackRegistry[${JSON.stringify(handle)}] = ${body};`,
    },
    blockLifecycleCallbacks: { [handle]: { __renderLambda: true, handle } },
  };
}

function run(body: string, ...args: unknown[]): unknown {
  return executeSingleLambda(
    quickJs,
    { __renderLambda: true, handle: "cb" },
    extractCodeWithInfo(configWith("cb", body)),
    ...args,
  );
}

describe("executeSingleLambda", () => {
  test("imports results of every shape as JSON gives them", () => {
    expect(run("() => 'text'")).toBe("text");
    expect(run("() => 7")).toBe(7);
    expect(run("() => null")).toBeNull();
    expect(run("() => undefined")).toBeUndefined();
    expect(run("() => [1, { a: 'b' }]")).toEqual([1, { a: "b" }]);
    expect(
      run("() => ({ text: 'a \"quoted\" text', nested: { list: [1, 2] }, empty: null })"),
    ).toStrictEqual({ text: 'a "quoted" text', nested: { list: [1, 2] }, empty: null });
    expect(run("() => ({ error: undefined, value: 1 })")).toStrictEqual({ value: 1 });
    expect(run("() => new Date(0)")).toBe("1970-01-01T00:00:00.000Z");
  });

  test("migrates a storage that leaves no room for an escaped copy of it", () => {
    // Column ids nested in JSON strings, as a table state stores them: each level of
    // nesting escapes its quotes once more.
    const columnId = (index: number) =>
      JSON.stringify({
        type: "column",
        id: JSON.stringify({ source: `column-${index}`, axisFilters: [[0, `sample-${index}`]] }),
      });
    const ids = Array.from({ length: 50_000 }, (_, index) => columnId(index));
    const storage = JSON.stringify({ __dataVersion: "v1", __data: { ids } });
    expect(storage.length).toBeGreaterThan(5_000_000);

    const config = configWith(
      BlockStorageFacadeCallbacks.StorageMigrate,
      "(json) => ({ newStorageJson: JSON.stringify(JSON.parse(json)), info: 'No migration needed' })",
    );
    const result = new ProjectHelper(quickJs).migrateStorageInVM(config, storage);

    expect(result).toEqual({ newStorageJson: storage, info: "No migration needed" });
  });
});
