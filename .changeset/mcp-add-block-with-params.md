---
"@milaboratories/pl-mcp-server": minor
"@milaboratories/pl-middle-layer": minor
"@milaboratories/pl-errors": minor
---

MCP: create a block from initialization params.

- `add_block` takes `params` (the initialization params of the block's kind), `blockIds` (ids used inside the params mapped to block ids of the project) and `before`, and accepts a block kind reference as `spec`. It adds only blocks on the current block API; a refused block creates nothing. The record-typed arguments `params` and `blockIds` carry `propertyNames: {"type":"string"}` in their advertised schema.
- New tool `get_block_params` returns a block's configuration as its kind's initialization params.
- `Project.addBlock` takes `AddBlockOps` (`init`, `requireModelAPIVersion`); new `Project.getBlockInitializationParams`. Both take block ids as `BlockId` (pl-model-common): `init.blockIds` maps to `BlockId` values.
- New error `BlockInitParamsRejectedError`.
