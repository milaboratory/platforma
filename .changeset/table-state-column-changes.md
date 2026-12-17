---
"@platforma-sdk/model": minor
"@platforma-sdk/ui-vue": minor
---

The table state stores only what the user changed about the columns: the optional columns they show, the other columns they hide, and the columns they moved (`columnChanges` in a `PlDataTableStateV2CacheEntry`). It no longer grows with the number of columns, and a table nobody touched stores nothing about them. A column that appears later takes its default place instead of the last one.

Saved states keep the user's order and visibility; the table rewrites them in the new form when it first shows them. `hiddenColIds` and `gridState` written by a block still work.
