---
"@platforma-sdk/model": patch
"@milaboratories/pl-model-common": patch
---

Blocks no longer set `requiresFieldErrors`, so desktop apps with a middle layer before 2.14 load them again. On such a middle layer `TreeNodeAccessor.getField` reads the field as models before 1.98 did, with `traverse` and `ignoreError`: a column whose data failed is not reported as failed there.
