# @platforma-sdk/workflow-tengo-tests

Tests of the Tengo SDK library. They run against a platforma backend: localfs in `.github/workflows/_test.yaml`, and k8s in `.github/workflows/_test-k8s-s3.yaml`.

## Timeouts

Every test budget is a multiple of `TEST_TIMEOUT` from `src/timeouts.ts`, for example `4 * TEST_TIMEOUT`. A test without its own budget gets `TEST_TIMEOUT` from `vitest.config.mts`. Write a multiple, not a number of milliseconds, so that one env var retunes all tests of one backend.

| Env var           | localfs default  | k8s value |
| ----------------- | ---------------- | --------- |
| `PL_TEST_TIMEOUT` | 15000 ms (unset) | 60000 ms  |

Set `PL_TEST_TIMEOUT` in milliseconds. Other packages read the same var through `createVitestConfig` as their default test budget, and that reader takes only a plain number.
