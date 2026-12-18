---
"@platforma-sdk/model": patch
---

`createPlDataTableV3` ignores a saved sorting or filter on a column that is no longer in the table, such as a split column whose sample left the data, or a column that the block now shows split. Before, it used another column of the same source, such as another sample.
