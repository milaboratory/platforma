---
"@platforma-sdk/model": patch
"@milaboratories/pl-model-common": patch
"@milaboratories/pl-middle-layer": patch
---

Blocks no longer set `requiresFieldErrors`, so desktop apps with an older middle layer load them again. The middle layer now reports `fieldErrorsSupport` in the render context's feature flags. Without it, `TreeNodeAccessor.getField` reads the field as models before 1.98 did, with `traverse` and `ignoreError`: a column whose data failed is not reported as failed there.
