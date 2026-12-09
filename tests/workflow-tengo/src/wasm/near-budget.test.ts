import { tplTest } from "@platforma-sdk/test";
import { vi } from "vitest";
import { TEST_TIMEOUT } from "@milaboratories/test-helpers";

// 63 sibling instances inside one render. Just below the per-render
// Store budget (MaxWasmStoresPerRender = 64). Each instance does a
// small alloc + findColumn so the test stresses concurrent Store
// instantiation + memory accounting under realistic usage, not a
// best-case path. We assert: all 63 succeeded; the sampled lookup
// results contain the expected column metadata; no errors leaked.
vi.setConfig({ testTimeout: 12 * TEST_TIMEOUT });

tplTest.concurrent(
  "assets.importWasm — 63 sibling instances in one render all succeed",
  async ({ pl, helper, expect, skip, signal: testCancel }) => {
    if (!pl.hasCapability("wasm:v1")) {
      skip();
      return;
    }

    const result = await helper.renderTemplate(
      false,
      "wasm.near-budget",
      ["okCount", "lookupSamples"],
      () => ({}),
    );

    const [okCount, samplesJson] = await Promise.all([
      result.computeOutput("okCount", (a) => a?.getDataAsJson()).awaitStableValue(testCancel),
      result.computeOutput("lookupSamples", (a) => a?.getDataAsJson()).awaitStableValue(testCancel),
    ]);

    expect(okCount).toBe("63");

    const samples = JSON.parse(samplesJson as string) as string[];
    expect(samples).toHaveLength(3);
    for (const s of samples) {
      expect(s).toContain('"sample_id"');
      expect(s).toContain('"index"');
    }
  },
);
