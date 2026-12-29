# @milaboratories/pl-mcp-server

## 61.0.0

### Patch Changes

- Updated dependencies [2ac5e45]
  - @milaboratories/pl-middle-layer@2.16.0
  - @platforma-sdk/model@1.99.1

## 60.0.0

### Patch Changes

- Updated dependencies [1b694d3]
- Updated dependencies [28dc191]
- Updated dependencies [469b532]
- Updated dependencies [45663d2]
- Updated dependencies [91c209e]
- Updated dependencies [5b20b58]
- Updated dependencies [6f19e97]
- Updated dependencies [148b6ca]
- Updated dependencies [5b4e4d9]
- Updated dependencies [98cbee1]
  - @milaboratories/pl-model-common@1.63.0
  - @platforma-sdk/model@1.99.0
  - @milaboratories/pl-middle-layer@2.15.5

## 59.0.0

### Patch Changes

- 6f45dc7: - pl-model-common: `PFrameUnknownHandleError` and `isPFrameUnknownHandleError`, the PFrame driver's error for a handle it does not know, told apart by its `code`; `serializeError` / `deserializeError` carry an error's string `code` (`SerializedError.code`), so the error is still recognised after a process round trip; `columnIdQuery` and the per-layer builders (`filteredColumnQuery`, `overriddenColumnQuery`, `discoveredColumnQuery`, `rebrandQueryLeaf`) by which a column id stands for a query, with `LeafSpecOf`
  - pf-driver: unknown PFrame and PTable handles throw `PFrameUnknownHandleError` (same name and message as before); `hasPFrameHandleForm`
  - pl-drivers: `isLocalBlobHandle`, `isRemoteBlobHandle` and `remoteBlobHandleSize` exported (no signer needed)
  - pl-middle-layer: re-exports the blob handle predicates and `hasPFrameHandleForm`; `richColumnQuery` is `columnIdQuery` of pl-model-common
  - sdk/model: the column recipes' `getQuery` builds with the pl-model-common layer builders; the queries are unchanged
  - pl-mcp-server: tools working on a project use the middle layer of their call; unknown handles, blob handles and the handle form come from the packages that own them. A malformed `blob+remote://` handle given to `read_file` is now refused as `invalid-handle` ("Not a handle read_file reads.") instead of failing as a read; real handles are unaffected
- 9ecf8c8: internal: modules split by responsibility; the log line of a thrown refusal holds its message and hint as the agent was told them, cut at the result limit, like a returned refusal
- 013e07d: MCP tools share their paging, transform and wait arguments: one fragment each, one reader, one set of bounds per kind. Every shared argument advertises its default in the schema.

  - A paging `limit` that is an integer above the maximum is taken as the maximum on every tool; `list_projects`, `list_templates`, `export_project_template`, `list_available_blocks`, `get_block_logs`, `get_project_overview`, `list_block_updates` and `list_pool_columns` no longer refuse one. A `limit` below the minimum (1; 0 for `query_table`), a negative `offset`, or either one not an integer is refused by the schema on every tool; `query_table`, `list_columns`, `get_column_values` and `list_files` no longer floor a fraction or raise a value below the minimum.
  - An expression timeout (`transformTimeout`, `updateTimeout`) above 10000 ms is taken as 10000; one below 1 ms or not an integer is refused by the schema. A wait `timeout` out of its bounds is taken as the nearest bound.
  - Wording an agent reads: `query_table` `limit` "Number of rows to return (default 50, at most 10000)." is now "The most rows to return (default 50, at most 10000; an integer above the maximum is taken as 10000). A limit of 0 reads only the column headers and `totalRows`.", and `offset` "Row offset (default 0)" is "How many rows to skip (default 0); with `limit`, pages through them."; `add_block` `timeout` "The longest wait in ms with `wait` (default 30000, at most 120000)." is "The longest wait in ms (default 30000, from 1000 to 120000; a value out of that range is taken as the nearest bound)." (every wait `timeout` says the same of its bounds); every paging `limit` ends "…; an integer above the maximum is taken as N)."; `get_project_overview` on a project whose overview is not computed says "Project overview not available yet. Try again." (was without " Try again."); the `get_project_overview` and `get_block_state` descriptions say that with `modelError` the status rests on stored facts alone; `list_files` says how an unreadable entry is listed; `run_block` names `modelError` and gives it cut at 300 characters (`get_block_state` gives it whole).

  Every refusal carries a code from one closed list: first in its text, `[code] message`, then the hint, and as `structuredContent: { code, message, hint? }`. A refusal over the result limit has its message and hint cut once, and both the text and `structuredContent` carry the cut ones. `Not connected to a server` and `Project … not found` are refusals now (`not-connected`, `project-not-found`), with a hint. The log writes every refusal, thrown or returned, as `outcome=refused` at warn with its `code`, and writes of a call's arguments the ones the agent sent, not the defaults the schema filled in. The tools that change blocks compute what they changed or why they refused, and one function answers with it; `update_blocks` reads a refused pack by its message, not by the text of an error result. `reorder_blocks` on a project whose overview is not computed is refused with `not-ready` instead of naming the first block as unknown.

  Failures are no longer answered as normal values: a block whose model cannot be run says so in `readiness.modelError`, and `run_block`, which still runs such a block, gives `modelError` in its answer; a failed check of the registries for updates is `updateCheck: "failed"` with `updateCheckError` in `list_block_updates`, and `update_blocks` with `all: "recommended"` refuses with `update-check-failed`; an updated block whose readiness cannot be read gives `readinessError`; a log that cannot be read is in `readErrors` of `get_block_logs`, not given as the log's text; in `list_files`, a symbolic link whose target cannot be read (no permission, an I/O error) is listed as `type: "link"` with `error`, under any `type` (a dangling link, one through a file or with a path too long, or one that loops is left out as before), and a file whose size cannot be read has `error`, instead of the whole listing failing. An unexpected error while resolving a handle, reading a file's size, reading a template file or writing one is no longer taken for a stale handle, a missing file or a refusal. In the middle layer, `poolColumnsById` gives `undefined` for an id whose layers do not have the shape a column id has (a known kind of layer, a `path` of linker steps, `specOverrides` of string records, axis filters by index) and lets any other error through, instead of taking every error for an unknown id.

  An error's cause is left out only when it is the message or the message ends with `: ` and the cause, not whenever the message contains it.

