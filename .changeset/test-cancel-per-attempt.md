---
"@platforma-sdk/test": patch
---

Add the `testCancel` fixture to `plTest`. It aborts when one attempt of the test runs out of its budget. A retry gets a new signal, so it does not fail at once on the signal of the attempt that timed out.
