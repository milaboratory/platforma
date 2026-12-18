---
"@platforma-sdk/model": patch
---

`createPlDataTableV3` looks up labels and matches visibility and ordering rules once per split instead of once per sample. A rule applies to all columns of a split, as before; a rule that names one sample's value now matches only when that sample is the first one.