- 566a5c0: Every MCP tool is made one way, with `defineTool`: name, title, description, hints, input schema, traits and handler. A tool declares whether its calls wait by design (`waits`), and the log reads that instead of a list of tool names, so `update_blocks`, `list_block_updates` and `create_table` are no longer logged as slow. The log wraps the handler at registration instead of replacing the SDK's executor, and a call refused for arguments that do not fit the schema now writes an `mcp-call-refused` line. A call whose handler refuses it with a `ToolError` is logged as `outcome=refused`: its `mcp-call-failed` line is a warning with the message and the hint, without a stack, and a thrown error's line now carries its whole message, so the root cause of a long chain is kept. Whatever a handler throws ends the call with an error result built like the tools' own: the message with its causes, cut to the result limit. Error texts carry the messages of their causes everywhere, from one `errorMessage`. A tool that needs a callback the application did not provide answers with one error, "<feature> is not available in this host"; `connect_to_server` and `disconnect` no longer give a misleading reason, and `get_connection_status` says when it cannot know the address and user.
- 4e5e5c1: Putting params onto a live block is one middle-layer operation, `Project.setBlockParams`: it runs the block's `applyParams` or the three-way merge, checks that the new data gives the params back and that data which is an object stays one, and writes in one transaction only while the stored data is still at the version the new data was computed for (a typed `data-version-changed` refusal otherwise, after which the project tree is refreshed). Refusals carry a typed `code` and a message naming the paths. What a model can do with params is read in one place, used by `addBlock`, template apply and the params write. `getBlockInitializationParams` reads the project tree instead of a write transaction. The paths the params write and the MCP data tools name come from one set of helpers, now exported: `childPath`, `elementPath`, `namedPath`, `ownValue`, `forEachDifference`. The MCP `set_block_params` handler calls `setBlockParams`.

  - **BREAKING:** `Project.getBlockParamsModel` is removed, and with it the exported types `BlockParamsModel` and `VersionedBlockData`. Write params with `Project.setBlockParams`; read them with `Project.getBlockInitializationParams`.

- Updated dependencies [6f45dc7]
- Updated dependencies [013e07d]
- Updated dependencies [4e5e5c1]
  - @milaboratories/pl-model-common@1.62.0
  - @milaboratories/pl-middle-layer@2.15.0
  - @platforma-sdk/model@1.98.9

## 58.0.2

### Patch Changes

- Updated dependencies [5a0d26a]
  - @platforma-sdk/model@1.98.6
  - @milaboratories/pl-model-common@1.61.2
  - @milaboratories/pl-middle-layer@2.14.6

## 58.0.1

### Patch Changes

- Updated dependencies [3232c73]
  - @milaboratories/helpers@1.15.0
  - @milaboratories/pl-middle-layer@2.14.5
  - @milaboratories/pl-model-common@1.61.1
  - @platforma-sdk/model@1.98.5

## 58.0.0

### Patch Changes

- Updated dependencies [bf22672]
  - @milaboratories/pl-model-common@1.61.0
  - @platforma-sdk/model@1.98.0
  - @milaboratories/pl-middle-layer@2.14.0

## 57.0.0

### Minor Changes

- fa8c091: New tools `create_project_from_template` and `list_templates`; a project from a template file in the middle layer.

  - `create_project_from_template` creates a project from a template file (`templatePath`, the `template-v1` YAML `export_project_template` writes) or from a template of the application's list (`templateId`), through the middle-layer calls the application's own Create Project from Template makes: `createProjectFromTemplateDocument` for a file, `createProjectFromTemplate` for a stored template. All or nothing: when any block cannot be created no project is left and the error names every entry (id, kind, reason). The result gives `projectId`, `label`, the blocks (`blockId`, `entryId`, `kind`, `label`, `blockPack`, `readiness`) and the import file handles of the params that do not resolve on this computer (a local file of another computer, a storage this connection lacks). Once the project is created the result always has its `projectId`: a step after the create that fails comes back as `blocksError`, `unresolvedFileHandlesError` or `announceError` with a `note`, not as an error.
  - `list_templates` lists the stored templates with their `templateId`, paged and narrowed by label.
  - New optional callback `templateBlockPackProvider`: where the blocks of a template come from, the application's registries. Without it, `create_project_from_template` creates nothing and says it is not available.
  - `MiddleLayer.createProjectFromTemplateDocument(document, label, provider, options)`: creates a project from a parsed template document, all or nothing. Every entry is resolved and prepared before the project exists; when the apply reports a problem or throws, the project it created is deleted again. `createProjectFromTemplate` (a stored template) now goes through it, so an apply that throws no longer leaves an empty project either.
  - `get_project_overview` gives each block's `readiness`, the same as `get_block_state` gives (it runs the model of each block on the page, a few milliseconds a block). When the page with whole readiness is over the result size limit, readiness messages are cut at 300 characters and `readinessClipped` is true.

### Patch Changes

- Updated dependencies [fa8c091]
  - @milaboratories/pl-middle-layer@2.13.0

## 56.0.1

### Patch Changes

- 89c2c32: `set_block_params` checks the import handles the new data adds, as `set_block_data` does, and refuses the same handles with the same message. The file tools and `set_block_data` name `set_block_params` first for giving a file to a block whose kind takes it in its params. `get_block_state` over the size limit keeps `readiness`, `dataVersion`, `outputsSettled`, `outputsNote` and `imports` whole beside the outline; `textResult` takes a `keep` option for that.

## 56.0.0

### Patch Changes

- Updated dependencies [6ed24dc]
  - @milaboratories/pl-middle-layer@2.12.0

## 55.0.0

### Major Changes

- 0973517: MCP: the server no longer drives the application window. UI control for agents moves to an external integration: Playwright attached to the running Desktop over the Chrome DevTools Protocol.

  - Removed tools: `capture_screenshot`, `click`, `type_text`, `press_key`, `scroll` and `execute_js`. A call to one of them is answered with a protocol error (-32602), as for any tool the server does not have.
  - Removed callbacks of `PlMcpServerCallbacks`: `captureScreenshot`, `sendInputEvent` and `executeJavaScript`. A callbacks object literal that still names them no longer type-checks; at runtime they are ignored.
  - `select_block` stays unchanged: it shows a block to the user through the application's own navigation.
  - The server instructions and the README no longer mention the removed tools.

