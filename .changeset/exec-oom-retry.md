---
"@platforma-sdk/workflow-tengo": minor
"@milaboratories/ts-builder": patch
---

`exec.builder().oomRetry()`: retry an OOM twice with more RAM, without building the retry copies by hand. `.oomRetryMultiplier(x)` sets the step (default 2; a decimal keeps 3 places and rounds up). A RAM formula scales as a formula. Out-of-memory errors a program reports itself (a full Java heap, MiXCR's "Not enough memory", a Python `MemoryError`) get the same retries. Off unless called.

ts-builder: `lint` and `fmt` find their default configs in the bundled CLI.
