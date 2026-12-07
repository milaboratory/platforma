import { TEST_TIMEOUT } from "@milaboratories/test-helpers";
import { createVitestConfig } from "@milaboratories/build-configs";
import { defineConfig } from "vitest/config";

export default defineConfig(
  createVitestConfig({
    test: {
      testTimeout: 18 * TEST_TIMEOUT,
    },
  }),
);
