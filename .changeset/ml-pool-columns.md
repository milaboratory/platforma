---
"@milaboratories/pl-middle-layer": minor
---

`Project.getPoolColumns(query)` returns a computable of the project's result-pool columns (new `PoolColumn`, `PoolColumns`, `PoolColumnsQuery`): column id, ref, producing block (`BlockId`) and spec, no data. It lists the pool as `query.viewAs` sees it, or as the last block does (every block's columns), through the `ColumnsCollection` driver and its `"result_pool"` source, filtered by the `include` / `exclude` selectors of `ColumnsCollection.filter`. Nothing is computed before the value is asked for.
