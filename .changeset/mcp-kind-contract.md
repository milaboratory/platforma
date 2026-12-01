---
"@platforma-sdk/block-tools": minor
"@milaboratories/pl-middle-layer": minor
"@milaboratories/pl-mcp-server": minor
---

The params a block kind accepts, readable without the UI.

Block tools:

- `RegistryV2Reader.readKindFile(ref, fileName)` reads one file of a published kind version (`kinds/{org}/{name}/{version}/{fileName}`) for an exact `{name}@{version}`; `undefined` when the version has no such file. Files read are cached by version; a file found absent is taken as absent for 10 minutes (`cacheAbsentKindFileFor`), since a republish can add it.
- `getKindOverview` no longer reports every failure as a missing kind: an absent overview is still `undefined` (and `resolveKind` still throws `KindResolutionError`), any other failure throws `RegistryReadError` with the cause's text. An absent overview is no longer retried.
- The HTTP folder reader throws `FileNotFoundError` on 404; `isFileNotFound(e)` also recognises `ENOENT` of a local folder.
- `KindDeclarationFileName` (`kind.d.ts`) and `KindParamsDeclarationFileName` (`params.d.ts`, the params declaration alone, for kind builds that publish one).

Middle layer:

- `MiddleLayer.describeBlockPack(spec)` reads a block pack without adding it: the kind of its model, its block API version, and its kind's declarations (`params.d.ts` when published, else `kind.d.ts`) from the registry for `from-registry-v2` specs or from the block folder's kind package for `dev-v2` specs.

MCP server:

- New read-only tool `get_block_contract`: the TypeScript declaration of the params a block kind accepts in `add_block`, for a block named as `add_block` names it. The params type is cut out of the kind's declarations with the types it references; SDK id types such as `PlRef` are declared in short form, zod is left out. Over 16 KB the tool returns an outline of the top-level fields (optional and readonly as `Partial`, `Required` and `Readonly` make them) and the names of the types it leaves out; the outline keeps to 16 KB as well, cutting docs first and then naming the fields it leaves out.
- `add_block` and the server instructions point to `get_block_contract`.
