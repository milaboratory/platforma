---
"@milaboratories/pf-driver": minor
"@milaboratories/pl-model-common": minor
"@platforma-sdk/model": minor
"@milaboratories/pl-middle-layer": patch
---

A table that splits a partitioned column, for example by sample, loads only the partitions each split reads. Tables over many samples build much faster.

The PFrame driver takes an optional `resolveDataKey`, so the data behind several columns is resolved once. `traverseQueryData` is new: a top-down traversal of a `DataQuery` that passes a context from each node to its children.
