---
"@platforma-sdk/block-tools": minor
"@milaboratories/pl-middle-layer": minor
"@milaboratories/pl-mcp-server": patch
---

Publishing a block kind writes the declaration of its init params, `params.d.ts`, beside `kind.d.ts`.

Block tools:

- `publishKind` (and so `block-tools publish` of a block with a kind) writes `kinds/{org}/{name}/{version}/params.d.ts`: `BlockParams` and the types it uses, cut out of the kind's `kind.d.ts`, with SDK id types such as `PlRef` declared in short form and no zod. A few KB instead of the 75 KB and more of `kind.d.ts`.
- A kind build that ships its own `dist/params.d.ts` publishes that file as built: `build-kind-manifest` lists it in the kind manifest when it is there (`kind.js` and `kind.d.ts` stay the only required files).
- Republishing a block whose kind version is already published adds `params.d.ts` when the version has none, and leaves one already there as it is. Kinds published before this change get the file without a version bump.
- Only a whole cut is published. When the params declaration is over 16 KB, or uses zod or namespace types the cut leaves out, no `params.d.ts` is written and the publish logs a warning saying why. The publish itself goes on.
- A `params.d.ts` the publish derives is not listed in the kind manifest, and the source hash (of `src/`) covers neither kind of `params.d.ts`.
- New exports: `extractParamsContract` and `PARAMS_CONTRACT_CAP_BYTES` (moved from the MCP server), and `makeParamsDeclaration`, which makes the text of `params.d.ts`.
- Depends on `@babel/parser` to read the declarations.

Doc comments on params fields reach `params.d.ts` only when they reach `kind.d.ts`: write them as `/** … */`. `//` comments are dropped by the kind build.

Middle layer:

- Re-exports `extractParamsContract`, `PARAMS_CONTRACT_CAP_BYTES` and `ParamsContract` from block tools.

MCP server:

- `get_block_contract` cuts declarations with the cutter of block tools, through the middle layer. `source: "params.d.ts"` in its answer means the kind's published params declaration was read. The MCP server no longer depends on `@babel/parser` itself.
