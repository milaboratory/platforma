# @platforma-sdk/workflow-tengo-tests

Tests of the Tengo SDK library. They run against a platforma backend: localfs in `.github/workflows/_test.yaml`, and k8s in `.github/workflows/_test-k8s-s3.yaml`.

## Timeouts

Every test budget is a multiple of `TEST_TIMEOUT` from `@milaboratories/test-helpers`, for example `12 * TEST_TIMEOUT`. `vitest.config.mts` sets `3 * TEST_TIMEOUT` as the default of this package. Write a multiple, not a number of milliseconds, so that one env var retunes all tests of one backend. The other packages of the k8s job (pl-client, pl-tree, ptabler-tests, drivers-ml-blocks-integration, sdk/test) use the same base.

| Env var           | localfs default | k8s value |
| ----------------- | --------------- | --------- |
| `PL_TEST_TIMEOUT` | 5000 ms (unset) | 20000 ms  |

A wait inside a test stops on the `testCancel` fixture of `plTest`, not on the vitest context `signal`. Vitest keeps one context `signal` for all retries, so after a timeout every retry fails at once. `testCancel` is new for each attempt.

Set `PL_TEST_TIMEOUT` in milliseconds. `createVitestConfig` reads the same var as the default test budget of every package, and that reader takes only a plain number.
