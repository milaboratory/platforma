---
"@platforma-sdk/model": minor
"@milaboratories/pl-model-common": patch
"@milaboratories/pl-middle-layer": patch
---

Blocks built with this SDK need a desktop app whose tables load only the data each split column reads. An older app does not add such a block or update to it, because a table split by hundreds of samples could take minutes and many gigabytes of memory in that app. The middle layer accepts blocks with this requirement.

Update `@platforma-sdk/test` together with `@platforma-sdk/model`. An older `@platforma-sdk/test` refuses the block for the same reason, so the block's own tests fail.
