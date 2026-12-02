---
"@milaboratories/pl-middle-layer": patch
---

`createPFrame` registers a column passed by an overridden id with the spec that id describes, not the bare leaf spec. A PFrame has no query nodes to apply the overrides with, so two overridden views of one column used to register with identical specs. Ids carrying an axis filter keep the leaf spec, since the frame cannot slice the data to match. `createPTable` and `createPTableV2` are unchanged.
