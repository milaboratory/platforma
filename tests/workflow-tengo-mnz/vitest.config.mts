import { createVitestConfig } from "@milaboratories/build-configs";
import { TEST_TIMEOUT } from "@milaboratories/test-helpers";
import { defineConfig } from "vitest/config";

export default defineConfig(
  createVitestConfig({
    test: {
      pool: "forks",
      testTimeout: 3 * TEST_TIMEOUT,
      maxConcurrency: 1,
      retry: 2,
      reporters: ["verbose"],
    },
  }),
);
