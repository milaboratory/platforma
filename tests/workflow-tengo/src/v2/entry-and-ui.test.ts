import { vi } from "vitest";
import { tplTest } from "@platforma-sdk/test";
import { hasValuesTree, renderUiExport, renderWorkflowV2, resultJson } from "./render-v2";
import { TEST_TIMEOUT } from "@milaboratories/test-helpers";

// Each test renders several templates on a live backend.
vi.setConfig({ testTimeout: 48 * TEST_TIMEOUT });

tplTest.concurrent(
  "the UI export of a folder tree mirrors it: folders stay std/map/1, collections become exported frames",
  async ({ helper, pl, expect, skip, signal: testCancel }) => {
    if (!hasValuesTree(pl)) skip("the backend has no BContext/2 family");

    const producer = await renderWorkflowV2(helper, "v2.ui-tree", { blockId: "ui-tree" });
    expect(await renderUiExport(helper, producer, testCancel)).toStrictEqual({
      type: "std/map/1",
      fields: ["a", "deeper", "empty"],
      children: {
        a: { type: "PFrame/1", fields: ["x.data", "x.spec"] },
        deeper: {
          type: "std/map/1",
          fields: ["b"],
          children: { b: { type: "PFrame/1", fields: ["y.spec"] } },
        },
        empty: { type: "std/map/1", fields: [], children: {} },
      },
    });
  },
);

tplTest.concurrent(
  "the UI export of a collection root is the exported frame",
  async ({ helper, pl, expect, skip, signal: testCancel }) => {
    if (!hasValuesTree(pl)) skip("the backend has no BContext/2 family");

    const producer = await renderWorkflowV2(helper, "v2.ui-tree", {
      blockId: "ui-collection",
      args: { collectionRoot: true },
    });
    expect(await renderUiExport(helper, producer, testCancel)).toStrictEqual({
      type: "PFrame/1",
      fields: ["x.data", "x.spec", "y.spec"],
    });
  },
);

const mixedEntries = /a v2 workflow's outputs are exactly result, exports and effect/;

tplTest.concurrent.for([
  { template: "v2.guard-v2-first", args: {} },
  { template: "v2.guard-v1-first", args: {} },
  { template: "v2.guard-prepare", args: { never: false } },
  { template: "v2.guard-prepare", args: { never: true } },
])(
  "a template that also imports the V1 workflow entry fails: its outputs are not exactly result, exports and effect ($template, $args)",
  async ({ template, args }, { helper, pl, expect, skip, signal: testCancel }) => {
    if (!hasValuesTree(pl)) skip("the backend has no BContext/2 family");

    const render = await renderWorkflowV2(helper, template, {
      blockId: `guard-${template}-${String(args.never ?? "")}`,
      args,
    });
    await expect(resultJson(render, "ran", testCancel)).rejects.toThrow(mixedEntries);
  },
);

tplTest.concurrent.for([{ isProduction: true }, { isProduction: false }])(
  "prepare runs before the body whether the render is a run or an auto one (isProduction $isProduction)",
  async ({ isProduction }, { helper, pl, expect, skip, signal: testCancel }) => {
    if (!hasValuesTree(pl)) skip("the backend has no BContext/2 family");

    const render = await renderWorkflowV2(helper, "v2.guard-ok-prepare", {
      blockId: `prepare-${isProduction}`,
      isProduction,
    });
    expect(await resultJson(render, "x", testCancel)).eq(42);
    expect(await resultJson(render, "isProduction", testCancel)).eq(isProduction);
  },
);
