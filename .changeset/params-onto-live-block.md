---
"@milaboratories/pl-middle-layer": minor
"@milaboratories/pl-mcp-server": patch
"@platforma-sdk/model": patch
---

Putting params onto a live block is one middle-layer operation, `Project.setBlockParams`: it runs the block's `applyParams` or the three-way merge, checks that the new data gives the params back and that data which is an object stays one, and writes in one transaction only while the stored data is still at the version the new data was computed for (a typed `data-version-changed` refusal otherwise, after which the project tree is refreshed). Refusals carry a typed `code` and a message naming the paths. What a model can do with params is read in one place, used by `addBlock`, template apply and the params write. `getBlockInitializationParams` reads the project tree instead of a write transaction. The paths the params write and the MCP data tools name come from one set of helpers, now exported: `childPath`, `elementPath`, `namedPath`, `ownValue`, `forEachDifference`. The MCP `set_block_params` handler calls `setBlockParams`.

- **BREAKING:** `Project.getBlockParamsModel` is removed, and with it the exported types `BlockParamsModel` and `VersionedBlockData`. Write params with `Project.setBlockParams`; read them with `Project.getBlockInitializationParams`.
