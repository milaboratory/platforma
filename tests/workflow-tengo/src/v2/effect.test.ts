import type { MiddleLayerDriverKit } from "@milaboratories/pl-middle-layer";
import type { PlTreeNodeAccessor } from "@milaboratories/pl-tree";
import { awaitStableState, tplTest } from "@platforma-sdk/test";
import path from "node:path";
import { vi } from "vitest";
import * as env from "../env";
import {
  hasValuesTree,
  renderWorkflowV2,
  resultFileContent,
  resultJson,
  type V2Render,
} from "./render-v2";
import { TEST_TIMEOUT } from "@milaboratories/test-helpers";

// Each test renders a workflow and waits for its imports on a live backend.
vi.setConfig({ testTimeout: 48 * TEST_TIMEOUT });

/*
 * The stored layout of a render's effect, as the engine reads it:
 *
 *   effect: EphStdMap/1, inputs locked; no fields when nothing is imported
 *   └─ imports: EphStdMap/1, inputs locked; present only when something is imported
 *      └─ <source>: ImportEntry/1, inputs locked
 *         ├─ upload: the storage-side upload a client sends parts to (upload grants only)
 *         ├─ progress: the import's map of progress steps
 *         └─ file: the imported file
 *
 * Every field is an Input field.
 */

const ASSET = "answer_to_the_ultimate_question.txt";
const ASSET_CONTENT = "42\n";

/** A grant to upload the asset from this machine, as the client mints it. */
async function uploadSource(driverKit: MiddleLayerDriverKit): Promise<string> {
  return await driverKit.lsDriver.getLocalFileHandle(path.resolve(`../../assets/${ASSET}`));
}

/** The asset as a file of the server data library the tests run with. */
async function librarySource(
  driverKit: MiddleLayerDriverKit,
  name: string = ASSET,
): Promise<string> {
  const library = env.findLibraryStorage(await driverKit.lsDriver.getStorageList());
  if (library === undefined) throw new Error(`no data library ${env.libraryStorage}`);
  const file = (await driverKit.lsDriver.listFiles(library.handle, "")).entries.find(
    (e) => e.name === name,
  );
  if (file === undefined || file.type !== "file") throw new Error(`no file ${name} in the library`);
  return file.handle;
}

/** A library source naming a path the library does not hold. */
function missingLibrarySource(): string {
  const record = { storageId: env.libraryStorage, path: "/no-such-file.txt" };
  return `index://index/${encodeURIComponent(JSON.stringify(record))}`;
}

type Part = { type: string; inputsLocked: boolean; ready: boolean; fields: string[] };

function part(a: PlTreeNodeAccessor): Part {
  return {
    type: `${a.resourceType.name}/${a.resourceType.version}`,
    inputsLocked: a.getInputsLocked(),
    ready: a.getIsReadyOrError(),
    fields: a.listInputFields().slice().sort(),
  };
}

function input(a: PlTreeNodeAccessor | undefined, name: string): PlTreeNodeAccessor | undefined {
  return a?.traverse({ field: name, assertFieldType: "Input" });
}

type EffectLayout = {
  effect: Part;
  /** absent when the effect has no imports section */
  imports?: Part;
  entries: Record<string, Part & { targets: Record<string, string> }>;
};

/** The effect's map, its imports section if any, and its entries with the types their fields point
 *  to, once every part is ready. The map's fields are final once its inputs are locked, so a map
 *  locked without `imports` has no imports section. */
async function settledEffect(render: V2Render, testCancel: AbortSignal): Promise<EffectLayout> {
  return await awaitStableState(
    render.computeOutput("effect", (a): EffectLayout | undefined => {
      if (a === undefined || !a.getInputsLocked()) return undefined;
      if (!a.listInputFields().includes("imports")) {
        return a.getIsReadyOrError() ? { effect: part(a), entries: {} } : undefined;
      }
      const imports = input(a, "imports");
      if (imports === undefined) return undefined;
      const entries: EffectLayout["entries"] = {};
      for (const source of imports.listInputFields()) {
        const entry = input(imports, source);
        if (entry === undefined || !entry.getIsReadyOrError()) return undefined;
        const targets: Record<string, string> = {};
        for (const name of entry.listInputFields()) {
          const target = input(entry, name);
          if (target === undefined) return undefined;
          targets[name] = `${target.resourceType.name}/${target.resourceType.version}`;
        }
        entries[source] = { ...part(entry), targets };
      }
      if (!a.getIsReadyOrError() || !imports.getIsReadyOrError()) return undefined;
      return { effect: part(a), imports: part(imports), entries };
    }),
    testCancel,
  );
}

/** Starts the upload the effect lists for `source`, as the engine (the client that sends uploads) would,
 *  and waits for it to end. */