- 32187e0: Strict BlockModelV3 writes and one block view.

  - `set_block_data` writes the block's data whole, or one plugin's data with the new `pluginId` (a handle the block registers; an unknown one is refused). The new value is `data` or the value of the new `update` expression, evaluated in the sandbox against the current data. A write that leaves out a top-level key of the current data is refused unless the key is named in the new `removeKeys`; a write equal to the current data is skipped (`unchanged: true`). The result lists the changed paths (`changes`, at most 50, `moreChanges` past them). Breaking: `data.args` is no longer unwrapped, and a block on block API 1 is refused ("Blocks on block API 1 are not supported; nothing was changed.") instead of written with `setBlockArgs`; reading and running such blocks is not supported either.
  - `get_block_state` and `await_block_done` return one block view: `dataVersion`, `data`, `plugins` (handle → `{name, dataVersion, data}`) and `outputs`. `transform` of `get_block_state` also gets `plugins`.
  - Breaking: output summaries carry `status` (`ok`, `pending`, `error`) in place of the boolean `ok`. They carry no error text: when outputs failed, `outputsNote` counts them and says how to read the error of one.
  - `get_project_overview` adds per block `subtitle`, `status` (`running`, `limbo`, `failed` (the last run of the current configuration ended with output errors), `up-to-date`, `ready`, `blocked`, from stored fields), `missingReference`, `outputsError` and `exportsError` (300 characters each).
  - Every tool result replaces binary data (typed arrays, Buffers, ArrayBuffers) with `{bytes: N}`, and a result over 60000 characters with an outline of its keys, types and sizes plus a hint. `get_block_info` no longer returns the organisation logo's bytes.

  Readiness and bounded waits for outputs to settle.

  - `get_block_state`, `set_block_data`, `add_block` and `await_block_done` return a `readiness`: `{status, blockers: [{kind: args | missing-reference | upstream, message, blockId?}], warnings, prerun: staged | skipped | blocked | failed, prerunReason?}`. The messages come from the block's own model (`args()`, `argsIssues()`, `prerunArgs()`, `prerunArgsIssues()`) and from stored project facts; `get_block_state` also gives `outputsSettled`.
  - `set_block_data` waits for the block's outputs to settle on the new data (`wait`, default true; `timeout`, default 30000, 1000–120000, ended early by the request's cancellation) and returns `settled`, `waitedMs`, `readiness`, an output summary, and a `note` when the pre-run outputs still show the previous configuration. A wait whose outputs wait for a running block above returns at once with `waitingOn`.
  - `add_block` returns `blockId` with `readiness` and an output summary; `wait: true` waits for the outputs as `set_block_data` does.
  - Breaking: `await_block_done` waits 50 s by default (at most 600000 ms), stops when the request is cancelled and sends progress notifications when the request carries a `progressToken`. A block that was never run, or is in limbo, is a result with a `note`, not an error; a wait that runs out is a `timedOut` result with `pendingOutputs`, `waitingOn` and `runningUpstreams`. Only the outputs of the block itself are waited for.
  - `get_block_outputs` gives each PFrame or PTable summary once; a later place holding the same handle shows `{sameAs: "<path>"}`, the path to the first summary (`main.table`, `list[0]`).
  - Every tool that takes a block id answers an unknown one with an error naming the block and pointing to `get_project_overview` (before, `run_block` threw a `TypeError`).

  Concurrent writes, large lists and progress of quiet waits.

  - Writes of the server to one block run one after another, so concurrent `update` calls no longer lose each other's changes. A write made elsewhere (the application, another server) between a write's read and its commit is overwritten: the last writer wins.
  - Breaking: `list_projects` returns `{projects, total, offset, hasMore}`, 100 projects at a time (`limit` up to 500, `offset`), and takes `nameContains`. `get_project_overview` returns `totalBlocks`, `offset` and `hasMore` with at most 50 blocks (`limit` up to 200, `offset`) and takes `blockIds` (`notFound` lists ids the project lacks). `list_available_blocks` returns `{blocks, total, offset, hasMore}`, 100 at a time (up to 500). `get_block_logs` returns `{logs, total, offset, hasMore}`, 10 logs at a time (up to 100). A result of these tools that is still over the size limit names their narrowing arguments in its hint.
  - A wait for outputs to settle looks at the block at least every 5 s, so progress notifications go out on schedule while the block does not change.

### Minor Changes

- 64a1de9: A block may declare `applyParams(data, params) → data` next to `templateParams`, its inverse: the block itself puts its kind's params onto live data and keeps what they do not describe.

  - @platforma-sdk/model: `BlockModelV3.applyParams((data, params) => data)`, typed by the kind's `Params` and the data model's data like `templateParams`. With it, data from params is `applyParams(defaults, params)`, `defaults` being the data model's default data (its `init` called without params), so template apply and creation with params run the block's own code; the data model's `init` is unchanged. The JSDoc states the two laws and shows a careful `applyParams` (list items matched by id, their files and view state kept); a shallow spread `({ ...data, ...params })` is usually wrong. New lifecycle callback `__pl_storage_applyParams` (`BlockStorageFacadeCallbacks.StorageApplyParams`): storage and params in, storage with the params applied out; the readable reference spelling is expanded and the kind's parser checks the params first, data at another version than the data model's current one is refused, plugins are kept. It is registered, and listed in the config's `blockLifecycleCallbacks`, only when the block declares `applyParams`; `BlockStorageFacadeHandles` now holds the callbacks every block registers, `BlockStorageFacadeOptionalHandles` the others. Blocks without `applyParams` behave as before.
  - pl-middle-layer: `BlockParamsModel.appliesParams` and `BlockParamsModel.applyParams(data, params)` run the callback in the VM and give the data with its version; nothing is written. `ProjectHelper.applyParamsInVM`.
  - pl-mcp-server: `set_block_params` on a block that declares `applyParams` writes `applyParams(current data, new params)` instead of the three-way merge, and refuses, with nothing changed, when the result does not give back the params the new params alone give (the block's `applyParams` does not give its params back). Other blocks keep the merge.

- 0c88cf7: Agents build temporary tables of their own from a project's result-pool columns. `create_table` builds one from pool column ids (through the middle layer's `Project.createPoolTable`), any `columnId` list_pool_columns gives, discovered ids included, or a PlRef object, in `columns`, `secondary`, the filter and the sort; each column is looked up by its id, so a column the listing leaves out for having the same spec as another's is used too: `columns` joined `inner` (default) or `full` on their common axes, `secondary` columns joined onto them, a `filter` in the `FilterSpec` form and `sort` keys, both referring to a column by id or an axis by name. Unknown or repeated columns and references to columns outside the table are refused before anything is built, saying what to fix; columns with no common axis, and an axis reference that matches no axis of the table or several, are refused by the engine, with its reason. The table is built once. The answer gives the handle, the row count (null when counting takes over 20 s), the columns with their indices and the idle time; `query_table` reads the table and says `stale: true` when its source columns changed since. A table is dropped with `drop_table` (`dropped: false` for a handle that is not open), after 180 s without a read, when the server lets go of its project, when the middle layer changes or the server stops, or, the least recently used, when more than 16 are open (`create_table` names the tables it dropped). `query_table` takes the `projectId` the table was built in; a read of a table that went says to build it again. The server instructions say when to build one, and that a column is named by its `columnId` wherever a column is taken and picked values come with `valueIds`.

  The arguments of `create_table` define the filter tree, a column reference and a column id once, under `$defs`, and refer to them: its input schema is about 6,300 characters instead of 12,800, with the same input accepted.

