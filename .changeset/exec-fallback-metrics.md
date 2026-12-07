---
"@platforma-sdk/workflow-tengo": patch
---

A custom metric that only a fallback plan reads runs only when that plan runs. Before, the builder rendered
every plan's metric jobs up front and passed them in a regular input, so such a metric ran on every job,
even when the first attempt succeeded, and the first attempt started only after it finished. A fallback
plan now carries its metric jobs unrendered; the outcome router renders them when it runs the plan, and
exec-impl waits for them as it does for the first attempt's.