async function runUpload(
  render: V2Render,
  source: string,
  driverKit: MiddleLayerDriverKit,
  testCancel: AbortSignal,
) {
  const progress = render
    .computeOutput("effect", (a, ctx) => {
      const upload = input(input(input(a, "imports"), source), "upload");
      if (upload === undefined) return undefined;
      return driverKit.uploadDriver.getProgressId(upload.persist(), ctx);
    })
    .withPreCalculatedValueTree();
  return await progress.awaitStableValue(testCancel);
}

/** The entry of `source` once its fields are listed, with whether it is ready. */
async function listedEntry(render: V2Render, source: string, testCancel: AbortSignal) {
  const entry = render.computeOutput("effect", (a) => {
    const node = input(input(a, "imports"), source);
    if (node === undefined) return undefined;
    return { fields: node.listInputFields().slice().sort(), ready: node.getIsReadyOrError() };
  });
  for (;;) {
    const value = await entry.getValue();
    if (value !== undefined) return value;
    await entry.awaitChange(testCancel);
  }
}

/** The step names of the progress map listed for `source`, once stable. */
async function progressSteps(render: V2Render, source: string, testCancel: AbortSignal) {
  return await awaitStableState(
    render.computeOutput("effect", (a) =>
      input(input(input(a, "imports"), source), "progress")?.listInputFields(),
    ),
    testCancel,
  );
}

const MAP = { type: "EphStdMap/1", inputsLocked: true, ready: true };

tplTest.concurrent(
  "a workflow that imports nothing has an effect that is an empty, final map with no imports section",
  async ({ helper, pl, expect, skip, signal: testCancel }) => {
    if (!hasValuesTree(pl)) skip("the backend has no BContext/2 family");

    const render = await renderWorkflowV2(helper, "v2.effect-none", { blockId: "effect-none" });
    expect(await resultJson(render, "ran", testCancel)).eq(true);
    expect(await settledEffect(render, testCancel)).toStrictEqual({
      effect: { ...MAP, fields: [] },
      entries: {},
    });
    expect(
      await awaitStableState(
        render.computeOutput("effect", (a) => a?.getIsFinal()),
        testCancel,
      ),
    ).eq(true);
  },
);

tplTest.concurrent.for([{ isProduction: true }, { isProduction: false }])(
  "an uploaded file is listed under its source with its upload, progress and file, and reaches the body (isProduction $isProduction)",
  async ({ isProduction }, { helper, pl, driverKit, expect, skip, signal: testCancel }) => {
    if (!hasValuesTree(pl)) skip("the backend has no BContext/2 family");

    const source = await uploadSource(driverKit);
    const render = await renderWorkflowV2(helper, "v2.effect-import", {
      blockId: `effect-upload-${isProduction}`,
      isProduction,
      args: { sources: [source] },
    });
    // listed before anyone uploads, and waiting for the upload
    expect(await listedEntry(render, source, testCancel)).toStrictEqual({
      fields: ["file", "progress", "upload"],
      ready: false,
    });
    expect(await runUpload(render, source, driverKit, testCancel)).toMatchObject({ done: true });

    const layout = await settledEffect(render, testCancel);
    expect(layout.effect).toStrictEqual({ ...MAP, fields: ["imports"] });
    expect(layout.imports).toStrictEqual({ ...MAP, fields: [source] });
    expect(layout.entries[source]).toMatchObject({
      type: "ImportEntry/1",
      inputsLocked: true,
      ready: true,
      fields: ["file", "progress", "upload"],
      targets: { file: "Blob/1", progress: "std/map/1" },
    });
    expect(layout.entries[source].targets.upload).toMatch(/^BlobUpload\/[^/]+\/1$/);
    expect(await progressSteps(render, source, testCancel)).toStrictEqual(["01"]);
    expect(await resultFileContent(render, "file0", driverKit, testCancel)).eq(ASSET_CONTENT);
  },
);

tplTest.concurrent(
  "a library file is listed under its source with progress and file and no upload, and reaches the body",
  async ({ helper, pl, driverKit, expect, skip, signal: testCancel }) => {
    if (!hasValuesTree(pl)) skip("the backend has no BContext/2 family");

    const source = await librarySource(driverKit);
    const render = await renderWorkflowV2(helper, "v2.effect-import", {
      blockId: "effect-library",
      args: { sources: [source] },
    });

    const layout = await settledEffect(render, testCancel);
    expect(layout.imports).toStrictEqual({ ...MAP, fields: [source] });
    expect(layout.entries[source]).toStrictEqual({
      type: "ImportEntry/1",
      inputsLocked: true,
      ready: true,
      fields: ["file", "progress"],
      targets: { file: "Blob/1", progress: "std/map/1" },
    });
    expect((await progressSteps(render, source, testCancel))?.length).toBeGreaterThan(0);
    expect(await resultFileContent(render, "file0", driverKit, testCancel)).eq(ASSET_CONTENT);
  },
);

