---
"@platforma-sdk/model": patch
---

`deriveDistinctLabels` no longer throws when a column's trace annotation is not a valid trace. Such a column is labeled as if it had no trace, and the other columns keep their labels. Before, one such column made label derivation fail for the whole table.