- 9bd7124: Two tools upgrade the blocks of a project. `list_block_updates` (read-only) lists, per block, where its pack comes from now (`current`), every update its registry offers (`available`: the newest patch, minor and major version, each with the spec to update to), the update the application recommends by the block's `versionLock` (`recommended`; `level: "rebuilt"` for a dev block with a newer build), the `versionLock` and `skipVersion` settings, and `incompatible: true` for a block whose current version does not work with this application. Only blocks with an update are listed unless `all: true`; `blockIds`, `limit` and `offset` narrow and page the list. `update_blocks` moves blocks to `recommended`, `patch`, `minor`, `major` or a given block pack spec (`updates: [{ blockId, to }]`), or every block with a recommended registry update (`all: "recommended"`, as the application's "Update All": dev blocks, blocks from a local pack and blocks whose current version does not work with this application are left out). A target the middle layer refuses when it loads the pack (it needs a newer application, or is on block API 1) fails that block with the reason and leaves it as it was. It updates one block at a time, top to bottom, the same way `update_block` does (the same block API guard, the same per-block write queue), sends a progress notification per block, and stops starting blocks on cancel or after `timeout`. Each block comes back with `from`, `to`, `status` (`done`, `failed`, `skipped`, `unchanged`), the `reason` when it was not updated and its readiness after an update. Nothing is run.
- d3ca803: Files and bounded data queries.

  - New `list_files`: with no arguments the storages (`id`, `name`, `kind: local | remote`, `initialPath`); with `storage` and `path`, or `path` alone for this computer, a folder's entries `{name, type, path, size?}` sorted by name, filtered by `pattern` (a JavaScript regular expression tested against the name, in the sandbox, at most 500 ms per folder: a pattern that takes longer is an error result) and `type`, a page at a time (`offset`, `limit` 100 by default and at most 500, `total`, `hasMore`, `nextOffset`). Local sizes come from one `stat` per file of the page; remote sizes from the storage listing. It gives no handles.
  - New `get_file_handles`: import handles for at most 200 files per call, local absolute paths or paths in a storage (`index://` handles of a data library come from its listing). The description says this is how files are given to a block.
  - New `read_file`: a ranged read of a local file, an `upload://` handle or a block-output blob handle (`blob+local://`, `blob+remote://`): 16384 bytes by default, at most 65536 (4 MiB with `transform`), cut to the file's size (`eof`, `nextOffset`) and to the result size limit. UTF-8 content comes as `text` of whole characters (a range that starts inside a character starts after it and reports that `offset`; one that ends inside a character stops before it; a read takes at least 4 bytes, so every read advances); other content as its byte count, or `base64` on request (the range as it is). An `index://` handle gets an error that points to the block's output blob. A blob handle is read with `projectId`, the project whose block outputs gave it, and holds that project: each read restarts the project's idle time, so the project is not unloaded and its downloaded file not dropped from the cache between pages.
  - `set_block_data` refuses a write whose new import handles do not check out (signed elsewhere, or a file changed, moved or deleted since), naming them by path. Handles the stored data already holds are not checked again.
  - The block view of `get_block_state`, `await_block_done` and `set_block_data` adds `imports`, when the block's outputs carry import progress: `{total, done, inProgress, notStarted, failed?, foreign?, bytesProcessed, bytesTotal, pending?}`, at most 20 pending entries. `await_block_done` takes `waitForImports` (default false) to wait, within the same timeout, until no import is left to finish.
  - The server keeps holding a project past its idle time while its running blocks have imports left to finish, so an upload an agent started finishes without further calls; each such extension writes a `mcp-project-keep` log line (instance, project, reason, pending count).
  - New `get_column_values` (`projectId`, `pFrameHandle`, `columnId`): distinct values of a column of a PFrame or of one of its axes (by index or name), `limit` 100 by default and at most 10000, `search` as a case-insensitive filter in the engine, NA left out, `overflow` when there are more. A column's values come with `valueIds`, the ColumnValueId of each value in the same order (none for axis values, nor for a frame column id of an older block API that is not a ColumnUniversalId). The column is found by any written form of its id (escaped, other spacing or key order of the outer key, a PlRef object for a global id) and answered as listed; an unknown id says to list the columns again.
  - Column-id arguments are checked: escaping is peeled, the key is one of the five column-id forms and is canonicalised at its top level, a PlRef object is accepted as its GlobalPObjectId, and anything else (anchored ids, column value ids, free text) is refused with a message.
  - `list_columns` pages (`offset`, `limit` 100 by default, at most 1000), filters by `name` (name or label), `valueType` and `annotations` in the server, and gives `detail: "brief"` (default) or `"full"`.
  - `query_table` drops `maxLimit`: `limit` gives at most 10000 rows. It adds `totalRows`, `hasMore` and `nextOffset`, gives each column header its `columnId` (axes have none), refuses column indices out of range, and answers a failed read with an error result and a next step (before, a non-error `{error}`). `transform` also gets `totalRows`.
  - `get_block_outputs` takes `keys`; PFrame and PTable summaries give each column's `columnId`, and PTable summaries no longer give `rows` (counting them built the whole join of a table; `query_table` gives `totalRows`); an output that failed or has no value gives `{status}`: a failed output named in `keys` adds its `error` text (cut in the middle past 30000 characters), one not named a `note` that says to ask for it by `keys`. The `outputsNote` of a block view points to `get_block_outputs` with `keys`.
  - The server instructions name the file tools and `get_column_values`.
  - Driver reads of `get_column_values` and `query_table` (its shape read included) are ended by the request's cancellation or after 60 s.
  - `get_block_info` takes `registryId`, the registry id `list_available_blocks` returns. `registryUrl` is a deprecated alias accepted for one release; when both are given, `registryId` is used.

- 1dc83a7: The params a block kind accepts, readable without the UI.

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

- 20fed1c: Two read-only tools show the result pool of a project to an agent. `list_pool_columns` lists the columns blocks export, with their specs and no data, as one block sees them (its own and those of the blocks above) or for the whole project, a page at a time (`limit` 50 by default, at most 200). It filters through `selector`, `{ include?, exclude? }` as `ColumnsCollection.filter` takes it, so it also tests a block model's selector against the pool; a selector that does not parse is refused with what is wrong. With `anchors` (and `mode`, `maxHops`) it lists the columns reachable from those columns, through linkers too, with their discovered ids and the linker ids in `path`. Each entry carries the column id, the ref a block stores (on a column of a block, not a discovered one), the producing block, name, label, value type and axes; `detail: "full"` adds annotations. `get_pool_column` gives one column's whole spec, looked up by its id, so it also finds a column the listing leaves out for having the spec of another. `get_column_values` without `pFrameHandle` reads the values of a pool column by its id, with their `valueIds`. The server instructions say what the pool tools are for.

  The arguments of `list_pool_columns` define each selector form once, under `$defs`, and refer to it: its input schema is about 6,700 characters instead of 40,800, with the same input accepted. A server test keeps every tool's input schema under 8,000 characters.

