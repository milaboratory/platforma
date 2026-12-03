---
"@platforma-sdk/model": patch
---

`QueryColumnIdAxis.id` is a `SingleAxisSelector`: a whole axis id as before, or a selector (a name, with a domain or context domain when needed) that the engine matches against the axes of the query, refusing one that matches no axis or several. `filterSpecToSpecQueryExpr` passes it on unchanged.
