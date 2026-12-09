---
"@platforma-sdk/workflow-tengo": minor
---

Add `exec.builder().label()` and `pt.workflow().label()`: label a run for job listings and telemetry without changing its deduplication key. The label travels in the action context baggage (`exec-label`), which `render.create*` now accepts through the `baggage` option.