- 634dcbf: Kind files are read more robustly, and fixes from review.

  Block tools:

  - `RegistryV2Reader`: an aborted read of a kind file is not retried. `getKindOverview` retries the read only, not content that does not parse, and an abort is not retried and not reported as a registry error.

  Middle layer:

  - `V2RegistryProvider` keeps the readers of at most 16 registries, the least recently used dropped. Registry URLs can come from agents; a configured registry that is dropped only loses its caches and gets a new reader on its next use.
  - The deprecated `openProject` and `closeProject` of one project take effect in the order they are called: a `closeProject` while `openProject` is still loading the project waits for it and releases its hold, instead of doing nothing and leaving the project held.

  MCP server:

  - Declares `@milaboratories/pl-model-common`, which it imports at run time, as a dependency (it was a dev dependency).

- 38f3f9c: Write a block's configuration as its kind's params.

  - pl-middle-layer: `Project.getBlockParamsModel(blockId)` returns the block's model as two functions between its kind's params and its data (new `BlockParamsModel`): `dataOf(params)` runs the data model's `init` and gives the data with its version (new `VersionedBlockData`), `paramsOf(data)` runs `templateParams`; `givesParams` says whether the model has both. Each call runs the model in the VM on its own; no block is created and nothing is written. A block not on BlockModelV3 throws `ModelAPIVersionMismatchError`.
  - pl-mcp-server: new tool `set_block_params` (destructive). It takes the whole new `params`, or `update`, an expression over the current params evaluated in the sandbox. The new data is a three-way merge: base `init` of the current params, theirs `init` of the new params, ours the current data; where theirs differs from base it is taken, elsewhere the current data stays, so view state is kept. Arrays of objects with an `id` merge element by element, by id; other values merge whole. Refused with nothing changed, naming `set_block_data` as the way out: when the block gives no params, its data is at another version than its model builds, the block rejects the params, the merge conflicts (the error names the paths), or the merged data does not give back the params of the new params' data. The write takes `set_block_data`'s path (per-block queue, readiness, waiting for outputs, `unchanged: true`); the answer has no `changes`. Keys the kind accepts and `templateParams` leaves out are written and do not show in `get_block_params`.
  - The server instructions and the descriptions of `get_block_params` and `set_block_data` order configuration as `get_block_params` → `set_block_params`, with `set_block_data` for what params do not cover (table filters, plot settings, plugin data, blocks whose params are `{}` or that give none).

### Patch Changes

- 573d788: MCP: fixes from the final review.

  - Expressions (`transform`, `update`) run at most 10 s, whatever timeout is asked for. An expression whose value is `undefined` gives `null`; one that ends in a `//` comment works. The sandbox copies in only what the expression reads, when it reads it: a variable, and of an object variable (`outputs`, `data`, `params`) one key at a time; when the values still do not fit, the error says to read less.
  - Uploads keep their project loaded wherever they started: the pre-run of a block that never ran counts too. Only uploads in progress or not started count (not failed ones, not files of a data library), and a project whose uploads make no progress for 5 idle times in a row (15 minutes by default) is let go, with a log line saying so.
  - `await_block_done` with `waitForImports` waits for the uploads of a block that has not run; its progress notifications grow across the run and the uploads. `get_file_handles` says uploads start when the block uses the file, in its pre-run or its run.
  - Results say when they are out of date: `await_block_done` answers a finished block whose data (or the data of a block above) changed after its run with `stale: true` and a note to run it again. `get_block_outputs` now answers `{ calculationStatus, stale, note?, outputs }`.
  - After a write, the wait for the outputs ends at once when they wait for a block above that has not run, and says so, instead of waiting out its timeout. When the block cannot be read after a write or an added block, the answer is still `ok` (`settled: false`, `settleError`): the change was made and must not be repeated.
  - The server's own changes of one block (data writes, `update_block`, `remove_block`) run one at a time. `reorder_blocks` marks its change as the server's.
  - `delete_project` is refused while another call of the same server works on the project (two agents on one application), with the same message as for other holders.
  - `get_block_logs` finds a log that is an output's value or sits at any depth, keys each log by its output (`<output key>/<sample id>`) so logs of one sample in two outputs no longer overwrite each other, and no longer fails on outputs whose `data` is not a list.
  - `run_block` refuses a block that cannot run, naming its blockers, and starts nothing; it answers with the blocks it started, or `nothingToRun: true` when everything is up to date. `Project.runBlock` returns the ids of the blocks it started, as `BlockId` (pl-model-common).
  - `update_block` refuses a block pack on block API 1 with the error `add_block` and `set_block_data` give; its `resetArgs` says it discards the block's data and its plugins' data. `Project.updateBlockPack` takes `requireModelAPIVersion`.
  - `query_table` gives the values of a binary column by their size instead of failing, and refuses an empty `columns`.
  - Texts: the server instructions and `add_block` describe configuring a block from scratch (add it bare, read its options outputs, write its data) and when a reference may be written by hand; `set_block_data` says `data` replaces the stored value whole and `update` edits some fields; a rejected `params` points to `get_block_contract`; `get_block_info` and `list_available_blocks` without the application say why.
  - `get_block_params` takes `transform` (variables `kind` and `params`) and `transformTimeout`, as `get_block_state` does.
  - The call log no longer reports as slow a `set_block_data` or `add_block` that was asked to wait.
  - Block storage is read through the SDK's `normalizeBlockStorage`; a numeric data version of early storage is shown as it is.
  - A tool call on a known project no longer reads the project list from the backend first.

- Updated dependencies [64a1de9]
- Updated dependencies [1dc83a7]
- Updated dependencies [634dcbf]
- Updated dependencies [573d788]
- Updated dependencies [38f3f9c]
- Updated dependencies [6a06842]
- Updated dependencies [f7f60e5]
- Updated dependencies [7e5ac29]
- Updated dependencies [c6a4ba7]
  - @platforma-sdk/model@1.97.0
  - @milaboratories/pl-middle-layer@2.11.0
  - @milaboratories/pl-model-common@1.60.0
  - @milaboratories/helpers@1.14.7

## 54.0.0

### Major Changes

