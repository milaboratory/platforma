---
"@platforma-sdk/workflow-tengo": minor
"@platforma-sdk/workflow-tengo-tests": patch
---

Exec fallbacks on a backend that does not report OOM (no `oomFailReason` feature: Kubernetes backends before it, or one whose job watch reads no pods): the OOM plan with the most RAM runs in place of the root, since an OOM there reads as `UnknownError` and no OOM handler would fire. Handlers of the other reasons stay. New feature flag `feats.oomFailReason`.
