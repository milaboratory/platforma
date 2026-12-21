---
"@platforma-sdk/model": patch
---

`createPlDataTableV3` matches visibility and ordering rules on each column by its own spec, so a rule that selects one sample's value applies to that sample's split column only. Label discovery no longer sends split columns as anchors: they never matched a column, and with thousands of samples the request was large.
