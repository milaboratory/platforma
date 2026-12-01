---
"@milaboratories/pl-mcp-server": minor
---

Two read-only tools show the result pool of a project to an agent. `list_pool_columns` lists the columns blocks export, with their specs and no data, as one block sees them (its own and those of the blocks above) or for the whole project, a page at a time (`limit` 50 by default, at most 200). It filters by name or label text, value type, axis name, domain and annotation values, and tests a block model's selector against the pool: `selector` takes `{ include?, exclude? }` as `ColumnsCollection.filter` does, `legacySelector` a `PColumnSelector` or an array of them as `resultPool.getOptions` does; a selector that does not parse is refused with what is wrong. Each entry carries the column id, the ref a block stores, the producing block, name, label, value type and axes; `detail: "full"` adds annotations. `get_pool_column` gives one column's whole spec. The server instructions say what the pool tools are for.
