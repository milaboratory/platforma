---
"@platforma-sdk/workflow-tengo": patch
---

`exec.builder`: the check of an exec's fallbacks visits each fallback once, not once per failure reason it handles. This lowers the script allocations of templates that build many `oomRetry()` execs.
