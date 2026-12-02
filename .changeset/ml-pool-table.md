---
"@milaboratories/pl-middle-layer": minor
---

`Project.createPoolTable(def)` returns a computable of a table built by the PFrame driver from a `PTableDefV2` whose columns are pool column ids (those `getPoolColumns` lists), resolved as a block model's `createPTableV2` resolves them, with no block involved. A column that is unknown, or whose data is missing, still being calculated or failed, is refused (new `PoolTable`, `PoolTableRefusal`, `PoolTableIssue`) and nothing is built, where a block would get an empty column. The table is released by the computable's `resetState()`.
