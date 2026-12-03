---
"@platforma-sdk/block-tools": minor
"@milaboratories/pl-drivers": minor
"@milaboratories/pl-middle-layer": minor
"@milaboratories/pl-mcp-server": minor
---

The params a block kind accepts, readable without the UI.

Block tools:

- `RegistryV2Reader.readKindFile(ref, fileName)` reads one file of a published kind version (`kinds/{org}/{name}/{version}/{fileName}`) for an exact `{name}@{version}`; `undefined` when the version has no such file. `kindFileUrl(ref, fileName)` is the URL of that file, without credentials.
- `RegistryV2Reader.getBlockHomepage(id)`: the `url` a published block names in its meta.
- `getKindOverview` no longer reports every failure as a missing kind: an absent overview is still `undefined` (and `resolveKind` still throws `KindResolutionError`), any other failure throws `RegistryReadError` with the cause's text. An absent overview is no longer retried.
- The HTTP folder reader throws `FileNotFoundError` on 404; `isFileNotFound(e)` also recognises `ENOENT` of a local folder.
- `KindContractFileName` (`contract.d.ts`): the file of a kind version that declares, for agents to read, the params its blocks accept. `KindDeclarationFileName` (`kind.d.ts`): the declaration versions published before it carry.
- `resolveFacadeKind` also returns the kind's `distDir`.

Drivers:

- `parseUploadHandle` and `parseIndexHandle` are exported: the local file an upload handle names, the storage and path an index handle names.

Middle layer:

- Re-exports `parseUploadHandle` and `parseIndexHandle`.
- Re-exports `KindContractFileName`.
- `MiddleLayer.describeBlockPack(spec)` reads a block pack without adding it: the kind of its model and its kind's `contract.d.ts` with its URL, from the registry for `from-registry-v2` specs or from the block folder's kind package for `dev-v2` specs. A kind without `contract.d.ts` gives the URL of its `kind.d.ts`, when it has one, and the block's homepage from its meta.

MCP server:

- New read-only tool `get_block_contract`: for a block named as `add_block` names it, the kind's `contract.d.ts` whole, whose `kind` type argument is what `params` of `add_block` accepts, with short declarations of the SDK types kinds use (`PlRef`, column ids, `DatasetSelection`, …). The short declarations say which form each column or value id takes and which tool gives it; ids go into params as written. Over 16 KB it returns the file's size and URL instead of its text. A kind version published before kinds carried this declaration returns no declaration: a note says one comes with the next release of the block, with the URL of its published `kind.d.ts` and the block's homepage when it names one.
- `add_block` and the server instructions point to `get_block_contract`.
- New tool `export_project_template`: writes the project to `savePath`, a new file (an existing one is never overwritten), as the `template-v1` YAML the application's Export Project as Template… writes, unchanged, and lists page by page every import file handle its params hold (block, path in the params, and the local path or storage and path the handle names). All or nothing: when any block cannot be written, nothing is written and the refusal names every such block by id and label, with the reason.
