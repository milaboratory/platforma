---
"@platforma-sdk/model": patch
"@platforma-sdk/ui-vue": patch
---

`createPlDataTableV3` ignores a saved sorting or filter on a column that is no longer in the table, such as a split column whose sample left the data, or a column that the block now shows split. Before, it used another column of the same source, such as another sample. A saved filter still moves to a column of the same source with the same fixed values, when exactly one fits.

The table keeps such a sorting and filter in its state, so they apply again when the column comes back. Before, the table cleared the sorting. `createPlDataTableV2` ignores such a saved sorting too; the block's default sorting still means the first column of its source.
