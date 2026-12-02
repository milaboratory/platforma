---
"@milaboratories/pl-middle-layer": minor
---

`Project.createPoolTable(def)` returns a computable of a table built by the PFrame driver from a `PTableDefV2<ColumnUniversalId>` whose columns are pool column ids (those `getPoolColumns` lists, discovered, filtered and overridden ids included), resolved as a block model's `createPTableV2` resolves them, with no block involved. The query of a rich id is built on the host the way the sdk/model recipes build it, with the qualifications `createPTableDefV3` gives a discovered column (new `richColumnQuery`, `richColumnReferences` and `richTableDef`). A column whose leaf, or a linker it reads, is unknown, or whose data is missing, still being calculated or failed, is refused (new `PoolTable`, `PoolTableRefusal`, `PoolTableIssue`) and nothing is built, where a block would get an empty column. The table is released by the computable's `resetState()`.
