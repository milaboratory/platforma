---
"@platforma-sdk/workflow-tengo": minor
---

pt: auto-sized steps retry up to 2 times after an out-of-memory failure (`exec.builder().oomRetry()`: 2x, then 4x the memory) where the backend and the queue support it. There the default request is 2 GiB + 7 x input size, floor 2 GiB (was 4 GiB + 10 x, floor 4 GiB). Elsewhere the defaults are unchanged and there is no retry. A step with `.mem()` runs once, as given. `.memIntercept()` accepts 2 GiB and up. `pt.sizing.ramFormula` takes an optional `canRetry` (default false: the defaults as before). Auto-sized steps recompute once in existing projects.