- f2c3ab5: Shared project handles: a project stays loaded as long as anyone holds it, and nobody's close takes it from another holder.

  Middle layer:

  - `MiddleLayer.acquireProject(id, holder)` returns a `ProjectHandle` (`project`, `signal`, `ended`, `release()`, `[Symbol.asyncDispose]`). Concurrent acquires share one load; the project is destroyed when the last handle is released; an acquire during a destroy waits for it and loads the project anew. `projectHolders(id)` lists the labels of the live holds. A holder is a `ProjectHolder`, a branded label made once with `asProjectHolder`, e.g. `asProjectHolder("desktop")`; `projectHolders`, `ProjectHandle.holder`, `ProjectInUseError.holders` and the `refuseIfHeldBy` predicate carry the same type.
  - `deleteProject`, `deleteFolder`, a delete seen by the project's maintenance loop, and `close()` take the project from every holder: the handles end with `signal.reason` `deleted` or `closed`, and a deleted project is not snapshotted. `close()` resolves after the projects of loads in flight are destroyed too. An acquire whose load is cut short by such a delete rejects with `Project <id> not found in the project list.`
  - `deleteProject(id, { refuseIfHeldBy })` refuses the delete with a `ProjectInUseError` (`projectId`, `holders`; `isProjectInUseError` recognises it) when the predicate is `true` for any holder. Holds taken while the delete runs end with it. Without the option holds do not prevent a delete.
  - `openProject` and `closeProject` (deprecated) are one `legacy` hold: a second `openProject` is a no-op instead of throwing `already opened`, `closeProject` destroys the project only when nobody else holds it, and closing a project it does not hold does nothing. `getOpenedProject` and `isProjectOpened` answer for a loaded project whoever holds it.
  - A project write whose transaction committed resolves even when the project is destroyed before the write's refresh of the project tree, instead of failing with `tree synchronization is terminated`.

  MCP server:

  - `open_project` and `close_project` are removed. Every tool that takes a `projectId` loads the project when needed and holds it while it runs, and for `projectIdleReleaseMs` (new option, default 3 minutes) after the last call on it.
  - `list_projects` no longer returns `opened`.
  - `delete_project` is refused while another agent (another MCP server included) or the application holds the project. The server's own hold ends with the delete; no snapshot of the deleted project is written.
  - `query_table` and `list_columns` take the `projectId` the handle came from, hold that project like any other call, and restart its idle time. Only the driver's unknown-handle error reports a handle as not valid; other driver errors are reported as they are.
  - A call running when the server stops or gets another middle layer gives its hold back when it ends instead of keeping it.
  - Requires `@milaboratories/pl-middle-layer` 2.9.0 or newer. The `onProjectOpened` and `onProjectClosed` callbacks are removed: no tool opens or closes a project.

  Model: the doc of `ProjectListEntry.opened` says what it now means: the project is loaded in the middle layer, whoever holds it.

### Patch Changes

- Updated dependencies [f2c3ab5]
  - @milaboratories/pl-middle-layer@2.10.0
  - @platforma-sdk/model@1.96.4

## 53.1.0

### Minor Changes

- 7a593fe: MCP server: a log of what it does. With the new `PlMcpServerOptions.logger` (a `MiLogger`) the server writes one `mcp-call` line per tool call (call id, tool, project and block ids, size of the arguments and of the content of the result, duration, outcome, calls in flight, commit conflicts of the backend client during the call), a second line with the error (stacks and causes included) for a call that threw or returned an error, a warning for a call over 5 s and for a wait that ran out of time, errors that happen outside tool handlers, and its start and stop. The call line holds of the arguments only their size, their top-level names and the project and block ids; the error of a failed call is written as it is. The secret of the URL and the values of secret arguments (`password` and the like) are replaced with `<secret>` in every line. Without a logger the server writes nothing, as before.

### Patch Changes

- 7c18f1c: A failed `transform` now reports the actual error (`SyntaxError: ...`, `ReferenceError: ...`, the thrown value) instead of `[object Object]`. A transform that does not parse gets a hint on writing several statements as one expression, and one stopped by the timeout says that it timed out and after how many milliseconds. An error with neither a name nor a message reads `Error`.

## 53.0.0

### Minor Changes