tplTest.concurrent(
  "a source imported twice is listed once and both imports give the same file; another source gives another file",
  async ({ helper, pl, driverKit, expect, skip, signal: testCancel }) => {
    if (!hasValuesTree(pl)) skip("the backend has no BContext/2 family");

    const upload = await uploadSource(driverKit);
    // a library file whose content differs from the uploaded one's
    const library = await librarySource(driverKit, "another_answer_to_the_ultimate_question.txt");
    const render = await renderWorkflowV2(helper, "v2.effect-import", {
      blockId: "effect-twice",
      args: { sources: [upload, library, upload] },
    });
    await runUpload(render, upload, driverKit, testCancel);

    const layout = await settledEffect(render, testCancel);
    expect(layout.imports?.fields).toStrictEqual([library, upload].sort());
    const files = await awaitStableState(
      render.computeOutput("result", (a) => {
        const ids = ["file0", "file1", "file2"].map((name) => input(a, name)?.id);
        return ids.includes(undefined) ? undefined : ids;
      }),
      testCancel,
    );
    expect(files).toHaveLength(3);
    expect(files?.[0]).eq(files?.[2]);
    expect(files?.[1]).not.eq(files?.[0]);
  },
);

tplTest.concurrent(
  "a workflow with a prepare step lists the imports of its body",
  async ({ helper, pl, driverKit, expect, skip, signal: testCancel }) => {
    if (!hasValuesTree(pl)) skip("the backend has no BContext/2 family");

    const source = await librarySource(driverKit);
    const render = await renderWorkflowV2(helper, "v2.effect-prepare", {
      blockId: "effect-prepare",
      args: { source },
    });

    expect(await resultJson(render, "x", testCancel)).eq(1);
    const layout = await settledEffect(render, testCancel);
    expect(layout.imports?.fields).toStrictEqual([source]);
    expect(await resultFileContent(render, "file0", driverKit, testCancel)).eq(ASSET_CONTENT);
  },
);

tplTest.concurrent(
  "a failed import fails the effect: reading its entry under imports gives the import's error",
  async ({ helper, pl, expect, skip, signal: testCancel }) => {
    if (!hasValuesTree(pl)) skip("the backend has no BContext/2 family");

    const source = missingLibrarySource();
    const render = await renderWorkflowV2(helper, "v2.effect-only", {
      blockId: "effect-failed",
      args: { sources: [source] },
    });

    // The import error climbs one level at a time: entry, imports map, effect map. The client
    // takes a field with no error as stable, so one read can end before the error or below the top.
    const readError = async (): Promise<string | undefined> => {
      try {
        await awaitStableState(
          render.computeOutput("effect", (a) => {
            input(input(a, "imports"), source)?.listInputFields();
            return undefined;
          }),
          testCancel,
        );
        return undefined;
      } catch (e) {
        return String(e);
      }
    };
    const importError = /\/imports"[\s\S]*no-such-file\.txt[\s\S]*item not found/;
    let error = await readError();
    while (!importError.test(error ?? "") && !testCancel.aborted) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      error = await readError();
    }
    expect(error).toMatch(importError);
  },
);

tplTest.concurrent.for([
  {
    name: "a download URL",
    source: "download://download/%7B%7D",
    error: /upload:\/\/upload\/.*index:\/\/index\//,
  },
  { name: "a map", source: { path: "/a.txt" }, error: /effect.importFile takes a source string/ },
])(
  "a source that is neither an upload grant nor a library file is refused ($name)",
  async ({ name, source, error }, { helper, pl, expect, skip, signal: testCancel }) => {
    if (!hasValuesTree(pl)) skip("the backend has no BContext/2 family");

    const render = await renderWorkflowV2(helper, "v2.effect-import", {
      blockId: `effect-refused-${name.replace(/ /g, "-")}`,
      args: { sources: [source] },
    });
    await expect(resultJson(render, "file0", testCancel)).rejects.toThrow(error);
  },
);

tplTest.concurrent.for([
  { importInBody: true, what: "a source the body imported" },
  { importInBody: false, what: "after a body that imported nothing" },
])(
  "importing through the effect after the body has returned fails the render, even $what",
  async ({ importInBody }, { helper, pl, driverKit, expect, skip, signal: testCancel }) => {
    if (!hasValuesTree(pl)) skip("the backend has no BContext/2 family");

    const render = await renderWorkflowV2(helper, "v2.effect-late", {
      blockId: "effect-late",
      args: { source: await librarySource(driverKit), importInBody },
    });
    await expect(resultJson(render, "ran", testCancel)).rejects.toThrow(
      /after the workflow body returned/,
    );
  },
);
