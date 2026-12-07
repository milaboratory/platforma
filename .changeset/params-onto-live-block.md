---
"@milaboratories/pl-middle-layer": minor
"@milaboratories/pl-mcp-server": patch
"@platforma-sdk/model": patch
---

Putting params onto a live block is one middle-layer operation, `Project.setBlockParams`: it runs the block's `applyParams` or the three-way merge, checks that the new data gives the params back, and writes in one transaction only while the stored data is still at the version the new data was computed for (a typed `data-version-changed` refusal otherwise). Refusals carry a typed `code`, a message and the paths. What a model can do with params (`BlockParamsCapabilities`) is read in one place, used by `addBlock`, template apply and the params write. `getBlockInitializationParams` reads the project tree instead of a write transaction; `getBlockParamsModel` is removed. The MCP `set_block_params` handler calls `setBlockParams`.