- d71bf58: MCP: create a block from initialization params.

  - `add_block` takes `params` (the initialization params of the block's kind), `blockIds` (ids used inside the params mapped to block ids of the project) and `before`, and accepts a block kind reference as `spec`. It adds only blocks on the current block API; a refused block creates nothing. The record-typed arguments `params` and `blockIds` carry `propertyNames: {"type":"string"}` in their advertised schema.
  - New tool `get_block_params` returns a block's configuration as its kind's initialization params.
  - `Project.addBlock` takes `AddBlockOps` (`init`, `requireModelAPIVersion`); new `Project.getBlockInitializationParams`. Both take block ids as `BlockId` (pl-model-common): `init.blockIds` maps to `BlockId` values.
  - New error `BlockInitParamsRejectedError`.

### Patch Changes

- Updated dependencies [d71bf58]
  - @milaboratories/pl-middle-layer@2.9.0

## 52.1.0

### Minor Changes

- 027e706: MCP: the server is built on the v2 MCP SDK and speaks protocol revision 2026-07-28. Clients of the 2025 revisions keep working.

  - Every request is answered on its own: there are no sessions and no `Mcp-Session-Id` header, for clients of any revision. A session id a client kept from an earlier run of the application is ignored instead of being refused. `GET` and `DELETE` on the endpoint answer 405.
  - All writes made through one server instance carry one author id, whichever client made them, with a `localVersion` that grows across them. Before, each session had its own id and counter.
  - The advertised tool input schemas are JSON Schema 2020-12 instead of draft-07, no longer carry `additionalProperties: false`, and integer arguments state the safe-integer range. Tools no longer carry `execution.taskSupport`. The server says its tool list does not change (`tools.listChanged: false`).
  - A call to a tool the server does not have is answered with a protocol error (-32602) instead of an error result.
  - The record-typed argument `set_block_data.data` carries `propertyNames: {"type":"string"}` in its advertised schema.
  - The text of an input validation error differs. It is still an error result of the tool: `Input validation error: Invalid arguments for tool open_project: projectId: Invalid input: expected string, received number`, where it was `MCP error -32602: Input validation error: Invalid arguments for tool open_project: Expected string, received number at projectId`.
  - The answer to a tool call is an event stream with a keep-alive comment every 15 seconds, for clients of any revision, so a call that takes minutes does not time out on the client.
  - A call still being answered when `stop()` is called ends for its client with a reset connection instead of an empty stream. `stop()` does not wait for such calls, as before.
  - The callbacks take the project id as `ProjectId` (pl-model-common) instead of `string`: `onProjectCreated`, `onProjectOpened`, `onProjectClosed`, `onProjectDeleted`, `selectBlock` and the `target` of `executeJavaScript`. Their block id is `BlockId` (pl-model-common), also exported from this package. A callback written for `string` still fits.

- 263fc3f: MCP: every tool declares a title and all four behaviour hints (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`); the server sends instructions with the order of work and reports the package version instead of `0.1.0`. Short tool descriptions are rewritten to say what the tool is for.

### Patch Changes

- @milaboratories/pl-middle-layer@2.8.10
- @platforma-sdk/model@1.96.1

## 52.0.0

### Patch Changes

- Updated dependencies [0f8e73f]
  - @platforma-sdk/model@1.95.0
  - @milaboratories/pl-middle-layer@2.8.9

## 51.0.0

### Patch Changes

- Updated dependencies [a8e8cbd]
  - @platforma-sdk/model@1.94.0
  - @milaboratories/pl-middle-layer@2.8.6

## 50.0.0

### Patch Changes

- Updated dependencies [de76be5]
- Updated dependencies [067b04b]
  - @platforma-sdk/model@1.92.0
  - @milaboratories/pl-middle-layer@2.8.4

## 49.0.0

### Patch Changes

- Updated dependencies [976564c]
  - @platforma-sdk/model@1.91.0
  - @milaboratories/pl-middle-layer@2.8.3

## 48.0.0

### Patch Changes

- Updated dependencies [26adc15]
  - @milaboratories/pl-middle-layer@2.8.0
  - @platforma-sdk/model@1.90.20

## 47.0.1

### Patch Changes

- 07a5ecd: Take the quickjs-emscripten fork from npm.platforma.bio as `@milaboratories-poc/quickjs-emscripten`, replacing the GitHub release URL that pnpm 12 refuses as a subdependency. Consumers map the `@milaboratories-poc` scope to https://npm.platforma.bio/ in their `.npmrc`.
- Updated dependencies [07a5ecd]
  - @milaboratories/pl-middle-layer@2.7.9

## 47.0.0

### Patch Changes

- Updated dependencies [8cc6580]
  - @milaboratories/pl-middle-layer@2.7.0

## 46.0.0

### Patch Changes

- Updated dependencies [af78d3a]
  - @milaboratories/pl-middle-layer@2.6.0

## 45.0.0

### Patch Changes

- Updated dependencies [92cf16f]
  - @milaboratories/pl-middle-layer@2.5.0
  - @platforma-sdk/model@1.90.0

## 44.0.0

### Patch Changes

- Updated dependencies [470744c]
  - @platforma-sdk/model@1.89.0
  - @milaboratories/pl-middle-layer@2.4.2

## 43.0.0

### Patch Changes

- Updated dependencies [1bea6a2]
  - @milaboratories/pl-middle-layer@2.4.0
  - @platforma-sdk/model@1.88.15

## 42.0.0

### Patch Changes

- Updated dependencies [9aea514]
  - @milaboratories/pl-middle-layer@2.3.0
  - @platforma-sdk/model@1.88.14

## 41.0.0

### Patch Changes

- Updated dependencies [82dd041]
  - @milaboratories/pl-middle-layer@2.2.0
  - @platforma-sdk/model@1.88.13

## 40.0.0

### Patch Changes

- Updated dependencies [d3a7b19]
  - @milaboratories/pl-middle-layer@2.1.0
  - @platforma-sdk/model@1.88.10

## 39.0.0

### Patch Changes

- Updated dependencies [e40ccc1]
  - @milaboratories/pl-middle-layer@2.0.0

## 38.0.0

### Patch Changes

- b278e85: Build on windows, iter 1. Technical release
- Updated dependencies [efac5cc]
- Updated dependencies [b278e85]
  - @milaboratories/pl-middle-layer@1.77.0
  - @platforma-sdk/model@1.88.8

## 37.0.0

### Minor Changes

- f7a9989: Read the block action context tree. `Project.getBlockActionContext(blockId, mode)` returns the action context of a block render with its baggage, transitions, readings and child renders, read in one transaction. The MCP server exposes it as the `get_block_action_context` tool, cut to `maxDepth` levels and the latest `maxTransitions` per node, with `contextId` to read a subtree.

### Patch Changes

- Updated dependencies [f7a9989]
- Updated dependencies [9089e12]
  - @milaboratories/pl-middle-layer@1.76.0

## 36.0.0

### Patch Changes

- Updated dependencies [9901322]
- Updated dependencies [8d28bcd]
  - @platforma-sdk/model@1.88.0
  - @milaboratories/pl-middle-layer@1.75.0

## 35.0.0

### Patch Changes

- Updated dependencies [e813654]
  - @platforma-sdk/model@1.87.0
  - @milaboratories/pl-middle-layer@1.74.18

## 34.0.1

### Patch Changes

- 91af6ad: Update dependencies with security advisories: undici 7.30, @grpc/grpc-js 1.14.6, @modelcontextprotocol/sdk 1.32, AWS SDK 3.1157, tar 7.5, tar-fs 3.1, yaml 2.9, vue 3.5.44, vite 8.3, vitest 4.1.12.
- 4cc1e4e: Require Node 24 (`engines.node` `>=24`).
- Updated dependencies [91af6ad]
- Updated dependencies [4cc1e4e]
- Updated dependencies [79f8dbc]
- Updated dependencies [615bd8c]
  - @milaboratories/pl-middle-layer@1.74.12
  - @platforma-sdk/model@1.86.3

## 34.0.0

### Patch Changes

- Updated dependencies [bb4e8d4]
  - @platforma-sdk/model@1.86.0
  - @milaboratories/pl-middle-layer@1.74.9

## 33.0.0

### Patch Changes

- Updated dependencies [2a781e0]
  - @platforma-sdk/model@1.85.0
  - @milaboratories/pl-middle-layer@1.74.4

## 32.0.0

### Patch Changes

- Updated dependencies [de59755]
  - @milaboratories/pl-middle-layer@1.74.0
  - @platforma-sdk/model@1.84.17

## 31.0.0

### Patch Changes

- Updated dependencies [61aefa1]
  - @milaboratories/pl-middle-layer@1.73.0
  - @platforma-sdk/model@1.84.3

## 30.0.0

### Patch Changes

- Updated dependencies [cadf144]
- Updated dependencies [cadf144]
- Updated dependencies [cadf144]
  - @milaboratories/pl-middle-layer@1.72.0
  - @platforma-sdk/model@1.84.1

## 29.0.0

### Patch Changes

- Updated dependencies [3716dcb]
  - @platforma-sdk/model@1.84.0
  - @milaboratories/pl-middle-layer@1.71.16

## 28.0.0

### Patch Changes

- Updated dependencies [9a6d54d]
  - @milaboratories/pl-middle-layer@1.71.0

## 27.0.0

### Patch Changes

- Updated dependencies [d8b9666]
  - @milaboratories/pl-middle-layer@1.70.0

## 26.0.0

### Patch Changes

- Updated dependencies [4ea0a55]
  - @milaboratories/pl-middle-layer@1.69.0

## 25.0.0

### Patch Changes

- Updated dependencies [68f19fa]
  - @milaboratories/pl-middle-layer@1.68.0

## 24.0.0

### Patch Changes

- Updated dependencies [be89730]
  - @platforma-sdk/model@1.83.0
  - @milaboratories/pl-middle-layer@1.67.5

## 23.0.0

### Patch Changes

- Updated dependencies [80a9963]
  - @milaboratories/pl-middle-layer@1.67.0
  - @platforma-sdk/model@1.82.0

## 22.0.0

### Patch Changes

- Updated dependencies [62c1418]
  - @platforma-sdk/model@1.81.0
  - @milaboratories/pl-middle-layer@1.66.16

## 21.0.2

### Patch Changes

- 497ad12: Bump `quickjs-emscripten` to 0.32.0. quickjs (wasm) is the largest worker CPU cost, and 0.32.0 upgrades the underlying bellard/quickjs and reworks host function binding onto `HostRef`.
- Updated dependencies [497ad12]
  - @milaboratories/pl-middle-layer@1.66.13

## 21.0.1

### Patch Changes

- 27600c3: Escape including label columns for non primary columns
- Updated dependencies [27600c3]
  - @milaboratories/pl-middle-layer@1.66.7
  - @platforma-sdk/model@1.80.8

## 21.0.0

### Patch Changes

- Updated dependencies [881d6ba]
  - @milaboratories/pl-middle-layer@1.66.0
  - @platforma-sdk/model@1.80.0

## 20.0.0

### Patch Changes

- Updated dependencies [ffa04e7]
  - @milaboratories/pl-middle-layer@1.65.0

## 19.0.0

### Patch Changes

- Updated dependencies [d4622fa]
  - @platforma-sdk/model@1.79.0
  - @milaboratories/pl-middle-layer@1.64.18

## 18.0.0

### Patch Changes

- Updated dependencies [cddf5a8]
  - @platforma-sdk/model@1.78.0
  - @milaboratories/pl-middle-layer@1.64.2

## 17.0.0

### Patch Changes

- Updated dependencies [e4c4c21]
  - @milaboratories/pl-middle-layer@1.64.0

## 16.0.0

### Patch Changes

- Updated dependencies [98092a6]
  - @milaboratories/pl-middle-layer@1.63.0
  - @platforma-sdk/model@1.77.18

## 15.0.0

### Patch Changes

- Updated dependencies [0a3af02]
  - @milaboratories/pl-middle-layer@1.62.0
  - @platforma-sdk/model@1.77.17

## 14.0.0

### Patch Changes

- Updated dependencies [030e8c2]
  - @milaboratories/pl-middle-layer@1.61.0
  - @platforma-sdk/model@1.77.4

## 13.0.0

### Patch Changes

- Updated dependencies [f302c2f]
- Updated dependencies [f302c2f]
- Updated dependencies [f302c2f]
  - @platforma-sdk/model@1.77.0
  - @milaboratories/pl-middle-layer@1.60.2

## 12.0.0

### Patch Changes

- Updated dependencies [b1ea44e]
  - @milaboratories/pl-middle-layer@1.60.0

## 11.0.0

### Patch Changes

- Updated dependencies [cb9e0ba]
  - @platforma-sdk/model@1.75.0
  - @milaboratories/pl-middle-layer@1.59.1

## 10.0.0

### Minor Changes

- 72a9e61: Support signatures tracking and strict security mode of backend

### Patch Changes

- Updated dependencies [72a9e61]
  - @milaboratories/pl-middle-layer@1.59.0
  - @platforma-sdk/model@1.74.0

## 9.0.0

### Patch Changes

- Updated dependencies [2df0aff]
  - @platforma-sdk/model@1.73.0
  - @milaboratories/pl-middle-layer@1.58.1

## 8.0.0

### Patch Changes

- Updated dependencies [731ab44]
  - @platforma-sdk/model@1.72.0
  - @milaboratories/pl-middle-layer@1.58.0

## 7.0.0

### Minor Changes

- 6369956: Show table with partial data

### Patch Changes

- Updated dependencies [6369956]
  - @milaboratories/pl-middle-layer@1.57.0
  - @platforma-sdk/model@1.71.0

## 6.0.0

### Patch Changes

- Updated dependencies [a40505e]
  - @platforma-sdk/model@1.70.0
  - @milaboratories/pl-middle-layer@1.56.2

## 5.0.0

### Minor Changes

- d8f985a: Correct show label columns and simplify join for big projects

### Patch Changes

- Updated dependencies [d8f985a]
  - @milaboratories/pl-middle-layer@1.56.0
  - @platforma-sdk/model@1.69.0

## 4.0.0

### Patch Changes

- Updated dependencies [5420fea]
- Updated dependencies [5420fea]
  - @platforma-sdk/model@1.68.0
  - @milaboratories/pl-middle-layer@1.55.22

## 3.0.0

### Patch Changes

- Updated dependencies [10eec21]
  - @platforma-sdk/model@1.67.0
  - @milaboratories/pl-middle-layer@1.55.21

## 2.1.1

### Patch Changes

- 9942557: Publish the `ModelAPIVersionMismatchError` class from `pl-errors`, which was added in #1563 but missed in that PR's changeset. `pl-mcp-server@2.1.0` imports the class (`src/tools/block-state.ts`), so downstream bundling against `pl-errors@1.2.8` (the version pinned by the current release) fails with `MISSING_EXPORT`. Bumping `pl-errors` publishes the class; the `pl-mcp-server` patch bump re-resolves its `workspace:*` dep so the next release pins the fixed `pl-errors`.
  - @milaboratories/pl-middle-layer@1.55.14

## 2.1.0

### Minor Changes

- d6de877: Add optional `projectId` and `blockId` to the `execute_js` MCP tool. When both are provided, the JS runs inside the cached block webview, where `window.platforma` is accessible. Errors with "has no loaded webview" if the block isn't loaded — callers should `select_block` first. Behavior without those args is unchanged.

## 2.0.1

### Patch Changes

- 38cae5b: MCP set_block_data: fallback support legacy v1 model blocks

## 2.0.0

### Patch Changes

- Updated dependencies [92ef20f]
  - @platforma-sdk/model@1.65.0
  - @milaboratories/pl-middle-layer@1.55.9

## 1.0.0

### Patch Changes

- Updated dependencies [559d124]
  - @platforma-sdk/model@1.64.0
  - @milaboratories/pl-middle-layer@1.55.8

## 0.2.0

### Minor Changes

- 9b62f34: MCP server for Platforma Desktop
