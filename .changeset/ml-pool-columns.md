---
"@milaboratories/pl-middle-layer": minor
---

`Project.getPoolColumns(query)` returns a computable of the project's result-pool columns (new `PoolColumn`, `PoolColumns`, `PoolColumnsQuery`): column id, ref, export name, producing block (`BlockId`) and spec, no data. It lists the pool as `query.viewAs` sees it, or as the last block does (every block's columns), through the `ColumnsCollection` driver and its `"result_pool"` source, filtered by the `include` / `exclude` selectors of `ColumnsCollection.filter`. With `anchors` (and `mode`, `maxHops`) it discovers from those columns as `ColumnsCollection.discover` does. `PoolColumn.columnId` is a `ColumnUniversalId`, kept as the driver gives it: a discovered id lists with its reconstructed spec and its linker ids in `path`, and `ref` is set only on a column whose id is its `GlobalPObjectId`. Nothing is computed before the value is asked for.

`Project.getPoolColumnsById(ids, viewAs?)` looks pool columns up by id, so it also finds a column the listing leaves out for having the spec of another. `Project.createPoolFrame(ids)` builds a PFrame over pool columns, to read their values; a column that is unknown, without data, not ready or failed, or whose id filters an axis, is refused, and nothing is built.
