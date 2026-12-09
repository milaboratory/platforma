---
"@platforma-sdk/workflow-tengo": minor
"@milaboratories/ts-builder": patch
---

`exec.builder().oomRetry(retries?)`: retry an OOM with more RAM, up to `retries` times (default 2), without building the retry copies by hand. `.oomRetryMultiplier(x)` sets the step (default 2; a decimal keeps 3 places and rounds up). A RAM formula scales as a formula. Off unless called.

ts-builder: `lint` and `fmt` find their default configs in the bundled CLI.
