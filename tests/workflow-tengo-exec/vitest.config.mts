import { createVitestConfig } from "@milaboratories/build-configs";
import { LONG_TEST_TIMEOUT } from "@milaboratories/test-helpers";
import { configDefaults, defineConfig } from "vitest/config";

// The 10k-file workdir test makes the backend workflow controller busy for
// about a minute. The controller runs one template at a time, so in this time
// the templates of all other tests wait, and tests with a 15s budget fail on
// timeouts. This test must not run at the same time as other test files: its
// project has a higher groupOrder, so it starts only after all other files end.
const ISOLATED_TESTS = ["src/exec/run/large-workdir.test.ts"];

// Tests of backend features newer than pl 1.45.3. A run with PL_TEST_LEGACY_BACKEND=1 leaves them out.
const NEWER_BACKEND_TESTS = [
  "src/exec/fallback/fallback.test.ts", // RunCommand v3 fallbacks
  "src/exec/fallback/fallback-streams.test.ts", // RunCommand v3 fallbacks
  "src/exec/fallback/restart.test.ts", // WorkdirSave v3 restarts
  "src/exec/fallback/run-command-v3.test.ts", // RunCommand v3
  "src/exec/run/tmpdir_env_forbidden.test.ts", // the backend refuses TMPDIR in the command environment
  "src/exec/run/exec-error.test.ts", // the backend names the failed command by the name the block gives it
  "src/exec/run/error-recovery.test.ts", // the backend reports a failed exec without a CID conflict
];
const LEGACY_EXCLUDE = process.env.PL_TEST_LEGACY_BACKEND === "1" ? NEWER_BACKEND_TESTS : [];

export default defineConfig(
  createVitestConfig({
    test: {
      pool: "forks",
      setupFiles: ["./vitest/setup.worker-jitter.ts"],
      // A k8s run starts every command as a Job, so CI sets LONG_TEST_TIMEOUT.
      testTimeout: LONG_TEST_TIMEOUT,
      maxConcurrency: 1,
      // PL_TEST_MAX_WORKERS lets a CI backend with spare job capacity run more
      // test files at once; 2 when unset.
      maxWorkers: Number(process.env.PL_TEST_MAX_WORKERS) || 2,
      retry: 2,
      reporters: ["verbose"],
      sequence: {
        shuffle: { files: true, tests: true },
        seed: Number(process.env.VITEST_SEED ?? Date.now()),
        concurrent: false,
      },
      projects: [
        {
          extends: true,
          test: {
            name: "shared-backend",
            exclude: [...configDefaults.exclude, ...ISOLATED_TESTS, ...LEGACY_EXCLUDE],
            sequence: { groupOrder: 0 },
          },
        },
        {
          extends: true,
          test: {
            name: "isolated",
            include: ISOLATED_TESTS,
            sequence: { groupOrder: 1 },
          },
        },
      ],
    },
  }),
);
