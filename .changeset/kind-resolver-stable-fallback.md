---
"@platforma-sdk/block-tools": patch
---

Resolving a block kind without unstable versions allowed now picks the newest matching kind version that has a stable block, instead of failing when the newest matching kind version has only pre-release blocks.
