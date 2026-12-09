---
"@platforma-sdk/workflow-tengo": minor
---

Add `exec.builder().label()`: label a command for job listings and telemetry without changing its deduplication key. The label travels in the action context baggage (`exec-label`), which `render.create*` now accepts through the `baggage` option.
