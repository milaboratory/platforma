import type { BlockConfigContainer } from "@milaboratories/pl-model-common";
import { RuntimeCapabilities } from "@milaboratories/pl-model-common";
import { defineBlockKind } from "@platforma-sdk/block-kind";
import { expect, test } from "vitest";
import { extractConfig } from "./bconfig/normalization";
import { DataModelBuilder } from "./block_migrations";
import { BlockModelV3 } from "./block_model";

const kind = defineBlockKind<{}>({
  name: "@platforma-open/milaboratories.feature-flags-demo.kind",
  version: "1.0.0",
  parseInitializationParams: () => ({}),
});

const dataModel = new DataModelBuilder({ kind }).from<{}>("v1").init(() => ({}));

test("a block is refused by an app that loads every partition for each split of a table", () => {
  const model: unknown = BlockModelV3.create({ dataModel, kind })
    .templateParams(() => ({}))
    .args(() => ({}))
    .done();
  if (typeof model !== "object" || model === null || !("config" in model)) {
    throw new Error("done() returned no block config");
  }
  const { featureFlags } = extractConfig(model.config as BlockConfigContainer);

  const oldApp = new RuntimeCapabilities().addSupportedRequirement("requiresCreatePTable", 2);
  expect(oldApp.getIncompatibleFlags(featureFlags)?.get("requiresCreatePTable")).toBe(3);

  const newApp = new RuntimeCapabilities()
    .addSupportedRequirement("requiresCreatePTable", 2)
    .addSupportedRequirement("requiresCreatePTable", 3);
  expect(newApp.getIncompatibleFlags(featureFlags)?.has("requiresCreatePTable")).toBe(false);
});
