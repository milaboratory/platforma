# @milaboratories/pl-middle-layer

## 2.16.0

### Minor Changes

- 2ac5e45: The project list, and the folder listing built from it, report the statuses of each project's blocks: `ProjectListEntry.blocksStatuses` counts the blocks whose production results are still running and those that failed, by the rule the project overview uses. The list tree reaches one level further, to each block's production results and nothing under them, and only on a backend that polls trees by delta (`treeChangedSince:v2`), where a finished result leaves the poll. Elsewhere `blocksStatuses` is absent and the tree is unchanged. `MiddleLayer.projectListTracksBlocksStatuses` tells which. A running block does not make the list unstable, so a reader waiting for a stable list still gets one.

  `PlTreeNodeAccessor.getIsReadyOrError` takes `stableIfNotReady`: a reader that reports readiness itself reads a resource still being computed without making its computable unstable.

  Field reads take `stableIfNotResolved`: a field that exists but holds neither a value nor an error yet does not make the computable unstable. The project list reads a block's production results with it, since a run in progress leaves its context field unresolved.

### Patch Changes

- Updated dependencies [2ac5e45]
  - @milaboratories/pl-model-middle-layer@1.42.0
  - @milaboratories/pl-tree@1.19.0
  - @milaboratories/pf-driver@1.11.1
  - @platforma-sdk/model@1.99.1
  - @platforma-sdk/block-tools@2.25.2
  - @milaboratories/pl-drivers@2.3.3
  - @milaboratories/pf-spec-driver@1.6.13
  - @milaboratories/columns-collection-driver@0.3.9

## 2.15.5

### Patch Changes

- 469b532: Updating a block no longer runs out of memory when its storage is large, such as a table state saved with a few hundred samples. The model returned the storage inside an object that went through JSON, which made a second, escaped copy of the storage in the model's sandbox. The middle layer now reads each field of such a result on its own, so the storage is not copied.
- 91c209e: A table that splits a partitioned column, for example by sample, loads only the partitions each split reads. Tables over many samples build much faster.

  The PFrame driver takes an optional `resolveDataKey`, so the data behind several columns is resolved once. `traverseQueryData` is new: a top-down traversal of a `DataQuery` that passes a context from each node to its children.

- 5b20b58: Blocks built with this SDK need a desktop app whose tables load only the data each split column reads. An older app does not add such a block or update to it, because a table split by hundreds of samples could take minutes and many gigabytes of memory in that app. The middle layer accepts blocks with this requirement.

  Update `@platforma-sdk/test` together with `@platforma-sdk/model`. An older `@platforma-sdk/test` refuses the block for the same reason, so the block's own tests fail.

- 6f19e97: A `splitByAxes` column has its own id kind, `ColumnSplitId`: the source and the fixed values, nothing else. Renaming a sample or adding its label later keeps the user's sorting, filters and column settings for its columns, and tables with thousands of split columns need less memory. Saved table state is converted.

  The spec of a split column follows from its id alone, the same in `splitByAxes`, `ColumnRecipe(id)`, `reconstructSpecFromId`, the table and the workflow's column bundle: the fixed values in the domain, and a `split:` trace entry with the raw value for each fixed axis. The sample labels are display data and no part of a split column: neither its id nor its recipe holds them. They are looked up where columns are labelled, from the `pl7.app/label` column of the axis that the split fixes, so a split column gets the same labels however it was built, also from its id.

  In a table the labels are read as the cells of a labelled axis are. `createPlDataTableV3` reads no label. The `label` of a column's `columnsMeta` entry is now text or a list of parts (`PlDataTableLabel`): a label that names a split value holds the value and the id of its label column as a part, `{ type: "valueLabel", value, labelColumn }`, and the table's PFrame holds that column. `PlAgDataTableV2` reads the labels from the PFrame and shows them in the headers, the Columns panel, the Filters panel and the CSV export, however the label column stores its data. Update `@platforma-sdk/ui-vue` together with `@platforma-sdk/model`. `findAxisLabelColumns` gives the label column of an axis from the specs alone.

  Code that read `columnsMeta.columns[id].label` as a string no longer type-checks. Call `resolveColumnLabels(fullPframeHandle, columnsMeta)` from `@platforma-sdk/ui-vue`: it reads the labels and gives the metadata with every label as text, `PlDataTableColumnsMeta<string>`. The `columnsMeta` prop of `PlTableFiltersV2` and `PlAgCsvExporter` takes that type.

  `deriveDistinctLabelParts` gives the labels of `deriveDistinctLabels` as the parts each is made of: the column's own label, the trace entries with their types, qualification tags, the linker postfix and the separators. `derivedLabelText` gives the text of one label's parts. `deriveDistinctLabels` gives the same text as before.

  `deriveColumnOptions` and `deriveRecipeOptions` read the labels in the model, so they show them only for label columns stored as inline JSON. `deriveDistinctLabels` takes such labels as an entry's `traceLabels`, which a `createSplitTraceLabelsFinder()` finder gives for a recipe; over the specs alone it shows the raw values. `hasColumnSplitLayer` tells whether a column id is one column of a split.

  `splitByAxes` no longer takes the `axisValuesLabels` option, and `SplitByAxesOpts` is gone. To take the labels from another source, pass it to `createSplitTraceLabelsFinder`.

  Update `@platforma-sdk/workflow-tengo` together with `@platforma-sdk/model`: an older workflow does not find a split column in its column bundle.

  A filter group that the user emptied stays empty when an older saved state is converted. Before, the default filters came back.

- Updated dependencies [1b694d3]
- Updated dependencies [28dc191]
- Updated dependencies [45663d2]
- Updated dependencies [91c209e]
- Updated dependencies [5b20b58]
- Updated dependencies [6f19e97]
- Updated dependencies [148b6ca]
- Updated dependencies [5b4e4d9]
- Updated dependencies [98cbee1]
  - @milaboratories/columns-collection-driver@0.3.9
  - @milaboratories/pl-model-common@1.63.0
  - @platforma-sdk/model@1.99.0
  - @milaboratories/pf-driver@1.11.0
  - @platforma-sdk/workflow-tengo@7.8.0
  - @milaboratories/pl-model-middle-layer@1.41.10
  - @milaboratories/pf-spec-driver@1.6.12
  - @milaboratories/pl-client@3.29.1
  - @milaboratories/pl-crash-recorder@0.3.21
  - @milaboratories/pl-drivers@2.3.2
  - @platforma-sdk/block-tools@2.25.1
  - @milaboratories/pl-model-backend@1.4.67
  - @milaboratories/pl-errors@1.5.9
  - @milaboratories/pl-tree@1.18.22

## 2.15.4

### Patch Changes

- Updated dependencies [eed7897]
  - @platforma-sdk/block-tools@2.25.0

## 2.15.3

### Patch Changes

- 8235be7: `pl-cli admin snapshot create [--description <text>] [--watch]` starts a snapshot create on a Backend with `snapshotCreate:v1` and prints the snapshot ID. `pl-cli admin snapshot watch <snapshot-id>` prints the progress of a create until it ends, and exits with code 1 if it fails. `pl-client` gains `PlClient.createSnapshot` and `PlClient.watchSnapshotCreate`.
- Updated dependencies [8235be7]
  - @milaboratories/pl-client@3.29.0
  - @milaboratories/pl-model-backend@1.4.66
  - @milaboratories/pl-drivers@2.3.1
  - @milaboratories/pl-errors@1.5.8
  - @milaboratories/pl-tree@1.18.21
  - @platforma-sdk/block-tools@2.24.8
  - @platforma-sdk/workflow-tengo@7.7.1

## 2.15.2

### Patch Changes

- Updated dependencies [4256173]
  - @platforma-sdk/workflow-tengo@7.7.1

## 2.15.1

### Patch Changes

- Updated dependencies [1a947ef]
  - @platforma-sdk/workflow-tengo@7.7.0

## 2.15.0

### Minor Changes

- 6f45dc7: - pl-model-common: `PFrameUnknownHandleError` and `isPFrameUnknownHandleError`, the PFrame driver's error for a handle it does not know, told apart by its `code`; `serializeError` / `deserializeError` carry an error's string `code` (`SerializedError.code`), so the error is still recognised after a process round trip; `columnIdQuery` and the per-layer builders (`filteredColumnQuery`, `overriddenColumnQuery`, `discoveredColumnQuery`, `rebrandQueryLeaf`) by which a column id stands for a query, with `LeafSpecOf`
  - pf-driver: unknown PFrame and PTable handles throw `PFrameUnknownHandleError` (same name and message as before); `hasPFrameHandleForm`
  - pl-drivers: `isLocalBlobHandle`, `isRemoteBlobHandle` and `remoteBlobHandleSize` exported (no signer needed)
  - pl-middle-layer: re-exports the blob handle predicates and `hasPFrameHandleForm`; `richColumnQuery` is `columnIdQuery` of pl-model-common
  - sdk/model: the column recipes' `getQuery` builds with the pl-model-common layer builders; the queries are unchanged
  - pl-mcp-server: tools working on a project use the middle layer of their call; unknown handles, blob handles and the handle form come from the packages that own them. A malformed `blob+remote://` handle given to `read_file` is now refused as `invalid-handle` ("Not a handle read_file reads.") instead of failing as a read; real handles are unaffected
- 4e5e5c1: Putting params onto a live block is one middle-layer operation, `Project.setBlockParams`: it runs the block's `applyParams` or the three-way merge, checks that the new data gives the params back and that data which is an object stays one, and writes in one transaction only while the stored data is still at the version the new data was computed for (a typed `data-version-changed` refusal otherwise, after which the project tree is refreshed). Refusals carry a typed `code` and a message naming the paths. What a model can do with params is read in one place, used by `addBlock`, template apply and the params write. `getBlockInitializationParams` reads the project tree instead of a write transaction. The paths the params write and the MCP data tools name come from one set of helpers, now exported: `childPath`, `elementPath`, `namedPath`, `ownValue`, `forEachDifference`. The MCP `set_block_params` handler calls `setBlockParams`.

  - **BREAKING:** `Project.getBlockParamsModel` is removed, and with it the exported types `BlockParamsModel` and `VersionedBlockData`. Write params with `Project.setBlockParams`; read them with `Project.getBlockInitializationParams`.

### Patch Changes

- 013e07d: MCP tools share their paging, transform and wait arguments: one fragment each, one reader, one set of bounds per kind. Every shared argument advertises its default in the schema.

  - A paging `limit` that is an integer above the maximum is taken as the maximum on every tool; `list_projects`, `list_templates`, `export_project_template`, `list_available_blocks`, `get_block_logs`, `get_project_overview`, `list_block_updates` and `list_pool_columns` no longer refuse one. A `limit` below the minimum (1; 0 for `query_table`), a negative `offset`, or either one not an integer is refused by the schema on every tool; `query_table`, `list_columns`, `get_column_values` and `list_files` no longer floor a fraction or raise a value below the minimum.
  - An expression timeout (`transformTimeout`, `updateTimeout`) above 10000 ms is taken as 10000; one below 1 ms or not an integer is refused by the schema. A wait `timeout` out of its bounds is taken as the nearest bound.
  - Wording an agent reads: `query_table` `limit` "Number of rows to return (default 50, at most 10000)." is now "The most rows to return (default 50, at most 10000; an integer above the maximum is taken as 10000). A limit of 0 reads only the column headers and `totalRows`.", and `offset` "Row offset (default 0)" is "How many rows to skip (default 0); with `limit`, pages through them."; `add_block` `timeout` "The longest wait in ms with `wait` (default 30000, at most 120000)." is "The longest wait in ms (default 30000, from 1000 to 120000; a value out of that range is taken as the nearest bound)." (every wait `timeout` says the same of its bounds); every paging `limit` ends "…; an integer above the maximum is taken as N)."; `get_project_overview` on a project whose overview is not computed says "Project overview not available yet. Try again." (was without " Try again."); the `get_project_overview` and `get_block_state` descriptions say that with `modelError` the status rests on stored facts alone; `list_files` says how an unreadable entry is listed; `run_block` names `modelError` and gives it cut at 300 characters (`get_block_state` gives it whole).

  Every refusal carries a code from one closed list: first in its text, `[code] message`, then the hint, and as `structuredContent: { code, message, hint? }`. A refusal over the result limit has its message and hint cut once, and both the text and `structuredContent` carry the cut ones. `Not connected to a server` and `Project … not found` are refusals now (`not-connected`, `project-not-found`), with a hint. The log writes every refusal, thrown or returned, as `outcome=refused` at warn with its `code`, and writes of a call's arguments the ones the agent sent, not the defaults the schema filled in. The tools that change blocks compute what they changed or why they refused, and one function answers with it; `update_blocks` reads a refused pack by its message, not by the text of an error result. `reorder_blocks` on a project whose overview is not computed is refused with `not-ready` instead of naming the first block as unknown.

  Failures are no longer answered as normal values: a block whose model cannot be run says so in `readiness.modelError`, and `run_block`, which still runs such a block, gives `modelError` in its answer; a failed check of the registries for updates is `updateCheck: "failed"` with `updateCheckError` in `list_block_updates`, and `update_blocks` with `all: "recommended"` refuses with `update-check-failed`; an updated block whose readiness cannot be read gives `readinessError`; a log that cannot be read is in `readErrors` of `get_block_logs`, not given as the log's text; in `list_files`, a symbolic link whose target cannot be read (no permission, an I/O error) is listed as `type: "link"` with `error`, under any `type` (a dangling link, one through a file or with a path too long, or one that loops is left out as before), and a file whose size cannot be read has `error`, instead of the whole listing failing. An unexpected error while resolving a handle, reading a file's size, reading a template file or writing one is no longer taken for a stale handle, a missing file or a refusal. In the middle layer, `poolColumnsById` gives `undefined` for an id whose layers do not have the shape a column id has (a known kind of layer, a `path` of linker steps, `specOverrides` of string records, axis filters by index) and lets any other error through, instead of taking every error for an unknown id.

  An error's cause is left out only when it is the message or the message ends with `: ` and the cause, not whenever the message contains it.

- Updated dependencies [6f45dc7]
- Updated dependencies [4e5e5c1]
  - @milaboratories/pl-model-common@1.62.0
  - @milaboratories/pf-driver@1.10.0
  - @milaboratories/pl-drivers@2.3.0
  - @platforma-sdk/model@1.98.9
  - @milaboratories/columns-collection-driver@0.3.8
  - @milaboratories/pl-model-middle-layer@1.41.9
  - @milaboratories/pf-spec-driver@1.6.11
  - @milaboratories/pl-client@3.28.9
  - @milaboratories/pl-crash-recorder@0.3.20
  - @platforma-sdk/block-tools@2.24.7
  - @milaboratories/pl-model-backend@1.4.65
  - @milaboratories/pl-errors@1.5.7
  - @milaboratories/pl-tree@1.18.20
  - @platforma-sdk/workflow-tengo@7.6.0

## 2.14.8

### Patch Changes

- Updated dependencies [05de11e]
  - @platforma-sdk/workflow-tengo@7.6.0

## 2.14.7

### Patch Changes

- Updated dependencies [617a9ad]
  - @platforma-sdk/workflow-tengo@7.5.1

## 2.14.6

### Patch Changes

- 5a0d26a: Blocks no longer set `requiresFieldErrors`, so desktop apps with an older middle layer load them again. The middle layer now reports `fieldErrorsSupport` in the render context's feature flags. Without it, `TreeNodeAccessor.getField` reads the field as models before 1.98 did, with `traverse` and `ignoreError`: a column whose data failed is not reported as failed there.
- Updated dependencies [0d7c7a4]
- Updated dependencies [77e85eb]
- Updated dependencies [5a0d26a]
  - @platforma-sdk/workflow-tengo@7.5.0
  - @platforma-sdk/model@1.98.6
  - @milaboratories/pl-model-common@1.61.2
  - @milaboratories/columns-collection-driver@0.3.7
  - @milaboratories/pl-model-middle-layer@1.41.8
  - @milaboratories/pf-spec-driver@1.6.10
  - @milaboratories/pf-driver@1.9.28
  - @milaboratories/pl-client@3.28.8
  - @milaboratories/pl-crash-recorder@0.3.19
  - @milaboratories/pl-drivers@2.2.5
  - @platforma-sdk/block-tools@2.24.6
  - @milaboratories/pl-model-backend@1.4.64
  - @milaboratories/pl-errors@1.5.6
  - @milaboratories/pl-tree@1.18.19

## 2.14.5

### Patch Changes

- Updated dependencies [3232c73]
  - @milaboratories/computable@2.9.11
  - @milaboratories/helpers@1.15.0
  - @milaboratories/pl-drivers@2.2.4
  - @milaboratories/pl-tree@1.18.18
  - @milaboratories/columns-collection-driver@0.3.6
  - @milaboratories/pl-model-common@1.61.1
  - @milaboratories/pl-model-middle-layer@1.41.7
  - @milaboratories/pf-spec-driver@1.6.9
  - @milaboratories/pf-driver@1.9.27
  - @milaboratories/ts-helpers@1.9.2
  - @platforma-sdk/model@1.98.5
  - @milaboratories/pl-client@3.28.7
  - @milaboratories/pl-crash-recorder@0.3.18
  - @platforma-sdk/block-tools@2.24.5
  - @milaboratories/pl-errors@1.5.5
  - @milaboratories/pl-model-backend@1.4.63
  - @platforma-sdk/workflow-tengo@7.4.0

## 2.14.4

### Patch Changes

- Updated dependencies [2fa2d1f]
  - @milaboratories/pl-client@3.28.6
  - @milaboratories/pl-drivers@2.2.3
  - @milaboratories/pl-model-backend@1.4.62
  - @milaboratories/pl-errors@1.5.4
  - @milaboratories/pl-tree@1.18.17
  - @platforma-sdk/block-tools@2.24.4
  - @platforma-sdk/workflow-tengo@7.4.0

## 2.14.3

### Patch Changes

- Updated dependencies [6575740]
  - @platforma-sdk/workflow-tengo@7.4.0
  - @milaboratories/pl-model-backend@1.4.61
  - @milaboratories/columns-collection-driver@0.3.5
  - @milaboratories/pl-model-common@1.61.0
  - @milaboratories/pl-model-middle-layer@1.41.6
  - @milaboratories/pf-spec-driver@1.6.8
  - @milaboratories/computable@2.9.10
  - @milaboratories/pf-driver@1.9.26
  - @milaboratories/pl-client@3.28.5
  - @milaboratories/pl-crash-recorder@0.3.17
  - @milaboratories/pl-drivers@2.2.2
  - @milaboratories/pl-errors@1.5.3
  - @milaboratories/pl-http@1.2.7
  - @milaboratories/pl-tree@1.18.16
  - @milaboratories/ts-helpers@1.9.1
  - @milaboratories/helpers@1.14.7
  - @platforma-sdk/model@1.98.0
  - @platforma-sdk/block-tools@2.24.3

## 2.14.2

### Patch Changes

- Updated dependencies [b72aad4]
  - @platforma-sdk/workflow-tengo@7.3.1

## 2.14.1

### Patch Changes

- Updated dependencies [97e91ce]
- Updated dependencies [5623b18]
  - @platforma-sdk/workflow-tengo@7.3.0

## 2.14.0

### Minor Changes

- bf22672: A column whose data failed no longer fails the PFrame it is in, and a table shows it with the `error` status. The data of a column failed when its `.data` field holds an error, with or without a value.
  The field is read in one place, `readLeafData` in `@milaboratories/pl-model-common`, by both the middle layer and the block model, so a column the middle layer puts into a PFrame empty is the column the model reports as failed. It gives the data resource, `unset` for a field that is not there or has no value yet, or `errored` with the error resource.
  Middle layer: a column given to `createPFrame`, `createPTable` or `createPTableV2` by id enters the frame with no values when its data failed, the way a column whose data is still to come already does. Before, one failed column failed the call for every column given with it, for example after an out-of-memory in one step of the block that produces them. A column whose `.spec` field holds an error still fails the call.
  Model: a table built with `createPlDataTableV3` shows such a column with the `error` status. Before, a field with an error and no value made the table output throw, and a field with an error and a value was shown as ready. `getData()` gives `undefined` for such a column, where a field with an error and no value made it throw before, and the new `hasDataError()` of a column whose data can be read tells failed data from data still to come. `splitByAxes` gives `undefined` for an input whose data failed, as for one whose data is still to come; a block that reads `getData()` or calls `splitByAxes` asks `hasDataError()` to tell the user about the failure. The error is found by the read the table already makes for its visible columns, so no column is read that was not read before, and `getDataStatus()` still does not read the data. New `getColumnDataState` tells ready, pending and failed data apart; `hasColumnData` behaves as before for data that did not fail.
  New `TreeNodeAccessor.getField(step)` gives a field with its error, `{ value?, error? }`, or `undefined` when the resource has no such field; `traverse` and `resolve` throw the error as before. It is backed by a new `getField` method of the render context, and `AccessorLike` requires it.
  New `requiresFieldErrors` block flag, set for every block the SDK builds: a block built with this SDK runs only in a desktop app whose middle layer offers the read, and an older one refuses it.

### Patch Changes

- Updated dependencies [bf22672]
  - @milaboratories/pl-model-common@1.61.0
  - @platforma-sdk/model@1.98.0
  - @milaboratories/columns-collection-driver@0.3.5
  - @milaboratories/pl-model-middle-layer@1.41.6
  - @milaboratories/pf-spec-driver@1.6.8
  - @milaboratories/pf-driver@1.9.26
  - @milaboratories/pl-client@3.28.5
  - @milaboratories/pl-crash-recorder@0.3.17
  - @milaboratories/pl-drivers@2.2.2
  - @platforma-sdk/block-tools@2.24.3
  - @milaboratories/pl-model-backend@1.4.61
  - @milaboratories/pl-errors@1.5.3
  - @milaboratories/pl-tree@1.18.16
  - @platforma-sdk/workflow-tengo@7.2.1

## 2.13.2

### Patch Changes

- @platforma-sdk/block-tools@2.24.2

## 2.13.1

### Patch Changes

- Updated dependencies [05edf8c]
  - @platforma-sdk/workflow-tengo@7.2.1

## 2.13.0

### Minor Changes

- fa8c091: New tools `create_project_from_template` and `list_templates`; a project from a template file in the middle layer.

  - `create_project_from_template` creates a project from a template file (`templatePath`, the `template-v1` YAML `export_project_template` writes) or from a template of the application's list (`templateId`), through the middle-layer calls the application's own Create Project from Template makes: `createProjectFromTemplateDocument` for a file, `createProjectFromTemplate` for a stored template. All or nothing: when any block cannot be created no project is left and the error names every entry (id, kind, reason). The result gives `projectId`, `label`, the blocks (`blockId`, `entryId`, `kind`, `label`, `blockPack`, `readiness`) and the import file handles of the params that do not resolve on this computer (a local file of another computer, a storage this connection lacks). Once the project is created the result always has its `projectId`: a step after the create that fails comes back as `blocksError`, `unresolvedFileHandlesError` or `announceError` with a `note`, not as an error.
  - `list_templates` lists the stored templates with their `templateId`, paged and narrowed by label.
  - New optional callback `templateBlockPackProvider`: where the blocks of a template come from, the application's registries. Without it, `create_project_from_template` creates nothing and says it is not available.
  - `MiddleLayer.createProjectFromTemplateDocument(document, label, provider, options)`: creates a project from a parsed template document, all or nothing. Every entry is resolved and prepared before the project exists; when the apply reports a problem or throws, the project it created is deleted again. `createProjectFromTemplate` (a stored template) now goes through it, so an apply that throws no longer leaves an empty project either.
  - `get_project_overview` gives each block's `readiness`, the same as `get_block_state` gives (it runs the model of each block on the page, a few milliseconds a block). When the page with whole readiness is over the result size limit, readiness messages are cut at 300 characters and `readinessClipped` is true.

## 2.12.0

### Minor Changes

- 6ed24dc: When the backend supports `templateInstall:v1`, it installs block workflows from a platform Blob: registry packs via `BlobImportExternal`, dev packs uploaded via `BlobUpload`. The client-side path stays as a deprecated fallback (also forced by MI_DISABLE_TEMPLATE_INSTALL).

### Patch Changes

- Updated dependencies [6ed24dc]
  - @milaboratories/pl-client@3.28.4
  - @milaboratories/pl-model-backend@1.4.60
  - @milaboratories/pl-drivers@2.2.1
  - @milaboratories/pl-errors@1.5.2
  - @milaboratories/pl-tree@1.18.15
  - @platforma-sdk/block-tools@2.24.1
  - @platforma-sdk/workflow-tengo@7.2.0

## 2.11.0

### Minor Changes

- 64a1de9: A block may declare `applyParams(data, params) → data` next to `templateParams`, its inverse: the block itself puts its kind's params onto live data and keeps what they do not describe.

  - @platforma-sdk/model: `BlockModelV3.applyParams((data, params) => data)`, typed by the kind's `Params` and the data model's data like `templateParams`. With it, data from params is `applyParams(defaults, params)`, `defaults` being the data model's default data (its `init` called without params), so template apply and creation with params run the block's own code; the data model's `init` is unchanged. The JSDoc states the two laws and shows a careful `applyParams` (list items matched by id, their files and view state kept); a shallow spread `({ ...data, ...params })` is usually wrong. New lifecycle callback `__pl_storage_applyParams` (`BlockStorageFacadeCallbacks.StorageApplyParams`): storage and params in, storage with the params applied out; the readable reference spelling is expanded and the kind's parser checks the params first, data at another version than the data model's current one is refused, plugins are kept. It is registered, and listed in the config's `blockLifecycleCallbacks`, only when the block declares `applyParams`; `BlockStorageFacadeHandles` now holds the callbacks every block registers, `BlockStorageFacadeOptionalHandles` the others. Blocks without `applyParams` behave as before.
  - pl-middle-layer: `BlockParamsModel.appliesParams` and `BlockParamsModel.applyParams(data, params)` run the callback in the VM and give the data with its version; nothing is written. `ProjectHelper.applyParamsInVM`.
  - pl-mcp-server: `set_block_params` on a block that declares `applyParams` writes `applyParams(current data, new params)` instead of the three-way merge, and refuses, with nothing changed, when the result does not give back the params the new params alone give (the block's `applyParams` does not give its params back). Other blocks keep the merge.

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

- 6a06842: Block readiness without changing the stored project.

  - `Project.getBlockReadiness(blockId)`: a lazy computable of what keeps a block on model API version 2 from running or from being staged: the args derivation (`runnable`, `blocked` with the issues of `argsIssues()`, or `absent` with the message of `args()`), the prerun args derivation (`staged`, `skipped`, `blocked`, `failed`, with the issues and the model's message), and the references in the args to blocks the project does not have or that are not above the block. It takes the block id as `BlockId` (pl-model-common), and the references name their blocks as `BlockId`.
  - `DerivedArgs` carries every issue found (`issues`, warnings included); new `parsePrerunArgsDeriveResult` and `ProjectHelper.derivePrerunArgsDetailedFromStorage` (`derivePrerunArgsFromStorage` is now a wrapper of it).
  - Args derivations run from the compiled bytecode cache that block outputs already use: a readiness check of a real block takes about 9 ms instead of about 60 ms, and every write of block storage gets faster the same way.

- f7f60e5: `Project.getPoolColumns(query)` returns a computable of the project's result-pool columns (new `PoolColumn`, `PoolColumns`, `PoolColumnsQuery`): column id, ref, export name, producing block (`BlockId`) and spec, no data. It lists the pool as `query.viewAs` sees it, or as the last block does (every block's columns), through the `ColumnsCollection` driver and its `"result_pool"` source, filtered by the `include` / `exclude` selectors of `ColumnsCollection.filter`. With `anchors` (and `mode`, `maxHops`) it discovers from those columns as `ColumnsCollection.discover` does. `PoolColumn.columnId` is a `ColumnUniversalId`, kept as the driver gives it: a discovered id lists with its reconstructed spec and its linker ids in `path`, and `ref` is set only on a column whose id is its `GlobalPObjectId`. Nothing is computed before the value is asked for.

  `Project.getPoolColumnsById(ids, viewAs?)` looks pool columns up by id, so it also finds a column the listing leaves out for having the spec of another. `Project.createPoolFrame(ids)` builds a PFrame over pool columns, to read their values; a column that is unknown, without data, not ready or failed, or whose id filters an axis, is refused, and nothing is built.

- 7e5ac29: `Project.createPoolTable(def)` returns a computable of a table built by the PFrame driver from a `PTableDefV2<ColumnUniversalId>` whose columns are pool column ids (those `getPoolColumns` lists, discovered, filtered and overridden ids included), resolved as a block model's `createPTableV2` resolves them, with no block involved. The query of a rich id is built on the host the way the sdk/model recipes build it, with the qualifications `createPTableDefV3` gives a discovered column (new `richColumnQuery`, `richColumnReferences` and `richTableDef`). A column whose leaf, or a linker it reads, is unknown, or whose data is missing, still being calculated or failed, is refused (new `PoolTable`, `PoolTableRefusal`, `PoolTableIssue`) and nothing is built, where a block would get an empty column. The table is released by the computable's `resetState()`.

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
- Updated dependencies [9cc9fd8]
- Updated dependencies [1dc83a7]
- Updated dependencies [634dcbf]
- Updated dependencies [c6a4ba7]
- Updated dependencies [337792c]
  - @platforma-sdk/model@1.97.0
  - @platforma-sdk/block-tools@2.24.0
  - @milaboratories/pl-drivers@2.2.0
  - @milaboratories/pl-client@3.28.3
  - @milaboratories/pl-model-backend@1.4.59
  - @milaboratories/columns-collection-driver@0.3.4
  - @milaboratories/pl-model-common@1.60.0
  - @milaboratories/pl-model-middle-layer@1.41.5
  - @milaboratories/pf-spec-driver@1.6.7
  - @milaboratories/computable@2.9.10
  - @milaboratories/pf-driver@1.9.25
  - @milaboratories/pl-crash-recorder@0.3.16
  - @milaboratories/pl-errors@1.5.1
  - @milaboratories/pl-http@1.2.7
  - @milaboratories/pl-tree@1.18.14
  - @milaboratories/ts-helpers@1.9.1
  - @milaboratories/helpers@1.14.7
  - @platforma-sdk/workflow-tengo@7.2.0

## 2.10.1

### Patch Changes

- f8700df: Registry v2 and local dev block packs are prepared without parsing the workflow; it is loaded when the template is cached. block-tools adds `RegistryV2Reader.getManifest`.
- Updated dependencies [f8700df]
  - @platforma-sdk/block-tools@2.23.0

## 2.10.0

### Minor Changes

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
  - @milaboratories/pl-model-middle-layer@1.41.5
  - @milaboratories/pf-driver@1.9.25
  - @platforma-sdk/model@1.96.4
  - @platforma-sdk/block-tools@2.22.6
  - @milaboratories/pf-spec-driver@1.6.7

## 2.9.1

### Patch Changes

- Updated dependencies [1b914cb]
  - @platforma-sdk/workflow-tengo@7.2.0

## 2.9.0

### Minor Changes

- d71bf58: MCP: create a block from initialization params.

  - `add_block` takes `params` (the initialization params of the block's kind), `blockIds` (ids used inside the params mapped to block ids of the project) and `before`, and accepts a block kind reference as `spec`. It adds only blocks on the current block API; a refused block creates nothing. The record-typed arguments `params` and `blockIds` carry `propertyNames: {"type":"string"}` in their advertised schema.
  - New tool `get_block_params` returns a block's configuration as its kind's initialization params.
  - `Project.addBlock` takes `AddBlockOps` (`init`, `requireModelAPIVersion`); new `Project.getBlockInitializationParams`. Both take block ids as `BlockId` (pl-model-common): `init.blockIds` maps to `BlockId` values.
  - New error `BlockInitParamsRejectedError`.

### Patch Changes

- Updated dependencies [d71bf58]
  - @milaboratories/pl-errors@1.5.0
  - @milaboratories/pl-tree@1.18.13
  - @milaboratories/pl-drivers@2.1.4

## 2.8.10

### Patch Changes

- Updated dependencies [6829a2c]
  - @milaboratories/pl-model-common@1.60.0
  - @milaboratories/columns-collection-driver@0.3.4
  - @milaboratories/pl-model-middle-layer@1.41.4
  - @milaboratories/pf-spec-driver@1.6.6
  - @milaboratories/pf-driver@1.9.24
  - @milaboratories/pl-client@3.28.2
  - @milaboratories/pl-crash-recorder@0.3.16
  - @milaboratories/pl-drivers@2.1.3
  - @platforma-sdk/model@1.96.1
  - @platforma-sdk/block-tools@2.22.5
  - @milaboratories/pl-model-backend@1.4.58
  - @milaboratories/pl-errors@1.4.73
  - @milaboratories/pl-tree@1.18.12
  - @platforma-sdk/workflow-tengo@7.1.0

## 2.8.9

### Patch Changes

- Updated dependencies [0f8e73f]
  - @milaboratories/pl-model-common@1.59.0
  - @platforma-sdk/model@1.95.0
  - @platforma-sdk/workflow-tengo@7.1.0
  - @milaboratories/columns-collection-driver@0.3.3
  - @milaboratories/pl-model-middle-layer@1.41.3
  - @milaboratories/pf-spec-driver@1.6.5
  - @milaboratories/pf-driver@1.9.23
  - @milaboratories/pl-client@3.28.1
  - @milaboratories/pl-crash-recorder@0.3.15
  - @milaboratories/pl-drivers@2.1.2
  - @platforma-sdk/block-tools@2.22.4
  - @milaboratories/pl-model-backend@1.4.57
  - @milaboratories/pl-errors@1.4.72
  - @milaboratories/pl-tree@1.18.11

## 2.8.8

### Patch Changes

- Updated dependencies [2bcfded]
  - @milaboratories/pl-client@3.28.0
  - @milaboratories/pl-model-backend@1.4.56
  - @milaboratories/pl-drivers@2.1.1
  - @milaboratories/pl-errors@1.4.71
  - @milaboratories/pl-tree@1.18.10
  - @platforma-sdk/block-tools@2.22.3
  - @platforma-sdk/workflow-tengo@7.0.0

## 2.8.7

### Patch Changes

- 8e66bd2: `createPFrame` registers a column passed by an overridden id with the spec that id describes, not the bare leaf spec. A PFrame has no query nodes to apply the overrides with, so two overridden views of one column used to register with identical specs. Ids carrying an axis filter keep the leaf spec, since the frame cannot slice the data to match. `createPTable` and `createPTableV2` are unchanged.

## 2.8.6

### Patch Changes

- Updated dependencies [a8e8cbd]
- Updated dependencies [25f446f]
- Updated dependencies [b511609]
  - @milaboratories/pl-drivers@2.1.0
  - @milaboratories/pl-model-common@1.58.0
  - @platforma-sdk/model@1.94.0
  - @platforma-sdk/workflow-tengo@7.0.0
  - @milaboratories/columns-collection-driver@0.3.2
  - @milaboratories/pl-model-middle-layer@1.41.2
  - @milaboratories/pf-spec-driver@1.6.4
  - @milaboratories/pf-driver@1.9.22
  - @milaboratories/pl-client@3.27.2
  - @milaboratories/pl-crash-recorder@0.3.14
  - @platforma-sdk/block-tools@2.22.2
  - @milaboratories/pl-model-backend@1.4.55
  - @milaboratories/pl-errors@1.4.70
  - @milaboratories/pl-tree@1.18.9

## 2.8.5

### Patch Changes

- Updated dependencies [1eb87ab]
  - @milaboratories/pl-drivers@2.0.10

## 2.8.4

### Patch Changes

- Updated dependencies [de76be5]
- Updated dependencies [067b04b]
  - @platforma-sdk/model@1.92.0
  - @milaboratories/pl-model-common@1.57.0
  - @platforma-sdk/workflow-tengo@6.25.0
  - @milaboratories/columns-collection-driver@0.3.1
  - @milaboratories/pl-model-middle-layer@1.41.1
  - @milaboratories/pf-spec-driver@1.6.3
  - @milaboratories/pf-driver@1.9.21
  - @milaboratories/pl-client@3.27.1
  - @milaboratories/pl-crash-recorder@0.3.13
  - @milaboratories/pl-drivers@2.0.9
  - @platforma-sdk/block-tools@2.22.1
  - @milaboratories/pl-model-backend@1.4.54
  - @milaboratories/pl-errors@1.4.69
  - @milaboratories/pl-tree@1.18.8

## 2.8.3

### Patch Changes

- Updated dependencies [976564c]
  - @platforma-sdk/model@1.91.0

## 2.8.2

### Patch Changes

- Updated dependencies [ad33d78]
  - @platforma-sdk/block-tools@2.22.0

## 2.8.1

### Patch Changes

- Updated dependencies [f3ba2b0]
  - @platforma-sdk/block-tools@2.21.0

## 2.8.0

### Minor Changes

- 26adc15: `BlockStatusSummary.usage`: the peak CPU and RAM of the block's jobs and what they were granted, summed over the runner's `exec/telemetry` readings. Absent until a job reports; only the k8s runner does.

### Patch Changes

- Updated dependencies [26adc15]
  - @milaboratories/pl-model-middle-layer@1.41.0
  - @milaboratories/pf-driver@1.9.20
  - @platforma-sdk/model@1.90.20
  - @platforma-sdk/block-tools@2.20.6
  - @milaboratories/pf-spec-driver@1.6.2

## 2.7.12

### Patch Changes

- Updated dependencies [3c6a385]
  - @platforma-sdk/workflow-tengo@6.24.3

## 2.7.11

### Patch Changes

- Updated dependencies [6d44297]
  - @platforma-sdk/block-tools@2.20.5

## 2.7.10

### Patch Changes

- 392eabe: The root action context of a block run carries the project resource id (`project-id`) in its baggage, so the backend can tell which project a job belongs to

## 2.7.9

### Patch Changes

- 07a5ecd: Take the quickjs-emscripten fork from npm.platforma.bio as `@milaboratories-poc/quickjs-emscripten`, replacing the GitHub release URL that pnpm 12 refuses as a subdependency. Consumers map the `@milaboratories-poc` scope to https://npm.platforma.bio/ in their `.npmrc`.

## 2.7.8

### Patch Changes

- Updated dependencies [8515c5b]
  - @platforma-sdk/workflow-tengo@6.24.2

## 2.7.7

### Patch Changes

- Updated dependencies [02dc91f]
  - @platforma-sdk/workflow-tengo@6.24.1

## 2.7.6

### Patch Changes

- 70671c3: Compile each block's model bundle to QuickJS bytecode once and reuse it across the contexts that render the block's lambdas, instead of parsing the bundle per lambda. Needs the bytecode API added in quickjs-emscripten 0.32.1-bytecode.1.

## 2.7.5

### Patch Changes

- Updated dependencies [3bc40f8]
- Updated dependencies [a992704]
  - @platforma-sdk/workflow-tengo@6.24.0

## 2.7.4

### Patch Changes

- Updated dependencies [30071dc]
  - @milaboratories/pl-client@3.27.0
  - @milaboratories/pl-model-backend@1.4.53
  - @milaboratories/pl-drivers@2.0.8
  - @milaboratories/pl-errors@1.4.68
  - @milaboratories/pl-tree@1.18.7
  - @platforma-sdk/block-tools@2.20.4
  - @platforma-sdk/workflow-tengo@6.23.0

## 2.7.3

### Patch Changes

- Updated dependencies [863d3f0]
  - @platforma-sdk/workflow-tengo@6.23.0

## 2.7.2

### Patch Changes

- Updated dependencies [3a7d90c]
  - @platforma-sdk/workflow-tengo@6.22.5

## 2.7.1

### Patch Changes

- c1869c8: Update undici to 7.30.2, which fixes six security advisories in the cache and redirect interceptors and in Subresource Integrity checks. The `undici` dependency range is now `~7.30.2`.
- c1869c8: Update pframes-rs-node, pframes-rs-wasip2 and polars-pf to 1.3.1. pframes-rs-node and polars-pf get fixes for security advisories in the Rust crates arrow, parquet, rustix and zstd. pframes-rs-wasip2 has no functional change. polars-pf also gets the spec engine changes of pframes-rs 1.3.0 (reverse linker traversal, an axis mapping underflow fix), which pframes-rs-wasip2 already has. Bump runenv-python-3 to 1.16.2, which bundles polars-pf 1.3.1 for ptabler.
- Updated dependencies [c1869c8]
- Updated dependencies [c1869c8]
  - @milaboratories/pl-client@3.26.1
  - @milaboratories/pl-drivers@2.0.7
  - @milaboratories/pl-http@1.2.7
  - @platforma-sdk/block-tools@2.20.3
  - @milaboratories/pf-driver@1.9.19
  - @platforma-sdk/workflow-tengo@6.22.4
  - @milaboratories/pl-model-backend@1.4.52
  - @milaboratories/pl-errors@1.4.67
  - @milaboratories/pl-tree@1.18.6
  - @milaboratories/pf-spec-driver@1.6.1
  - @platforma-sdk/model@1.90.2

## 2.7.0

### Minor Changes

- 8cc6580: Support user listing that the server controls per client role (`userListing:v2`).

  - pl-client: `PlClient.canListUsers` tells if the authenticated user can list users. On a `userListing:v2` backend it reads `GetSessionInfo.can_list_users`; on a `userListing:v1` backend it is true. `GetSessionInfo` responses carry `canListUsers`.
  - pl-client: the protocol definitions are synced with the backend. `MaintenanceAPI_Ping_Response.requiredCapabilities` is renamed to `requiredClientCapabilities`, as in the backend proto.
  - pl-middle-layer: `MiddleLayer.userListingAvailable` selects the recipient picker or paste-a-login UI.
  - pl-cli: `admin user-list` tells clearly when the server does not let the user list users.

### Patch Changes

- Updated dependencies [8cc6580]
  - @milaboratories/pl-client@3.26.0
  - @milaboratories/pl-model-backend@1.4.51
  - @milaboratories/pl-drivers@2.0.6
  - @milaboratories/pl-errors@1.4.66
  - @milaboratories/pl-tree@1.18.5
  - @platforma-sdk/block-tools@2.20.2
  - @platforma-sdk/workflow-tengo@6.22.3

## 2.6.4

### Patch Changes

- Updated dependencies [fda52f0]
  - @milaboratories/pl-client@3.25.0
  - @milaboratories/pl-model-backend@1.4.50
  - @milaboratories/pl-drivers@2.0.5
  - @milaboratories/pl-errors@1.4.65
  - @milaboratories/pl-tree@1.18.4
  - @platforma-sdk/block-tools@2.20.1
  - @platforma-sdk/workflow-tengo@6.22.3

## 2.6.3

### Patch Changes

- Updated dependencies [7ff7219]
  - @platforma-sdk/block-tools@2.20.0

## 2.6.2

### Patch Changes

- Updated dependencies [41cdddf]
  - @milaboratories/pl-client@3.24.0
  - @milaboratories/pl-model-backend@1.4.49
  - @milaboratories/pl-drivers@2.0.4
  - @milaboratories/pl-errors@1.4.64
  - @milaboratories/pl-tree@1.18.3
  - @platforma-sdk/block-tools@2.19.4
  - @platforma-sdk/workflow-tengo@6.22.3

## 2.6.1

### Patch Changes

- Updated dependencies [fd21724]
  - @platforma-sdk/model@1.90.2

## 2.6.0

### Minor Changes

- af78d3a: Fix a memory leak on the gRPC wire: every transaction and request that got a long-lived `abortSignal` stayed in memory until that signal aborted. The project refresh loop and the tree synchronization pass such a signal since pl-client 3.21.1, so an idle middle layer grew by about 14 kB of heap plus the size of the response per transaction.

  - `PlClient` transactions listen to `ops.abortSignal` themselves and stop listening when the transaction ends. An abort still ends a running transaction at once.
  - `listUserResources`, `ClientLogs.lastLines`, `ClientLogs.readText`, `ClientProgress.getStatus`, and the download URL request detach from the caller's signal when the request ends.
  - The download URL request honors its abort signal on the REST wire too.
  - `LLPlClient.createTx` throws the abort reason when `ops.abortSignal` is already aborted.
  - **BREAKING:** pl-client now needs Node 24 at runtime, as its `engines` field already says: `withCallAbortSignal` uses `DisposableStack`. On Node 22 the wrapped requests throw `ReferenceError: DisposableStack is not defined`. A block whose CI runs Node 22 or older must move to Node 24 before it takes this version of `@platforma-sdk/test`.
  - **BREAKING:** `callAbortSignal` is removed: the signal it returned stayed in memory in the same way. Use the new `withCallAbortSignal`. pl-middle-layer re-exports pl-client, and `@platforma-sdk/test` re-exports pl-middle-layer as `ML`, so the same applies to both.

### Patch Changes

- Updated dependencies [af78d3a]
  - @milaboratories/pl-client@3.23.0
  - @milaboratories/pl-drivers@2.0.3
  - @milaboratories/pl-tree@1.18.2
  - @milaboratories/pl-model-backend@1.4.48
  - @milaboratories/pl-errors@1.4.63
  - @platforma-sdk/block-tools@2.19.3
  - @platforma-sdk/workflow-tengo@6.22.3

## 2.5.0

### Minor Changes

- 92cf16f: New `ColumnsCollection.discoverRoots`: find the columns the given ones hang off

  `discover` starts from anchors and walks linkers down to what they contain (anchored on `sample`, it reaches `cell`). There was no way to go the other way, from `cell` to the `sample`-level columns above it. `discoverRoots` takes the columns you have and returns the roots they hang off:

  ```ts
  const found = collection.discoverRoots({
    leaves: [cellRef],
    mode: "enrichment",
    maxHops: 4,
  });
  // found: Array<{ root: ColumnRecipe; leaf: ColumnRecipe; path: ColumnRecipe[] }>
  ```

  Each entry is exactly what `discover({ anchors: { r: root } })` would return for the leaf: `leaf` is the requested column as a discovered column carrying the linker path and qualifications, so the table is built from `root` as the anchor plus `leaf`, the same way as for any discovered column. `discover` is unchanged.

  The engine side is the new `discoverRoots` request of the spec frame (`PFrameSpecDriver.discoverRoots`), from milaboratory/pframes-rs#295.

### Patch Changes

- Updated dependencies [ec020f0]
- Updated dependencies [e628f46]
- Updated dependencies [92cf16f]
  - @platforma-sdk/block-tools@2.19.2
  - @platforma-sdk/workflow-tengo@6.22.3
  - @milaboratories/pl-model-common@1.56.0
  - @milaboratories/pl-model-middle-layer@1.40.0
  - @milaboratories/pf-spec-driver@1.6.0
  - @milaboratories/columns-collection-driver@0.3.0
  - @platforma-sdk/model@1.90.0
  - @milaboratories/pf-driver@1.9.18
  - @milaboratories/pl-client@3.22.2
  - @milaboratories/pl-crash-recorder@0.3.12
  - @milaboratories/pl-drivers@2.0.2
  - @milaboratories/pl-model-backend@1.4.47
  - @milaboratories/pl-errors@1.4.62
  - @milaboratories/pl-tree@1.18.1

## 2.4.2

### Patch Changes

- Updated dependencies [470744c]
  - @platforma-sdk/model@1.89.0

## 2.4.1

### Patch Changes

- Updated dependencies [b556b15]
  - @platforma-sdk/model@1.88.16

## 2.4.0

### Minor Changes

- 1bea6a2: Add `watchBlockStatusTree`: the live action-context tree of a block run with per-context state, readings and subtree counters plus the heaviest branches, built from the same per-context folds as the summary. A context's children are present only while it is expanded via `setBlockStatusTreeExpanded`.

### Patch Changes

- Updated dependencies [1bea6a2]
  - @milaboratories/pl-model-middle-layer@1.39.0
  - @milaboratories/pf-driver@1.9.17
  - @platforma-sdk/model@1.88.15
  - @platforma-sdk/block-tools@2.19.1
  - @milaboratories/pf-spec-driver@1.5.17

## 2.3.0

### Minor Changes

- 9aea514: `Project.watchBlockStatus()` folds a block's action-context tree into a live `BlockStatusSummary`, with the run's jobs counted per state as the backend reports it, one computable per context so a report re-reads only its own context, and the project tree prunes the action-context fields. `PlTreeNodeAccessor` gains `listKeyValuesAsString(prefix)` and `listFields()`.

### Patch Changes

- Updated dependencies [9aea514]
- Updated dependencies [5744a50]
- Updated dependencies [581be9f]
  - @milaboratories/pl-model-common@1.55.2
  - @milaboratories/pl-client@3.22.1
  - @milaboratories/pl-tree@1.18.0
  - @milaboratories/pl-model-middle-layer@1.38.0
  - @platforma-sdk/block-tools@2.19.0
  - @platforma-sdk/workflow-tengo@6.22.2
  - @milaboratories/columns-collection-driver@0.2.15
  - @milaboratories/pf-spec-driver@1.5.16
  - @milaboratories/pf-driver@1.9.16
  - @milaboratories/pl-crash-recorder@0.3.11
  - @milaboratories/pl-drivers@2.0.1
  - @platforma-sdk/model@1.88.14
  - @milaboratories/pl-model-backend@1.4.46
  - @milaboratories/pl-errors@1.4.61

## 2.2.0

### Minor Changes

- 82dd041: Rename `InstanceStats.availability` to `status` (type `InstanceStatsStatus`), and its "read" value to "ok".

### Patch Changes

- Updated dependencies [82dd041]
  - @milaboratories/pl-model-middle-layer@1.37.0
  - @milaboratories/pf-driver@1.9.15
  - @platforma-sdk/model@1.88.13
  - @platforma-sdk/block-tools@2.18.1
  - @milaboratories/pf-spec-driver@1.5.15

## 2.1.2

### Patch Changes

- Updated dependencies [187228d]
  - @platforma-sdk/block-tools@2.18.0

## 2.1.1

### Patch Changes

- Updated dependencies [c78669f]
  - @platforma-sdk/block-tools@2.17.9

## 2.1.0

### Minor Changes

- d3a7b19: The block subtitle now renders with the result pool, so `.subtitle()` can name the inputs a block reads (for example `ctx.resultPool.getPColumnSpecByRef(ref)`) without the UI caching that text in block data. The title stays args-only.

### Patch Changes

- Updated dependencies [d3a7b19]
  - @platforma-sdk/model@1.88.10

## 2.0.0

### Major Changes

- e40ccc1: Remove support for the Desktop App built-in backend. `@milaboratories/pl-deployments`, `@milaboratories/pl-config` and `@milaboratories/pl-healthcheck` are no longer published; `@milaboratories/pl-middle-layer` no longer re-exports `@milaboratories/pl-deployments`. The `localProjections` option is removed from the middle layer and driver kit options, `createDownloadClient` and `LsDriver.init` no longer take local projections, and `ClientDownload` no longer reads `storage://` URLs from the local disk: `LocalStorageProjection`, `parseLocalUrl`, `getFullPath`, `newLocalStorageIdsToRoot`, `WrongLocalFileUrl` and `UnknownStorageError` are gone. The LS driver always creates upload handles for local files and lists a data library with id `root` like any other. `pl-dev` keeps the default backend version in its own `pl-version`.

### Patch Changes

- Updated dependencies [e40ccc1]
  - @milaboratories/pl-drivers@2.0.0

## 1.77.0

### Minor Changes

- efac5cc: `MiddleLayer.instanceStats` reads the backend's instance statistics context (allocated CPU, RAM, GPUs and GPU memory out of capacity, running and queued jobs) every 10s, only when the backend advertises `instanceStats:v1`. `PlClient.listSharedResourcesByType` lists the resources of a type shared with the user.

### Patch Changes

- b278e85: Build on windows, iter 1. Technical release
- Updated dependencies [efac5cc]
- Updated dependencies [b278e85]
  - @milaboratories/pl-client@3.22.0
  - @milaboratories/pl-model-middle-layer@1.36.0
  - @milaboratories/columns-collection-driver@0.2.14
  - @milaboratories/pl-crash-recorder@0.3.10
  - @milaboratories/pf-spec-driver@1.5.14
  - @milaboratories/pl-deployments@3.0.26
  - @milaboratories/computable@2.9.10
  - @milaboratories/pl-drivers@1.16.43
  - @milaboratories/ts-helpers@1.9.1
  - @milaboratories/pf-driver@1.9.14
  - @milaboratories/pl-errors@1.4.60
  - @platforma-sdk/workflow-tengo@6.22.1
  - @milaboratories/pl-model-backend@1.4.45
  - @platforma-sdk/block-tools@2.17.8
  - @milaboratories/pl-model-common@1.55.1
  - @milaboratories/pl-http@1.2.6
  - @milaboratories/pl-tree@1.17.2
  - @milaboratories/helpers@1.14.7
  - @platforma-sdk/model@1.88.8
  - @milaboratories/resolve-helper@1.1.3

## 1.76.5

### Patch Changes

- 5adb3c8: Close the middle layer and its projects without waiting for request deadlines when the backend stops answering. Before, `MiddleLayer.close()` and `closeProject()` waited for running requests up to their deadlines (60 s for a project write, 300 s for a tree read).

  - `SynchronizedTreeState.terminate()` cancels the running tree read and discovery request.
  - `Project` close cancels the running project refresh and its wait for the project lock.
  - The upload driver's `terminate()` cancels the running upload status requests.
  - `PlClient` transactions stop waiting for their lock when their `abortSignal` fires.
  - `listUserResources` and `listSharedResourcesByType` take an `abortSignal`.
  - The upload status request now applies its timeout on the REST wire protocol too.
  - A cancelled request no longer leaves unhandled promise rejections or an uncaught "cannot resolve rejected" error behind. `PlTransaction` reads return their tracked promise, and the gRPC interceptor drops headers that arrive after a call ended.
  - A transaction whose open fails with an abort or a deadline no longer logs a warning; the caller still gets the error.

- 0692c00: `MiddleLayer.close()` now stops the logs drivers, so they no longer poll the backend after a disconnect.

  - `LogsDriver` is async-disposable, so the driver kit stops it on close.
  - Disposing `LogsStreamDriver` cancels its running log requests and its polling loop. A cancelled request ends quietly.
  - `ClientLogs.lastLines` and `readText` honor `options.abort`, on gRPC and REST.
  - `LogsStreamDriver` takes a `LogsStreamClient`: any object with the `lastLines` and `readText` methods of `ClientLogs`.
  - pl-client exports `callAbortSignal`, which gives one call an abort signal of its own.

- Updated dependencies [5adb3c8]
- Updated dependencies [f08961f]
- Updated dependencies [0692c00]
  - @milaboratories/pl-client@3.21.1
  - @milaboratories/pl-tree@1.17.1
  - @milaboratories/pl-drivers@1.16.42
  - @milaboratories/pl-model-backend@1.4.44
  - @milaboratories/pl-errors@1.4.59
  - @platforma-sdk/block-tools@2.17.7
  - @platforma-sdk/workflow-tengo@6.22.0

## 1.76.4

### Patch Changes

- Updated dependencies [daa13ed]
- Updated dependencies [bb23557]
  - @platforma-sdk/workflow-tengo@6.22.0

## 1.76.3

### Patch Changes

- Updated dependencies [fe4ff52]
  - @platforma-sdk/workflow-tengo@6.21.1

## 1.76.2

### Patch Changes

- Updated dependencies [f7d4c98]
- Updated dependencies [3ba694e]
  - @milaboratories/pl-client@3.21.0
  - @milaboratories/pl-tree@1.17.0
  - @platforma-sdk/workflow-tengo@6.21.0
  - @milaboratories/pl-model-backend@1.4.43
  - @milaboratories/pl-drivers@1.16.41
  - @milaboratories/pl-errors@1.4.58
  - @platforma-sdk/block-tools@2.17.6

## 1.76.1

### Patch Changes

- @platforma-sdk/block-tools@2.17.5

## 1.76.0

### Minor Changes

- f7a9989: Read the block action context tree. `Project.getBlockActionContext(blockId, mode)` returns the action context of a block render with its baggage, transitions, readings and child renders, read in one transaction. The MCP server exposes it as the `get_block_action_context` tool, cut to `maxDepth` levels and the latest `maxTransitions` per node, with `contextId` to read a subtree.
- 9089e12: Create the action context of a heavy block render. The middle layer creates an `ActionContext` resource with `name`, `block-pack`, `block-id` and a new random `run-id` in the transaction that creates the render, points the render's optional `actionContext` service field to it, and keeps it in the `prodActionContext`/`stagingActionContext` block fields, because the render is garbage collected once its outputs resolve. It does this only when the backend advertises `optionalFieldsInSchemas:v1`, so older backends are not affected. `PlTransaction.hasCapability` tells which capabilities the backend of a transaction advertises.

### Patch Changes

- Updated dependencies [9089e12]
  - @milaboratories/pl-client@3.20.0
  - @milaboratories/pl-model-backend@1.4.42
  - @milaboratories/pl-drivers@1.16.40
  - @milaboratories/pl-errors@1.4.57
  - @milaboratories/pl-tree@1.16.9
  - @platforma-sdk/block-tools@2.17.4
  - @platforma-sdk/workflow-tengo@6.20.0

## 1.75.0

### Minor Changes

- 9901322: Args issues: `BlockModelV3.argsIssues(({ args, data }) => ArgsIssue[])` finds what keeps a block from running, so `args()` can build args even from incomplete data instead of throwing. It is set after `.args()` and throws when called before it; setting `.args()` again drops it. It is called after `args()`, with its result and the block data.
  `BlockModelV3.prerunArgsIssues(({ prerunArgs, data }) => ArgsIssue[])` does the same for staging. It is set after `.prerunArgs()` and throws when called before it, `.args()` alone included; setting `.prerunArgs()` again drops it. It is called after `prerunArgs()`, with its result and the block data, and not when `prerunArgs()` returned `undefined`, which skips staging as before. `prerunArgs` is typed by what `.prerunArgs()` returns: `.prerunArgs()` is now generic in its return type, and `BlockModelV3` has a trailing `PrerunArgs` type parameter, `unknown` by default.
  `ArgsIssue` is `{ severity: "error" | "warning"; message: string }`, in `@milaboratories/pl-model-common` with `parseArgsIssue` and `parseArgsIssues` for values of unknown origin; any severity other than `"warning"` is read as an error. An error of `argsIssues` blocks Run, an error of `prerunArgsIssues` skips staging; a warning does neither. A throw from either, or a result that is not a list of issues, counts as one error carrying the thrown or parser message. A throw from `args()` or `prerunArgs()` keeps its meaning: no args, no staging.
  The `__pl_args_derive` callback returns `{ value: args, issues }` when nothing blocks the run, `issues` being the warnings; `{ error, args, issues }` when `argsIssues` found errors, `error` joining their messages with "; "; and `{ error }`, as before, when `args()` threw.
  The `__pl_prerunArgs_derive` callback returns `{ value: prerunArgs, issues }` to stage, `issues` being the warnings; `{ error, issues }` when errors were found, `error` joining their messages; and `{ error }`, as before, when the lambda building the prerun args threw. A block with its own `.prerunArgs()` is checked by its `prerunArgsIssues`, and its `argsIssues` is not consulted. A block without its own `.prerunArgs()` is staged with its args only while its `argsIssues` finds no errors in them.
  A block without `argsIssues` and `prerunArgsIssues` derives the same args and prerun args as before; the results only carry an extra `issues: []`.
  The middle layer stores the block's args in `currentArgs` whenever `args()` produced them, and with every args it derives for a block with model API version 2, the errors `argsIssues` found in them in the block's `inputsValid` project field, as `{ argsFingerprint, errors }`: `errors` is the list of error issues, empty when the block may run, `argsFingerprint` the SHA-256 of the canonical JSON of the args they were found in. The field exists while the block has args, is rewritten only when its content changes, is duplicated with the block and deleted with it, and is deleted when a block pack update moves the block to model API version 1. A field that is missing, cannot be read, or whose fingerprint does not match the current args — a project saved before this middle layer, or args written by a middle layer that does not know the field — records no errors, so the block is runnable as before: such a middle layer refuses every block whose `argsIssues` could find errors, and the field is neither derived again nor rewritten on its account. A block with args errors is not runnable: its `inputsValid` in the project overview is false, so its Run is disabled, and rendering its production throws, as it does for a block without args. Its dependent blocks may not run while it needs to run itself; a block whose results are up to date keeps feeding them. Other blocks keep the earlier rule: a block that is not valid — one with model API version 1 whose `inputsValid` is false, or one whose code cannot run here — keeps every block below it from running. Errors of `prerunArgsIssues` are not stored: they leave the block without `currentPrerunArgs`, which skips its staging, as a failed derivation does.
  A block whose model has no `argsIssues`, or was built with an earlier SDK, behaves as before: args that `args()` returns are runnable, and a throw leaves it without args and not runnable; with model API version 2, its `inputsValid` field holds no errors. A middle layer that knows args issues reads the results of older models the same as before.
  The SDK sets the new `requiresArgsIssues` feature flag (`BlockCodeKnownFeatureFlags`) on every block it builds, as it does `requiresModelAPIVersion`. A block built with this SDK therefore requires an app whose middle layer supports args issues, which registers `requiresArgsIssues` among its runtime capabilities: an older desktop app refuses the block, since it would take incomplete args as runnable and run them.
  Older middle layers read only `error` and `value` of both derive results, so a block without the flag whose prerun args have errors is not staged there, as with a throwing `prerunArgs()`.
  Model outputs, sections, titles and other lambdas that read `ctx.args` now see the incomplete args of a block that uses `argsIssues`, where before they saw none.
- 8d28bcd: Column value references: `ColumnValueId` names one value of a column a block picked, and template relocation repoints the producer block inside it. The value is always a string: a value of a number column is its decimal string (`String(cell)`), so the same value picked from a number cell and from a text cell is the same id, and ids compare with `===`. `createColumnValueId` refuses a value that is not a string, and an id whose value is not a string is not a `ColumnValueId`.
  A value picker is made like a data table, in two halves. The model gives `createColumnValueOptions({ valueColumn, labelColumn? }, { ctx? })` as an output — each column an id, a column or a recipe — a frame holding the value column and the label column, `resolving` while either is, `absent` once the value column is gone (a gone label column leaves the values to label themselves), each with the value column it was made for. The UI reads it through the frame, so a column of any storage format can be picked from: `readColumnValueOptions(model)` gives the distinct non-missing values as `{ value: ColumnValueId, label }` options in natural order of labels, each labelled by the label column in its row or by itself (`deriveColumnValueOptions`, `deriveLabelledColumnValueOptions`). In Vue, as with a table, the output reaches the dropdown through settings: `usePlColumnValueSettings({ source, valueColumn })` makes them out of the output and the column picked now — `none`, `pending` until the output is computed for that pick, `absent`, or `present` — and `<PlColumnValueDropdown>` and `<PlColumnValueDropdownMulti>` take them as `settings`: `PlDropdown` and `PlDropdownMulti` over the values, loading until they are read and telling why a column offers none; `exclude` leaves out values, and other attributes and the slots go to the dropdown.
  `columnValueLabel(picked)` names a picked value to the user: the value a column value id picks, or the string as is when it is not such an id.
  In workflows, `workflow.column-value` reads such ids back into plain values, always strings: `valueOf` for one id, `valuesOf` for an array of them.
  The middle layer computes the column links of each block: `dependencies` — outputs of other blocks the block's args reference: its current args, else those of its last run — and `dependents` — blocks whose args reference the block's outputs. They reach the app and the block UI as `columnLinks` of the block state (`BlockStateInternalV3`, `BlockStateV3`): `BlockColumnLinks` with `blockId`, the block they are of, the two sides as lists of `ColumnLink` — the referenced block output (`producer`), the block holding the reference (`holderBlockId`), the column id, the picked values, the check and the column label — and `labels` of the other blocks they name; `undefined` while they are not computed, and in app versions that do not compute them. They are computed only for blocks whose model declares the `supportsColumnLinks` feature flag, which `BlockModelV3` sets, so blocks built with an earlier SDK add no work. Each block's links are computed on their own: its dependencies read its args and the last runs of the blocks they reference; its dependents read the args of every block below it — those of its last run for a block without current args — and its own last run. So a run of a block recomputes its dependents and the dependencies of the blocks that reference it — and, while it has no current args, the dependents of every block above it; an edit of a block's args recomputes its own dependencies and the dependents of every block above it, whether it references them or not. Each reference carries the picked values and a `LinkCheck`, read the same on both sides, checked against what the producer's last run exports: whether the column is exported and whether it holds the picked values. A reference to a block that has no last run is `notRun`: the block has to be run first. A reference to a block whose last run is still rendering its results is `pending`; one whose last run failed to render them is `unavailable`. A reference to an output its producer does not export is `unavailable`: among `dependents`, the dependent block cannot run against it. A reference to a block that is not above the block holding it is `unavailable` too. A column counts as exported once its spec is in the producer's last run; picked values are checked against those its `pl7.app/discreteValues` annotation lists, else against its data. A reference whose column values cannot be read is `unreadable`; one whose column lacks picked values is `missingValues`, with the values it lacks. Each reference carries the column's label: the exported column's, or, when the producer's last run does not export it, that of the column the producer prepares before it is run; the status is still judged by the last run alone. The middle layer labels the blocks by their titles, the names the project shows.
  `PlBlockDependencies` turns column links into the alerts shown above a block, one per side, for the links that need attention: an error when an output this block uses is unavailable or lacks picked values; a warning, noting that the links are checked against this block's last run, with advice to add the missing data and run the block or reconfigure those blocks, when blocks using this block's outputs use an output it does not export or pick values it lacks; a block that has not been run yet provides no output, so links to it raise these alerts as to an output that is not provided. Columns are named by their label; output names are shown only as hints. Outputs of one block that are not exported and have no known label share one alert line ("uses 2 outputs this block does not export"). Value pickers tell, from the same links, which block was to provide a missing column or column value and what went wrong, or, when its column is provided while other inputs of the block are not, that it waits for them: the options of one input may be made from another. `computeDependencies` and `computeDependents` are in `@milaboratories/pl-model-common`; turning links into alerts and picker tooltips stays inside `@platforma-sdk/ui-vue`.
  `PlBlockDependencies` (`<PlBlockDependencies />`) shows those alerts in a block UI that places it, from the column links the app provides, and nothing when it provides none; each other block is named by `PlBlockName`. The reader can fold the warning about blocks using this block's outputs to its title by clicking the title, which then counts the blocks ("2 blocks"); the fold is the reader's own, kept in the browser storage under the block id, and a folded warning is marked "Updated" once it says something else than when it was folded. The error about this block's own inputs does not fold. `PlAlert` takes a `label` slot in place of the `label` text, and leaves out the text area when given no text.
  `PlBlockName` (`<PlBlockName :block-id="id" :name="label" />`) shows the name of another block of the project: a link opening that block when the app can open blocks, and plain text otherwise.
  Block UIs can ask the app to open another block of the same project: `PlatformaV3` has an optional `openBlock(blockId)`, absent in app versions that cannot do it; in Vue, `useOpenBlock()` returns a function opening a block by id, or `undefined` when the app cannot.
  `PlDropdown` and `PlDropdownMulti` show a selected column value id by the value it picks: as is while the options load, and as "<value> — not available" when the options lack it, unless `missingValueLabel` is given.
  `PlValueLabel` (`<PlValueLabel :value="item" :options="options" />`) shows a selected value as text the way a dropdown does: by its option's label, a column value id by the value it picks, and a value the options lack as not available, in error color.
  `PlDropdown`, `PlDropdownMulti`, `PlDropdownRef`, `PlDropdownMultiRef` and `PlValueLabel` take `missingValueTooltip`, a tooltip explaining a selected value missing from the options, and `missingValueLabel`, the text shown in its place: each one text for every such value, or a function giving it — the tooltip content — per value, `undefined` when there is nothing to tell. The ones `@platforma-sdk/ui-vue` exports pass both themselves when the app provides column links, for a missing column — selected by id or by ref — and a missing column value: the tooltip names the block that was to provide the column, as a link to it, and what went wrong — it does not provide the column (a block that has not been run yet provides none), the column lacks the value, or the block is still computing it; when the column is provided while other inputs of the block are not, the tooltip says it waits for them. The value is shown by the picked value, or by the label of a column selected as a whole: alone while it waits, as "<name> — not available" otherwise.
  `PlDatasetSelector` explains a selected dataset or filter the options lack the same way, by the column it selects: the dataset first, then its filter.
  `PlDropdownRef` and `PlDropdownMultiRef` show a missing value as "Value not available", like the other dropdowns, instead of "Upstream value removed".
  Inside a `PlTooltip`, `--txt-link` is the tooltip link color, so links drawn with it — `PlBlockName` among them — read on the dark tooltip background like the tooltip's own links.

### Patch Changes

- Updated dependencies [9901322]
- Updated dependencies [8d28bcd]
  - @milaboratories/pl-model-common@1.55.0
  - @platforma-sdk/model@1.88.0
  - @platforma-sdk/workflow-tengo@6.20.0
  - @milaboratories/pl-model-middle-layer@1.35.0
  - @milaboratories/columns-collection-driver@0.2.13
  - @milaboratories/pf-spec-driver@1.5.13
  - @milaboratories/pf-driver@1.9.13
  - @milaboratories/pl-client@3.19.4
  - @milaboratories/pl-crash-recorder@0.3.9
  - @milaboratories/pl-deployments@3.0.25
  - @milaboratories/pl-drivers@1.16.39
  - @platforma-sdk/block-tools@2.17.3
  - @milaboratories/pl-model-backend@1.4.41
  - @milaboratories/pl-errors@1.4.56
  - @milaboratories/pl-tree@1.16.8

## 1.74.19

### Patch Changes

- Updated dependencies [c40e26d]
  - @platforma-sdk/workflow-tengo@6.19.0

## 1.74.18

### Patch Changes

- Updated dependencies [e813654]
  - @platforma-sdk/model@1.87.0

## 1.74.17

### Patch Changes

- Updated dependencies [6a0d1d0]
  - @platforma-sdk/block-tools@2.17.2

## 1.74.16

### Patch Changes

- c8a246e: Make `MiddleLayer.init` issue its round trips concurrently: the init transaction's field reads, the six initial tree loads and the driver kit setup. Connecting to a remote backend at ~140 ms RTT drops from ~2.5 s to ~0.57 s.

## 1.74.15

### Patch Changes

- Updated dependencies [eff75ea]
  - @platforma-sdk/workflow-tengo@6.18.0

## 1.74.14

### Patch Changes

- 9cff344: `ColumnsCollection` holds columns only: its driver lists an id only once it has read a column spec for it, so it skips ids whose spec is not readable in the current render and exports that are not columns, such as the `kind: "File"` library of MiXCR Clonotyping. `AccessorColumnsProvider`, `ResultPoolColumnsProvider` and `buildDatasetOptions` skip them too. For such an export, `Column(id)`, `DataColumn.fromId`, `DataColumn.fromPlRef` and `DataColumn.fromAccessor` throw `ColumnAbsentError`; the status getters still report `present`, since status tells only whether the spec is readable. The driver ships with the desktop app; the rest reaches a block when it is rebuilt with this SDK. `ColumnsCollectionDriverHost.resolveSpec` now returns any `PObjectSpec`, and `ColumnsCollectionDriver.isEmpty` takes the host.
- Updated dependencies [9cff344]
  - @milaboratories/pl-model-common@1.54.2
  - @milaboratories/columns-collection-driver@0.2.12
  - @platforma-sdk/model@1.86.5
  - @milaboratories/pl-model-middle-layer@1.34.6
  - @milaboratories/pf-spec-driver@1.5.12
  - @milaboratories/pf-driver@1.9.12
  - @milaboratories/pl-client@3.19.3
  - @milaboratories/pl-crash-recorder@0.3.8
  - @milaboratories/pl-deployments@3.0.24
  - @milaboratories/pl-drivers@1.16.38
  - @platforma-sdk/block-tools@2.17.1
  - @milaboratories/pl-model-backend@1.4.40
  - @milaboratories/pl-errors@1.4.55
  - @milaboratories/pl-tree@1.16.7
  - @platforma-sdk/workflow-tengo@6.17.3

## 1.74.13

### Patch Changes

- Updated dependencies [1cb516a]
  - @platforma-sdk/workflow-tengo@6.17.3

## 1.74.12

### Patch Changes

- 91af6ad: Update dependencies with security advisories: undici 7.30, @grpc/grpc-js 1.14.6, @modelcontextprotocol/sdk 1.32, AWS SDK 3.1157, tar 7.5, tar-fs 3.1, yaml 2.9, vue 3.5.44, vite 8.3, vitest 4.1.12.
- 4cc1e4e: Require Node 24 (`engines.node` `>=24`).
- 79f8dbc: Update pframes-rs-node, pframes-rs-wasip2 and polars-pf to 1.2.0. JsonPartitioned parts are sorted by axes on read, so a part written in another key order no longer gives wrong join rows. Same-axes outer joins no longer re-sort. pframes-rs-node requires Node 24. Bump runenv-python-3 to 1.16.1, which bundles polars-pf 1.2.0 for ptabler.
- 615bd8c: Replace `decompress` (path traversal advisories, no fixed release) with `yauzl` for zip archives and `tar` for the block boilerplate. Zip extraction now fails on entries and symlinks that lead outside the target folder, on entries written through a symlink, and on duplicate entries.
- Updated dependencies [39a9676]
- Updated dependencies [91af6ad]
- Updated dependencies [089402e]
- Updated dependencies [4cc1e4e]
- Updated dependencies [79f8dbc]
- Updated dependencies [615bd8c]
  - @platforma-sdk/block-tools@2.17.0
  - @milaboratories/computable@2.9.9
  - @milaboratories/pf-driver@1.9.11
  - @milaboratories/pl-client@3.19.2
  - @milaboratories/pl-deployments@3.0.23
  - @milaboratories/pl-drivers@1.16.37
  - @milaboratories/pl-http@1.2.5
  - @platforma-sdk/workflow-tengo@6.17.2
  - @milaboratories/pl-tree@1.16.6
  - @milaboratories/ts-helpers@1.9.0
  - @milaboratories/helpers@1.14.6
  - @milaboratories/pf-spec-driver@1.5.11
  - @milaboratories/pl-model-backend@1.4.39
  - @milaboratories/columns-collection-driver@0.2.11
  - @milaboratories/pl-model-common@1.54.1
  - @milaboratories/pl-model-middle-layer@1.34.5
  - @milaboratories/pl-crash-recorder@0.3.7
  - @milaboratories/pl-errors@1.4.54
  - @platforma-sdk/model@1.86.3

## 1.74.11

### Patch Changes

- 1472a5b: Trim the download, downloadToURL and frontend cache dirs to their size limits on startup, so files from earlier sessions no longer pile up.
- Updated dependencies [1472a5b]
  - @milaboratories/pl-drivers@1.16.36

## 1.74.10

### Patch Changes

- Updated dependencies [2157f48]
  - @platforma-sdk/workflow-tengo@6.17.1

## 1.74.9

### Patch Changes

- Updated dependencies [bb4e8d4]
  - @milaboratories/pl-model-common@1.54.0
  - @platforma-sdk/model@1.86.0
  - @milaboratories/columns-collection-driver@0.2.10
  - @milaboratories/pl-model-middle-layer@1.34.4
  - @milaboratories/pf-spec-driver@1.5.10
  - @milaboratories/pf-driver@1.9.10
  - @milaboratories/pl-client@3.19.1
  - @milaboratories/pl-crash-recorder@0.3.6
  - @milaboratories/pl-deployments@3.0.22
  - @milaboratories/pl-drivers@1.16.35
  - @platforma-sdk/block-tools@2.16.17
  - @milaboratories/pl-model-backend@1.4.38
  - @milaboratories/pl-errors@1.4.53
  - @milaboratories/pl-tree@1.16.5
  - @platforma-sdk/workflow-tengo@6.17.0

## 1.74.8

### Patch Changes

- Updated dependencies [48fd5df]
  - @platforma-sdk/workflow-tengo@6.17.0

## 1.74.7

### Patch Changes

- Updated dependencies [7d9925e]
  - @milaboratories/pl-client@3.19.0
  - @milaboratories/pl-model-backend@1.4.37
  - @milaboratories/pl-drivers@1.16.34
  - @milaboratories/pl-errors@1.4.52
  - @milaboratories/pl-tree@1.16.4
  - @platforma-sdk/block-tools@2.16.16
  - @platforma-sdk/workflow-tengo@6.16.0

## 1.74.6

### Patch Changes

- 5d27046: Stop building the block storage debug view in the project overview and the block state. It evaluated the model bundle of every Model API v2 block in a new QuickJS VM on each overview update, which blocked the middle layer for about 3 s per edit in a 36-block project. `storageDebugView` is now deprecated and left undefined; debug tools read `blockStorage`.
- Updated dependencies [5d27046]
  - @milaboratories/pl-model-middle-layer@1.34.3
  - @milaboratories/pf-driver@1.9.9
  - @platforma-sdk/model@1.85.2
  - @platforma-sdk/block-tools@2.16.15
  - @milaboratories/pf-spec-driver@1.5.9

## 1.74.5

### Patch Changes

- Updated dependencies [6635396]
  - @platforma-sdk/block-tools@2.16.14

## 1.74.4

### Patch Changes

- Updated dependencies [2a781e0]
  - @platforma-sdk/workflow-tengo@6.16.0
  - @platforma-sdk/model@1.85.0

## 1.74.3

### Patch Changes

- Updated dependencies [7dc8428]
  - @platforma-sdk/model@1.84.20

## 1.74.2

### Patch Changes

- Updated dependencies [fc41fe4]
  - @platforma-sdk/model@1.84.19

## 1.74.1

### Patch Changes

- Updated dependencies [f69c796]
  - @platforma-sdk/block-tools@2.16.13

## 1.74.0

### Minor Changes

- de59755: A `template-v1` document may carry an optional `label` and `description`, each read trimmed and dropped when blank; `withTemplateMeta` sets or removes them. The middle layer's new `importTemplate` stores a template from a document under the label it is given, taking the document's description as the template's own.

### Patch Changes

- Updated dependencies [de59755]
  - @milaboratories/pl-model-common@1.53.0
  - @milaboratories/columns-collection-driver@0.2.9
  - @milaboratories/pl-model-middle-layer@1.34.2
  - @milaboratories/pf-spec-driver@1.5.8
  - @milaboratories/pf-driver@1.9.8
  - @milaboratories/pl-client@3.18.2
  - @milaboratories/pl-crash-recorder@0.3.5
  - @milaboratories/pl-deployments@3.0.21
  - @milaboratories/pl-drivers@1.16.33
  - @platforma-sdk/model@1.84.17
  - @platforma-sdk/block-tools@2.16.12
  - @milaboratories/pl-model-backend@1.4.36
  - @milaboratories/pl-errors@1.4.51
  - @milaboratories/pl-tree@1.16.3
  - @platforma-sdk/workflow-tengo@6.15.0

## 1.73.10

### Patch Changes

- Updated dependencies [277e74b]
  - @platforma-sdk/block-tools@2.16.11

## 1.73.9

### Patch Changes

- Updated dependencies [41f0c56]
  - @milaboratories/pl-client@3.18.1
  - @milaboratories/pl-tree@1.16.2
  - @milaboratories/pl-model-backend@1.4.35
  - @milaboratories/pl-drivers@1.16.32
  - @milaboratories/pl-errors@1.4.50
  - @platforma-sdk/block-tools@2.16.10
  - @platforma-sdk/workflow-tengo@6.15.0

## 1.73.8

### Patch Changes

- Updated dependencies [e69c8e8]
  - @platforma-sdk/workflow-tengo@6.15.0

## 1.73.7

### Patch Changes

- Updated dependencies [06ada71]
  - @platforma-sdk/workflow-tengo@6.14.0

## 1.73.6

### Patch Changes

- Updated dependencies [7dde18a]
  - @platforma-sdk/workflow-tengo@6.13.0

## 1.73.5

### Patch Changes

- f4567dd: Finality is one table built in layers (`FinalityTable`): `StrictFinality` (the base: nothing
  observable changes after final, except the writes its entries name), `CacheFinality` (adds the
  types whose only later writes are KV; used by the transaction resource cache) and `TreeFinality`
  (adds `Blob` and `StreamManager` under the reader assumptions stated at their entries; the
  default `PlClient.finalPredicate`). A layer only adds to its parent.
  `DefaultFinalResourceDataPredicate` is deprecated and delegates to `TreeFinality`.
  Finality rules: `BResolveSingle`, `BResolveChoice` and `BlobCopy/*` are final once ready (or a
  duplicate, or errored) with outputs locked and every supplied field settled; `LSProvider` is
  never final; `Frontend/FromLocalTgz`, `json/bool`, `json/null` and `json/errorTrace` are always
  final. The project tree's stop rules are generated from `TreeFinality`, each entry declaring how
  it translates. `ResourceTypePrefix.BlobCopy` identifies blob-copy resource types.
- Updated dependencies [f4567dd]
  - @milaboratories/pl-client@3.18.0
  - @milaboratories/pl-model-common@1.52.0
  - @milaboratories/pl-model-backend@1.4.34
  - @milaboratories/pl-drivers@1.16.31
  - @milaboratories/pl-errors@1.4.49
  - @milaboratories/pl-tree@1.16.1
  - @milaboratories/columns-collection-driver@0.2.8
  - @milaboratories/pl-model-middle-layer@1.34.1
  - @milaboratories/pf-spec-driver@1.5.7
  - @milaboratories/pf-driver@1.9.7
  - @milaboratories/pl-crash-recorder@0.3.4
  - @milaboratories/pl-deployments@3.0.20
  - @platforma-sdk/model@1.84.10
  - @platforma-sdk/block-tools@2.16.9
  - @platforma-sdk/workflow-tengo@6.12.1

## 1.73.4

### Patch Changes

- 90073ff: pl-tree defect fixes: readers are notified when a resource becomes final, when a lock changes,
  when a required field appears and when a Dynamic or MTW field comes back under another type;
  any error while applying an update invalidates the mirror and raises `TreeStateUpdateError`, so
  the synchronization loop rebuilds it, and consecutive rebuilds back off from 100 ms to 5 s; a
  deleted root leaves the tree (new `rootsNeverFinal` option to existence-check roots the
  predicate calls final too); a dynamic field removal re-evaluates finality; `listDynamicFields`
  excludes Service fields (visible to blocks); the backend `final` flag follows updates; common
  traversal options reach `getField`; data getters and `getKeyValueAsJson` enforce the usage
  guard. Also: an unresolved or absent field of a final resource reads as stable; invalidation
  re-runs readers waiting for a resource the tree does not hold; `terminate()` rejects pending
  `refreshState()` calls; the streaming loader passes the backend `final` flag through as sent,
  whether or not the traversal stopped at the resource.

  pl-client: for a non-errored StreamManager whose field list lacks `stream` or `downloadable`, or
  has `stream` still empty, the finality predicate returns false and does not throw.

- Updated dependencies [c539b39]
- Updated dependencies [90073ff]
  - @milaboratories/pl-tree@1.16.0
  - @milaboratories/pl-client@3.17.7
  - @milaboratories/pl-drivers@1.16.30
  - @milaboratories/pl-model-backend@1.4.33
  - @milaboratories/pl-errors@1.4.48
  - @platforma-sdk/block-tools@2.16.8
  - @platforma-sdk/workflow-tengo@6.12.1

## 1.73.3

### Patch Changes

- Updated dependencies [fd9f892]
  - @milaboratories/pl-client@3.17.6
  - @milaboratories/pl-tree@1.15.7
  - @milaboratories/pl-model-backend@1.4.32
  - @milaboratories/pl-drivers@1.16.29
  - @milaboratories/pl-errors@1.4.47
  - @platforma-sdk/block-tools@2.16.7
  - @platforma-sdk/workflow-tengo@6.12.1

## 1.73.2

### Patch Changes

- Updated dependencies [9c97fb0]
  - @milaboratories/pl-client@3.17.5
  - @milaboratories/pl-tree@1.15.6
  - @milaboratories/pl-model-backend@1.4.31
  - @milaboratories/pl-drivers@1.16.28
  - @milaboratories/pl-errors@1.4.46
  - @platforma-sdk/block-tools@2.16.6
  - @platforma-sdk/workflow-tengo@6.12.1

## 1.73.1

### Patch Changes

- Updated dependencies [7b19fcc]
  - @milaboratories/pl-client@3.17.4
  - @milaboratories/pl-model-backend@1.4.30
  - @milaboratories/pl-drivers@1.16.27
  - @milaboratories/pl-errors@1.4.45
  - @milaboratories/pl-tree@1.15.5
  - @platforma-sdk/block-tools@2.16.5
  - @platforma-sdk/workflow-tengo@6.12.1

## 1.73.0

### Minor Changes

- 61aefa1: Names are unique per kind inside a folder: a folder, a project and a template beside each other may share a name, while two folders, two projects or two templates still may not. `foldersSiblingNames` takes an optional `{ kind }` to list the names of one kind only (without it, it lists every kind, as before), the `duplicate-name` violation names the kind, and a refused name says which kind already carries it (`A folder named "X" is already here.`).

### Patch Changes

- Updated dependencies [61aefa1]
  - @milaboratories/pl-model-middle-layer@1.34.0
  - @milaboratories/pf-driver@1.9.6
  - @platforma-sdk/model@1.84.3
  - @platforma-sdk/block-tools@2.16.4
  - @milaboratories/pf-spec-driver@1.5.6

## 1.72.0

### Minor Changes

- cadf144: Folders: projects and templates can be arranged in a tree

  **The document.** One user's folder tree is one JSON document at schema version 1: the folders,
  each with a name, an optional parent and an optional description, plus two maps — `assignments`
  from a project to the folder holding it, and `templateAssignments` from a template to its folder.
  An item neither map mentions is at the top level. The document lives in a `Folders` singleton of
  its own on the user's client root (`FoldersField`, `FoldersResourceType`), created by the middle
  layer's init; nothing is added to the projects resource. Every write mints a new immutable value
  and re-points the singleton's one field.

  **The healing read.** `decodeStoredFoldersDocument` turns what is stored into a `FoldersDecoded`.
  No document means no folders, and writable. A document written by a newer build, or one that
  cannot be read as schema version 1, reads as no folders with `writable: false` and a `problem`, so
  a build that does not understand a tree never overwrites it with its own truncated view.

  `healFolders` resolves the decoded document against the project and template lists into a
  `FoldersView`. The read heals and never fails: an item the document does not mention is at the
  top level, an assignment naming an item that is gone is ignored, and a folder whose parent is
  missing, or which sits in a cycle, is lifted to the top level and flagged `lifted`. No input can
  make a project or a template disappear. `validateFoldersDocument` is the write path's
  counterpart: a write that would persist a broken document — a cycle, a missing parent, a blank
  folder name, two items of one name in one parent — is refused.

  `MiddleLayer.folders` publishes a `FoldersListing`: the folders, every project
  (`FoldersProjectEntry`) and every template (`FoldersTemplateEntry`), each with its `folder`,
  `ancestors` and `path`. The folder tree, the project list and the template list are read in one
  computable, and nothing is published while any of them is still syncing, so an item is never
  shown at the top level first and then moved into its folder.

  **One namespace per parent.** Folders, projects and templates inside one parent share one
  namespace, and names are compared ignoring case and surrounding whitespace (`foldersNameTaken`).
  A name a person typed is refused when it is taken, with `"X" is already used here.`; a name the
  middle layer chose is suffixed instead — `X (Copy)`, `X (Copy 2)` (`foldersUniqueName`). Names
  already stored are never rewritten: a collision an account already holds is tolerated, and either
  side of it can still be renamed. While the folder document cannot be read, project and template
  renames are not checked, since treating every item as top-level would turn the per-parent rule
  into a global one.

  **Folder operations.** `MiddleLayer` gains `createFolder`, `renameFolder`,
  `setFolderDescription`, `previewFoldersMove`, `moveFolderItems`, `previewFolderDeletion`,
  `deleteFolder` and `duplicateFolder`. `createProject` and `createProjectFromTemplate` take the
  folder the new project lands in. A folder name is stored trimmed, and a blank one is refused.

  **Reset.** `MiddleLayer.resetFolders` replaces a folder document this build cannot read, newer or
  unreadable, with an empty one, leaving every project and template at the top level; it is refused
  while the document reads fine.

  **Move: preview, then confirm.** A move takes any mix of folders, projects and templates into one
  destination. `planFoldersMove` produces the plan the preview shows — every item and the name it
  ends up with, templates included — and `moveFolderItems` recomputes it inside the write
  transaction. `commitFoldersMove` commits only when the recomputed plan equals the confirmed one
  (`foldersMovePlansEqual`); otherwise nothing is written and the `FoldersMoveOutcome` is
  `plan-changed`, carrying the fresh plan to confirm again. A move that renames something needs a
  confirmed plan (`needs-confirmation`), and a move that cannot be planned reports `cannot-plan`
  with its `FoldersMoveIssue`s. A folder moves with everything inside it, and an item selected
  together with a folder that holds it travels with that folder.

  **Recursive delete, always confirmed.** Deleting a folder destroys it, every folder beneath it,
  and every project and template held anywhere in that subtree, in one transaction.
  `planFoldersRemoval` returns the `FoldersRemoval` naming exactly what goes. A deletion cannot be
  undone, so `deleteFolder` requires that removal back as `confirmedRemoval` however little it
  destroys, and `commitFoldersRemoval` refuses it as `plan-changed` when the subtree has changed
  since: a project dropped into the folder after the dialog opened aborts the deletion rather than
  being destroyed unseen.

  **No depth limit.** Folders nest to any depth. A cycle is refused by the write path and cut by
  the read.

  **Placement follows the source.** A duplicate of a project, and a template saved from one, land in
  the folder holding their source, placed in the transaction that creates them (`inheritedFolder`).
  `duplicateFolder` copies a whole subtree beside its source, under `X (Copy)`.

  **Descriptions.** Projects, templates and folders carry free text beside their name:
  `ProjectMeta.description`, `TemplateListEntry.description` (written by
  `MiddleLayer.setTemplateDescription`) and `FolderEntry.description` (written by
  `MiddleLayer.setFolderDescription`). A description is stored trimmed (`normalizeDescription`);
  blank clears it, and nothing is stored for a thing nobody described. A duplicate, a snapshot taken
  for a share and a copy taken out of one all carry the source's description.
  `saveProjectAsTemplate` takes the new template's description after its label; without one the
  template is stored undescribed.

  `TemplateId` moves to `@milaboratories/pl-model-common`, beside `ProjectId`, so the model package
  can name what it places. `@milaboratories/pl-middle-layer` still exports it. `asProjectId`,
  `asTemplateId` and `asFolderId` brand a string already known to be such an id, such as one a caller
  hands back.

  The template list skips, rather than throws on, an entry that is not a fully synced template, the
  way the project list does, so one such entry no longer takes the whole list down.

  **Visible changes to released API:**

  - `setProjectMeta` takes a patch (`Partial<ProjectMeta>`) and leaves the fields it is not given as
    they are, so a rename can no longer revert a description written in between.
  - `setProjectMeta` and `renameTemplate` throw when the new name is already used by something else
    in the same parent, compared ignoring case and surrounding whitespace: renaming a project to
    `SAMPLES` beside a `Samples` is refused, while the same name in two different folders is fine.
    The check runs in the rename's own transaction, so two renames racing for one name cannot both
    win.
  - `setProjectMeta`, `renameTemplate` and `saveProjectAsTemplate` store the name trimmed.
  - `saveProjectAsTemplate` without a label names the template to be free beside its source project
    (`X (Copy)` for a project `X`), and throws when a label it is given is already used there.
  - `duplicateProject` without `rename` names the copy beside its source, `X (Copy)`, where it used
    to reuse the source's label. A label returned by `rename` is kept as it is; when it is taken
    beside the source, the copy lands at the top level.
  - The "not found" errors read `Project X not found in the project list.` and
    `Template X not found in the template list.`

- cadf144: Sharing drops accept/reject: a share is a shelf, not an invitation

  A recipient could read a share's contents from the moment it appeared, so "Accept"
  never granted anything — it copied, and recorded a one-shot, irreversible decision
  over a resource that stays readable. "Reject" told the donor nothing at all for
  read-only and template shares, where no reply can be written onto the envelope.

  A share is now simply open until it expires or is revoked, and the recipient may
  copy from it any number of times. A folder can be shared as well as projects and a
  template.

  **Breaking:**

  - `acceptShare(shareIds, rename?)` is replaced by `copyShare(shareIds, destination?)`,
    which copies into a folder of the recipient's choosing and records nothing. It
    returns `{ projects, templates, failed }`.
  - `rejectShare(shareId)` is replaced by `hideShare(shareId)` and
    `unhideShare(shareId)`. Hiding is private to the recipient and reversible.
  - `changeShare` is removed. A share is replaced instead: the new share names the
    prior shares it supersedes in `replace`, they are deleted in the transaction that
    creates it, and it gets a `ShareId` of its own.
  - `replace` is now an optional `ShareReplaceOption` (`ShareId[]`) on every variant of
    `ShareProjectsOptions`, `ShareTemplateOptions` and `ShareFolderOptions`. It was a
    required `boolean` on the everyone variant of `ShareProjectsOptions` only, and a
    boolean no longer compiles.
  - `shareProjects` returns a `ShareOutcome`, `{ shareId }`, where it returned nothing.
    `shareTemplate` returns a `ShareOutcome` too, and `ShareTemplateOutcome` is removed.
  - `pendingShares` is now `availableShares`, and `PendingShare` is `AvailableShare`
    with a `hidden` flag: hidden shares are listed, not dropped, so a view can offer
    to show them.
  - `OutgoingShare` loses `responses` and `responsesAvailable`, and the envelope's
    `acceptance/{login}` records are gone with them.
  - Removed exports: `decisionField`, `SharingDecision`, `ProjectChangeAction`,
    `EnvelopeAcceptance`, `AcceptanceFieldPrefix`, `acceptanceField`,
    `isAcceptanceField` and `acceptanceFieldLogin`.

  **Added:**

  - `shareFolder(folder, options)` shares a folder and everything under it: its
    folders, a snapshot of every project in them, and every template whole. The
    recipient's copy rebuilds the subtree under the destination with ids of its own;
    only the root is renamed to be free there.
  - `ShareAudience` (named recipients XOR everyone) and `ShareOptions` (the audience, the
    title and `replace`). `ShareProjectsOptions` is `ShareOptions & { mode }`, and
    `ShareTemplateOptions` and `ShareFolderOptions` are `ShareOptions`. `ShareOutcome`
    is what every share method returns.
  - The hidden-share API: `HiddenFieldPrefix`, `hiddenField`, `isHiddenField`,
    `hiddenFieldShareId`, which returns a `ShareId`, and `ShareHidden`.
  - The folder payload: the `folder` kind of `EnvelopePayload`, `EnvelopeFolderId`,
    `newEnvelopeFolderId`, `EnvelopeFolder`, `EnvelopeFolderProject`, `EnvelopeFolderTemplate`,
    `envelopeFolderRoot` and `EnvelopeFolderSummary`.
  - `newProjectFieldUuid`, which mints the key of one project snapshot in an envelope.
  - `OutgoingShare.folder`, `OutgoingShare.description` and `OutgoingShare.template.source`,
    the donor's own template id that a template's prior shares are matched on;
    `AvailableShare.folder` and `AvailableShare.description`.
  - Envelope entries carry descriptions: a project snapshot its project's
    `description`, and a template payload its `description` and `source`. All three are
    optional, and envelopes written before them carry none.

  What a copy does:

  - Names are chosen against the destination folder, the scope the uniqueness rule
    actually has, replacing the global dedupe accept used.
  - A destination folder deleted meanwhile puts that share in `failed`, whatever it
    carries, rather than spilling the copy at the top level.
  - When the recipient's folder document cannot be rewritten by this build, the copies
    are still made and land at the top level, and a shared folder's subtree is not
    rebuilt.

  Compatibility:

  - `SharingState` keeps its `decision/{shareId}` field name, now written to mean
    "hidden" and removed to unhide. Records written by an older build read as hidden,
    whether they said accepted or rejected: either way that user has already dealt
    with the share and does not want it back in their list.
  - A build that predates the folder payload kind does not list a folder share at all.

### Patch Changes

- cadf144: Make the project list tolerant of anything that is not a project, and sort it correctly.

  The reader walked every dynamic field on the projects resource and read project metadata off each one, so a single sibling of another type — or a project whose metadata had not synced yet — threw inside the computable and took the user's whole project list down. Such an entry is now skipped; the reads stay watched, so it appears as soon as it syncs.

  **Visible change:** the sort comparator was called with one argument, so the intended most-recent-first ordering never happened and the list came back in field order. It now orders by last-modified, newest first. Consumers that re-sorted client-side to compensate will see the same order; consumers that relied on what the middle layer returned will see it change.

- Updated dependencies [cadf144]
  - @milaboratories/pl-model-common@1.51.0
  - @milaboratories/pl-model-middle-layer@1.33.0
  - @milaboratories/columns-collection-driver@0.2.7
  - @milaboratories/pf-spec-driver@1.5.5
  - @milaboratories/pf-driver@1.9.5
  - @milaboratories/pl-client@3.17.3
  - @milaboratories/pl-crash-recorder@0.3.3
  - @milaboratories/pl-deployments@3.0.19
  - @milaboratories/pl-drivers@1.16.26
  - @platforma-sdk/model@1.84.1
  - @platforma-sdk/block-tools@2.16.3
  - @milaboratories/pl-model-backend@1.4.29
  - @milaboratories/pl-errors@1.4.44
  - @milaboratories/pl-tree@1.15.4
  - @platforma-sdk/workflow-tengo@6.12.1

## 1.71.16

### Patch Changes

- Updated dependencies [3716dcb]
  - @milaboratories/pl-model-common@1.50.0
  - @platforma-sdk/model@1.84.0
  - @milaboratories/columns-collection-driver@0.2.6
  - @milaboratories/pl-model-middle-layer@1.32.2
  - @milaboratories/pf-spec-driver@1.5.4
  - @milaboratories/pf-driver@1.9.4
  - @milaboratories/pl-client@3.17.2
  - @milaboratories/pl-crash-recorder@0.3.2
  - @milaboratories/pl-deployments@3.0.18
  - @milaboratories/pl-drivers@1.16.25
  - @platforma-sdk/block-tools@2.16.2
  - @milaboratories/pl-model-backend@1.4.28
  - @milaboratories/pl-errors@1.4.43
  - @milaboratories/pl-tree@1.15.3
  - @platforma-sdk/workflow-tengo@6.12.1

## 1.71.15

### Patch Changes

- Updated dependencies [893ee62]
  - @platforma-sdk/workflow-tengo@6.12.1

## 1.71.14

### Patch Changes

- Updated dependencies [1c11af2]
  - @platforma-sdk/workflow-tengo@6.12.0

## 1.71.13

### Patch Changes

- Updated dependencies [946a752]
- Updated dependencies [a8e1308]
  - @platforma-sdk/workflow-tengo@6.11.1
  - @milaboratories/pl-client@3.17.1
  - @milaboratories/pl-model-backend@1.4.27
  - @milaboratories/pl-drivers@1.16.24
  - @milaboratories/pl-errors@1.4.42
  - @milaboratories/pl-tree@1.15.2
  - @milaboratories/columns-collection-driver@0.2.5
  - @milaboratories/pl-model-common@1.49.0
  - @milaboratories/pl-model-middle-layer@1.32.1
  - @milaboratories/pf-spec-driver@1.5.3
  - @milaboratories/computable@2.9.8
  - @milaboratories/pf-driver@1.9.3
  - @milaboratories/pl-crash-recorder@0.3.1
  - @milaboratories/pl-deployments@3.0.17
  - @milaboratories/pl-http@1.2.4
  - @milaboratories/resolve-helper@1.1.3
  - @milaboratories/ts-helpers@1.8.6
  - @milaboratories/helpers@1.14.5
  - @platforma-sdk/model@1.83.17
  - @platforma-sdk/block-tools@2.16.1

## 1.71.12

### Patch Changes

- Updated dependencies [ff119f5]
- Updated dependencies [6cfda51]
- Updated dependencies [6310b85]
  - @platforma-sdk/workflow-tengo@6.11.0
  - @milaboratories/pl-tree@1.15.1
  - @milaboratories/pl-drivers@1.16.23

## 1.71.11

### Patch Changes

- Updated dependencies [6bb6c70]
- Updated dependencies [6f5690c]
- Updated dependencies [fbf82fc]
- Updated dependencies [17536f5]
  - @milaboratories/pl-crash-recorder@0.3.1
  - @platforma-sdk/block-tools@2.16.0
  - @platforma-sdk/workflow-tengo@6.10.5

## 1.71.10

### Patch Changes

- 4068d5c: `auto` now resolves to `backend-delta` whenever the backend advertises
  `treeChangedSince:v1`, falling back to `backend-streaming` and then `client-bfs`. This
  changes which algorithm an existing caller gets, without any change on their side.
  `MI_TREE_TRAVERSAL` accepts `backend-delta` too.
- Updated dependencies [3e33e3c]
- Updated dependencies [4068d5c]
- Updated dependencies [13aff26]
- Updated dependencies [ddc7746]
- Updated dependencies [37707e3]
  - @milaboratories/pl-tree@1.15.0
  - @milaboratories/pl-client@3.17.0
  - @milaboratories/pl-drivers@1.16.22
  - @milaboratories/pl-model-backend@1.4.26
  - @milaboratories/pl-errors@1.4.41
  - @platforma-sdk/block-tools@2.15.3
  - @platforma-sdk/workflow-tengo@6.10.4

## 1.71.9

### Patch Changes

- 31a3f60: Update pframes-rs-node, pframes-rs-wasip2, and polars-pf to 1.1.61. The Linux pframes-rs-node addon no longer ships debug info. Its download shrinks from 208 MB to about 28 MB. Bump runenv-python-3 to 1.13.2, which bundles polars-pf 1.1.61 for ptabler.
- Updated dependencies [31a3f60]
- Updated dependencies [d326918]
  - @milaboratories/pf-driver@1.9.3
  - @platforma-sdk/workflow-tengo@6.10.4
  - @platforma-sdk/model@1.83.17
  - @milaboratories/pf-spec-driver@1.5.3

## 1.71.8

### Patch Changes

- Updated dependencies [f91337f]
  - @milaboratories/pl-crash-recorder@0.3.0

## 1.71.7

### Patch Changes

- @platforma-sdk/workflow-tengo@6.10.3

## 1.71.6

### Patch Changes

- Updated dependencies [7104497]
  - @platforma-sdk/workflow-tengo@6.10.2

## 1.71.5

### Patch Changes

- f2ed96c: Update pframes-rs-node, pframes-rs-wasip2, and polars-pf to 1.1.60. Wide tables with hundreds of same-axis columns no longer overflow the engine thread stack (balanced join fold).
- Updated dependencies [f2ed96c]
- Updated dependencies [e8f26d6]
  - @milaboratories/pf-driver@1.9.2
  - @platforma-sdk/workflow-tengo@6.10.1
  - @milaboratories/pl-model-common@1.49.0
  - @platforma-sdk/model@1.83.17
  - @milaboratories/pf-spec-driver@1.5.2
  - @milaboratories/columns-collection-driver@0.2.5
  - @milaboratories/pl-model-middle-layer@1.32.1
  - @milaboratories/pl-client@3.16.2
  - @milaboratories/pl-deployments@3.0.17
  - @milaboratories/pl-drivers@1.16.21
  - @milaboratories/pl-flight-recorder@0.2.1
  - @platforma-sdk/block-tools@2.15.2
  - @milaboratories/pl-model-backend@1.4.25
  - @milaboratories/pl-errors@1.4.40
  - @milaboratories/pl-tree@1.14.4

## 1.71.4

### Patch Changes

- Updated dependencies [f107d76]
  - @platforma-sdk/workflow-tengo@6.10.0

## 1.71.3

### Patch Changes

- Updated dependencies [0aa8615]
  - @milaboratories/pl-client@3.16.1
  - @milaboratories/pl-model-backend@1.4.24
  - @milaboratories/pl-drivers@1.16.20
  - @milaboratories/pl-errors@1.4.39
  - @milaboratories/pl-tree@1.14.3
  - @platforma-sdk/block-tools@2.15.1
  - @platforma-sdk/workflow-tengo@6.9.0

## 1.71.2

### Patch Changes

- f532ce7: Add a crash-survivable flight recorder for the block model layer.

  Records every join a block model builds and every row it reads back, so an
  out-of-memory death that leaves no other trace can be explained after the fact:
  which block, which join, which call was in flight, and which memory region ran
  out. Records are appended synchronously because the process being observed dies
  without running any shutdown path, and an out-of-band sampler thread keeps the
  resident-memory curve intact while the observed thread is blocked.

  Join trees are reduced to a redacted digest — schema, row and byte counts, never
  values — and two structural faults are detected from specs alone, before any data
  is read: join siblings that share no axis, and axes that agree on name and type
  but disagree on domain.

  Recording is opt-in: it is enabled by pointing `MI_FLIGHT_RECORDER_DIR` at a
  directory, and is inert otherwise.

- Updated dependencies [f532ce7]
  - @milaboratories/pl-flight-recorder@0.2.0

## 1.71.1

### Patch Changes

- Updated dependencies [064df22]
  - @platforma-sdk/block-tools@2.15.0

## 1.71.0

### Minor Changes

- 9a6d54d: A stored template is shared without inspecting its document. `shareTemplate` no longer refuses a template holding a block installed from a local folder and returns `{ shareId }`; `checkTemplateShareable` and `unshareableTemplateEntries` are gone. An entry the recipient cannot resolve is reported to them where they preview or apply the template.

## 1.70.0

### Minor Changes

- d8b9666: `TemplateExportProblem` carries `blockLabel`, the block's label from the project structure, so a UI can name the block that stops an export instead of showing its id.

## 1.69.2

### Patch Changes

- Updated dependencies [1b1c13c]
  - @platforma-sdk/model@1.83.9

## 1.69.1

### Patch Changes

- Updated dependencies [a578da8]
  - @platforma-sdk/workflow-tengo@6.9.0

## 1.69.0

### Minor Changes

- 4ea0a55: Make project templates first-class entities.

  A template is now stored in the user's root rather than only exported to a file: the
  immutable `template-v1` document lives in an ephemeral resource's data blob, its label and
  timestamps in KV, and the whole shelf is listed and watched like the project list.
  `saveProjectAsTemplate`, `renameTemplate`, `deleteTemplate`, `getTemplateData`,
  `resolveTemplate`, `createProjectFromTemplate` and `shareTemplate` are the new surface.

  A template can also travel: `EnvelopePayload` is now a discriminated union
  (`{ kind: "projects" }` | `{ kind: "template" }`) and `EnvelopeData.schemaVersion` is 2.
  A template share is read-only and writes no `acceptance/{login}` receipt — the recipient
  gets the document on their own shelf and decides when to apply it, so there is no
  acceptance to report back. A client that does not recognise a payload kind hides that
  share rather than mis-rendering it.

## 1.68.3

### Patch Changes

- Updated dependencies [5c588be]
  - @milaboratories/pl-client@3.16.0
  - @milaboratories/pl-model-backend@1.4.23
  - @milaboratories/pl-drivers@1.16.19
  - @milaboratories/pl-errors@1.4.38
  - @milaboratories/pl-tree@1.14.2
  - @platforma-sdk/block-tools@2.14.6
  - @platforma-sdk/workflow-tengo@6.8.3

## 1.68.2

### Patch Changes

- Updated dependencies [46d96ff]
  - @platforma-sdk/block-tools@2.14.5

## 1.68.1

### Patch Changes

- fd0ae2c: pl-cli: add `admin delete-user`, so a duplicate user account can be removed.

  Multi-provider auth can leave one person with two accounts — an identity that could not be matched by email across a cutover, or a duplicate minted before the backend started refusing two records for one identity. The spare account was not inert: it appeared in the sharing user picker, and the projects in its root kept taking part in deduplication. Nothing removed one.

  `admin delete-user <user>` now does, backed by the new `AuthAPI.DeleteUser` RPC. When the account still owns projects it requires an explicit decision rather than picking a default, since both defaults are wrong to assume:

  - `--move-projects-to <user>` re-attaches every project to another user's root and then deletes the account. It is a move, not a copy: the same project resources are re-homed, so nothing is duplicated and nothing needs re-verifying. A name the target already uses is suffixed rather than overwritten, and the target's project list is created if they never had one.
  - `--delete-projects` deletes the projects along with the account.

  Both prompt with the affected project list first; `--force` skips that for scripted runs. Deleting an account removes its record, its identity-index entries (login, email and any alternative of either), its grants and its root resource, and frees those values — the person's next sign-in lands on a clean account instead of reviving the deleted one. Requires admin/controller credentials, and refuses to target the account those credentials authenticate as.

  `pl-client` gains `PlClient.deleteUser(login)` (gRPC-only, like `listUsers`). `pl-middle-layer` now exports `ProjectsResourceType`, which a caller writing into another user's root needs.

- Updated dependencies [fd0ae2c]
  - @milaboratories/pl-client@3.15.0
  - @milaboratories/pl-model-backend@1.4.22
  - @milaboratories/pl-drivers@1.16.18
  - @milaboratories/pl-errors@1.4.37
  - @milaboratories/pl-tree@1.14.1
  - @platforma-sdk/block-tools@2.14.4
  - @platforma-sdk/workflow-tengo@6.8.3

## 1.68.0

### Minor Changes

- 68f19fa: Persist project tree mirrors to disk and restore them on open, so reopening a project transfers what changed rather than the whole tree. On by default, with a kill switch in `treeSnapshotOps`.

### Patch Changes

- Updated dependencies [0634133]
- Updated dependencies [68f19fa]
  - @milaboratories/pl-tree@1.14.0
  - @milaboratories/pl-drivers@1.16.17

## 1.67.6

### Patch Changes

- cbe94c7: Make Run re-render a block whose production failed outright.

  The Run button is enabled whenever a block's production carries an error, but the mutator recognised only one of the two shapes such a failure takes. `productionHasErrors` read the field's `status`, which is derived from the resource the field points at — so it saw a value resource that exists and carries an error, and missed a field whose own error slot is filled and that therefore has no value resource at all. In that second shape `renderProduction` found nothing to re-render for the block and committed an empty transaction: the button was live, the click was accepted, and the block never re-ran.

  Field-level errors are now carried through `ProjectMutator.load` alongside the value reference and counted by `productionHasErrors`, so both shapes reach `requireProductionRendering` and the enable condition the desktop uses for the button once again matches the condition the mutator renders on.

  - @milaboratories/pl-model-backend@1.4.21
  - @milaboratories/columns-collection-driver@0.2.4
  - @milaboratories/pl-model-common@1.48.0
  - @milaboratories/pl-model-middle-layer@1.32.0
  - @milaboratories/pf-spec-driver@1.5.1
  - @milaboratories/computable@2.9.8
  - @milaboratories/pf-driver@1.9.1
  - @milaboratories/pl-client@3.14.7
  - @milaboratories/pl-deployments@3.0.16
  - @milaboratories/pl-drivers@1.16.16
  - @milaboratories/pl-errors@1.4.36
  - @milaboratories/pl-http@1.2.4
  - @milaboratories/pl-tree@1.13.7
  - @milaboratories/ts-helpers@1.8.6
  - @milaboratories/helpers@1.14.5
  - @platforma-sdk/model@1.83.0
  - @platforma-sdk/block-tools@2.14.3
  - @milaboratories/resolve-helper@1.1.3

## 1.67.5

### Patch Changes

- Updated dependencies [be89730]
  - @platforma-sdk/model@1.83.0

## 1.67.4

### Patch Changes

- Updated dependencies [7179e9d]
  - @platforma-sdk/workflow-tengo@6.8.3

## 1.67.3

### Patch Changes

- Updated dependencies [976be34]
  - @platforma-sdk/block-tools@2.14.3

## 1.67.2

### Patch Changes

- Updated dependencies [9d67cc4]
  - @platforma-sdk/block-tools@2.14.2

## 1.67.1

### Patch Changes

- Updated dependencies [3280c4e]
  - @platforma-sdk/block-tools@2.14.1

## 1.67.0

### Minor Changes

- 80a9963: Block kinds and project templates.

  A **block kind** is a separately-versioned npm package declaring the typed init-params
  contract a block is created from; many block versions implement one kind version. On top
  of kinds sits the **template engine**: a project exports to `template-v1` YAML, and a
  template — exported or hand-authored — applies into a fresh project.

  **New package `@platforma-sdk/block-kind`.** `defineBlockKind<BlockParams>({ name,
version, parseInitializationParams })` returns a frozen `CompiledBlockKind`. Source `name` /
  `version` from the kind's own `package.json` so the on-wire `{name}@{version}` cannot
  drift from what npm publishes.

  ```ts
  // <block>/kind/src/index.ts
  import { defineBlockKind } from "@platforma-sdk/block-kind";
  import { name, version } from "../package.json" with { type: "json" };

  export type BlockParams = { numbers?: number[] };
  const Params = z.object({ numbers: z.array(z.number()).optional() }).strict();

  export const kind = defineBlockKind<BlockParams>({
    name,
    version,
    parseInitializationParams: (value) => Params.parse(value),
  });
  ```

  **`@platforma-sdk/model`** — the kind is now part of the model:

  ```ts
  const dataModel = new DataModelBuilder({ kind })
    .from<BlockDataV1>("v1")
    .init(({ params }) => ({ numbers: params?.numbers ?? [] }));

  export const platforma = BlockModelV3.create({ dataModel, kind })
    .templateParams((data) => ({ numbers: data.numbers }))
    .args(...)
    .done();
  ```

  `init` receives the kind's `params` (optional — a block may be created without a
  template) and builds the block's initial storage from them. `templateParams()` is the
  inverse: it projects block state back to the kind's params for export. Both are written in
  live terms — the SDK marks the column identifiers in what the lambda returned, so nothing about
  templates leaks into a block's own code.

  **`@milaboratories/pl-model-common`** — `BlockKindReference` + `formatKindRef`, the
  `template-v1` document schema, the kind selector's semver ranges, and the `{ $ref: … }` wrapper
  that marks a column identifier inside template params. `wrapTemplateRefs` puts those wrappers
  on, in the block's own bundle where the reference system is already known; the template engine
  stores what is inside verbatim and redirects the block ids textually, so it holds no model of
  that system at all.

  **`@milaboratories/pl-middle-layer`** — `MiddleLayer.exportProjectAsTemplate(id)` and
  `MiddleLayer.applyTemplateToProject(id, document)`, backing "Export Project as
  Template…" and "Create Project from Template…". The template import path is public:
  `parseProjectTemplateV1Yaml`, `validateTemplateV1ForApply`, `resolveTemplateEntries`, plus the
  `BlockPackProvider` seam deciding which registries to consult. Entries resolve against the configured registries, ids are mapped to the blocks
  they become, and each entry's params are offered to the block's kind for a shape check
  before anything is created.

  **`@platforma-sdk/block-tools`** — the `kind` part in `.structure` with its own package
  rules and scaffold, a `build-kind-manifest` command, kind-first publication (the kind
  content is written to the registry's `kinds/` tree, source-hash guarded and idempotent,
  before the facade — gated by a version-match check that hard-fails before any write),
  and registry-side kind resolution.

  **`@milaboratories/ts-builder`** — `block-kind` build target (rolldown config + tsconfig).

  **BREAKING:**

  - `BlockModelV3.create(dataModel)` → `BlockModelV3.create({ dataModel, kind })`. A block
    cannot omit its kind.
  - `new DataModelBuilder()` → `new DataModelBuilder({ kind })`, and `init` takes
    `({ params })` rather than no argument.
  - `templateParams()` is required — `done()` throws without it. A block whose state
    cannot be reduced to params returns `{}` explicitly, rather than exporting an entry
    that silently applies as a default-initialized block.
  - Every kind must declare `parseInitializationParams`. A kind whose params are genuinely empty
    still declares one; it just rejects everything but `{}`.
  - Publishing a block whose model was compiled against a kind requires the facade to
    declare that kind as a dependency, at a matching version. Blocks declaring no kind
    publish exactly as before.

### Patch Changes

- Updated dependencies [80a9963]
  - @milaboratories/pl-model-common@1.48.0
  - @milaboratories/pl-model-middle-layer@1.32.0
  - @platforma-sdk/block-tools@2.14.0
  - @platforma-sdk/model@1.82.0
  - @milaboratories/columns-collection-driver@0.2.4
  - @milaboratories/pf-spec-driver@1.5.1
  - @milaboratories/pf-driver@1.9.1
  - @milaboratories/pl-client@3.14.7
  - @milaboratories/pl-deployments@3.0.16
  - @milaboratories/pl-drivers@1.16.16
  - @milaboratories/pl-model-backend@1.4.21
  - @milaboratories/computable@2.9.8
  - @milaboratories/pl-errors@1.4.36
  - @milaboratories/pl-http@1.2.4
  - @milaboratories/pl-tree@1.13.7
  - @milaboratories/ts-helpers@1.8.6
  - @milaboratories/helpers@1.14.5
  - @platforma-sdk/workflow-tengo@6.8.2

## 1.66.19

### Patch Changes

- Updated dependencies [f5451cd]
  - @platforma-sdk/block-tools@2.13.0

## 1.66.18

### Patch Changes

- Updated dependencies [a666e0d]
- Updated dependencies [b68715e]
- Updated dependencies [1a17259]
- Updated dependencies [5a9bb41]
- Updated dependencies [00a46f7]
- Updated dependencies [fa18a18]
  - @milaboratories/pl-client@3.14.6
  - @milaboratories/pl-tree@1.13.6
  - @milaboratories/pl-model-backend@1.4.20
  - @milaboratories/pl-drivers@1.16.15
  - @milaboratories/pl-errors@1.4.35
  - @platforma-sdk/block-tools@2.12.13
  - @platforma-sdk/workflow-tengo@6.8.2

## 1.66.17

### Patch Changes

- Updated dependencies [252a3d2]
  - @platforma-sdk/model@1.81.1

## 1.66.16

### Patch Changes

- Updated dependencies [62c1418]
  - @platforma-sdk/model@1.81.0

## 1.66.15

### Patch Changes

- da11734: Drop the dependency on the pframes spec-plane wrapper. The package declared this
  dependency, but no code imported it.
- Updated dependencies [da11734]
- Updated dependencies [da11734]
  - @milaboratories/pf-spec-driver@1.5.0
  - @milaboratories/pf-driver@1.9.0
  - @milaboratories/pl-model-middle-layer@1.31.0
  - @platforma-sdk/model@1.80.17
  - @platforma-sdk/block-tools@2.12.12
  - @milaboratories/pl-model-backend@1.4.19
  - @milaboratories/columns-collection-driver@0.2.3
  - @milaboratories/pl-model-common@1.47.3
  - @milaboratories/computable@2.9.8
  - @milaboratories/pl-client@3.14.5
  - @milaboratories/pl-deployments@3.0.15
  - @milaboratories/pl-drivers@1.16.14
  - @milaboratories/pl-errors@1.4.34
  - @milaboratories/pl-http@1.2.4
  - @milaboratories/pl-tree@1.13.5
  - @milaboratories/resolve-helper@1.1.3
  - @milaboratories/ts-helpers@1.8.6
  - @milaboratories/helpers@1.14.5

## 1.66.14

### Patch Changes

- Updated dependencies [fb64329]
  - @platforma-sdk/block-tools@2.12.11

## 1.66.13

### Patch Changes

- 497ad12: Bump `quickjs-emscripten` to 0.32.0. quickjs (wasm) is the largest worker CPU cost, and 0.32.0 upgrades the underlying bellard/quickjs and reworks host function binding onto `HostRef`.
- Updated dependencies [8f77fbc]
  - @milaboratories/pl-client@3.14.5
  - @milaboratories/pl-drivers@1.16.14
  - @milaboratories/pl-model-backend@1.4.19
  - @milaboratories/pl-errors@1.4.34
  - @milaboratories/pl-tree@1.13.5
  - @milaboratories/pl-deployments@3.0.15
  - @platforma-sdk/block-tools@2.12.10
  - @platforma-sdk/workflow-tengo@6.8.2

## 1.66.12

### Patch Changes

- Updated dependencies [597ca40]
  - @platforma-sdk/model@1.80.13

## 1.66.11

### Patch Changes

- Updated dependencies [0470476]
  - @milaboratories/pl-tree@1.13.4
  - @milaboratories/pl-drivers@1.16.13

## 1.66.10

### Patch Changes

- 0cfd159: Template cache-key: hash each artifact's existing `sourceHash` instead of re-hashing its full source in `updateCacheKey`. `sourceHash` is already the sha256 of that source (the `hashToSource` key), so cache keys are unchanged, but the biggest measured desktop-worker CPU cost (streaming large template/WASM sources through sha256, once per ancestor) is eliminated.

## 1.66.9

### Patch Changes

- Updated dependencies [4ac0df5]
  - @milaboratories/pl-model-common@1.47.3
  - @milaboratories/pf-driver@1.8.5
  - @milaboratories/columns-collection-driver@0.2.3
  - @milaboratories/pl-model-middle-layer@1.30.15
  - @milaboratories/pf-spec-driver@1.4.24
  - @milaboratories/pl-client@3.14.4
  - @milaboratories/pl-deployments@3.0.14
  - @milaboratories/pl-drivers@1.16.12
  - @platforma-sdk/model@1.80.10
  - @platforma-sdk/block-tools@2.12.9
  - @milaboratories/pl-model-backend@1.4.18
  - @milaboratories/pl-errors@1.4.33
  - @milaboratories/pl-tree@1.13.3
  - @platforma-sdk/workflow-tengo@6.8.2

## 1.66.8

### Patch Changes

- Updated dependencies [db6bbfa]
  - @milaboratories/pf-spec-driver@1.4.23
  - @milaboratories/pf-driver@1.8.4
  - @platforma-sdk/workflow-tengo@6.8.2
  - @platforma-sdk/model@1.80.8

## 1.66.7

### Patch Changes

- 27600c3: Escape including label columns for non primary columns
- Updated dependencies [27600c3]
  - @milaboratories/columns-collection-driver@0.2.2
  - @milaboratories/pf-spec-driver@1.4.22
  - @milaboratories/pl-deployments@3.0.13
  - @milaboratories/pl-model-middle-layer@1.30.14
  - @milaboratories/computable@2.9.8
  - @milaboratories/pl-drivers@1.16.11
  - @milaboratories/ts-helpers@1.8.6
  - @milaboratories/pf-driver@1.8.3
  - @milaboratories/pl-client@3.14.3
  - @milaboratories/pl-errors@1.4.32
  - @platforma-sdk/workflow-tengo@6.8.1
  - @milaboratories/pl-model-backend@1.4.17
  - @platforma-sdk/block-tools@2.12.8
  - @milaboratories/pl-model-common@1.47.2
  - @milaboratories/pl-tree@1.13.2
  - @milaboratories/helpers@1.14.5
  - @platforma-sdk/model@1.80.8
  - @milaboratories/pl-http@1.2.4
  - @milaboratories/resolve-helper@1.1.3

## 1.66.6

### Patch Changes

- Updated dependencies [5824c5e]
  - @platforma-sdk/workflow-tengo@6.8.0

## 1.66.5

### Patch Changes

- 7c5c7c2: `duplicateProject`: don't share still-running production with the copy. When a
  project was duplicated or shared while a block was still computing, the copy's
  `prod*` fields were copied by reference, tying the copy to the source's live
  computation.

  Duplication now copies only _settled_ production and decides what to drop by a
  cheap resource-level scan:

  - nothing running (the common case) → copy all production, including
    finished-error blocks (sharing a failed project is a valid use-case);
  - something running, with model access (an optional `ProjectHelper`, current
    schema) → drop the running blocks **and their downstream closure**, so no
    finished block is left referencing a dropped upstream context;
  - something running, without model access (sharing, CLI, or an unmigrated
    schema) → drop all production. Conservative but always chain-consistent.

  Callers that want the precise closure (interactive duplicate / duplicate-to-user)
  pass their `ProjectHelper`; others omit it and get the safe fallback.

## 1.66.4

### Patch Changes

- Updated dependencies [c9f9bd9]
  - @platforma-sdk/block-tools@2.12.7

## 1.66.3

### Patch Changes

- 6b8c259: Fix block update/staging crash when a block's `args()` returns `undefined`.

  When updating a block pack (`update-block-pack`) or deriving initial storage, the middle layer re-ran the new model's `args()` and wrote the result to `currentArgs` unconditionally as long as derivation didn't throw. A model that legitimately returns `undefined` from `args()` (the standard "inputs incomplete/invalid" contract, e.g. `if (!Valid.safeParse(data).success) return undefined`) produced `undefined` with no error, and `createJsonFieldValue(undefined)` threw `ERR_INVALID_ARG_TYPE` (`Buffer.from(undefined)`), aborting the update. Now an `undefined` value is treated like a derivation failure: `currentArgs` is cleared and the update completes, matching the existing behaviour in `initializeBlock`.

## 1.66.2

### Patch Changes

- Updated dependencies [3314d0c]
  - @milaboratories/helpers@1.14.4
  - @milaboratories/columns-collection-driver@0.2.1
  - @milaboratories/pl-model-common@1.47.1
  - @milaboratories/pl-model-middle-layer@1.30.13
  - @milaboratories/pf-spec-driver@1.4.21
  - @milaboratories/pf-driver@1.8.2
  - @milaboratories/pl-drivers@1.16.10
  - @milaboratories/ts-helpers@1.8.5
  - @platforma-sdk/model@1.80.2
  - @milaboratories/pl-client@3.14.2
  - @milaboratories/pl-deployments@3.0.12
  - @platforma-sdk/block-tools@2.12.6
  - @milaboratories/computable@2.9.7
  - @milaboratories/pl-errors@1.4.31
  - @milaboratories/pl-tree@1.13.1
  - @milaboratories/pl-model-backend@1.4.16
  - @platforma-sdk/workflow-tengo@6.7.2

## 1.66.1

### Patch Changes

- Updated dependencies [d65b190]
  - @milaboratories/pf-spec-driver@1.4.20
  - @milaboratories/pf-driver@1.8.1
  - @platforma-sdk/workflow-tengo@6.7.2
  - @platforma-sdk/model@1.80.0

## 1.66.0

### Minor Changes

- 881d6ba: ColumnLazy / ColumnsCollection API that bring new way to work with columns in model part

### Patch Changes

- Updated dependencies [881d6ba]
  - @milaboratories/columns-collection-driver@0.2.0
  - @milaboratories/pf-driver@1.8.0
  - @milaboratories/pl-model-common@1.47.0
  - @milaboratories/pl-tree@1.13.0
  - @platforma-sdk/model@1.80.0
  - @milaboratories/pl-model-middle-layer@1.30.12
  - @milaboratories/pf-spec-driver@1.4.19
  - @milaboratories/pl-client@3.14.1
  - @milaboratories/pl-deployments@3.0.11
  - @milaboratories/pl-drivers@1.16.9
  - @platforma-sdk/block-tools@2.12.5
  - @milaboratories/pl-model-backend@1.4.15
  - @milaboratories/pl-errors@1.4.30
  - @platforma-sdk/workflow-tengo@6.7.1

## 1.65.9

### Patch Changes

- Updated dependencies [a9d3b89]
  - @platforma-sdk/block-tools@2.12.4

## 1.65.8

### Patch Changes

- Updated dependencies [dbe7fdb]
  - @milaboratories/pl-client@3.14.0
  - @milaboratories/pl-model-backend@1.4.14
  - @milaboratories/pl-drivers@1.16.8
  - @milaboratories/pl-errors@1.4.29
  - @milaboratories/pl-tree@1.12.19
  - @platforma-sdk/block-tools@2.12.3
  - @platforma-sdk/workflow-tengo@6.7.1

## 1.65.7

### Patch Changes

- @platforma-sdk/workflow-tengo@6.7.1

## 1.65.6

### Patch Changes

- Updated dependencies [00f9501]
  - @platforma-sdk/block-tools@2.12.2

## 1.65.5

### Patch Changes

- Updated dependencies [3d4fe94]
  - @platforma-sdk/block-tools@2.12.1

## 1.65.4

### Patch Changes

- Updated dependencies [232ddef]
- Updated dependencies [51c230a]
- Updated dependencies [8bbf418]
- Updated dependencies [a89523d]
- Updated dependencies [45706c3]
- Updated dependencies [25ae090]
- Updated dependencies [7c66be8]
- Updated dependencies [1163eb4]
  - @platforma-sdk/block-tools@2.12.0
  - @platforma-sdk/workflow-tengo@6.7.0

## 1.65.3

### Patch Changes

- d1c4453: Only admins should be able to share projects to everyone

## 1.65.2

### Patch Changes

- Updated dependencies [c07d2bb]
  - @milaboratories/helpers@1.14.3
  - @milaboratories/pl-model-common@1.46.4
  - @milaboratories/pl-model-middle-layer@1.30.11
  - @milaboratories/pf-spec-driver@1.4.18
  - @milaboratories/pf-driver@1.7.16
  - @milaboratories/pl-drivers@1.16.7
  - @milaboratories/ts-helpers@1.8.4
  - @platforma-sdk/model@1.79.27
  - @milaboratories/pl-client@3.13.2
  - @milaboratories/pl-deployments@3.0.10
  - @platforma-sdk/block-tools@2.11.10
  - @milaboratories/computable@2.9.6
  - @milaboratories/pl-errors@1.4.28
  - @milaboratories/pl-tree@1.12.18
  - @milaboratories/pl-model-backend@1.4.13
  - @platforma-sdk/workflow-tengo@6.6.5

## 1.65.1

### Patch Changes

- Updated dependencies [effca5f]
  - @milaboratories/pl-client@3.13.1
  - @milaboratories/pl-tree@1.12.17
  - @milaboratories/pl-model-backend@1.4.12
  - @milaboratories/pl-drivers@1.16.6
  - @milaboratories/pl-errors@1.4.27
  - @platforma-sdk/block-tools@2.11.9
  - @platforma-sdk/workflow-tengo@6.6.5

## 1.65.0

### Minor Changes

- ffa04e7: Admin impersonation and direct cross-root project copy for MILAB-6484.

  pl-client: add an `asUser` client config option (and `as-user` URL param) so an admin can open another user's root instead of their own; the backend authorizes impersonation by role and falls back to the caller's own root for regular users. Add `withWriteTxOnRoot` to run a write transaction (and its default color) against an arbitrary root.

  pl-middle-layer: add `duplicateProjectToUser` to copy a project into another user's root, minted in the target's color; disable sharing while impersonating (`sharingSupported` / `canShareWithEveryone` are false when `asUser` is set) and expose an `impersonating` getter. Expose `currentUserCanImpersonate` (admin/controller only, mirroring the backend `CanImpersonate` gate) so the impersonation UI is offered to admins only, never to regular users.

### Patch Changes

- Updated dependencies [ffa04e7]
  - @milaboratories/pl-client@3.13.0
  - @milaboratories/pl-model-backend@1.4.11
  - @milaboratories/pl-drivers@1.16.5
  - @milaboratories/pl-errors@1.4.26
  - @milaboratories/pl-tree@1.12.16
  - @platforma-sdk/block-tools@2.11.8
  - @platforma-sdk/workflow-tengo@6.6.5

## 1.64.42

### Patch Changes

- d3c82d9: Shares now carry an editable `title` (shown to recipients, defaults to the first project's name) in place of the free-text `message`. `MiddleLayer.changeShare(shareId, { recipients?, everyone?, title?, projectActions? })` replaces `renewShare`: it edits a share under its stable id, transfers already-decided recipients' accept/reject records, and can upgrade a targeted share to everyone. `projectActions` is a per-project decision keyed by projectId (`update` re-snapshots the live source, `keep` carries the existing snapshot, `remove` drops the project); omit it for the legacy auto behavior (live sources updated, deleted ones kept). `shareProjects` options now require `title` (and `replace` on the everyone variant). `OutgoingShare` exposes `{ title, projects: { projectId, label, updatedAt }[] }` and `PendingShare` exposes `title`; both drop `message`, and `PendingShare` drops `projectLabels`.
- 3df748f: Project sharing (Copy & Share). The middle layer can share a copy of a project with named recipients or with everybody on the server, and recipients accept/reject pending shares into their own project list (cross-color attach). Re-sharing a project supersedes the donor's prior share of that same project: an everyone-share replaces the previous everyone-share, and a targeted share pulls each named recipient out of any earlier share of that project, deleting it if no recipients remain.

  - `pl-middle-layer`: sharing model + mutators and the `MiddleLayer` API — `shareProjects`, `acceptShare`, `rejectShare`, `revokeShare`, reactive `pendingShares` / `outgoingShares`; branded `ShareId`; 14-day outbox cleanup for targeted shares; the donor's own login and own pending shares are filtered out of the relevant views.
  - `pl-client`: `PlTransaction.revokeAccess` (revoke a single recipient's grant), `UserResources.listUsers`, and `listGrants`; regenerated gRPC bindings.
  - `pl-tree`: multi-root `SynchronizedTreeState` with `{kind:'shared'}` shared-resource discovery seeds, used for pending-share discovery. Discovery trees self-heal when a discovered grant is revoked/expired instead of failing the whole poll.
  - `pl-model-common`: register `SharingOutbox` / `SharingState` / `SharedEnvelope` resource type names.

  Revoking a share no longer disconnects the client: a per-resource signature failure (revoked grant) is distinguished from a dead session at the transport layer, so it no longer triggers a session reset. `revokeShare` is idempotent.

- Updated dependencies [f01c92d]
- Updated dependencies [3df748f]
  - @platforma-sdk/block-tools@2.11.7
  - @milaboratories/pl-client@3.12.1
  - @milaboratories/pl-tree@1.12.15
  - @milaboratories/pl-model-common@1.46.3
  - @milaboratories/pl-model-backend@1.4.10
  - @milaboratories/pl-drivers@1.16.4
  - @milaboratories/pl-errors@1.4.25
  - @milaboratories/pl-model-middle-layer@1.30.10
  - @milaboratories/pf-spec-driver@1.4.17
  - @milaboratories/pf-driver@1.7.15
  - @milaboratories/pl-deployments@3.0.9
  - @platforma-sdk/model@1.79.24
  - @platforma-sdk/workflow-tengo@6.6.5

## 1.64.41

### Patch Changes

- Updated dependencies [eecf3a5]
  - @platforma-sdk/block-tools@2.11.6

## 1.64.40

### Patch Changes

- Updated dependencies [75e4e19]
  - @milaboratories/pl-drivers@1.16.3

## 1.64.39

### Patch Changes

- Updated dependencies [528f66d]
  - @milaboratories/pl-client@3.12.0
  - @milaboratories/pl-model-backend@1.4.9
  - @milaboratories/pl-drivers@1.16.2
  - @milaboratories/pl-errors@1.4.24
  - @milaboratories/pl-tree@1.12.14
  - @platforma-sdk/block-tools@2.11.5
  - @platforma-sdk/workflow-tengo@6.6.5

## 1.64.38

### Patch Changes

- 534a237: Reshape the `from-pack-v2` BlockPointer to a dependency-free URL locator: rename
  `folder` → `packUrl` (the block-pack directory) and add optional `rootUrl` (the
  facade/package root). Both are `file:` URLs, NOT filesystem paths.

  The facade emits the lossless, OS-agnostic locator (`import.meta.url` is always a
  forward-slash `file:` URL, even on Windows) by pure string ops with zero imports,
  so it stays dependency-free and loadable in minimal engines (e.g. QuickJS). Each
  consumer converts at its own edge with `fileURLToPath` (loader, `resolveToRegistry`,
  tests), where Windows drive letters / `%`-encoding / UNC are handled correctly; the
  watcher cache key uses `packUrl` directly (a stable string). The structurer that
  builds a block owns its on-disk layout, so the pointer self-describes where the
  pack lives instead of letting consumers reconstruct `<root>/block-pack` — a
  consumer at a different SDK version cannot know a layout the structurer may
  relocate. `loadPackDescriptionFromManifest` takes the pack directory directly.
  `dev-v2` is unchanged (keeps its path-valued `folder`).

- Updated dependencies [534a237]
  - @milaboratories/pl-model-middle-layer@1.30.9
  - @platforma-sdk/block-tools@2.11.4
  - @milaboratories/pl-model-backend@1.4.8
  - @milaboratories/pl-model-common@1.46.2
  - @milaboratories/pf-spec-driver@1.4.16
  - @milaboratories/computable@2.9.5
  - @milaboratories/pf-driver@1.7.14
  - @milaboratories/pl-client@3.11.5
  - @milaboratories/pl-deployments@3.0.8
  - @milaboratories/pl-drivers@1.16.1
  - @milaboratories/pl-errors@1.4.23
  - @milaboratories/pl-http@1.2.4
  - @milaboratories/pl-tree@1.12.13
  - @milaboratories/ts-helpers@1.8.3
  - @milaboratories/helpers@1.14.2
  - @platforma-sdk/model@1.79.20
  - @milaboratories/resolve-helper@1.1.3

## 1.64.37

### Patch Changes

- Updated dependencies [33be13c]
  - @platforma-sdk/block-tools@2.11.3
  - @platforma-sdk/workflow-tengo@6.6.5

## 1.64.36

### Patch Changes

- @platforma-sdk/workflow-tengo@6.6.5

## 1.64.35

### Patch Changes

- c73159f: Fix type error in PFrames driver
- 3a4036d: Bump `@milaboratories/pframes-rs-*` to 1.1.52, which now populates `bytesMissed` in the serv cache counters. Make `bytesMissed` required on `CacheCounters` accordingly.
- Updated dependencies [907f87c]
- Updated dependencies [3a4036d]
  - @platforma-sdk/workflow-tengo@6.6.4
  - @milaboratories/pl-model-middle-layer@1.30.8
  - @milaboratories/pf-spec-driver@1.4.15
  - @milaboratories/pf-driver@1.7.13
  - @platforma-sdk/model@1.79.17
  - @platforma-sdk/block-tools@2.11.2

## 1.64.34

### Patch Changes

- f54a040: Propagate wasm dependencies through the cached template upload path. `flattenV3Tree` in `template_cache.ts` previously skipped `tpl.wasm` entries entirely — the loadTemplateCached path (used by dev-v2 blocks and others) silently stripped wasm field declarations during upload, leaving the backend's `PlTemplateV1` resource with no `wasm/<alias>` fields. As a result `RuntimeV1.deps.Wasm` was empty at render time and `plapi.loadWasm` aborted with `alias "<id>" is not a wasm dependency of this template` even though the bytes were bundled in the block-pack. Adds `hashWasmV3`, a `processWasm` helper, and the wasm field wiring in `processTemplate`, mirroring the handling already present in `direct_template_loader_v3.ts`.

## 1.64.33

### Patch Changes

- Updated dependencies [2760ae1]
- Updated dependencies [b863d05]
- Updated dependencies [1d11fb7]
  - @milaboratories/pl-model-common@1.46.2
  - @milaboratories/pl-drivers@1.16.1
  - @milaboratories/pl-model-middle-layer@1.30.7
  - @platforma-sdk/model@1.79.15
  - @milaboratories/pf-spec-driver@1.4.14
  - @milaboratories/pf-driver@1.7.12
  - @milaboratories/pl-client@3.11.5
  - @milaboratories/pl-deployments@3.0.8
  - @platforma-sdk/block-tools@2.11.1
  - @milaboratories/pl-model-backend@1.4.8
  - @milaboratories/pl-errors@1.4.23
  - @milaboratories/pl-tree@1.12.13
  - @platforma-sdk/workflow-tengo@6.6.3

## 1.64.32

### Patch Changes

- Updated dependencies [22830cc]
  - @platforma-sdk/model@1.79.14

## 1.64.31

### Patch Changes

- @platforma-sdk/workflow-tengo@6.6.3

## 1.64.30

### Patch Changes

- Updated dependencies [10944e8]
- Updated dependencies [cf7b5c4]
  - @platforma-sdk/block-tools@2.11.0

## 1.64.29

### Patch Changes

- ae79571: Add `DownloadDriver.getContentDirect(handle, options?)` — same result as `getContent`, but it never reads from or writes to the ranges cache (a fresh read straight from storage that does not populate the cache). For local handles it is identical to `getContent`, since local content never uses the ranges cache.

  The PFrames data-source blob reader (`pl-middle-layer` pool driver) now uses `getContentDirect`, since PFrames manages its own caching and should not populate the ranges cache.

- 2019cf9: Wire the persistent parquet blob cache into the PFrames remote blob provider, bumping `@milaboratories/pframes-rs-*` to 1.1.48 (which ships the caching runtime). Downloaded parquet byte ranges are now served from a local cache that survives restarts, backed by a new `parquetCachePath` (default `<workDir>/parquetCache`, not emptied on startup). Cache tuning is exposed via `parquetCacheOps` (defaults: 8 GiB budget, 0.2 single-file admission fraction, 50k tracked files), and `getCacheMetrics()` / `resetCache()` now report real data instead of `null` / no-op.
- Updated dependencies [ae79571]
- Updated dependencies [b4098f0]
- Updated dependencies [4df307e]
  - @milaboratories/pl-drivers@1.16.0
  - @milaboratories/pf-spec-driver@1.4.13
  - @milaboratories/pf-driver@1.7.11
  - @platforma-sdk/workflow-tengo@6.6.2
  - @platforma-sdk/model@1.79.6

## 1.64.28

### Patch Changes

- Updated dependencies [459c878]
  - @platforma-sdk/block-tools@2.10.19

## 1.64.27

### Patch Changes

- Updated dependencies [cb68219]
  - @platforma-sdk/workflow-tengo@6.6.1

## 1.64.26

### Patch Changes

- Updated dependencies [20a96b5]
  - @platforma-sdk/block-tools@2.10.18
  - @milaboratories/pl-model-backend@1.4.7
  - @milaboratories/pl-model-common@1.46.1
  - @milaboratories/pl-model-middle-layer@1.30.6
  - @milaboratories/pf-spec-driver@1.4.12
  - @milaboratories/computable@2.9.5
  - @milaboratories/pf-driver@1.7.10
  - @milaboratories/pl-client@3.11.4
  - @milaboratories/pl-deployments@3.0.7
  - @milaboratories/pl-drivers@1.15.6
  - @milaboratories/pl-errors@1.4.22
  - @milaboratories/pl-http@1.2.4
  - @milaboratories/pl-tree@1.12.12
  - @milaboratories/ts-helpers@1.8.3
  - @milaboratories/helpers@1.14.2
  - @platforma-sdk/model@1.79.6

## 1.64.25

### Patch Changes

- Updated dependencies [7ac2f79]
  - @platforma-sdk/block-tools@2.10.17
  - @milaboratories/pl-model-backend@1.4.7
  - @milaboratories/pl-model-common@1.46.1
  - @milaboratories/pl-model-middle-layer@1.30.6
  - @milaboratories/pf-spec-driver@1.4.12
  - @milaboratories/computable@2.9.5
  - @milaboratories/pf-driver@1.7.10
  - @milaboratories/pl-client@3.11.4
  - @milaboratories/pl-deployments@3.0.7
  - @milaboratories/pl-drivers@1.15.6
  - @milaboratories/pl-errors@1.4.22
  - @milaboratories/pl-http@1.2.4
  - @milaboratories/pl-tree@1.12.12
  - @milaboratories/ts-helpers@1.8.3
  - @milaboratories/helpers@1.14.2
  - @platforma-sdk/model@1.79.6

## 1.64.24

### Patch Changes

- Updated dependencies [508fdcb]
  - @milaboratories/pl-model-middle-layer@1.30.6
  - @milaboratories/pf-driver@1.7.10
  - @milaboratories/pf-spec-driver@1.4.12
  - @platforma-sdk/model@1.79.6
  - @platforma-sdk/block-tools@2.10.16

## 1.64.23

### Patch Changes

- Updated dependencies [673e3c8]
  - @platforma-sdk/workflow-tengo@6.6.0

## 1.64.22

### Patch Changes

- Updated dependencies [63689d1]
  - @platforma-sdk/block-tools@2.10.15

## 1.64.21

### Patch Changes

- 48f8210: Add the caching object store contract to `PFrameInternal`: `CacheConfig`, `CacheCounters`, `CacheMetrics`, `CachingObjectStore`, `CachingObjectStoreOptions`, and `HttpHelpers.createCachingObjectStore`. These declare the type surface for a persistent byte-range cache that wraps an upstream `ObjectStore` and exposes metrics/reset/disposal; the runtime implementation lands in `@milaboratories/pframes-rs-node`. The reserved caching slot is dropped from `RequestHandlerOptions` — caching is composed by wrapping the store before it reaches the request handler.

  Wire `getCacheMetrics()` / `resetCache()` through the driver: declared on `AbstractInternalPFrameDriver` alongside `pprofDump`, added to the internal `RemoteBlobProvider` interface, and delegated from `AbstractPFrameDriver` to its remote blob provider. Until the cache is wired into the parquet object store, both the production and test-double providers return `null` metrics and treat reset as a no-op.

- Updated dependencies [48f8210]
  - @milaboratories/pl-model-middle-layer@1.30.5
  - @milaboratories/pf-driver@1.7.9
  - @milaboratories/pf-spec-driver@1.4.11
  - @platforma-sdk/model@1.79.3
  - @platforma-sdk/block-tools@2.10.14

## 1.64.20

### Patch Changes

- Updated dependencies [958289c]
  - @milaboratories/pl-model-common@1.46.1
  - @milaboratories/pf-driver@1.7.8
  - @milaboratories/pl-model-middle-layer@1.30.4
  - @milaboratories/pf-spec-driver@1.4.10
  - @milaboratories/pl-client@3.11.4
  - @milaboratories/pl-deployments@3.0.7
  - @milaboratories/pl-drivers@1.15.6
  - @platforma-sdk/model@1.79.2
  - @platforma-sdk/block-tools@2.10.13
  - @milaboratories/pl-model-backend@1.4.7
  - @milaboratories/pl-errors@1.4.22
  - @milaboratories/pl-tree@1.12.12
  - @platforma-sdk/workflow-tengo@6.5.1

## 1.64.19

### Patch Changes

- Updated dependencies [067437a]
  - @platforma-sdk/workflow-tengo@6.5.1

## 1.64.18

### Patch Changes

- Updated dependencies [d4622fa]
  - @platforma-sdk/model@1.79.0

## 1.64.17

### Patch Changes

- Updated dependencies [f7c21df]
  - @milaboratories/pl-model-middle-layer@1.30.3
  - @milaboratories/pf-spec-driver@1.4.9
  - @milaboratories/pf-driver@1.7.7
  - @platforma-sdk/model@1.78.16
  - @platforma-sdk/block-tools@2.10.12

## 1.64.16

### Patch Changes

- Updated dependencies [83f99e5]
  - @platforma-sdk/workflow-tengo@6.5.0

## 1.64.15

### Patch Changes

- Updated dependencies [d43acf1]
  - @platforma-sdk/workflow-tengo@6.4.0

## 1.64.14

### Patch Changes

- Updated dependencies [51c4c8e]
- Updated dependencies [51c4c8e]
  - @milaboratories/pf-driver@1.7.6
  - @milaboratories/pl-model-middle-layer@1.30.2
  - @platforma-sdk/model@1.78.13
  - @milaboratories/pf-spec-driver@1.4.8
  - @platforma-sdk/block-tools@2.10.11

## 1.64.13

### Patch Changes

- Updated dependencies [d314bbb]
  - @milaboratories/pl-model-middle-layer@1.30.1
  - @milaboratories/pf-spec-driver@1.4.7
  - @milaboratories/pf-driver@1.7.5
  - @platforma-sdk/workflow-tengo@6.3.3
  - @platforma-sdk/model@1.78.12
  - @platforma-sdk/block-tools@2.10.10

## 1.64.12

### Patch Changes

- Updated dependencies [8cbe874]
  - @milaboratories/ts-helpers@1.8.3
  - @milaboratories/pf-driver@1.7.4
  - @milaboratories/computable@2.9.5
  - @milaboratories/pl-client@3.11.3
  - @milaboratories/pl-deployments@3.0.6
  - @milaboratories/pl-drivers@1.15.5
  - @milaboratories/pl-errors@1.4.21
  - @milaboratories/pl-tree@1.12.11
  - @platforma-sdk/block-tools@2.10.9
  - @platforma-sdk/model@1.78.9
  - @milaboratories/pl-model-backend@1.4.6
  - @platforma-sdk/workflow-tengo@6.3.2

## 1.64.11

### Patch Changes

- Updated dependencies [5eb93c5]
  - @milaboratories/pl-model-middle-layer@1.30.0
  - @milaboratories/pf-spec-driver@1.4.6
  - @milaboratories/pf-driver@1.7.3
  - @platforma-sdk/model@1.78.9
  - @platforma-sdk/block-tools@2.10.8

## 1.64.10

### Patch Changes

- Updated dependencies [89f248c]
  - @platforma-sdk/workflow-tengo@6.3.2

## 1.64.9

### Patch Changes

- Updated dependencies [60b13d1]
  - @milaboratories/pl-model-common@1.46.0
  - @milaboratories/pf-driver@1.7.2
  - @milaboratories/pl-model-middle-layer@1.29.2
  - @milaboratories/pf-spec-driver@1.4.5
  - @milaboratories/pl-client@3.11.2
  - @milaboratories/pl-deployments@3.0.5
  - @milaboratories/pl-drivers@1.15.4
  - @platforma-sdk/model@1.78.7
  - @platforma-sdk/block-tools@2.10.7
  - @milaboratories/pl-model-backend@1.4.5
  - @milaboratories/pl-errors@1.4.20
  - @milaboratories/pl-tree@1.12.10
  - @platforma-sdk/workflow-tengo@6.3.1

## 1.64.8

### Patch Changes

- c9dccff: Bump `@milaboratories/pframes-rs-*` to 1.1.42 and migrate the PFrame driver to the `PTableV11` / `PFrameReadAPIV14` / `PFrameV16` / `PFrameFactoryV7` interface family.

  `exportPTable` now honours `columnIndices`: it builds a unified column-index → header-name map and passes it to `PTableV11.export`, which both selects the columns to export and names them (emitted in ascending index order). The superseded `PTableV10` / `PFrameReadAPIV13` / `PFrameV15` / `PFrameFactoryV6` interfaces are removed.

- Updated dependencies [c9dccff]
  - @milaboratories/pl-model-middle-layer@1.29.1
  - @milaboratories/pf-driver@1.7.1
  - @milaboratories/pf-spec-driver@1.4.4
  - @platforma-sdk/workflow-tengo@6.3.1
  - @platforma-sdk/model@1.78.6
  - @platforma-sdk/block-tools@2.10.6

## 1.64.7

### Patch Changes

- eb52193: Move `semver` from devDependencies to dependencies — it is imported at runtime by `block_registry/watcher.ts`. As a devDependency it was a phantom dependency: consumers like `@platforma-sdk/pl-cli` failed with `MODULE_NOT_FOUND: Cannot find package 'semver'` under pnpm 11's global virtual store (`pnpm dlx`), where ESM imports cannot resolve undeclared packages via hoisting.

## 1.64.6

### Patch Changes

- Updated dependencies [b0c2b5f]
  - @milaboratories/pl-model-common@1.45.0
  - @milaboratories/pl-model-middle-layer@1.29.0
  - @milaboratories/pf-driver@1.7.0
  - @milaboratories/pf-spec-driver@1.4.3
  - @milaboratories/pl-client@3.11.1
  - @milaboratories/pl-deployments@3.0.4
  - @milaboratories/pl-drivers@1.15.3
  - @platforma-sdk/model@1.78.4
  - @platforma-sdk/block-tools@2.10.5
  - @milaboratories/pl-model-backend@1.4.4
  - @milaboratories/pl-errors@1.4.19
  - @milaboratories/pl-tree@1.12.9
  - @platforma-sdk/workflow-tengo@6.3.0

## 1.64.5

### Patch Changes

- Updated dependencies [e61785b]
  - @milaboratories/pl-client@3.11.0
  - @milaboratories/pl-model-backend@1.4.3
  - @milaboratories/pl-drivers@1.15.2
  - @milaboratories/pl-errors@1.4.18
  - @milaboratories/pl-tree@1.12.8
  - @platforma-sdk/block-tools@2.10.4
  - @platforma-sdk/workflow-tengo@6.3.0

## 1.64.4

### Patch Changes

- Updated dependencies [fbff717]
- Updated dependencies [ad20256]
  - @milaboratories/pl-model-common@1.44.0
  - @milaboratories/pl-model-middle-layer@1.28.0
  - @milaboratories/pf-driver@1.6.0
  - @platforma-sdk/workflow-tengo@6.3.0
  - @milaboratories/pf-spec-driver@1.4.2
  - @milaboratories/pl-client@3.10.2
  - @milaboratories/pl-deployments@3.0.3
  - @milaboratories/pl-drivers@1.15.1
  - @platforma-sdk/model@1.78.2
  - @platforma-sdk/block-tools@2.10.3
  - @milaboratories/pl-model-backend@1.4.2
  - @milaboratories/pl-errors@1.4.17
  - @milaboratories/pl-tree@1.12.7

## 1.64.3

### Patch Changes

- Updated dependencies [9650c2b]
  - @platforma-sdk/model@1.78.1

## 1.64.2

### Patch Changes

- Updated dependencies [cddf5a8]
  - @platforma-sdk/model@1.78.0

## 1.64.1

### Patch Changes

- Updated dependencies [59c92e1]
  - @milaboratories/pf-driver@1.5.2
  - @platforma-sdk/model@1.77.20

## 1.64.0

### Minor Changes

- e4c4c21: support file link signing

### Patch Changes

- Updated dependencies [e4c4c21]
  - @milaboratories/pl-drivers@1.15.0

## 1.63.2

### Patch Changes

- Updated dependencies [d2d7fe5]
  - @milaboratories/pl-model-middle-layer@1.27.0
  - @milaboratories/pf-spec-driver@1.4.1
  - @milaboratories/pf-driver@1.5.1
  - @platforma-sdk/model@1.77.20
  - @platforma-sdk/block-tools@2.10.2

## 1.63.1

### Patch Changes

- Updated dependencies [c179f25]
  - @platforma-sdk/workflow-tengo@6.2.0

## 1.63.0

### Minor Changes

- 98092a6: Migrate pf-driver to the pframes-rs 1.1.38 V5 addon surface.

  - Bump `@milaboratories/pframes-rs-{node,wasip2,wasm}` to `1.1.38`.
  - `pf-driver` switches off the V4 addon API: `createTableV2({ tableSpec, dataQuery })` → `createTable(dataQuery)`, the per-column `addColumnSpec`/`setColumnData` loop → a single bulk `addColumns(...)`, and `getUniqueValues` now sends pre-resolved indices (`UniqueValuesRequestV2`) — axis indices via `expandAxes` + `findTableColumn`, filters via WASM-spec's stateless `rewriteLegacyFilters`. `params.tableSpec` is retained on the JS-side cache only.
  - `pl-model-middle-layer` drops the obsolete V4-era `PFrameInternal` interfaces (`PFrameFactoryAPIV4`, `PFrameReadAPIV11`, `PTableV8`, `PFrameV13`, `PFrameFactoryV4`); the published addon now implements `PFrameV14`/`PFrameFactoryV5`.
  - `pf-spec-driver` / `pl-model-common` expose `rewriteLegacyFilters` on `PFrameSpecDriver` (wired through the service registry and workflow VM bridge).

### Patch Changes

- Updated dependencies [98092a6]
  - @milaboratories/pl-model-common@1.43.0
  - @milaboratories/pl-model-middle-layer@1.26.0
  - @milaboratories/pf-spec-driver@1.4.0
  - @milaboratories/pf-driver@1.5.0
  - @milaboratories/pl-client@3.10.1
  - @milaboratories/pl-deployments@3.0.2
  - @milaboratories/pl-drivers@1.14.16
  - @platforma-sdk/model@1.77.18
  - @platforma-sdk/block-tools@2.10.1
  - @milaboratories/pl-model-backend@1.4.1
  - @milaboratories/pl-errors@1.4.16
  - @milaboratories/pl-tree@1.12.6
  - @platforma-sdk/workflow-tengo@6.1.0

## 1.62.0

### Minor Changes

- 0a3af02: MILAB-6145: tengo-builder learns a `wasm` artefact type; declare WASM runtime requirement on packed blocks.

  - `pl-tengo` detects `assets.importWasm("@pkg:id")` in tengo sources (regex-based, like the other `import*` calls) and resolves the bytes from each dependency's `package.json` `exports[*].wasm` condition. Subpath `.` maps to id `main`; `./foo` maps to id `foo`.
  - `@platforma-sdk/workflow-tengo`'s `assets` lib gains `importWasm(name)`, a thin wrapper over the new `plapi.loadWasm` host builtin. Returns the component's WIT-interface map directly — block authors index by canonical WIT interface name and JSON-marshal arguments / results at the call site. No SDK-side wrapper per consumer; the consuming file mentions the package id directly (same pattern as `importSoftware` / `importAsset`).
  - `BlockPackMeta` gains `requiredCapabilities?: string[]` — Desktop matches it
    against the backend's `serverInfo.capabilities` at install time. Forward-
    compatible with old Desktops (Zod's `z.object` strips unknown keys).
  - `pl-client`'s `MaintenanceAPI.Ping.Response` exposes the new `capabilities` field added in pl backend (proto field 9).
  - `pl-middle-layer` exposes a `serverCapabilities` getter alongside the existing `serverPlatform`.
  - `pl-tengo` enforces two build-time size guards that mirror backend ingest caps: each `.wasm` file must be ≤ 2 MiB raw (the backend stores it as a value resource, capped at 3 MiB after base64+JSON marshal), and each gzipped template pack must be ≤ ~3.4 MiB (backend `TemplatePackSizeLimit` is 3.5 MiB). Failures point at the offending artefact and, for over-large packs, list each WASM in the tree by size — so block authors see the cause at build time instead of getting an opaque "resource too large" error at publish or render.
  - `pl-client`'s `TestHelpers.getTestClient` JWT cache now keys on the live backend `instanceId` in addition to address / user / password / expiration. Prevents a stale JWT issued by a previous backend run (rotated `instanceId`) being handed to the first authenticated call after a restart — the test fixture re-logs in instead of surfacing `failed to authenticate request using any of available methods`.

### Patch Changes

- Updated dependencies [0a3af02]
  - @milaboratories/pl-client@3.10.0
  - @milaboratories/pl-model-backend@1.4.0
  - @milaboratories/pl-model-middle-layer@1.25.0
  - @platforma-sdk/block-tools@2.10.0
  - @platforma-sdk/workflow-tengo@6.1.0
  - @milaboratories/pl-drivers@1.14.15
  - @milaboratories/pl-errors@1.4.15
  - @milaboratories/pl-tree@1.12.5
  - @milaboratories/pf-spec-driver@1.3.22
  - @milaboratories/pf-driver@1.4.17
  - @platforma-sdk/model@1.77.17

## 1.61.12

### Patch Changes

- Updated dependencies [7a8aeea]
  - @milaboratories/pl-model-middle-layer@1.24.0
  - @milaboratories/pf-spec-driver@1.3.21
  - @milaboratories/pf-driver@1.4.16
  - @platforma-sdk/model@1.77.16
  - @platforma-sdk/block-tools@2.9.4

## 1.61.11

### Patch Changes

- Updated dependencies [a5bc059]
  - @milaboratories/pl-model-middle-layer@1.23.0
  - @milaboratories/pf-spec-driver@1.3.20
  - @milaboratories/pf-driver@1.4.15
  - @platforma-sdk/model@1.77.15
  - @platforma-sdk/block-tools@2.9.3

## 1.61.10

### Patch Changes

- Updated dependencies [7a5f121]
  - @platforma-sdk/workflow-tengo@6.0.0

## 1.61.9

### Patch Changes

- Updated dependencies [0c317f5]
  - @milaboratories/pl-client@3.9.2
  - @milaboratories/pl-model-backend@1.3.5
  - @milaboratories/pl-drivers@1.14.14
  - @milaboratories/pl-errors@1.4.14
  - @milaboratories/pl-tree@1.12.4
  - @platforma-sdk/block-tools@2.9.2
  - @platforma-sdk/workflow-tengo@5.26.0

## 1.61.8

### Patch Changes

- Updated dependencies [a0a909c]
  - @milaboratories/pl-client@3.9.1
  - @milaboratories/pl-model-backend@1.3.4
  - @milaboratories/pl-drivers@1.14.13
  - @milaboratories/pl-errors@1.4.13
  - @milaboratories/pl-tree@1.12.3
  - @platforma-sdk/block-tools@2.9.1
  - @platforma-sdk/workflow-tengo@5.26.0

## 1.61.7

### Patch Changes

- Updated dependencies [d9ede09]
  - @milaboratories/pl-model-middle-layer@1.22.0
  - @platforma-sdk/block-tools@2.9.0
  - @milaboratories/pf-spec-driver@1.3.19
  - @milaboratories/pf-driver@1.4.14
  - @platforma-sdk/model@1.77.11

## 1.61.6

### Patch Changes

- Updated dependencies [62e11be]
  - @milaboratories/pl-model-middle-layer@1.21.0
  - @milaboratories/pf-driver@1.4.13
  - @milaboratories/pf-spec-driver@1.3.18
  - @platforma-sdk/model@1.77.10
  - @platforma-sdk/block-tools@2.8.4

## 1.61.5

### Patch Changes

- Updated dependencies [8c027a2]
  - @milaboratories/pl-deployments@3.0.1

## 1.61.4

### Patch Changes

- Updated dependencies [0ce161f]
  - @platforma-sdk/workflow-tengo@5.26.0
  - @milaboratories/pl-client@3.9.0
  - @milaboratories/pl-model-backend@1.3.3
  - @milaboratories/pl-drivers@1.14.12
  - @milaboratories/pl-errors@1.4.12
  - @milaboratories/pl-tree@1.12.2
  - @platforma-sdk/block-tools@2.8.3

## 1.61.3

### Patch Changes

- Updated dependencies [af6f1c0]
  - @milaboratories/pl-client@3.8.1
  - @milaboratories/pl-tree@1.12.1
  - @milaboratories/pl-model-backend@1.3.2
  - @milaboratories/pl-drivers@1.14.11
  - @milaboratories/pl-errors@1.4.11
  - @platforma-sdk/block-tools@2.8.2
  - @platforma-sdk/workflow-tengo@5.25.0

## 1.61.2

### Patch Changes

- Updated dependencies [8d93fdf]
  - @milaboratories/pl-deployments@3.0.0

## 1.61.1

### Patch Changes

- Updated dependencies [c097727]
- Updated dependencies [c097727]
  - @milaboratories/pl-deployments@2.18.0
  - @milaboratories/pl-client@3.8.0
  - @milaboratories/pl-tree@1.12.0
  - @milaboratories/pl-model-backend@1.3.1
  - @milaboratories/pl-drivers@1.14.10
  - @milaboratories/pl-errors@1.4.10
  - @platforma-sdk/block-tools@2.8.1
  - @platforma-sdk/workflow-tengo@5.25.0

## 1.61.0

### Minor Changes

- 030e8c2: MILAB-6145: tengo-builder learns a `wasm` artefact type; declare WASM runtime requirement on packed blocks.

  - `pl-tengo` detects `assets.importWasm("@pkg:id")` in tengo sources (regex-based, like the other `import*` calls) and resolves the bytes from each dependency's `package.json` `exports[*].wasm` condition. Subpath `.` maps to id `main`; `./foo` maps to id `foo`.
  - `@platforma-sdk/workflow-tengo` ships a new opt-in lib `:pframes-rs` that wraps `assets.importWasm("@milaboratories/pframes-rs-wasip2:main")`. Blocks that import `:pframes-rs` automatically pull the 1.7 MB pframes-rs wasm into their templates' packs; blocks that don't stay lean.
  - `BlockPackMeta` gains `requiredCapabilities?: string[]` — Desktop matches it
    against the backend's `serverInfo.capabilities` at install time. Forward-
    compatible with old Desktops (Zod's `z.object` strips unknown keys).
  - `pl-client`'s `MaintenanceAPI.Ping.Response` exposes the new `capabilities` field added in pl backend (proto field 9).
  - `pl-middle-layer` exposes a `serverCapabilities` getter alongside the existing `serverPlatform`.
  - `pl-tengo` enforces two build-time size guards that mirror backend ingest caps: each `.wasm` file must be ≤ 2 MiB raw (the backend stores it as a value resource, capped at 3 MiB after base64+JSON marshal), and each gzipped template pack must be ≤ ~3.4 MiB (backend `TemplatePackSizeLimit` is 3.5 MiB). Failures point at the offending artefact and, for over-large packs, list each WASM in the tree by size — so block authors see the cause at build time instead of getting an opaque "resource too large" error at publish or render.

### Patch Changes

- Updated dependencies [030e8c2]
  - @milaboratories/pl-client@3.7.0
  - @milaboratories/pl-model-backend@1.3.0
  - @milaboratories/pl-model-middle-layer@1.20.0
  - @platforma-sdk/block-tools@2.8.0
  - @platforma-sdk/workflow-tengo@5.25.0
  - @milaboratories/pl-drivers@1.14.9
  - @milaboratories/pl-errors@1.4.9
  - @milaboratories/pl-tree@1.11.2
  - @milaboratories/pf-spec-driver@1.3.17
  - @milaboratories/pf-driver@1.4.12
  - @platforma-sdk/model@1.77.4

## 1.60.5

### Patch Changes

- 2d719ea: Tolerate incomplete PColumn data when building PFrames: on parse failure (e.g. resource not ready, partial fields), fall back to empty `JsonDataInfo` for that column instead of failing the whole frame.

## 1.60.4

### Patch Changes

- Updated dependencies [6066082]
  - @milaboratories/pl-client@3.6.0
  - @milaboratories/pl-model-backend@1.2.30
  - @milaboratories/pl-model-common@1.42.0
  - @milaboratories/pl-model-middle-layer@1.19.4
  - @milaboratories/pf-spec-driver@1.3.16
  - @milaboratories/computable@2.9.4
  - @milaboratories/pf-driver@1.4.11
  - @milaboratories/pl-deployments@2.17.18
  - @milaboratories/pl-drivers@1.14.8
  - @milaboratories/pl-errors@1.4.8
  - @milaboratories/pl-http@1.2.4
  - @milaboratories/pl-tree@1.11.1
  - @milaboratories/ts-helpers@1.8.2
  - @milaboratories/helpers@1.14.2
  - @platforma-sdk/model@1.77.0
  - @platforma-sdk/block-tools@2.7.25
  - @platforma-sdk/workflow-tengo@5.24.0

## 1.60.3

### Patch Changes

- Updated dependencies [40f11d2]
  - @platforma-sdk/workflow-tengo@5.24.0

## 1.60.2

### Patch Changes

- f302c2f: Fix block VM OOM diagnostics

  - Fix off-by-one bug in `ErrorRepository.getOriginal` that mangled native QuickJS error names into nonsense like `nalError` when `cause.name` did not contain a `/uuid:` suffix; native errors (`InternalError: out of memory`, stack overflow) now surface verbatim.
  - Log `currentStorageJson` and payload (full JSON content + sizes) on storage-update failure, and log sizes on entry when `MI_LOG_JS_EXEC_STAT` is set, so VM OOMs are diagnosable from logs.

- Updated dependencies [f302c2f]
- Updated dependencies [f302c2f]
  - @platforma-sdk/model@1.77.0

## 1.60.1

### Patch Changes

- Updated dependencies [33b2425]
  - @milaboratories/pl-deployments@2.17.18

## 1.60.0

### Minor Changes

- b1ea44e: optimize resource tree updates

### Patch Changes

- Updated dependencies [b1ea44e]
  - @milaboratories/pl-client@3.5.0
  - @milaboratories/pl-tree@1.11.0
  - @milaboratories/pl-model-backend@1.2.29
  - @milaboratories/pl-drivers@1.14.7
  - @milaboratories/pl-errors@1.4.7
  - @platforma-sdk/workflow-tengo@5.23.0

## 1.59.15

### Patch Changes

- Updated dependencies [b4f9e33]
  - @platforma-sdk/model@1.76.5

## 1.59.14

### Patch Changes

- Updated dependencies [2b928af]
  - @milaboratories/pl-model-common@1.42.0
  - @milaboratories/pf-driver@1.4.11
  - @milaboratories/pf-spec-driver@1.3.16
  - @milaboratories/pl-model-middle-layer@1.19.4
  - @milaboratories/pl-client@3.4.2
  - @milaboratories/pl-deployments@2.17.17
  - @milaboratories/pl-drivers@1.14.6
  - @platforma-sdk/model@1.76.4
  - @platforma-sdk/block-tools@2.7.25
  - @milaboratories/pl-model-backend@1.2.28
  - @milaboratories/pl-errors@1.4.6
  - @milaboratories/pl-tree@1.10.6
  - @platforma-sdk/workflow-tengo@5.23.0

## 1.59.13

### Patch Changes

- Updated dependencies [e5e1ed5]
  - @platforma-sdk/workflow-tengo@5.23.0

## 1.59.12

### Patch Changes

- Updated dependencies [8dd1fa4]
  - @platforma-sdk/workflow-tengo@5.22.0

## 1.59.11

### Patch Changes

- d93d296: Support AbortSignal
- Updated dependencies [d93d296]
  - @platforma-sdk/block-tools@2.7.24

## 1.59.10

### Patch Changes

- Updated dependencies [b631ce0]
  - @platforma-sdk/model@1.75.10

## 1.59.9

### Patch Changes

- Updated dependencies [bcf1107]
  - @milaboratories/pl-client@3.4.1
  - @milaboratories/pl-model-backend@1.2.27
  - @milaboratories/pl-drivers@1.14.5
  - @milaboratories/pl-errors@1.4.5
  - @milaboratories/pl-tree@1.10.5
  - @platforma-sdk/workflow-tengo@5.21.0

## 1.59.8

### Patch Changes

- Updated dependencies [dd5db77]
  - @platforma-sdk/model@1.75.8

## 1.59.7

### Patch Changes

- Updated dependencies [846df2e]
  - @milaboratories/pf-spec-driver@1.3.15
  - @milaboratories/pf-driver@1.4.10
  - @platforma-sdk/model@1.75.5

## 1.59.6

### Patch Changes

- Updated dependencies [63dc54d]
  - @platforma-sdk/model@1.75.5

## 1.59.5

### Patch Changes

- Updated dependencies [e65c3b9]
  - @milaboratories/pl-client@3.4.0
  - @milaboratories/pl-model-backend@1.2.26
  - @milaboratories/pl-drivers@1.14.4
  - @milaboratories/pl-errors@1.4.4
  - @milaboratories/pl-tree@1.10.4
  - @platforma-sdk/workflow-tengo@5.21.0

## 1.59.4

### Patch Changes

- Updated dependencies [5d5e60e]
  - @platforma-sdk/workflow-tengo@5.21.0

## 1.59.3

### Patch Changes

- Updated dependencies [641c845]
  - @milaboratories/pl-model-common@1.41.2
  - @platforma-sdk/model@1.75.2
  - @milaboratories/pl-model-middle-layer@1.19.3
  - @milaboratories/pf-spec-driver@1.3.14
  - @milaboratories/pf-driver@1.4.9
  - @milaboratories/pl-client@3.3.3
  - @milaboratories/pl-deployments@2.17.16
  - @milaboratories/pl-drivers@1.14.3
  - @platforma-sdk/block-tools@2.7.23
  - @milaboratories/pl-model-backend@1.2.25
  - @milaboratories/pl-errors@1.4.3
  - @milaboratories/pl-tree@1.10.3
  - @platforma-sdk/workflow-tengo@5.20.1

## 1.59.2

### Patch Changes

- Updated dependencies [6bac267]
  - @milaboratories/helpers@1.14.2
  - @milaboratories/pl-model-common@1.41.1
  - @milaboratories/pl-model-middle-layer@1.19.2
  - @milaboratories/pf-spec-driver@1.3.13
  - @milaboratories/pf-driver@1.4.8
  - @milaboratories/pl-drivers@1.14.2
  - @milaboratories/ts-helpers@1.8.2
  - @platforma-sdk/model@1.75.1
  - @milaboratories/pl-client@3.3.2
  - @milaboratories/pl-deployments@2.17.15
  - @platforma-sdk/block-tools@2.7.22
  - @milaboratories/computable@2.9.4
  - @milaboratories/pl-errors@1.4.2
  - @milaboratories/pl-tree@1.10.2
  - @milaboratories/pl-model-backend@1.2.24
  - @platforma-sdk/workflow-tengo@5.20.1

## 1.59.1

### Patch Changes

- Updated dependencies [cb9e0ba]
  - @milaboratories/pl-model-common@1.41.0
  - @platforma-sdk/model@1.75.0
  - @milaboratories/pl-model-middle-layer@1.19.1
  - @milaboratories/pf-spec-driver@1.3.12
  - @milaboratories/pf-driver@1.4.7
  - @milaboratories/pl-client@3.3.1
  - @milaboratories/pl-deployments@2.17.14
  - @milaboratories/pl-drivers@1.14.1
  - @platforma-sdk/block-tools@2.7.21
  - @milaboratories/pl-model-backend@1.2.23
  - @milaboratories/pl-errors@1.4.1
  - @milaboratories/pl-tree@1.10.1
  - @platforma-sdk/workflow-tengo@5.20.1

## 1.59.0

### Minor Changes

- 72a9e61: Support signatures tracking and strict security mode of backend

### Patch Changes

- Updated dependencies [72a9e61]
  - @milaboratories/pl-model-middle-layer@1.19.0
  - @milaboratories/pl-drivers@1.14.0
  - @milaboratories/pl-client@3.3.0
  - @milaboratories/pl-errors@1.4.0
  - @milaboratories/pl-model-common@1.40.0
  - @milaboratories/pl-tree@1.10.0
  - @milaboratories/pf-spec-driver@1.3.11
  - @milaboratories/pf-driver@1.4.6
  - @platforma-sdk/model@1.74.0
  - @platforma-sdk/block-tools@2.7.20
  - @milaboratories/pl-model-backend@1.2.22
  - @milaboratories/pl-deployments@2.17.13
  - @milaboratories/computable@2.9.3
  - @milaboratories/pl-http@1.2.4
  - @milaboratories/ts-helpers@1.8.1
  - @milaboratories/helpers@1.14.1
  - @platforma-sdk/workflow-tengo@5.20.1

## 1.58.4

### Patch Changes

- Updated dependencies [518ac71]
  - @milaboratories/pf-spec-driver@1.3.10
  - @platforma-sdk/model@1.73.3

## 1.58.3

### Patch Changes

- Updated dependencies [114448e]
  - @platforma-sdk/model@1.73.3

## 1.58.2

### Patch Changes

- 16fb5a6: Fix PFrame errors in duplicated projects when the original is recalculated. The blob pools deduplicated entries by rid but resolved through the first acquirer's `PlTreeEntry`; once that tree dropped the resource, other projects sharing the entry started failing with "resource not found in the tree" and parquet HTTP 500s. Snapshots are now captured at parse time and the pools resolve via the snapshot directly, keeping cross-project dedup intact.

## 1.58.1

### Patch Changes

- Updated dependencies [2df0aff]
  - @platforma-sdk/model@1.73.0
  - @platforma-sdk/workflow-tengo@5.20.1

## 1.58.0

### Minor Changes

- 731ab44: Add `requiresPFramesVersion` block feature flag. Blocks can declare a minimum PFrames version requirement; the middle layer registers the supported version as a runtime capability.

### Patch Changes

- Updated dependencies [731ab44]
  - @platforma-sdk/model@1.72.0
  - @milaboratories/pl-model-common@1.39.0
  - @milaboratories/pl-model-middle-layer@1.18.10
  - @milaboratories/pf-spec-driver@1.3.9
  - @milaboratories/pf-driver@1.4.5
  - @milaboratories/pl-client@3.2.5
  - @milaboratories/pl-deployments@2.17.12
  - @milaboratories/pl-drivers@1.13.1
  - @platforma-sdk/block-tools@2.7.19
  - @milaboratories/pl-model-backend@1.2.21
  - @milaboratories/pl-errors@1.3.13
  - @milaboratories/pl-tree@1.9.23
  - @platforma-sdk/workflow-tengo@5.20.0

## 1.57.1

### Patch Changes

- Updated dependencies [92727be]
  - @platforma-sdk/workflow-tengo@5.20.0

## 1.57.0

### Minor Changes

- 6369956: Show table with partial data

### Patch Changes

- Updated dependencies [6369956]
  - @milaboratories/pl-drivers@1.13.0
  - @platforma-sdk/workflow-tengo@5.19.0
  - @milaboratories/pl-model-common@1.38.0
  - @platforma-sdk/model@1.71.0
  - @milaboratories/pl-model-middle-layer@1.18.9
  - @milaboratories/pf-spec-driver@1.3.8
  - @milaboratories/pf-driver@1.4.4
  - @milaboratories/pl-client@3.2.4
  - @milaboratories/pl-deployments@2.17.11
  - @platforma-sdk/block-tools@2.7.18
  - @milaboratories/pl-model-backend@1.2.20
  - @milaboratories/pl-errors@1.3.12
  - @milaboratories/pl-tree@1.9.22

## 1.56.2

### Patch Changes

- a40505e: Add `EnrichmentRef` — a versioned envelope around a terminal column hit
  and an ordered linker path, mirroring `PrimaryRef`'s pattern so the
  dependency scanner deep-walks `PlRef`s inside it without changes. Adds
  `EnrichmentStep`, `isEnrichmentRef`, `createEnrichmentRef` exports.
  Today only `linker` steps are supported; the `type` discriminant leaves
  room for future step kinds.

  `tableBuilder.addColumn` / `addColumns` accept `EnrichmentRef` and
  `ResolvedEnrichmentRef`. The `:pframes.build-table` ephemeral registers
  the hit + every hop column in the PFrame, calls
  `pframes.build-query.buildQuery` to assemble the query, and hands the
  resulting `SpecQueryJoinEntry` straight to `pt.p._rawQueryEntry` — ptabler
  resolves the linker join natively, no node-by-node translation.

  Adds `pt.p._rawQueryEntry(columnsByName, joinEntry)` (internal — `_`
  prefixed) for wrapping a pre-built `SpecQueryJoinEntry` (e.g. from
  `bquery.buildQuery`) into a PEntry. Application code should compose
  with the public builders (`p.column / p.inner / p.linkerJoin / …`).

  The spec distiller now preserves the `pl7.app/isLinkerColumn`
  annotation on column specs (all other annotations are still stripped).
  ptabler reads this annotation at execution time to populate the spec
  frame's linker index — without it, `linkerJoin` queries silently
  degrade to inner joins.

  Drops the `qualifications` field from the typed shapes of
  `DiscoverColumnsLinkerStep`, `MatchVariant.path[]` items, and
  `DiscoveredPColumn`'s linker path items. Per-step linker qualifications
  were always empty (qualifications attach to query/hit ends, not to
  intermediate steps) — `BuildQuery` already discarded them, and the
  tooltip / `createPlDataTableV3` consumers were forwarding empty arrays.

  `DiscoveredPColumnId` no longer carries per-step `qualifications` in
  its canonicalized JSON form. The Rust side still emits the field on
  the wire; the TS deserializer ignores it.

- Updated dependencies [a40505e]
  - @milaboratories/pl-model-common@1.37.0
  - @platforma-sdk/model@1.70.0
  - @platforma-sdk/workflow-tengo@5.18.0
  - @milaboratories/pf-driver@1.4.3
  - @milaboratories/pf-spec-driver@1.3.7
  - @milaboratories/pl-model-middle-layer@1.18.8
  - @milaboratories/pl-client@3.2.3
  - @milaboratories/pl-deployments@2.17.10
  - @milaboratories/pl-drivers@1.12.23
  - @platforma-sdk/block-tools@2.7.17
  - @milaboratories/pl-model-backend@1.2.19
  - @milaboratories/pl-errors@1.3.11
  - @milaboratories/pl-tree@1.9.21

## 1.56.1

### Patch Changes

- Updated dependencies [faa0781]
  - @platforma-sdk/workflow-tengo@5.17.0

## 1.56.0

### Minor Changes

- d8f985a: Correct show label columns and simplify join for big projects

### Patch Changes

- Updated dependencies [d8f985a]
  - @platforma-sdk/model@1.69.0

## 1.55.29

### Patch Changes

- Updated dependencies [f28bb32]
  - @milaboratories/pl-deployments@2.17.9
  - @milaboratories/computable@2.9.3
  - @milaboratories/pl-errors@1.3.10
  - @milaboratories/pl-tree@1.9.20
  - @milaboratories/pl-model-common@1.36.2
  - @platforma-sdk/model@1.68.8
  - @milaboratories/pl-drivers@1.12.22
  - @milaboratories/pl-model-middle-layer@1.18.7
  - @milaboratories/pf-spec-driver@1.3.6
  - @milaboratories/pf-driver@1.4.2
  - @milaboratories/pl-client@3.2.2
  - @platforma-sdk/block-tools@2.7.16
  - @milaboratories/pl-model-backend@1.2.18
  - @platforma-sdk/workflow-tengo@5.16.0

## 1.55.28

### Patch Changes

- Updated dependencies [e1bb3ba]
  - @platforma-sdk/model@1.68.7

## 1.55.27

### Patch Changes

- Updated dependencies [557d174]
  - @platforma-sdk/model@1.68.6

## 1.55.26

### Patch Changes

- Updated dependencies [c1baeb8]
  - @platforma-sdk/model@1.68.5

## 1.55.25

### Patch Changes

- Updated dependencies [e5596f5]
- Updated dependencies [e5596f5]
- Updated dependencies [e5596f5]
  - @platforma-sdk/workflow-tengo@5.16.0
  - @milaboratories/pl-model-common@1.36.1
  - @milaboratories/pl-model-middle-layer@1.18.6
  - @milaboratories/pf-spec-driver@1.3.5
  - @milaboratories/pf-driver@1.4.1
  - @milaboratories/pl-client@3.2.1
  - @milaboratories/pl-deployments@2.17.8
  - @milaboratories/pl-drivers@1.12.21
  - @platforma-sdk/model@1.68.4
  - @platforma-sdk/block-tools@2.7.15
  - @milaboratories/pl-model-backend@1.2.17
  - @milaboratories/pl-errors@1.3.9
  - @milaboratories/pl-tree@1.9.19

## 1.55.24

### Patch Changes

- Updated dependencies [58a28bc]
  - @milaboratories/pl-client@3.2.0
  - @milaboratories/pl-model-backend@1.2.16
  - @milaboratories/pl-drivers@1.12.20
  - @milaboratories/pl-errors@1.3.8
  - @milaboratories/pl-tree@1.9.18
  - @platforma-sdk/workflow-tengo@5.15.1

## 1.55.23

### Patch Changes

- 425b6b3: inferAllReferencedBlocks: detect PlRef embedded as canonicalized JSON string (global-form PObjectId) and account for it in block upstreams the same way as object-shaped PlRef.
- Updated dependencies [425b6b3]
  - @platforma-sdk/workflow-tengo@5.15.1

## 1.55.22

### Patch Changes

- Updated dependencies [5420fea]
- Updated dependencies [5420fea]
- Updated dependencies [5420fea]
  - @milaboratories/pl-model-common@1.36.0
  - @milaboratories/pf-driver@1.4.0
  - @platforma-sdk/model@1.68.0
  - @milaboratories/pl-model-middle-layer@1.18.5
  - @milaboratories/pf-spec-driver@1.3.4
  - @milaboratories/pl-client@3.1.8
  - @milaboratories/pl-deployments@2.17.7
  - @milaboratories/pl-drivers@1.12.19
  - @platforma-sdk/block-tools@2.7.14
  - @milaboratories/pl-model-backend@1.2.15
  - @milaboratories/pl-errors@1.3.7
  - @milaboratories/pl-tree@1.9.17
  - @platforma-sdk/workflow-tengo@5.15.0

## 1.55.21

### Patch Changes

- Updated dependencies [10eec21]
- Updated dependencies [10eec21]
- Updated dependencies [10eec21]
  - @platforma-sdk/model@1.67.0
  - @milaboratories/pl-model-common@1.35.0
  - @platforma-sdk/workflow-tengo@5.15.0
  - @milaboratories/pl-model-middle-layer@1.18.4
  - @milaboratories/pf-spec-driver@1.3.3
  - @milaboratories/pf-driver@1.3.11
  - @milaboratories/pl-client@3.1.7
  - @milaboratories/pl-deployments@2.17.6
  - @milaboratories/pl-drivers@1.12.18
  - @platforma-sdk/block-tools@2.7.13
  - @milaboratories/pl-model-backend@1.2.14
  - @milaboratories/pl-errors@1.3.6
  - @milaboratories/pl-tree@1.9.16

## 1.55.20

### Patch Changes

- Updated dependencies [a2304be]
  - @milaboratories/pl-model-common@1.34.1
  - @platforma-sdk/model@1.66.2
  - @milaboratories/pl-model-middle-layer@1.18.3
  - @milaboratories/pf-spec-driver@1.3.2
  - @milaboratories/pf-driver@1.3.10
  - @milaboratories/pl-client@3.1.6
  - @milaboratories/pl-deployments@2.17.5
  - @milaboratories/pl-drivers@1.12.17
  - @platforma-sdk/block-tools@2.7.12
  - @milaboratories/pl-model-backend@1.2.13
  - @milaboratories/pl-errors@1.3.5
  - @milaboratories/pl-tree@1.9.15
  - @platforma-sdk/workflow-tengo@5.14.0

## 1.55.19

### Patch Changes

- Updated dependencies [8eb112a]
- Updated dependencies [8eb112a]
  - @milaboratories/pl-model-common@1.34.0
  - @milaboratories/pl-model-middle-layer@1.18.2
  - @milaboratories/pf-spec-driver@1.3.1
  - @milaboratories/pf-driver@1.3.9
  - @milaboratories/pl-client@3.1.5
  - @milaboratories/pl-deployments@2.17.4
  - @milaboratories/pl-drivers@1.12.16
  - @platforma-sdk/model@1.65.10
  - @platforma-sdk/block-tools@2.7.11
  - @milaboratories/pl-model-backend@1.2.12
  - @milaboratories/pl-errors@1.3.4
  - @milaboratories/pl-tree@1.9.14
  - @platforma-sdk/workflow-tengo@5.14.0

## 1.55.18

### Patch Changes

- 1411dea: Expose `buildQuery` and `listColumns` on `PFrameSpecDriver`:

  - `buildQuery(input: BuildQueryInput): SpecQueryJoinEntry` — pure
    spec-layer assembler that turns a terminal column plus an ordered
    path of wrapping steps (linker hops, filter joins) into a
    ready-to-compose `SpecQueryJoinEntry`. No frame handle is required
    (wires directly to the top-level export from `pframes-rs-wasm`).
  - `listColumns(handle: SpecFrameHandle): PColumnInfo[]` — enumerates
    every column registered in the spec frame. `hasData` is always
    `false` for spec-only frames.

  Both are also routed through the QuickJS service injector, so block
  models can call `ctx.services.pframeSpec.buildQuery(...)` and
  `ctx.services.pframeSpec.listColumns(handle)`.

  Bumps `@milaboratories/pframes-rs-wasm` to 1.1.26 (corrected V3:
  `buildQuery` at top level, `listColumns` on the frame resource). The
  pool type switches from `PFrameWasmV2` to `PFrameWasmV3`.

- Updated dependencies [1411dea]
  - @milaboratories/pl-model-common@1.33.0
  - @milaboratories/pf-spec-driver@1.3.0
  - @milaboratories/pl-model-middle-layer@1.18.1
  - @milaboratories/pf-driver@1.3.8
  - @milaboratories/pl-client@3.1.4
  - @milaboratories/pl-deployments@2.17.3
  - @milaboratories/pl-drivers@1.12.15
  - @platforma-sdk/model@1.65.9
  - @platforma-sdk/block-tools@2.7.10
  - @milaboratories/pl-model-backend@1.2.11
  - @milaboratories/pl-errors@1.3.3
  - @milaboratories/pl-tree@1.9.13
  - @platforma-sdk/workflow-tengo@5.14.0

## 1.55.17

### Patch Changes

- Updated dependencies [49485fd]
  - @milaboratories/pl-model-middle-layer@1.18.0
  - @milaboratories/pl-model-common@1.32.1
  - @milaboratories/pf-spec-driver@1.2.7
  - @milaboratories/pf-driver@1.3.7
  - @platforma-sdk/model@1.65.8
  - @platforma-sdk/block-tools@2.7.9
  - @milaboratories/pl-client@3.1.3
  - @milaboratories/pl-deployments@2.17.2
  - @milaboratories/pl-drivers@1.12.14
  - @milaboratories/pl-model-backend@1.2.10
  - @milaboratories/pl-errors@1.3.2
  - @milaboratories/pl-tree@1.9.12
  - @platforma-sdk/workflow-tengo@5.14.0

## 1.55.16

### Patch Changes

- Updated dependencies [20519be]
  - @platforma-sdk/workflow-tengo@5.14.0

## 1.55.15

### Patch Changes

- Updated dependencies [436d4a9]
  - @milaboratories/pl-model-common@1.32.0
  - @milaboratories/pl-model-middle-layer@1.17.0
  - @milaboratories/pf-spec-driver@1.2.6
  - @milaboratories/pf-driver@1.3.6
  - @milaboratories/pl-client@3.1.2
  - @milaboratories/pl-deployments@2.17.1
  - @milaboratories/pl-drivers@1.12.13
  - @platforma-sdk/model@1.65.6
  - @platforma-sdk/block-tools@2.7.8
  - @milaboratories/pl-model-backend@1.2.9
  - @milaboratories/pl-errors@1.3.1
  - @milaboratories/pl-tree@1.9.11
  - @platforma-sdk/workflow-tengo@5.13.3

## 1.55.14

### Patch Changes

- Updated dependencies [9942557]
  - @milaboratories/pl-errors@1.3.0
  - @milaboratories/pl-tree@1.9.10
  - @milaboratories/pl-drivers@1.12.12

## 1.55.13

### Patch Changes

- Updated dependencies [fd0b5e3]
  - @platforma-sdk/workflow-tengo@5.13.3
  - @platforma-sdk/model@1.65.4

## 1.55.12

### Patch Changes

- Updated dependencies [54f60b7]
  - @platforma-sdk/workflow-tengo@5.13.2
  - @platforma-sdk/model@1.65.3

## 1.55.11

### Patch Changes

- Updated dependencies [4be0ab0]
  - @milaboratories/pl-deployments@2.17.0

## 1.55.10

### Patch Changes

- Updated dependencies [646fee3]
  - @milaboratories/pl-drivers@1.12.11

## 1.55.9

### Patch Changes

- Updated dependencies [92ef20f]
  - @platforma-sdk/model@1.65.0

## 1.55.8

### Patch Changes

- Updated dependencies [559d124]
  - @platforma-sdk/model@1.64.0

## 1.55.7

### Patch Changes

- Updated dependencies [495939e]
  - @platforma-sdk/workflow-tengo@5.13.1

## 1.55.6

### Patch Changes

- Updated dependencies [9c3b6c2]
  - @milaboratories/pl-model-common@1.31.2
  - @milaboratories/pl-model-middle-layer@1.16.4
  - @milaboratories/pf-spec-driver@1.2.5
  - @milaboratories/pf-driver@1.3.5
  - @milaboratories/pl-client@3.1.1
  - @milaboratories/pl-deployments@2.16.6
  - @milaboratories/pl-drivers@1.12.10
  - @platforma-sdk/model@1.63.12
  - @platforma-sdk/block-tools@2.7.7
  - @milaboratories/pl-model-backend@1.2.8
  - @milaboratories/pl-errors@1.2.8
  - @milaboratories/pl-tree@1.9.9
  - @platforma-sdk/workflow-tengo@5.13.0

## 1.55.5

### Patch Changes

- Updated dependencies [aeee41f]
  - @platforma-sdk/workflow-tengo@5.13.0

## 1.55.4

### Patch Changes

- Updated dependencies [f0ef695]
  - @platforma-sdk/workflow-tengo@5.12.1

## 1.55.3

### Patch Changes

- Updated dependencies [fc09bcb]
- Updated dependencies [96b0516]
  - @milaboratories/pf-driver@1.3.4
  - @milaboratories/pl-client@3.1.0
  - @platforma-sdk/model@1.63.1
  - @milaboratories/pl-model-backend@1.2.7
  - @milaboratories/pl-drivers@1.12.9
  - @milaboratories/pl-errors@1.2.7
  - @milaboratories/pl-tree@1.9.8
  - @platforma-sdk/workflow-tengo@5.12.0

## 1.55.2

### Patch Changes

- Updated dependencies [cad9688]
  - @platforma-sdk/block-tools@2.7.6
  - @milaboratories/pl-model-backend@1.2.6
  - @milaboratories/pl-model-common@1.31.1
  - @milaboratories/pl-model-middle-layer@1.16.3
  - @milaboratories/pf-spec-driver@1.2.4
  - @milaboratories/computable@2.9.2
  - @milaboratories/pf-driver@1.3.3
  - @milaboratories/pl-client@3.0.0
  - @milaboratories/pl-deployments@2.16.5
  - @milaboratories/pl-drivers@1.12.8
  - @milaboratories/pl-errors@1.2.6
  - @milaboratories/pl-http@1.2.4
  - @milaboratories/pl-tree@1.9.7
  - @milaboratories/resolve-helper@1.1.3
  - @milaboratories/ts-helpers@1.8.1
  - @milaboratories/helpers@1.14.1
  - @platforma-sdk/model@1.63.1

## 1.55.1

### Patch Changes

- Updated dependencies [faa2923]
  - @platforma-sdk/workflow-tengo@5.12.0

## 1.55.0

### Minor Changes

- 904ebd9: Enable prerun to run even if args error

## 1.54.7

### Patch Changes

- Updated dependencies [5a6ce18]
  - @milaboratories/pf-spec-driver@1.2.4
  - @platforma-sdk/model@1.63.1

## 1.54.6

### Patch Changes

- Updated dependencies [de415f7]
  - @milaboratories/pl-client@3.0.0
  - @milaboratories/pl-model-backend@1.2.6
  - @milaboratories/pl-drivers@1.12.8
  - @milaboratories/pl-errors@1.2.6
  - @milaboratories/pl-tree@1.9.7
  - @platforma-sdk/workflow-tengo@5.11.0

## 1.54.5

### Patch Changes

- f1089db: Fix "Run" button doing nothing on errored blocks; preserve errored outputs during re-run

## 1.54.4

### Patch Changes

- 9f5e086: Fix broken project duplication: ensure field group consistency for prodUiCtx/stagingUiCtx

## 1.54.3

### Patch Changes

- 6dc9e0d: Move browser-safe types (MiLogger, RefCountPoolBase, isDisposable) from ts-helpers to helpers to fix Vite browser bundling error in ui-vue
- Updated dependencies [6dc9e0d]
  - @milaboratories/helpers@1.14.1
  - @milaboratories/ts-helpers@1.8.1
  - @milaboratories/pf-spec-driver@1.2.3
  - @milaboratories/pf-driver@1.3.3
  - @milaboratories/pl-model-common@1.31.1
  - @milaboratories/pl-model-middle-layer@1.16.3
  - @milaboratories/pl-drivers@1.12.7
  - @platforma-sdk/model@1.63.1
  - @milaboratories/computable@2.9.2
  - @milaboratories/pl-client@2.18.5
  - @milaboratories/pl-deployments@2.16.5
  - @milaboratories/pl-errors@1.2.5
  - @milaboratories/pl-tree@1.9.6
  - @platforma-sdk/block-tools@2.7.5
  - @milaboratories/pl-model-backend@1.2.5
  - @platforma-sdk/workflow-tengo@5.11.0

## 1.54.2

### Patch Changes

- Updated dependencies [5becf87]
  - @milaboratories/pl-model-common@1.31.0
  - @platforma-sdk/model@1.63.0
  - @milaboratories/pl-model-middle-layer@1.16.2
  - @milaboratories/pf-spec-driver@1.2.2
  - @milaboratories/pf-driver@1.3.2
  - @milaboratories/pl-client@2.18.4
  - @milaboratories/pl-deployments@2.16.4
  - @milaboratories/pl-drivers@1.12.6
  - @platforma-sdk/block-tools@2.7.4
  - @milaboratories/pl-model-backend@1.2.4
  - @milaboratories/pl-errors@1.2.4
  - @milaboratories/pl-tree@1.9.5
  - @platforma-sdk/workflow-tengo@5.11.0

## 1.54.1

### Patch Changes

- Updated dependencies [e44b64c]
  - @milaboratories/pf-spec-driver@1.2.1
  - @milaboratories/pf-driver@1.3.1
  - @platforma-sdk/model@1.62.0

## 1.54.0

### Minor Changes

- 74a2ffa: Add block-level services infrastructure (PFrameSpec, PFrame)

  - Introduce `Services` registry in pl-model-common with service definitions, feature flags, and typed driver interfaces
  - Add `PFrameSpec` service: synchronous WASM-based spec operations (createSpecFrame, discoverColumns, evaluateQuery)
  - Wire services through block model, plugin model, and UI layers with compile-time `RequireServices` constraints
  - Add `ColumnCollection` with `dispose()` for deterministic spec frame cleanup. **Breaking:** `ColumnCollection` and `AnchoredColumnCollection` now extend `Disposable` — custom implementations must add a `dispose()` method
  - Add `createPlDataTable` v3 API using `ColumnCollectionBuilder` with include/exclude column selectors
  - Auto-dispose leaked SpecFrame handles via `addOnDestroy` in computable lifecycle. **Breaking:** `PFrameSpecDriver.createSpecFrame` now returns `PoolEntry<SpecFrameHandle>` instead of `SpecFrameHandle`; `disposeSpecFrame` removed — use `entry.unref()` instead
  - Add `PoolEntry`, `PoolEntryGuard` to pl-model-common for cross-package pool entry lifecycle management
  - Add `ServiceRegistryBase.dispose()` for proper service cleanup; wire disposal in middle layer and UI
  - Migrate `PFramePool` from `RefCountManualPoolBase` to `RefCountPoolBase` with idempotent unref; remove `RefCountManualPoolBase`
  - Add `requireComputableCtx` getter to centralize computable context guards; migrate `createPFrame`/`createPTable`/`createPTableV2` to use `PoolEntryGuard` for leak-safe resource handling
  - Move pf-spec-driver logging before WASM calls for better crash diagnostics
  - Fix outputWithStatus in plugin model
  - Fix table row selection not propagating to selection model
  - Fix linker columns with `pl7.app/parents` annotation failing WASM validation ("must have exactly 2 connected components") by resolving annotation-based parents to numeric `parentAxes` before passing specs to Rust/WASM engine

### Patch Changes

- Updated dependencies [74a2ffa]
  - @milaboratories/pl-model-common@1.30.0
  - @milaboratories/pf-spec-driver@1.2.0
  - @milaboratories/pf-driver@1.3.0
  - @milaboratories/ts-helpers@1.8.0
  - @platforma-sdk/model@1.62.0
  - @milaboratories/pl-model-middle-layer@1.16.1
  - @milaboratories/pl-client@2.18.3
  - @milaboratories/pl-deployments@2.16.3
  - @milaboratories/pl-drivers@1.12.5
  - @platforma-sdk/block-tools@2.7.3
  - @milaboratories/computable@2.9.1
  - @milaboratories/pl-errors@1.2.3
  - @milaboratories/pl-tree@1.9.4
  - @milaboratories/pl-model-backend@1.2.3
  - @platforma-sdk/workflow-tengo@5.11.0

## 1.53.3

### Patch Changes

- 0da8bdc: Fix unhelpful "Unknown error" when opening a project from a newer Platforma version

## 1.53.2

### Patch Changes

- Updated dependencies [e34a693]
  - @milaboratories/pl-drivers@1.12.4

## 1.53.1

### Patch Changes

- Updated dependencies [616323d]
  - @platforma-sdk/model@1.61.1

## 1.53.0

### Minor Changes

- cfee265: Drop V1 DiscoverColumnsRequest/PFrameWasm/PFrameWasmAPI, adopt V2 interfaces; update DiscoverColumnsRequest in common with includeColumns/excludeColumns/maxHops fields; extract SpecDriver into @milaboratories/pf-spec-driver package; rename specFrameDispose to disposeSpecFrame for API consistency

### Patch Changes

- Updated dependencies [cfee265]
  - @milaboratories/pl-model-common@1.29.0
  - @milaboratories/pl-model-middle-layer@1.16.0
  - @milaboratories/pf-driver@1.2.0
  - @milaboratories/pf-spec-driver@1.1.0
  - @platforma-sdk/model@1.61.0
  - @milaboratories/pl-client@2.18.2
  - @milaboratories/pl-deployments@2.16.2
  - @milaboratories/pl-drivers@1.12.3
  - @platforma-sdk/block-tools@2.7.2
  - @milaboratories/pl-model-backend@1.2.2
  - @milaboratories/pl-errors@1.2.2
  - @milaboratories/pl-tree@1.9.3
  - @platforma-sdk/workflow-tengo@5.11.0

## 1.52.1

### Patch Changes

- Updated dependencies [e1d62fe]
  - @milaboratories/pl-model-common@1.28.0
  - @milaboratories/pl-model-middle-layer@1.15.0
  - @milaboratories/pf-driver@1.1.1
  - @milaboratories/pl-client@2.18.1
  - @milaboratories/pl-deployments@2.16.1
  - @milaboratories/pl-drivers@1.12.2
  - @platforma-sdk/model@1.60.2
  - @platforma-sdk/block-tools@2.7.1
  - @milaboratories/pl-model-backend@1.2.1
  - @milaboratories/pl-errors@1.2.1
  - @milaboratories/pl-tree@1.9.2
  - @platforma-sdk/workflow-tengo@5.11.0

## 1.52.0

### Minor Changes

- 6078a1d: Add computable and QuickJS performance instrumentation for diagnosing post-sync recalculation bottleneck.
- ccb1a70: Template cache: cache materialized template resource trees on user root to speed up block addition and reduce transaction conflicts

### Patch Changes

- Updated dependencies [6078a1d]
  - @milaboratories/computable@2.9.0
  - @milaboratories/pl-drivers@1.12.1
  - @milaboratories/pl-tree@1.9.1

## 1.51.0

### Minor Changes

- d59f5fe: New collection columns implementation

### Patch Changes

- Updated dependencies [d59f5fe]
  - @milaboratories/pl-deployments@2.16.0
  - @milaboratories/pl-model-middle-layer@1.14.0
  - @milaboratories/pl-drivers@1.12.0
  - @milaboratories/pf-driver@1.1.0
  - @milaboratories/pl-client@2.18.0
  - @milaboratories/pl-errors@1.2.0
  - @platforma-sdk/workflow-tengo@5.11.0
  - @milaboratories/pl-model-backend@1.2.0
  - @platforma-sdk/block-tools@2.7.0
  - @milaboratories/pl-model-common@1.27.0
  - @milaboratories/pl-tree@1.9.0
  - @platforma-sdk/model@1.60.0

## 1.50.1

### Patch Changes

- 5b83cd7: Export project model constants and duplicateProject for external consumers

  Added public exports:

  - `ProjectMetaKey`, `ProjectCreatedTimestamp`, `ProjectLastModifiedTimestamp`, `SchemaVersionKey`, `SchemaVersionCurrent`, `ProjectStructureKey`, `ProjectResourceType`, `BlockArgsAuthorKeyPrefix`, `ProjectStructureAuthorKey` from model
  - `ProjectsField` from middle_layer
  - `duplicateProject` from mutator/project

## 1.50.0

### Minor Changes

- 220275d: Replace staging cascade with production context chain.

  Arg changes now render staging inline for the changed block only (O(1) instead of O(N) cascade).
  A pre-built chain of BContext resources accumulates production contexts from all blocks above each position.
  Background refresh simplified from 700ms lag-based rendering to 2s simple iteration.
  Schema bumped to v4 to prevent older clients from operating on migrated projects.

## 1.49.0

### Minor Changes

- e2f2809: Add project duplication: `duplicateProject` function in mutator and `duplicateProject` method on MiddleLayer class

## 1.48.28

### Patch Changes

- Updated dependencies [227002e]
  - @milaboratories/pl-model-common@1.26.1
  - @milaboratories/pl-model-middle-layer@1.13.1
  - @milaboratories/pl-client@2.17.12
  - @milaboratories/pl-deployments@2.15.24
  - @milaboratories/pl-drivers@1.11.66
  - @platforma-sdk/model@1.59.3
  - @platforma-sdk/block-tools@2.6.70
  - @milaboratories/pf-driver@1.0.68
  - @milaboratories/pl-model-backend@1.1.59
  - @milaboratories/pl-errors@1.1.74
  - @milaboratories/pl-tree@1.8.52
  - @platforma-sdk/workflow-tengo@5.10.1

## 1.48.27

### Patch Changes

- Updated dependencies [598b009]
  - @platforma-sdk/workflow-tengo@5.10.1

## 1.48.26

### Patch Changes

- Updated dependencies [fc2de3a]
  - @milaboratories/pf-driver@1.0.67

## 1.48.25

### Patch Changes

- Updated dependencies [b4036fb]
  - @milaboratories/pl-model-common@1.26.0
  - @milaboratories/pl-model-middle-layer@1.13.0
  - @platforma-sdk/model@1.59.0
  - @platforma-sdk/workflow-tengo@5.10.0
  - @milaboratories/pl-client@2.17.11
  - @milaboratories/pl-deployments@2.15.23
  - @milaboratories/pl-drivers@1.11.65
  - @platforma-sdk/block-tools@2.6.69
  - @milaboratories/pf-driver@1.0.66
  - @milaboratories/pl-model-backend@1.1.58
  - @milaboratories/pl-errors@1.1.73
  - @milaboratories/pl-tree@1.8.51

## 1.48.24

### Patch Changes

- 664e859: Gzip-compress blockStorage values to avoid 3MiB resource data limit

## 1.48.23

### Patch Changes

- a018dc9: Fix driver kit dispose: actually invoke driver `[Symbol.asyncDispose]()` instead of collecting function references

## 1.48.22

### Patch Changes

- Updated dependencies [15959f8]
  - @milaboratories/pl-model-common@1.25.3
  - @platforma-sdk/model@1.58.22
  - @milaboratories/pl-model-middle-layer@1.12.12
  - @milaboratories/pl-client@2.17.10
  - @milaboratories/pl-deployments@2.15.22
  - @milaboratories/pl-drivers@1.11.64
  - @platforma-sdk/block-tools@2.6.68
  - @milaboratories/pf-driver@1.0.65
  - @milaboratories/pl-model-backend@1.1.57
  - @milaboratories/pl-errors@1.1.72
  - @milaboratories/pl-tree@1.8.50
  - @platforma-sdk/workflow-tengo@5.9.1

## 1.48.21

### Patch Changes

- Updated dependencies [ab3d352]
  - @milaboratories/pl-drivers@1.11.63

## 1.48.20

### Patch Changes

- Updated dependencies [4f3a521]
  - @platforma-sdk/block-tools@2.6.67

## 1.48.19

### Patch Changes

- Updated dependencies [a93de45]
  - @platforma-sdk/model@1.58.19
  - @milaboratories/pl-drivers@1.11.62
  - @milaboratories/pl-model-middle-layer@1.12.11
  - @milaboratories/pf-driver@1.0.64
  - @platforma-sdk/block-tools@2.6.66

## 1.48.18

### Patch Changes

- 502cbfa: Fix staging rendering for blocks without prerunArgs (e.g. samples-and-data). Blocks that don't define prerunArgs never get stagingCtx, which broke all downstream staging. Now createStagingCtx falls back to prodCtx for such upstreams, and renderStagingFor skips without clearing existing staging.

## 1.48.17

### Patch Changes

- c19a02b: Fixes for problems Claude discovered
- Updated dependencies [c19a02b]
  - @milaboratories/pl-client@2.17.9
  - @milaboratories/pl-tree@1.8.49
  - @milaboratories/pl-model-backend@1.1.56
  - @milaboratories/pl-drivers@1.11.61
  - @milaboratories/pl-errors@1.1.71
  - @platforma-sdk/workflow-tengo@5.9.1

## 1.48.16

### Patch Changes

- Updated dependencies [e2d86ca]
  - @milaboratories/pl-deployments@2.15.21

## 1.48.15

### Patch Changes

- Updated dependencies [0ffffec]
  - @milaboratories/pl-deployments@2.15.20

## 1.48.14

### Patch Changes

- Updated dependencies [b3c0745]
  - @milaboratories/pl-deployments@2.15.19

## 1.48.13

### Patch Changes

- 79156bc: fix dense axis
- c4fb398: Correct export and share build configs
- Updated dependencies [79156bc]
  - @milaboratories/pl-model-backend@1.1.55
  - @milaboratories/pl-model-common@1.25.2
  - @milaboratories/pl-model-middle-layer@1.12.10
  - @milaboratories/computable@2.8.6
  - @milaboratories/pf-driver@1.0.63
  - @milaboratories/pl-client@2.17.8
  - @milaboratories/pl-deployments@2.15.18
  - @milaboratories/pl-drivers@1.11.60
  - @milaboratories/pl-errors@1.1.70
  - @milaboratories/pl-http@1.2.4
  - @milaboratories/pl-tree@1.8.48
  - @milaboratories/resolve-helper@1.1.3
  - @milaboratories/ts-helpers@1.7.3
  - @platforma-sdk/model@1.58.11
  - @platforma-sdk/workflow-tengo@5.9.1
  - @platforma-sdk/block-tools@2.6.65

## 1.48.12

### Patch Changes

- Updated dependencies [4d83b3c]
  - @platforma-sdk/model@1.58.9
  - @milaboratories/pl-model-middle-layer@1.12.9
  - @milaboratories/pf-driver@1.0.62
  - @platforma-sdk/block-tools@2.6.64

## 1.48.11

### Patch Changes

- Updated dependencies [0da9f54]
  - @milaboratories/pl-tree@1.8.47
  - @milaboratories/pl-drivers@1.11.59

## 1.48.10

### Patch Changes

- c498d1b: Fix OOM crash when opening large projects by limiting concurrent gRPC fetches during tree loading. Warn on resources with excessive field count.
- Updated dependencies [c498d1b]
  - @milaboratories/pl-tree@1.8.46
  - @milaboratories/pl-drivers@1.11.58

## 1.48.9

### Patch Changes

- Updated dependencies [c2d9319]
  - @platforma-sdk/model@1.58.5
  - @milaboratories/pl-model-middle-layer@1.12.8
  - @milaboratories/pf-driver@1.0.61
  - @platforma-sdk/block-tools@2.6.63

## 1.48.8

### Patch Changes

- Updated dependencies [327444c]
  - @platforma-sdk/model@1.58.3
  - @milaboratories/pl-model-middle-layer@1.12.7
  - @milaboratories/pf-driver@1.0.60
  - @platforma-sdk/block-tools@2.6.62

## 1.48.7

### Patch Changes

- Updated dependencies [523a59f]
  - @milaboratories/pl-model-common@1.25.1
  - @milaboratories/pl-model-middle-layer@1.12.6
  - @milaboratories/pl-client@2.17.7
  - @milaboratories/pl-deployments@2.15.17
  - @milaboratories/pl-drivers@1.11.57
  - @platforma-sdk/model@1.58.2
  - @platforma-sdk/block-tools@2.6.61
  - @milaboratories/pf-driver@1.0.59
  - @milaboratories/pl-model-backend@1.1.54
  - @milaboratories/pl-errors@1.1.69
  - @milaboratories/pl-tree@1.8.45
  - @platforma-sdk/workflow-tengo@5.9.0

## 1.48.6

### Patch Changes

- Updated dependencies [d318a76]
  - @platforma-sdk/model@1.58.1
  - @milaboratories/pl-model-middle-layer@1.12.5
  - @milaboratories/pf-driver@1.0.58
  - @platforma-sdk/block-tools@2.6.60

## 1.48.5

### Patch Changes

- Updated dependencies [b5d19c6]
  - @platforma-sdk/model@1.58.0
  - @milaboratories/pl-model-middle-layer@1.12.4
  - @milaboratories/pf-driver@1.0.57
  - @platforma-sdk/block-tools@2.6.59

## 1.48.4

### Patch Changes

- Updated dependencies [0f2bec2]
  - @platforma-sdk/workflow-tengo@5.9.0

## 1.48.3

### Patch Changes

- Updated dependencies [6ba4c69]
  - @milaboratories/pf-driver@1.0.56
  - @platforma-sdk/model@1.57.2
  - @milaboratories/pl-model-middle-layer@1.12.3
  - @platforma-sdk/block-tools@2.6.58

## 1.48.2

### Patch Changes

- a95fc4e: Update deps version
- Updated dependencies [a95fc4e]
  - @milaboratories/pf-driver@1.0.55

## 1.48.1

### Patch Changes

- Updated dependencies [8baa2b3]
- Updated dependencies [8baa2b3]
  - @milaboratories/pf-driver@1.0.54
  - @platforma-sdk/model@1.57.0
  - @milaboratories/pl-model-middle-layer@1.12.2
  - @platforma-sdk/block-tools@2.6.57

## 1.48.0

### Minor Changes

- f2daf69: Expose blockStorage to vm ctx

### Patch Changes

- Updated dependencies [f2daf69]
  - @platforma-sdk/model@1.56.0
  - @milaboratories/pl-model-middle-layer@1.12.1
  - @milaboratories/pf-driver@1.0.53
  - @platforma-sdk/block-tools@2.6.56

## 1.47.2

### Patch Changes

- Updated dependencies [02b0416]
  - @milaboratories/pf-driver@1.0.52

## 1.47.1

### Patch Changes

- Updated dependencies [2ad9783]
  - @milaboratories/pl-model-middle-layer@1.12.0
  - @milaboratories/pf-driver@1.0.51
  - @platforma-sdk/block-tools@2.6.55

## 1.47.0

### Minor Changes

- 01d0b52: BlockModelV3 update

### Patch Changes

- Updated dependencies [01d0b52]
  - @milaboratories/pl-model-common@1.25.0
  - @platforma-sdk/model@1.55.0
  - @milaboratories/pl-model-middle-layer@1.11.14
  - @milaboratories/pl-client@2.17.6
  - @milaboratories/pl-deployments@2.15.16
  - @milaboratories/pl-drivers@1.11.56
  - @platforma-sdk/block-tools@2.6.54
  - @milaboratories/pf-driver@1.0.50
  - @milaboratories/pl-model-backend@1.1.53
  - @milaboratories/pl-errors@1.1.68
  - @milaboratories/pl-tree@1.8.44
  - @platforma-sdk/workflow-tengo@5.8.3

## 1.46.34

### Patch Changes

- cb28fde: FilterSpec strict types, fast table search
- Updated dependencies [cb28fde]
  - @milaboratories/pf-driver@1.0.49
  - @milaboratories/pl-model-common@1.24.11
  - @platforma-sdk/model@1.54.13
  - @milaboratories/pl-model-middle-layer@1.11.13
  - @milaboratories/pl-client@2.17.5
  - @milaboratories/pl-deployments@2.15.15
  - @milaboratories/pl-drivers@1.11.55
  - @platforma-sdk/block-tools@2.6.53
  - @milaboratories/pl-model-backend@1.1.52
  - @milaboratories/pl-errors@1.1.67
  - @milaboratories/pl-tree@1.8.43
  - @platforma-sdk/workflow-tengo@5.8.3

## 1.46.33

### Patch Changes

- Updated dependencies [866a323]
  - @milaboratories/pf-driver@1.0.48
  - @milaboratories/pl-model-common@1.24.10
  - @platforma-sdk/model@1.54.10
  - @milaboratories/pl-model-middle-layer@1.11.12
  - @milaboratories/pl-client@2.17.4
  - @milaboratories/pl-deployments@2.15.14
  - @milaboratories/pl-drivers@1.11.54
  - @platforma-sdk/block-tools@2.6.52
  - @milaboratories/pl-model-backend@1.1.51
  - @milaboratories/pl-errors@1.1.66
  - @milaboratories/pl-tree@1.8.42
  - @platforma-sdk/workflow-tengo@5.8.3

## 1.46.32

### Patch Changes

- Updated dependencies [a3659cd]
  - @milaboratories/pl-model-common@1.24.9
  - @platforma-sdk/model@1.54.9
  - @milaboratories/pl-model-middle-layer@1.11.11
  - @milaboratories/pl-client@2.17.3
  - @milaboratories/pl-deployments@2.15.13
  - @milaboratories/pl-drivers@1.11.53
  - @platforma-sdk/block-tools@2.6.51
  - @milaboratories/pf-driver@1.0.47
  - @milaboratories/pl-model-backend@1.1.50
  - @milaboratories/pl-errors@1.1.65
  - @milaboratories/pl-tree@1.8.41
  - @platforma-sdk/workflow-tengo@5.8.3

## 1.46.31

### Patch Changes

- Updated dependencies [4f04561]
  - @milaboratories/pf-driver@1.0.46
  - @milaboratories/pl-model-common@1.24.8
  - @platforma-sdk/model@1.54.8
  - @milaboratories/pl-model-middle-layer@1.11.10
  - @milaboratories/pl-client@2.17.2
  - @milaboratories/pl-deployments@2.15.12
  - @milaboratories/pl-drivers@1.11.52
  - @platforma-sdk/block-tools@2.6.50
  - @milaboratories/pl-model-backend@1.1.49
  - @milaboratories/pl-errors@1.1.64
  - @milaboratories/pl-tree@1.8.40
  - @platforma-sdk/workflow-tengo@5.8.3

## 1.46.30

### Patch Changes

- 0ae1854: createPTableV2 + Advanced filter in AgTable
- Updated dependencies [0ae1854]
  - @milaboratories/pl-model-middle-layer@1.11.9
  - @milaboratories/pf-driver@1.0.45
  - @platforma-sdk/block-tools@2.6.49
  - @milaboratories/pl-model-common@1.24.7
  - @platforma-sdk/model@1.54.7
  - @milaboratories/pl-model-backend@1.1.48
  - @milaboratories/computable@2.8.5
  - @milaboratories/pl-client@2.17.1
  - @milaboratories/pl-deployments@2.15.11
  - @milaboratories/pl-drivers@1.11.51
  - @milaboratories/pl-errors@1.1.63
  - @milaboratories/pl-http@1.2.3
  - @milaboratories/pl-tree@1.8.39
  - @milaboratories/resolve-helper@1.1.2
  - @milaboratories/ts-helpers@1.7.2
  - @platforma-sdk/workflow-tengo@5.8.3

## 1.46.29

### Patch Changes

- dff3672: Fix prerun outputs not calculated after v3 API transition

## 1.46.28

### Patch Changes

- Updated dependencies [8d67c06]
  - @platforma-sdk/workflow-tengo@5.8.3

## 1.46.27

### Patch Changes

- Updated dependencies [f37108b]
  - @milaboratories/pl-client@2.17.0
  - @milaboratories/pl-model-backend@1.1.47
  - @milaboratories/pl-drivers@1.11.50
  - @milaboratories/pl-errors@1.1.62
  - @milaboratories/pl-tree@1.8.38
  - @platforma-sdk/workflow-tengo@5.8.2

## 1.46.26

### Patch Changes

- Updated dependencies [6689b53]
  - @milaboratories/pl-model-middle-layer@1.11.8
  - @milaboratories/pf-driver@1.0.44
  - @platforma-sdk/block-tools@2.6.48

## 1.46.25

### Patch Changes

- 25a3d4e: pf-driver createTableByDataQuery
- Updated dependencies [25a3d4e]
  - @milaboratories/pf-driver@1.0.43

## 1.46.24

### Patch Changes

- @milaboratories/pl-drivers@1.11.49
- @milaboratories/pl-model-backend@1.1.46
- @milaboratories/pl-model-common@1.24.6
- @milaboratories/pl-model-middle-layer@1.11.7
- @milaboratories/computable@2.8.5
- @milaboratories/pf-driver@1.0.42
- @milaboratories/pl-client@2.16.29
- @milaboratories/pl-deployments@2.15.10
- @milaboratories/pl-errors@1.1.61
- @milaboratories/pl-http@1.2.3
- @milaboratories/pl-tree@1.8.37
- @milaboratories/ts-helpers@1.7.2
- @platforma-sdk/model@1.53.15
- @platforma-sdk/block-tools@2.6.47

## 1.46.23

### Patch Changes

- c620234: remove unused packages
- Updated dependencies [c620234]
  - @milaboratories/pl-deployments@2.15.10
  - @milaboratories/pl-model-middle-layer@1.11.7
  - @milaboratories/computable@2.8.5
  - @milaboratories/pl-drivers@1.11.48
  - @milaboratories/pf-driver@1.0.42
  - @milaboratories/pl-client@2.16.29
  - @platforma-sdk/block-tools@2.6.47
  - @milaboratories/pl-http@1.2.3
  - @milaboratories/pl-tree@1.8.37
  - @platforma-sdk/model@1.53.15
  - @milaboratories/pl-model-common@1.24.6
  - @milaboratories/pl-errors@1.1.61
  - @milaboratories/pl-model-backend@1.1.46
  - @milaboratories/resolve-helper@1.1.2
  - @milaboratories/ts-helpers@1.7.2
  - @platforma-sdk/workflow-tengo@5.8.2

## 1.46.22

### Patch Changes

- a6ea24f: silent ci tests
- Updated dependencies [a6ea24f]
  - @milaboratories/pl-model-backend@1.1.45
  - @milaboratories/pl-model-common@1.24.5
  - @milaboratories/pl-model-middle-layer@1.11.6
  - @milaboratories/computable@2.8.4
  - @milaboratories/pf-driver@1.0.41
  - @milaboratories/pl-client@2.16.28
  - @milaboratories/pl-config@1.7.13
  - @milaboratories/pl-deployments@2.15.9
  - @milaboratories/pl-drivers@1.11.47
  - @milaboratories/pl-errors@1.1.60
  - @milaboratories/pl-http@1.2.2
  - @milaboratories/pl-tree@1.8.36
  - @milaboratories/resolve-helper@1.1.2
  - @milaboratories/ts-helpers@1.7.2
  - @platforma-sdk/model@1.53.14
  - @platforma-sdk/workflow-tengo@5.8.2
  - @platforma-sdk/block-tools@2.6.46

## 1.46.21

### Patch Changes

- f89a883: full integration oxc
- Updated dependencies [f89a883]
  - @milaboratories/pl-deployments@2.15.8
  - @milaboratories/pl-model-middle-layer@1.11.5
  - @milaboratories/computable@2.8.3
  - @milaboratories/pl-drivers@1.11.46
  - @milaboratories/ts-helpers@1.7.1
  - @milaboratories/pf-driver@1.0.40
  - @milaboratories/pl-client@2.16.27
  - @milaboratories/pl-config@1.7.12
  - @milaboratories/pl-errors@1.1.59
  - @milaboratories/pl-model-backend@1.1.44
  - @platforma-sdk/block-tools@2.6.45
  - @milaboratories/pl-model-common@1.24.4
  - @milaboratories/pl-http@1.2.1
  - @milaboratories/pl-tree@1.8.35
  - @platforma-sdk/model@1.53.13
  - @milaboratories/resolve-helper@1.1.1
  - @platforma-sdk/workflow-tengo@5.8.1

## 1.46.20

### Patch Changes

- Updated dependencies [77db818]
  - @milaboratories/pl-model-middle-layer@1.11.4
  - @milaboratories/pf-driver@1.0.39
  - @platforma-sdk/block-tools@2.6.44

## 1.46.19

### Patch Changes

- Updated dependencies [209554d]
  - @platforma-sdk/model@1.53.11
  - @milaboratories/pl-model-middle-layer@1.11.3
  - @milaboratories/pf-driver@1.0.38
  - @platforma-sdk/block-tools@2.6.43

## 1.46.18

### Patch Changes

- Updated dependencies [d963d19]
  - @platforma-sdk/model@1.53.10
  - @milaboratories/pl-model-middle-layer@1.11.2
  - @milaboratories/pf-driver@1.0.37
  - @platforma-sdk/block-tools@2.6.42

## 1.46.17

### Patch Changes

- Updated dependencies [b069fbe]
  - @milaboratories/pl-model-middle-layer@1.11.1
  - @milaboratories/pf-driver@1.0.36
  - @platforma-sdk/block-tools@2.6.41

## 1.46.16

### Patch Changes

- Updated dependencies [5e95dca]
  - @milaboratories/pl-drivers@1.11.45

## 1.46.15

### Patch Changes

- Updated dependencies [7cca3e8]
  - @milaboratories/pl-model-middle-layer@1.11.0
  - @milaboratories/pf-driver@1.0.35
  - @platforma-sdk/block-tools@2.6.40

## 1.46.14

### Patch Changes

- Updated dependencies [db932b2]
  - @milaboratories/pl-model-middle-layer@1.10.8
  - @milaboratories/pf-driver@1.0.34
  - @platforma-sdk/block-tools@2.6.39

## 1.46.13

### Patch Changes

- Updated dependencies [0099ff7]
  - @milaboratories/pl-model-common@1.24.3
  - @milaboratories/pl-model-middle-layer@1.10.7
  - @milaboratories/pl-client@2.16.26
  - @milaboratories/pl-deployments@2.15.7
  - @milaboratories/pl-drivers@1.11.44
  - @platforma-sdk/model@1.53.5
  - @platforma-sdk/block-tools@2.6.38
  - @milaboratories/pf-driver@1.0.33
  - @milaboratories/pl-model-backend@1.1.43
  - @milaboratories/pl-errors@1.1.58
  - @milaboratories/pl-tree@1.8.34
  - @platforma-sdk/workflow-tengo@5.8.1

## 1.46.12

### Patch Changes

- Updated dependencies [4713838]
  - @milaboratories/pl-model-common@1.24.2
  - @milaboratories/pl-model-middle-layer@1.10.6
  - @milaboratories/pl-client@2.16.25
  - @milaboratories/pl-deployments@2.15.6
  - @milaboratories/pl-drivers@1.11.43
  - @platforma-sdk/model@1.53.4
  - @platforma-sdk/block-tools@2.6.37
  - @milaboratories/pf-driver@1.0.32
  - @milaboratories/pl-model-backend@1.1.42
  - @milaboratories/pl-errors@1.1.57
  - @milaboratories/pl-tree@1.8.33
  - @platforma-sdk/workflow-tengo@5.8.1

## 1.46.11

### Patch Changes

- Updated dependencies [f459e5a]
  - @platforma-sdk/model@1.53.3
  - @milaboratories/pl-model-middle-layer@1.10.5
  - @milaboratories/pf-driver@1.0.31
  - @platforma-sdk/block-tools@2.6.36

## 1.46.10

### Patch Changes

- Updated dependencies [57799dd]
  - @platforma-sdk/model@1.53.2
  - @milaboratories/pl-model-middle-layer@1.10.4
  - @milaboratories/pf-driver@1.0.30
  - @platforma-sdk/block-tools@2.6.35

## 1.46.9

### Patch Changes

- a748b92: Updated the migrations for DataModel
- Updated dependencies [a748b92]
  - @milaboratories/pl-model-middle-layer@1.10.3
  - @platforma-sdk/model@1.53.1
  - @milaboratories/pf-driver@1.0.29
  - @platforma-sdk/block-tools@2.6.34

## 1.46.8

### Patch Changes

- Updated dependencies [f819dfd]
- Updated dependencies [43b4247]
  - @milaboratories/pl-model-common@1.24.1
  - @platforma-sdk/model@1.53.0
  - @milaboratories/pl-model-middle-layer@1.10.2
  - @milaboratories/pl-client@2.16.24
  - @milaboratories/pl-deployments@2.15.5
  - @milaboratories/pl-drivers@1.11.42
  - @platforma-sdk/block-tools@2.6.33
  - @milaboratories/pf-driver@1.0.28
  - @milaboratories/pl-model-backend@1.1.41
  - @milaboratories/pl-errors@1.1.56
  - @milaboratories/pl-tree@1.8.32
  - @platforma-sdk/workflow-tengo@5.8.1

## 1.46.7

### Patch Changes

- 48e8984: Removed **pl_storage_normalize, **pl_storage_getInfo changed to \_\_pl_storage_debugView
- Updated dependencies [48e8984]
  - @milaboratories/pl-model-middle-layer@1.10.1
  - @platforma-sdk/model@1.52.7
  - @milaboratories/pf-driver@1.0.27
  - @platforma-sdk/block-tools@2.6.32

## 1.46.6

### Patch Changes

- Updated dependencies [1f6b75c]
  - @platforma-sdk/workflow-tengo@5.8.1

## 1.46.5

### Patch Changes

- Updated dependencies [f7fc2ae]
  - @milaboratories/pl-drivers@1.11.41

## 1.46.4

### Patch Changes

- Updated dependencies [a267fe8]
  - @milaboratories/ts-helpers@1.7.0
  - @milaboratories/computable@2.8.2
  - @milaboratories/pf-driver@1.0.26
  - @milaboratories/pl-client@2.16.23
  - @milaboratories/pl-config@1.7.11
  - @milaboratories/pl-deployments@2.15.4
  - @milaboratories/pl-drivers@1.11.40
  - @milaboratories/pl-errors@1.1.55
  - @milaboratories/pl-tree@1.8.31
  - @platforma-sdk/block-tools@2.6.31
  - @milaboratories/pl-model-backend@1.1.40
  - @platforma-sdk/workflow-tengo@5.8.0

## 1.46.3

### Patch Changes

- Updated dependencies [1e4b72a]
  - @platforma-sdk/model@1.52.3
  - @milaboratories/pf-driver@1.0.25

## 1.46.2

### Patch Changes

- Updated dependencies [0044f7f]
  - @milaboratories/pl-client@2.16.22
  - @milaboratories/pl-model-backend@1.1.39
  - @milaboratories/pl-drivers@1.11.39
  - @milaboratories/pl-errors@1.1.54
  - @milaboratories/pl-tree@1.8.30
  - @platforma-sdk/workflow-tengo@5.8.0

## 1.46.1

### Patch Changes

- Updated dependencies [39108f8]
  - @milaboratories/pl-deployments@2.15.3

## 1.46.0

### Minor Changes

- 1694d1a: Platforma API v3

### Patch Changes

- Updated dependencies [1694d1a]
- Updated dependencies [1694d1a]
  - @platforma-sdk/block-tools@2.6.30
  - @milaboratories/pl-model-middle-layer@1.10.0
  - @milaboratories/ts-helpers@1.6.0
  - @milaboratories/pl-model-common@1.24.0
  - @platforma-sdk/model@1.52.0
  - @milaboratories/pf-driver@1.0.24
  - @milaboratories/computable@2.8.1
  - @milaboratories/pl-client@2.16.21
  - @milaboratories/pl-config@1.7.10
  - @milaboratories/pl-deployments@2.15.2
  - @milaboratories/pl-drivers@1.11.38
  - @milaboratories/pl-errors@1.1.53
  - @milaboratories/pl-tree@1.8.29
  - @milaboratories/pl-model-backend@1.1.38
  - @platforma-sdk/workflow-tengo@5.8.0

## 1.45.5

### Patch Changes

- Updated dependencies [38534c5]
  - @platforma-sdk/model@1.51.9
  - @milaboratories/pf-driver@1.0.23

## 1.45.4

### Patch Changes

- Updated dependencies [b0ceca1]
  - @platforma-sdk/model@1.51.6
  - @milaboratories/pf-driver@1.0.22

## 1.45.3

### Patch Changes

- Updated dependencies [dd9a004]
  - @platforma-sdk/model@1.51.5
  - @milaboratories/pf-driver@1.0.21

## 1.45.2

### Patch Changes

- Updated dependencies [582dde9]
  - @platforma-sdk/workflow-tengo@5.8.0

## 1.45.1

### Patch Changes

- Updated dependencies [5dc0a70]
  - @platforma-sdk/model@1.51.2
  - @milaboratories/pf-driver@1.0.20

## 1.45.0

### Minor Changes

- 734b18a: Fix staging context cleanup when stopping blocks

  When a block's production run is stopped, all downstream staging contexts are now properly cleaned up. This fixes a resource leak that prevented processes from terminating when pressing the "Stop" button.

  Additionally, staging context behavior was changed: staging contexts now use input contexts instead of output contexts, meaning staging workflow results stay local to the block and don't propagate to downstream blocks as dependencies. The staging UI context (used by Result Pool in desktop) continues to use workflow output contexts.

## 1.44.2

### Patch Changes

- Updated dependencies [fc75a16]
- Updated dependencies [fc75a16]
- Updated dependencies [fc75a16]
  - @milaboratories/computable@2.8.0
  - @milaboratories/pl-model-common@1.23.0
  - @platforma-sdk/model@1.50.0
  - @milaboratories/pl-drivers@1.11.37
  - @milaboratories/pl-tree@1.8.28
  - @milaboratories/pl-model-middle-layer@1.9.1
  - @milaboratories/pl-client@2.16.20
  - @milaboratories/pl-deployments@2.15.1
  - @platforma-sdk/block-tools@2.6.29
  - @milaboratories/pf-driver@1.0.19
  - @milaboratories/pl-model-backend@1.1.37
  - @milaboratories/pl-errors@1.1.52
  - @platforma-sdk/workflow-tengo@5.7.3

## 1.44.1

### Patch Changes

- Updated dependencies [8d1b495]
  - @milaboratories/pl-deployments@2.15.0

## 1.44.0

### Minor Changes

- 88f33fa: Block model upgrade: subtitle, tags, and section badges

### Patch Changes

- Updated dependencies [88f33fa]
  - @milaboratories/pl-model-middle-layer@1.9.0
  - @milaboratories/pl-model-common@1.22.0
  - @platforma-sdk/model@1.49.0
  - @milaboratories/pf-driver@1.0.18
  - @platforma-sdk/block-tools@2.6.28
  - @milaboratories/pl-client@2.16.19
  - @milaboratories/pl-deployments@2.14.1
  - @milaboratories/pl-drivers@1.11.36
  - @milaboratories/pl-model-backend@1.1.36
  - @milaboratories/pl-errors@1.1.51
  - @milaboratories/pl-tree@1.8.27
  - @platforma-sdk/workflow-tengo@5.7.3

## 1.43.105

### Patch Changes

- Updated dependencies [edbbd2e]
  - @milaboratories/pl-client@2.16.18
  - @milaboratories/pl-model-backend@1.1.35
  - @milaboratories/pl-drivers@1.11.35
  - @milaboratories/pl-errors@1.1.50
  - @milaboratories/pl-tree@1.8.26
  - @platforma-sdk/workflow-tengo@5.7.3

## 1.43.104

### Patch Changes

- Updated dependencies [2762d16]
  - @milaboratories/pl-client@2.16.17
  - @milaboratories/pl-model-backend@1.1.34
  - @milaboratories/pl-drivers@1.11.34
  - @milaboratories/pl-errors@1.1.49
  - @milaboratories/pl-tree@1.8.25
  - @platforma-sdk/workflow-tengo@5.7.3

## 1.43.103

### Patch Changes

- Updated dependencies [2dc3476]
  - @milaboratories/pl-client@2.16.16
  - @milaboratories/pl-model-backend@1.1.33
  - @milaboratories/pl-drivers@1.11.33
  - @milaboratories/pl-errors@1.1.48
  - @milaboratories/pl-tree@1.8.24
  - @platforma-sdk/workflow-tengo@5.7.3

## 1.43.102

### Patch Changes

- Updated dependencies [35d3bdd]
  - @milaboratories/pl-drivers@1.11.32

## 1.43.101

### Patch Changes

- Updated dependencies [4fceb9d]
  - @milaboratories/pl-client@2.16.15
  - @milaboratories/pl-model-backend@1.1.32
  - @milaboratories/pl-drivers@1.11.31
  - @milaboratories/pl-errors@1.1.47
  - @milaboratories/pl-tree@1.8.23
  - @platforma-sdk/workflow-tengo@5.7.3

## 1.43.100

### Patch Changes

- Updated dependencies [d6856e2]
  - @platforma-sdk/model@1.48.14
  - @milaboratories/pf-driver@1.0.17

## 1.43.99

### Patch Changes

- Updated dependencies [72bb768]
  - @platforma-sdk/model@1.48.13
  - @milaboratories/pf-driver@1.0.16

## 1.43.98

### Patch Changes

- Updated dependencies [8abf3c6]
  - @platforma-sdk/model@1.48.12
  - @milaboratories/pf-driver@1.0.15

## 1.43.97

### Patch Changes

- Updated dependencies [bf86c9c]
  - @milaboratories/computable@2.7.5
  - @milaboratories/pl-drivers@1.11.30
  - @milaboratories/pl-tree@1.8.22

## 1.43.96

### Patch Changes

- Updated dependencies [36c5cc7]
  - @milaboratories/pf-driver@1.0.14

## 1.43.95

### Patch Changes

- Updated dependencies [f62e11c]
  - @milaboratories/pl-drivers@1.11.29
  - @milaboratories/pf-driver@1.0.13
  - @platforma-sdk/model@1.48.4

## 1.43.94

### Patch Changes

- Updated dependencies [87251ed]
  - @platforma-sdk/workflow-tengo@5.7.3

## 1.43.93

### Patch Changes

- Updated dependencies [ce1303d]
  - @platforma-sdk/workflow-tengo@5.7.2

## 1.43.92

### Patch Changes

- Updated dependencies [1eb721e]
  - @platforma-sdk/workflow-tengo@5.7.1
  - @milaboratories/pl-model-backend@1.1.31
  - @milaboratories/pl-model-common@1.21.10
  - @milaboratories/pl-model-middle-layer@1.8.45
  - @milaboratories/computable@2.7.4
  - @milaboratories/pf-driver@1.0.12
  - @milaboratories/pl-client@2.16.14
  - @milaboratories/pl-config@1.7.9
  - @milaboratories/pl-deployments@2.14.0
  - @milaboratories/pl-drivers@1.11.28
  - @milaboratories/pl-errors@1.1.46
  - @milaboratories/pl-http@1.2.0
  - @milaboratories/pl-tree@1.8.21
  - @milaboratories/resolve-helper@1.1.1
  - @milaboratories/ts-helpers@1.5.4
  - @platforma-sdk/model@1.48.4
  - @platforma-sdk/block-tools@2.6.27

## 1.43.91

### Patch Changes

- Updated dependencies [3e168c4]
  - @platforma-sdk/model@1.48.4
  - @milaboratories/pf-driver@1.0.12

## 1.43.90

### Patch Changes

- Updated dependencies [6b35c32]
  - @milaboratories/pl-client@2.16.14
  - @milaboratories/pl-model-backend@1.1.31
  - @milaboratories/pl-drivers@1.11.28
  - @milaboratories/pl-errors@1.1.46
  - @milaboratories/pl-tree@1.8.21
  - @platforma-sdk/workflow-tengo@5.7.0

## 1.43.89

### Patch Changes

- Updated dependencies [2e7bc1c]
  - @platforma-sdk/workflow-tengo@5.7.0
  - @platforma-sdk/model@1.48.2
  - @milaboratories/pf-driver@1.0.11

## 1.43.88

### Patch Changes

- Updated dependencies [c02c206]
  - @milaboratories/pl-drivers@1.11.27

## 1.43.87

### Patch Changes

- Updated dependencies [54da520]
  - @milaboratories/pl-deployments@2.14.0

## 1.43.86

### Patch Changes

- Updated dependencies [5deb79a]
  - @milaboratories/pl-model-common@1.21.10
  - @platforma-sdk/model@1.47.5
  - @milaboratories/pl-model-middle-layer@1.8.45
  - @milaboratories/pl-client@2.16.13
  - @milaboratories/pl-deployments@2.13.1
  - @milaboratories/pl-drivers@1.11.26
  - @platforma-sdk/block-tools@2.6.27
  - @milaboratories/pf-driver@1.0.10
  - @milaboratories/pl-model-backend@1.1.30
  - @milaboratories/pl-errors@1.1.45
  - @milaboratories/pl-tree@1.8.20
  - @platforma-sdk/workflow-tengo@5.6.6

## 1.43.85

### Patch Changes

- Updated dependencies [ef2ff97]
  - @platforma-sdk/workflow-tengo@5.6.6

## 1.43.84

### Patch Changes

- Updated dependencies [60fb16c]
  - @milaboratories/pl-deployments@2.13.0
  - @milaboratories/pl-model-backend@1.1.29
  - @milaboratories/pl-model-common@1.21.9
  - @milaboratories/pl-model-middle-layer@1.8.44
  - @milaboratories/computable@2.7.4
  - @milaboratories/pf-driver@1.0.9
  - @milaboratories/pl-client@2.16.12
  - @milaboratories/pl-config@1.7.9
  - @milaboratories/pl-drivers@1.11.25
  - @milaboratories/pl-errors@1.1.44
  - @milaboratories/pl-http@1.2.0
  - @milaboratories/pl-tree@1.8.19
  - @milaboratories/resolve-helper@1.1.1
  - @milaboratories/ts-helpers@1.5.4
  - @platforma-sdk/model@1.46.0
  - @platforma-sdk/block-tools@2.6.26

## 1.43.83

### Patch Changes

- Updated dependencies [2263e2b]
  - @platforma-sdk/block-tools@2.6.26

## 1.43.82

### Patch Changes

- 842c9d0: Add isProjectOpened helper to MiddleLayer for checking open project status

## 1.43.81

### Patch Changes

- Updated dependencies [d34751a]
  - @platforma-sdk/workflow-tengo@5.6.5

## 1.43.80

### Patch Changes

- Updated dependencies [16e43c6]
  - @platforma-sdk/workflow-tengo@5.6.4

## 1.43.79

### Patch Changes

- Updated dependencies [ebc6664]
  - @milaboratories/pl-client@2.16.12
  - @milaboratories/pl-model-backend@1.1.29
  - @milaboratories/pl-drivers@1.11.25
  - @milaboratories/pl-errors@1.1.44
  - @milaboratories/pl-tree@1.8.19
  - @platforma-sdk/workflow-tengo@5.6.3

## 1.43.78

### Patch Changes

- Updated dependencies [a81ce44]
  - @platforma-sdk/model@1.46.0
  - @milaboratories/pf-driver@1.0.9

## 1.43.77

### Patch Changes

- Updated dependencies [220e464]
  - @platforma-sdk/workflow-tengo@5.6.3

## 1.43.76

### Patch Changes

- Updated dependencies [ba792d4]
  - @milaboratories/pl-client@2.16.11
  - @milaboratories/pl-model-backend@1.1.28
  - @milaboratories/pl-drivers@1.11.24
  - @milaboratories/pl-errors@1.1.43
  - @milaboratories/pl-tree@1.8.18
  - @platforma-sdk/workflow-tengo@5.6.2

## 1.43.75

### Patch Changes

- Updated dependencies [bf6fe49]
  - @milaboratories/pl-model-common@1.21.9
  - @platforma-sdk/model@1.45.45
  - @milaboratories/pl-model-middle-layer@1.8.44
  - @milaboratories/pl-client@2.16.10
  - @milaboratories/pl-deployments@2.12.9
  - @milaboratories/pl-drivers@1.11.23
  - @platforma-sdk/block-tools@2.6.25
  - @milaboratories/pf-driver@1.0.8
  - @milaboratories/pl-model-backend@1.1.27
  - @milaboratories/pl-errors@1.1.42
  - @milaboratories/pl-tree@1.8.17
  - @platforma-sdk/workflow-tengo@5.6.2

## 1.43.74

### Patch Changes

- Updated dependencies [4bfd1a7]
  - @milaboratories/pl-model-middle-layer@1.8.43
  - @milaboratories/pf-driver@1.0.7
  - @platforma-sdk/block-tools@2.6.24

## 1.43.73

### Patch Changes

- Updated dependencies [91b17b2]
  - @milaboratories/pl-drivers@1.11.22

## 1.43.72

### Patch Changes

- Updated dependencies [2c07d5a]
  - @milaboratories/pl-model-middle-layer@1.8.42
  - @milaboratories/pf-driver@1.0.6
  - @milaboratories/pl-model-common@1.21.8
  - @platforma-sdk/model@1.45.42
  - @platforma-sdk/block-tools@2.6.23
  - @milaboratories/pl-client@2.16.9
  - @milaboratories/pl-deployments@2.12.8
  - @milaboratories/pl-drivers@1.11.21
  - @milaboratories/pl-model-backend@1.1.26
  - @milaboratories/pl-errors@1.1.41
  - @milaboratories/pl-tree@1.8.16
  - @platforma-sdk/workflow-tengo@5.6.2

## 1.43.71

### Patch Changes

- 816fe2b: Mute sentry error
- Updated dependencies [816fe2b]
  - @milaboratories/pl-drivers@1.11.20

## 1.43.70

### Patch Changes

- Updated dependencies [b81af28]
  - @milaboratories/pl-deployments@2.12.7

## 1.43.69

### Patch Changes

- @platforma-sdk/workflow-tengo@5.6.2

## 1.43.68

### Patch Changes

- Updated dependencies [8a650cb]
  - @milaboratories/pl-deployments@2.12.6

## 1.43.67

### Patch Changes

- Updated dependencies [d088e83]
  - @milaboratories/pl-model-common@1.21.7
  - @platforma-sdk/model@1.45.35
  - @milaboratories/pl-model-middle-layer@1.8.41
  - @milaboratories/pl-client@2.16.8
  - @milaboratories/pl-deployments@2.12.5
  - @milaboratories/pl-drivers@1.11.19
  - @platforma-sdk/block-tools@2.6.22
  - @milaboratories/pf-driver@1.0.5
  - @milaboratories/pl-model-backend@1.1.25
  - @milaboratories/pl-errors@1.1.40
  - @milaboratories/pl-tree@1.8.15
  - @platforma-sdk/workflow-tengo@5.6.1

## 1.43.66

### Patch Changes

- Updated dependencies [f9218b2]
  - @platforma-sdk/workflow-tengo@5.6.1

## 1.43.65

### Patch Changes

- Updated dependencies [5e36e07]
  - @platforma-sdk/workflow-tengo@5.6.0

## 1.43.64

### Patch Changes

- Updated dependencies [17e5fe7]
  - @milaboratories/pl-model-common@1.21.6
  - @platforma-sdk/model@1.45.30
  - @milaboratories/pl-model-middle-layer@1.8.40
  - @milaboratories/pl-client@2.16.7
  - @milaboratories/pl-deployments@2.12.4
  - @milaboratories/pl-drivers@1.11.18
  - @platforma-sdk/block-tools@2.6.21
  - @milaboratories/pf-driver@1.0.4
  - @milaboratories/pl-model-backend@1.1.24
  - @milaboratories/pl-errors@1.1.39
  - @milaboratories/pl-tree@1.8.14
  - @platforma-sdk/workflow-tengo@5.5.17

## 1.43.63

### Patch Changes

- 8996bed: Publish again, previous publish failed
- Updated dependencies [8996bed]
  - @milaboratories/pl-model-middle-layer@1.8.39
  - @milaboratories/pf-driver@1.0.3
  - @milaboratories/ts-helpers@1.5.4
  - @platforma-sdk/block-tools@2.6.20
  - @milaboratories/computable@2.7.4
  - @milaboratories/pl-client@2.16.6
  - @milaboratories/pl-config@1.7.9
  - @milaboratories/pl-deployments@2.12.3
  - @milaboratories/pl-drivers@1.11.17
  - @milaboratories/pl-errors@1.1.38
  - @milaboratories/pl-tree@1.8.13
  - @milaboratories/pl-model-backend@1.1.23
  - @platforma-sdk/workflow-tengo@5.5.17

## 1.43.62

### Patch Changes

- 6af87a6: Node json helpers moved, new type exports from PFrameDriverDouble
- Updated dependencies [6af87a6]
  - @milaboratories/pl-model-middle-layer@1.8.38
  - @milaboratories/ts-helpers@1.5.3
  - @milaboratories/pf-driver@1.0.2
  - @platforma-sdk/block-tools@2.6.19
  - @milaboratories/computable@2.7.3
  - @milaboratories/pl-client@2.16.5
  - @milaboratories/pl-config@1.7.8
  - @milaboratories/pl-deployments@2.12.2
  - @milaboratories/pl-drivers@1.11.16
  - @milaboratories/pl-errors@1.1.37
  - @milaboratories/pl-tree@1.8.12
  - @milaboratories/pl-model-backend@1.1.22
  - @platforma-sdk/workflow-tengo@5.5.17

## 1.43.61

### Patch Changes

- Updated dependencies [c3ce3ce]
- Updated dependencies [c3ce3ce]
  - @milaboratories/pl-model-middle-layer@1.8.37
  - @milaboratories/pl-client@2.16.4
  - @milaboratories/pf-driver@1.0.1
  - @platforma-sdk/block-tools@2.6.18
  - @milaboratories/pl-model-backend@1.1.21
  - @milaboratories/pl-drivers@1.11.15
  - @milaboratories/pl-errors@1.1.36
  - @milaboratories/pl-tree@1.8.11
  - @platforma-sdk/workflow-tengo@5.5.17

## 1.43.60

### Patch Changes

- 55b218b: PFrameDriver decomposed
- 5814e48: Small changes in sdk
- Updated dependencies [55b218b]
- Updated dependencies [5814e48]
  - @milaboratories/pf-driver@1.0.0
  - @milaboratories/pl-model-middle-layer@1.8.36
  - @milaboratories/ts-helpers@1.5.2
  - @milaboratories/pl-model-common@1.21.5
  - @platforma-sdk/model@1.45.26
  - @milaboratories/pl-deployments@2.12.1
  - @platforma-sdk/workflow-tengo@5.5.17
  - @platforma-sdk/block-tools@2.6.17
  - @milaboratories/computable@2.7.2
  - @milaboratories/pl-client@2.16.3
  - @milaboratories/pl-config@1.7.7
  - @milaboratories/pl-drivers@1.11.14
  - @milaboratories/pl-errors@1.1.35
  - @milaboratories/pl-tree@1.8.10
  - @milaboratories/pl-model-backend@1.1.20

## 1.43.59

### Patch Changes

- Updated dependencies [99be920]
  - @milaboratories/pl-client@2.16.2
  - @milaboratories/pl-model-backend@1.1.19
  - @milaboratories/pl-drivers@1.11.13
  - @milaboratories/pl-errors@1.1.34
  - @milaboratories/pl-tree@1.8.9
  - @platforma-sdk/workflow-tengo@5.5.16

## 1.43.58

### Patch Changes

- Updated dependencies [a0930da]
  - @milaboratories/pl-deployments@2.12.0

## 1.43.57

### Patch Changes

- Updated dependencies [6f67293]
  - @platforma-sdk/model@1.45.23

## 1.43.56

### Patch Changes

- Updated dependencies [8b1c1cf]
  - @platforma-sdk/workflow-tengo@5.5.16

## 1.43.55

### Patch Changes

- Updated dependencies [5684c31]
  - @platforma-sdk/workflow-tengo@5.5.15

## 1.43.54

### Patch Changes

- @platforma-sdk/workflow-tengo@5.5.14

## 1.43.53

### Patch Changes

- Updated dependencies [b3b843e]
- Updated dependencies [1777cfd]
  - @platforma-sdk/workflow-tengo@5.5.13

## 1.43.52

### Patch Changes

- Updated dependencies [64cee78]
  - @platforma-sdk/model@1.45.17

## 1.43.51

### Patch Changes

- aa2eb02: Always sort table request to provide stable join result spec order

## 1.43.50

### Patch Changes

- Updated dependencies [7ffb0b8]
  - @platforma-sdk/workflow-tengo@5.5.12

## 1.43.49

### Patch Changes

- Updated dependencies [99cdbd4]
  - @platforma-sdk/workflow-tengo@5.5.11

## 1.43.48

### Patch Changes

- @platforma-sdk/workflow-tengo@5.5.10

## 1.43.47

### Patch Changes

- Updated dependencies [1347cf8]
  - @platforma-sdk/workflow-tengo@5.5.9

## 1.43.46

### Patch Changes

- Updated dependencies [0fcfb6e]
  - @milaboratories/pl-deployments@2.11.0

## 1.43.45

### Patch Changes

- Updated dependencies [9563417]
  - @platforma-sdk/workflow-tengo@5.5.8

## 1.43.44

### Patch Changes

- Updated dependencies [30114f3]
  - @platforma-sdk/workflow-tengo@5.5.7

## 1.43.43

### Patch Changes

- Updated dependencies [e218c3d]
  - @platforma-sdk/workflow-tengo@5.5.6

## 1.43.42

### Patch Changes

- Updated dependencies [c1abfc6]
  - @platforma-sdk/workflow-tengo@5.5.5

## 1.43.41

### Patch Changes

- Updated dependencies [e1f8924]
  - @platforma-sdk/workflow-tengo@5.5.4

## 1.43.40

### Patch Changes

- Updated dependencies [2d2f31c]
  - @platforma-sdk/workflow-tengo@5.5.3

## 1.43.39

### Patch Changes

- @platforma-sdk/workflow-tengo@5.5.2

## 1.43.38

### Patch Changes

- Updated dependencies [033f2fa]
  - @platforma-sdk/workflow-tengo@5.5.1

## 1.43.37

### Patch Changes

- Updated dependencies [38da155]
- Updated dependencies [3ef2381]
  - @milaboratories/pl-model-common@1.21.4
  - @platforma-sdk/workflow-tengo@5.5.0
  - @platforma-sdk/model@1.45.0
  - @milaboratories/pl-model-middle-layer@1.8.35
  - @milaboratories/pl-client@2.16.1
  - @milaboratories/pl-deployments@2.10.3
  - @milaboratories/pl-drivers@1.11.12
  - @platforma-sdk/block-tools@2.6.16
  - @milaboratories/pl-model-backend@1.1.18
  - @milaboratories/pl-errors@1.1.33
  - @milaboratories/pl-tree@1.8.8

## 1.43.36

### Patch Changes

- @platforma-sdk/workflow-tengo@5.4.5

## 1.43.35

### Patch Changes

- Updated dependencies [885f4b3]
  - @platforma-sdk/workflow-tengo@5.4.4

## 1.43.34

### Patch Changes

- @platforma-sdk/workflow-tengo@5.4.3

## 1.43.33

### Patch Changes

- Updated dependencies [8fff09e]
  - @platforma-sdk/workflow-tengo@5.4.2

## 1.43.32

### Patch Changes

- Updated dependencies [6797432]
  - @platforma-sdk/workflow-tengo@5.4.1

## 1.43.31

### Patch Changes

- Updated dependencies [686de0b]
  - @platforma-sdk/workflow-tengo@5.4.0

## 1.43.30

### Patch Changes

- @platforma-sdk/workflow-tengo@5.3.10

## 1.43.29

### Patch Changes

- Updated dependencies [9b1156e]
  - @platforma-sdk/workflow-tengo@5.3.9

## 1.43.28

### Patch Changes

- Updated dependencies [31a1ac2]
- Updated dependencies [31a1ac2]
  - @platforma-sdk/workflow-tengo@5.3.8
  - @platforma-sdk/model@1.44.14

## 1.43.27

### Patch Changes

- Updated dependencies [fcdb249]
  - @platforma-sdk/model@1.44.13

## 1.43.26

### Patch Changes

- 45dd202: PFrames version bump, workflow-tengo fixes for parquet support
- Updated dependencies [45dd202]
  - @platforma-sdk/workflow-tengo@5.3.7

## 1.43.25

### Patch Changes

- Updated dependencies [60083a1]
  - @platforma-sdk/workflow-tengo@5.3.6

## 1.43.24

### Patch Changes

- 15d75b4: FlatBuffer validation options maxed
- Updated dependencies [15d75b4]
  - @platforma-sdk/workflow-tengo@5.3.5

## 1.43.23

### Patch Changes

- Updated dependencies [7af7faf]
  - @milaboratories/pl-client@2.16.0
  - @milaboratories/pl-model-backend@1.1.17
  - @milaboratories/pl-drivers@1.11.11
  - @milaboratories/pl-errors@1.1.32
  - @milaboratories/pl-tree@1.8.7
  - @platforma-sdk/workflow-tengo@5.3.4

## 1.43.22

### Patch Changes

- bb07805: xsv.exportFrame migration to ptabler
- Updated dependencies [bb07805]
  - @platforma-sdk/workflow-tengo@5.3.4
  - @milaboratories/pl-model-common@1.21.3
  - @milaboratories/pl-model-middle-layer@1.8.34
  - @milaboratories/pl-client@2.15.1
  - @milaboratories/pl-deployments@2.10.2
  - @milaboratories/pl-drivers@1.11.10
  - @platforma-sdk/model@1.44.8
  - @platforma-sdk/block-tools@2.6.15
  - @milaboratories/pl-model-backend@1.1.16
  - @milaboratories/pl-errors@1.1.31
  - @milaboratories/pl-tree@1.8.6

## 1.43.21

### Patch Changes

- Updated dependencies [60b9fd9]
  - @platforma-sdk/workflow-tengo@5.3.3

## 1.43.20

### Patch Changes

- @milaboratories/pl-drivers@1.11.9
- @platforma-sdk/model@1.44.5

## 1.43.19

### Patch Changes

- Updated dependencies [d5a8713]
- Updated dependencies [d5a8713]
- Updated dependencies [d5a8713]
  - @milaboratories/pl-model-common@1.21.2
  - @milaboratories/pl-client@2.15.0
  - @milaboratories/pl-deployments@2.10.1
  - @milaboratories/pl-model-middle-layer@1.8.33
  - @milaboratories/pl-drivers@1.11.8
  - @platforma-sdk/model@1.44.5
  - @platforma-sdk/block-tools@2.6.14
  - @milaboratories/pl-model-backend@1.1.15
  - @milaboratories/pl-errors@1.1.30
  - @milaboratories/pl-tree@1.8.5
  - @platforma-sdk/workflow-tengo@5.3.2

## 1.43.18

### Patch Changes

- e8adc3b: Fix Unmatched condition error, disappeared blocks
- Updated dependencies [e8adc3b]
  - @milaboratories/pl-drivers@1.11.7
  - @milaboratories/pl-model-common@1.21.1
  - @milaboratories/pl-model-middle-layer@1.8.32
  - @platforma-sdk/model@1.44.4
  - @platforma-sdk/block-tools@2.6.13

## 1.43.17

### Patch Changes

- Updated dependencies [1ec2268]
  - @milaboratories/pl-deployments@2.10.0

## 1.43.16

### Patch Changes

- Updated dependencies [ef22c49]
- Updated dependencies [5ecb368]
  - @milaboratories/pl-model-common@1.21.0
  - @milaboratories/pl-deployments@2.9.1
  - @milaboratories/pl-model-middle-layer@1.8.31
  - @milaboratories/pl-drivers@1.11.6
  - @platforma-sdk/model@1.44.1
  - @platforma-sdk/block-tools@2.6.12

## 1.43.15

### Patch Changes

- Updated dependencies [a9517a8]
  - @milaboratories/pl-deployments@2.9.0
  - @milaboratories/pl-client@2.14.0
  - @milaboratories/pl-http@1.2.0
  - @milaboratories/pl-drivers@1.11.5
  - @platforma-sdk/model@1.43.29
  - @milaboratories/pl-model-backend@1.1.14
  - @milaboratories/pl-errors@1.1.29
  - @milaboratories/pl-tree@1.8.4
  - @platforma-sdk/block-tools@2.6.11
  - @platforma-sdk/workflow-tengo@5.3.2

## 1.43.14

### Patch Changes

- Updated dependencies [5d4774c]
  - @milaboratories/pl-model-common@1.20.1
  - @milaboratories/pl-model-middle-layer@1.8.30
  - @milaboratories/pl-drivers@1.11.4
  - @platforma-sdk/model@1.43.29
  - @platforma-sdk/block-tools@2.6.10

## 1.43.13

### Patch Changes

- 25c0fed: PFrames driver - limit disk footprint
- Updated dependencies [25c0fed]
  - @milaboratories/ts-helpers@1.5.1
  - @milaboratories/computable@2.7.1
  - @milaboratories/pl-client@2.13.3
  - @milaboratories/pl-config@1.7.6
  - @milaboratories/pl-deployments@2.8.2
  - @milaboratories/pl-drivers@1.11.3
  - @milaboratories/pl-errors@1.1.28
  - @milaboratories/pl-tree@1.8.3
  - @platforma-sdk/block-tools@2.6.9
  - @milaboratories/pl-model-backend@1.1.13
  - @platforma-sdk/workflow-tengo@5.3.2

## 1.43.12

### Patch Changes

- Updated dependencies [eb65c7f]
  - @platforma-sdk/workflow-tengo@5.3.2

## 1.43.11

### Patch Changes

- Updated dependencies [8f68937]
  - @platforma-sdk/workflow-tengo@5.3.1

## 1.43.10

### Patch Changes

- Updated dependencies [b979236]
  - @milaboratories/pl-drivers@1.11.2
  - @milaboratories/pl-http@1.1.8
  - @milaboratories/pl-client@2.13.2
  - @platforma-sdk/block-tools@2.6.8
  - @milaboratories/pl-model-backend@1.1.12
  - @milaboratories/pl-errors@1.1.27
  - @milaboratories/pl-tree@1.8.2
  - @platforma-sdk/workflow-tengo@5.3.0

## 1.43.9

### Patch Changes

- ee46338: [blocks/mixcr-clonotyping] after running the latest version of MiXCR errors during adding new blocks
- Updated dependencies [ee46338]
  - @milaboratories/pl-client@2.13.1
  - @milaboratories/pl-model-backend@1.1.11
  - @milaboratories/pl-drivers@1.11.1
  - @milaboratories/pl-errors@1.1.26
  - @milaboratories/pl-tree@1.8.1
  - @platforma-sdk/workflow-tengo@5.3.0

## 1.43.8

### Patch Changes

- d0d85ee: PFrames version bump

## 1.43.7

### Patch Changes

- Updated dependencies [ed7a454]
  - @platforma-sdk/model@1.43.21

## 1.43.6

### Patch Changes

- Updated dependencies [213d0c2]
  - @milaboratories/pl-config@1.7.5
  - @milaboratories/pl-deployments@2.8.1

## 1.43.5

### Patch Changes

- Updated dependencies [923913e]
  - @milaboratories/pl-deployments@2.8.0

## 1.43.4

### Patch Changes

- Updated dependencies [0a11758]
  - @platforma-sdk/model@1.43.18

## 1.43.3

### Patch Changes

- Updated dependencies [f948c9c]
  - @platforma-sdk/workflow-tengo@5.3.0

## 1.43.2

### Patch Changes

- 9d1a3db: PFrames version bump

## 1.43.1

### Patch Changes

- Updated dependencies [32715b4]
  - @platforma-sdk/workflow-tengo@5.2.3

## 1.43.0

### Minor Changes

- 916de57: node version bump

### Patch Changes

- Updated dependencies [916de57]
  - @milaboratories/pl-deployments@2.7.0
  - @milaboratories/computable@2.7.0
  - @milaboratories/pl-drivers@1.11.0
  - @milaboratories/ts-helpers@1.5.0
  - @milaboratories/pl-client@2.13.0
  - @milaboratories/pl-model-common@1.20.0
  - @milaboratories/pl-tree@1.8.0
  - @milaboratories/pl-config@1.7.4
  - @milaboratories/pl-errors@1.1.25
  - @platforma-sdk/block-tools@2.6.7
  - @platforma-sdk/workflow-tengo@5.2.2
  - @milaboratories/pl-model-backend@1.1.10
  - @milaboratories/pl-model-middle-layer@1.8.29
  - @platforma-sdk/model@1.43.14

## 1.42.48

### Patch Changes

- a2b9886: PFrames version bump

## 1.42.47

### Patch Changes

- Updated dependencies [c11cf91]
  - @milaboratories/pl-deployments@2.6.0

## 1.42.46

### Patch Changes

- Updated dependencies [5cc2e06]
  - @milaboratories/pl-drivers@1.10.18
  - @platforma-sdk/model@1.43.2

## 1.42.45

### Patch Changes

- Updated dependencies [a3b0a3e]
  - @milaboratories/pl-drivers@1.10.17

## 1.42.44

### Patch Changes

- @platforma-sdk/workflow-tengo@5.2.2

## 1.42.43

### Patch Changes

- 62b0179: PFrames update

## 1.42.42

### Patch Changes

- a5644f0: Fix PTable caching

## 1.42.41

### Patch Changes

- a14e5c5: PFrames - stop downloading blob instantly

## 1.42.40

### Patch Changes

- 349375b: Ptabler - saveFrameDirect for exporting data as Parquet PFrame
- Updated dependencies [349375b]
- Updated dependencies [349375b]
  - @milaboratories/pl-drivers@1.10.16
  - @milaboratories/pl-client@2.12.2
  - @platforma-sdk/workflow-tengo@5.2.1
  - @milaboratories/pl-model-backend@1.1.9
  - @milaboratories/pl-errors@1.1.24
  - @milaboratories/pl-tree@1.7.13

## 1.42.39

### Patch Changes

- 0432c59: Server platforma info for backend and blocks
- Updated dependencies [0432c59]
  - @milaboratories/pl-model-middle-layer@1.8.28
  - @milaboratories/pl-client@2.12.1
  - @platforma-sdk/block-tools@2.6.6
  - @milaboratories/pl-model-backend@1.1.8
  - @milaboratories/pl-drivers@1.10.15
  - @milaboratories/pl-errors@1.1.23
  - @milaboratories/pl-tree@1.7.12
  - @platforma-sdk/workflow-tengo@5.2.0

## 1.42.38

### Patch Changes

- fb57534: PFrames version bump
- Updated dependencies [fb57534]
  - @milaboratories/pl-model-middle-layer@1.8.27
  - @platforma-sdk/block-tools@2.6.5

## 1.42.37

### Patch Changes

- 662eee0: PFrames - spec update to support artificialColumn join entry
- Updated dependencies [662eee0]
  - @milaboratories/pl-model-middle-layer@1.8.26
  - @milaboratories/pl-model-common@1.19.19
  - @platforma-sdk/block-tools@2.6.4
  - @milaboratories/pl-drivers@1.10.14
  - @platforma-sdk/model@1.43.2

## 1.42.36

### Patch Changes

- Updated dependencies [49160c4]
- Updated dependencies [d60cc17]
  - @milaboratories/pl-drivers@1.10.13
  - @milaboratories/pl-model-common@1.19.18
  - @platforma-sdk/model@1.43.0
  - @milaboratories/pl-model-middle-layer@1.8.25
  - @platforma-sdk/block-tools@2.6.3

## 1.42.35

### Patch Changes

- a23251c: PFrames - error on large table results

## 1.42.34

### Patch Changes

- Updated dependencies [fe141f9]
  - @platforma-sdk/workflow-tengo@5.2.0

## 1.42.33

### Patch Changes

- Updated dependencies [fc0eb68]
  - @milaboratories/pl-client@2.12.0
  - @milaboratories/pl-model-backend@1.1.7
  - @milaboratories/pl-drivers@1.10.12
  - @milaboratories/pl-errors@1.1.22
  - @milaboratories/pl-tree@1.7.11
  - @platforma-sdk/model@1.42.51
  - @platforma-sdk/workflow-tengo@5.1.5

## 1.42.32

### Patch Changes

- 10bd227: PFrames update

## 1.42.31

### Patch Changes

- Updated dependencies [6bc20d1]
  - @milaboratories/pl-model-common@1.19.17
  - @platforma-sdk/model@1.42.51
  - @milaboratories/pl-model-middle-layer@1.8.24
  - @milaboratories/pl-drivers@1.10.11
  - @platforma-sdk/block-tools@2.6.2

## 1.42.30

### Patch Changes

- Updated dependencies [06b7746]
  - @platforma-sdk/workflow-tengo@5.1.4

## 1.42.29

### Patch Changes

- @platforma-sdk/workflow-tengo@5.1.3

## 1.42.28

### Patch Changes

- 61a492c: PFrames update

## 1.42.27

### Patch Changes

- 3d9638e: PFramesDriver run HTTP parquet server
- Updated dependencies [3d9638e]
  - @milaboratories/pl-model-middle-layer@1.8.23
  - @milaboratories/computable@2.6.8
  - @milaboratories/pl-drivers@1.10.10
  - @milaboratories/ts-helpers@1.4.7
  - @milaboratories/pl-client@2.11.13
  - @milaboratories/pl-model-common@1.19.16
  - @platforma-sdk/model@1.42.47
  - @platforma-sdk/block-tools@2.6.1
  - @milaboratories/pl-tree@1.7.10
  - @milaboratories/pl-config@1.7.3
  - @milaboratories/pl-deployments@2.5.5
  - @milaboratories/pl-errors@1.1.21
  - @milaboratories/pl-model-backend@1.1.6
  - @platforma-sdk/workflow-tengo@5.1.2

## 1.42.26

### Patch Changes

- Updated dependencies [0ff2a1b]
- Updated dependencies [0ff2a1b]
  - @platforma-sdk/block-tools@2.6.0
  - @milaboratories/pl-model-middle-layer@1.8.22
  - @milaboratories/pl-errors@1.1.20
  - @milaboratories/pl-deployments@2.5.4
  - @milaboratories/pl-model-common@1.19.15
  - @milaboratories/computable@2.6.7
  - @milaboratories/pl-tree@1.7.9
  - @platforma-sdk/model@1.42.46
  - @milaboratories/pl-drivers@1.10.9

## 1.42.25

### Patch Changes

- @platforma-sdk/workflow-tengo@5.1.2

## 1.42.24

### Patch Changes

- @milaboratories/pl-drivers@1.10.8
- @platforma-sdk/model@1.42.36

## 1.42.23

### Patch Changes

- d758587: PFrames version bump

## 1.42.22

### Patch Changes

- b80a619: PFrames version update

## 1.42.21

### Patch Changes

- Updated dependencies [f848ca0]
  - @milaboratories/pl-model-middle-layer@1.8.21
  - @platforma-sdk/block-tools@2.5.92

## 1.42.20

### Patch Changes

- Updated dependencies [a14b8c8]
  - @milaboratories/pl-model-middle-layer@1.8.20
  - @platforma-sdk/block-tools@2.5.91

## 1.42.19

### Patch Changes

- Updated dependencies [f5bcdbe]
  - @milaboratories/pl-model-middle-layer@1.8.19
  - @platforma-sdk/block-tools@2.5.90

## 1.42.18

### Patch Changes

- 9acf386: PFrames version bump
- Updated dependencies [9acf386]
  - @milaboratories/pl-model-middle-layer@1.8.18
  - @platforma-sdk/block-tools@2.5.89

## 1.42.17

### Patch Changes

- ef18158: PFrames version bump
- Updated dependencies [ef18158]
  - @milaboratories/pl-model-middle-layer@1.8.17
  - @platforma-sdk/block-tools@2.5.88

## 1.42.16

### Patch Changes

- Updated dependencies [2a21be5]
  - @milaboratories/pl-model-common@1.19.14
  - @milaboratories/pl-model-middle-layer@1.8.16
  - @milaboratories/pl-drivers@1.10.7
  - @platforma-sdk/model@1.42.36
  - @platforma-sdk/block-tools@2.5.87

## 1.42.15

### Patch Changes

- Updated dependencies [27c258f]
  - @platforma-sdk/model@1.42.35

## 1.42.14

### Patch Changes

- 10a5439: Ref counting pool moved to ts-helpers
- Updated dependencies [10a5439]
- Updated dependencies [10a5439]
  - @milaboratories/pl-model-middle-layer@1.8.15
  - @milaboratories/ts-helpers@1.4.6
  - @platforma-sdk/block-tools@2.5.86
  - @milaboratories/computable@2.6.6
  - @milaboratories/pl-client@2.11.12
  - @milaboratories/pl-config@1.7.2
  - @milaboratories/pl-deployments@2.5.3
  - @milaboratories/pl-drivers@1.10.6
  - @milaboratories/pl-errors@1.1.19
  - @milaboratories/pl-tree@1.7.8
  - @milaboratories/pl-model-backend@1.1.5
  - @platforma-sdk/workflow-tengo@5.1.1

## 1.42.13

### Patch Changes

- Updated dependencies [dc289eb]
  - @milaboratories/pl-model-middle-layer@1.8.14
  - @platforma-sdk/block-tools@2.5.85

## 1.42.12

### Patch Changes

- Updated dependencies [05d5bac]
- Updated dependencies [7cba53f]
  - @platforma-sdk/workflow-tengo@5.1.1
  - @milaboratories/pl-drivers@1.10.5

## 1.42.11

### Patch Changes

- Updated dependencies [61d381c]
  - @milaboratories/pl-drivers@1.10.4

## 1.42.10

### Patch Changes

- Updated dependencies [a5a0559]
  - @platforma-sdk/workflow-tengo@5.1.0

## 1.42.9

### Patch Changes

- Updated dependencies [9508f78]
  - @milaboratories/pl-model-middle-layer@1.8.13
  - @platforma-sdk/block-tools@2.5.84

## 1.42.8

### Patch Changes

- Updated dependencies [770cb8d]
  - @milaboratories/pl-drivers@1.10.3

## 1.42.7

### Patch Changes

- ad8037d: up version

## 1.42.6

### Patch Changes

- a4479a5: [Test fix] Bump ml version

## 1.42.5

### Patch Changes

- b14b2fb: update dist builder
- Updated dependencies [b14b2fb]
- Updated dependencies [922f14b]
  - @milaboratories/pl-model-backend@1.1.4
  - @milaboratories/pl-model-common@1.19.11
  - @milaboratories/pl-model-middle-layer@1.8.10
  - @milaboratories/computable@2.6.5
  - @milaboratories/pl-client@2.11.10
  - @milaboratories/pl-config@1.7.1
  - @milaboratories/pl-deployments@2.5.1
  - @milaboratories/pl-drivers@1.10.1
  - @milaboratories/pl-errors@1.1.17
  - @milaboratories/pl-http@1.1.7
  - @milaboratories/pl-tree@1.7.7
  - @milaboratories/ts-helpers@1.4.5
  - @platforma-sdk/model@1.42.23

## 1.42.4

### Patch Changes

- Updated dependencies [60489e9]
  - @platforma-sdk/workflow-tengo@5.0.3

## 1.42.3

### Patch Changes

- 3f93434: Packages configuration normalization
- Updated dependencies [3f93434]
  - @milaboratories/pl-deployments@2.4.8
  - @milaboratories/resolve-helper@1.1.1
  - @milaboratories/pl-model-middle-layer@1.8.8
  - @milaboratories/computable@2.6.4
  - @milaboratories/pl-drivers@1.9.1
  - @milaboratories/ts-helpers@1.4.4
  - @milaboratories/pl-client@2.11.9
  - @milaboratories/pl-config@1.6.4
  - @milaboratories/pl-errors@1.1.16
  - @platforma-sdk/workflow-tengo@5.0.2
  - @milaboratories/pl-model-backend@1.1.3
  - @platforma-sdk/block-tools@2.5.83
  - @milaboratories/pl-model-common@1.19.8
  - @milaboratories/pl-http@1.1.6
  - @milaboratories/pl-tree@1.7.6
  - @platforma-sdk/model@1.42.20

## 1.42.2

### Patch Changes

- Updated dependencies [2c0d624]
- Updated dependencies [3da120c]
  - @platforma-sdk/workflow-tengo@5.0.1

## 1.42.1

### Patch Changes

- Updated dependencies [1831f6d]
  - @platforma-sdk/workflow-tengo@5.0.0

## 1.42.0

### Minor Changes

- d1b00dc: Increase backoff multiplier in add block method to minimize effect of transaction conflicts

### Patch Changes

- ca79a4e: Fix eslint errors
- Updated dependencies [d1b00dc]
- Updated dependencies [d1b00dc]
- Updated dependencies [d1b00dc]
- Updated dependencies [ca79a4e]
  - @platforma-sdk/block-tools@2.5.82
  - @milaboratories/pl-client@2.11.8
  - @platforma-sdk/workflow-tengo@4.18.2
  - @milaboratories/pl-errors@1.1.15

## 1.41.13

### Patch Changes

- Updated dependencies [a716ccd]
  - @platforma-sdk/workflow-tengo@4.18.1

## 1.41.12

### Patch Changes

- Updated dependencies [d407d12]
  - @platforma-sdk/workflow-tengo@4.18.0

## 1.41.11

### Patch Changes

- 4b67e4f: PFrames driver - integrated parquet data info handling
- Updated dependencies [4b67e4f]
  - @milaboratories/pl-model-common@1.19.5

## 1.41.10

### Patch Changes

- b8105fb: PFrames - Different public and internal types for ParquetDataInfo
- Updated dependencies [b8105fb]
  - @milaboratories/pl-model-middle-layer@1.8.7
  - @milaboratories/pl-model-common@1.19.4
  - @platforma-sdk/model@1.42.15
  - @platforma-sdk/block-tools@2.5.81
  - @milaboratories/pl-drivers@1.8.3

## 1.41.9

### Patch Changes

- Updated dependencies [bcde71e]
  - @platforma-sdk/workflow-tengo@4.17.1

## 1.41.8

### Patch Changes

- Updated dependencies [b74b887]
  - @platforma-sdk/workflow-tengo@4.17.0

## 1.41.7

### Patch Changes

- Updated dependencies [4ca3d94]
  - @platforma-sdk/workflow-tengo@4.16.0

## 1.41.6

### Patch Changes

- Updated dependencies [6d6c4ba]
  - @milaboratories/pl-model-common@1.19.3
  - @milaboratories/pl-model-middle-layer@1.8.6
  - @milaboratories/pl-drivers@1.8.2
  - @platforma-sdk/model@1.42.10
  - @platforma-sdk/block-tools@2.5.80

## 1.41.5

### Patch Changes

- 5b4919d: PFrames version bump

## 1.41.4

### Patch Changes

- Updated dependencies [017a888]
  - @milaboratories/pl-model-common@1.19.2
  - @milaboratories/pl-model-middle-layer@1.8.5
  - @milaboratories/pl-drivers@1.8.1
  - @platforma-sdk/model@1.42.8
  - @platforma-sdk/block-tools@2.5.79

## 1.41.3

### Patch Changes

- Updated dependencies [ff4a709]
- Updated dependencies [ff4a709]
  - @milaboratories/ts-helpers@1.4.3
  - @milaboratories/pl-drivers@1.8.0
  - @milaboratories/computable@2.6.3
  - @milaboratories/pl-client@2.11.6
  - @milaboratories/pl-config@1.6.3
  - @milaboratories/pl-deployments@2.4.7
  - @milaboratories/pl-errors@1.1.13
  - @milaboratories/pl-tree@1.7.5
  - @platforma-sdk/block-tools@2.5.78
  - @platforma-sdk/workflow-tengo@4.15.0

## 1.41.2

### Patch Changes

- Updated dependencies [7cc3e1c]
  - @platforma-sdk/workflow-tengo@4.15.0

## 1.41.1

### Patch Changes

- 636088d: Removed PValue type everywhere, use PTableValue for UI operations instead
- 636088d: PFrames - update PTableVector format
- Updated dependencies [636088d]
- Updated dependencies [636088d]
  - @milaboratories/pl-model-middle-layer@1.8.4
  - @milaboratories/pl-model-common@1.19.1
  - @platforma-sdk/model@1.42.4
  - @platforma-sdk/block-tools@2.5.77
  - @milaboratories/pl-drivers@1.7.1

## 1.41.0

### Minor Changes

- 98b0ded: drivers: frontend: replace path with url with custom protocol and signature

### Patch Changes

- Updated dependencies [98b0ded]
- Updated dependencies [98b0ded]
  - @milaboratories/pl-drivers@1.7.0
  - @milaboratories/pl-model-common@1.19.0
  - @milaboratories/pl-model-middle-layer@1.8.3
  - @platforma-sdk/model@1.42.1
  - @platforma-sdk/block-tools@2.5.76

## 1.40.15

### Patch Changes

- Updated dependencies [3271446]
  - @milaboratories/pl-model-common@1.18.0
  - @milaboratories/pl-model-middle-layer@1.8.2
  - @milaboratories/pl-drivers@1.6.13
  - @platforma-sdk/model@1.42.0
  - @platforma-sdk/block-tools@2.5.75

## 1.40.14

### Patch Changes

- Updated dependencies [7d7dedd]
  - @platforma-sdk/workflow-tengo@4.14.1

## 1.40.13

### Patch Changes

- Updated dependencies [ef9f418]
  - @milaboratories/pl-model-middle-layer@1.8.1
  - @platforma-sdk/block-tools@2.5.74

## 1.40.12

### Patch Changes

- Updated dependencies [0256548]
  - @platforma-sdk/workflow-tengo@4.14.0

## 1.40.11

### Patch Changes

- 188ee1e: PFramesDriver - assume setDataInfo will become asynchronous
- Updated dependencies [188ee1e]
  - @milaboratories/ts-helpers@1.4.2
  - @milaboratories/computable@2.6.2
  - @milaboratories/pl-client@2.11.5
  - @milaboratories/pl-config@1.6.2
  - @milaboratories/pl-deployments@2.4.6
  - @milaboratories/pl-drivers@1.6.12
  - @milaboratories/pl-errors@1.1.12
  - @milaboratories/pl-tree@1.7.4
  - @platforma-sdk/block-tools@2.5.73
  - @platforma-sdk/workflow-tengo@4.13.0

## 1.40.10

### Patch Changes

- Updated dependencies [07b833e]
  - @milaboratories/computable@2.6.1
  - @milaboratories/pl-drivers@1.6.11
  - @milaboratories/pl-tree@1.7.3

## 1.40.9

### Patch Changes

- Updated dependencies [76e485b]
  - @platforma-sdk/block-tools@2.5.72

## 1.40.8

### Patch Changes

- Updated dependencies [8ffee22]
  - @platforma-sdk/workflow-tengo@4.13.0

## 1.40.7

### Patch Changes

- Updated dependencies [f395ba9]
  - @platforma-sdk/workflow-tengo@4.12.0

## 1.40.6

### Patch Changes

- Updated dependencies [c29b40f]
  - @platforma-sdk/model@1.41.6
  - @milaboratories/pl-model-backend@1.1.2
  - @milaboratories/pl-model-common@1.17.0
  - @milaboratories/pl-model-middle-layer@1.8.0
  - @milaboratories/computable@2.6.0
  - @milaboratories/pl-client@2.11.4
  - @milaboratories/pl-config@1.6.1
  - @milaboratories/pl-deployments@2.4.5
  - @milaboratories/pl-drivers@1.6.10
  - @milaboratories/pl-errors@1.1.11
  - @milaboratories/pl-http@1.1.4
  - @milaboratories/pl-tree@1.7.2
  - @milaboratories/ts-helpers@1.4.1
  - @platforma-sdk/block-tools@2.5.71

## 1.40.5

### Patch Changes

- Updated dependencies [a6a91a3]
  - @platforma-sdk/workflow-tengo@4.11.0

## 1.40.4

### Patch Changes

- Updated dependencies [41140f4]
  - @platforma-sdk/model@1.41.4

## 1.40.3

### Patch Changes

- Updated dependencies [d469422]
  - @platforma-sdk/model@1.41.3

## 1.40.2

### Patch Changes

- Updated dependencies [28b630f]
  - @platforma-sdk/model@1.41.2

## 1.40.1

### Patch Changes

- Updated dependencies [e48177a]
  - @platforma-sdk/model@1.41.1

## 1.40.0

### Minor Changes

- e7c0edb: Platforma API v2 (long pooling) + support v1 api in sdk

### Patch Changes

- Updated dependencies [e7c0edb]
  - @milaboratories/pl-model-middle-layer@1.8.0
  - @milaboratories/pl-model-common@1.17.0
  - @platforma-sdk/model@1.41.0
  - @platforma-sdk/block-tools@2.5.71
  - @milaboratories/pl-drivers@1.6.9

## 1.39.18

### Patch Changes

- Updated dependencies [9bb26ff]
  - @milaboratories/pl-model-common@1.16.5
  - @platforma-sdk/model@1.40.6
  - @milaboratories/pl-model-middle-layer@1.7.52
  - @milaboratories/pl-drivers@1.6.8
  - @platforma-sdk/block-tools@2.5.70

## 1.39.17

### Patch Changes

- Updated dependencies [5e69d64]
  - @platforma-sdk/model@1.40.5
  - @milaboratories/pl-drivers@1.6.7

## 1.39.16

### Patch Changes

- Updated dependencies [890240e]
  - @platforma-sdk/model@1.40.1

## 1.39.15

### Patch Changes

- Updated dependencies [30ce5da]
  - @platforma-sdk/model@1.40.0

## 1.39.14

### Patch Changes

- Updated dependencies [5d21b36]
  - @platforma-sdk/workflow-tengo@4.10.0

## 1.39.13

### Patch Changes

- 21a8c4a: PFrames version bump

## 1.39.12

### Patch Changes

- Updated dependencies [c12345a]
- Updated dependencies [c12345a]
  - @platforma-sdk/model@1.39.18
  - @milaboratories/pl-model-common@1.16.4
  - @milaboratories/pl-model-middle-layer@1.7.51
  - @milaboratories/pl-drivers@1.6.6
  - @platforma-sdk/block-tools@2.5.69

## 1.39.11

### Patch Changes

- Updated dependencies [da5900a]
  - @milaboratories/pl-deployments@2.4.5

## 1.39.10

### Patch Changes

- Updated dependencies [54e22c2]
  - @milaboratories/pl-drivers@1.6.5
  - @milaboratories/pl-client@2.11.4
  - @milaboratories/pl-errors@1.1.11
  - @milaboratories/pl-tree@1.7.2

## 1.39.9

### Patch Changes

- Updated dependencies [7afc448]
  - @milaboratories/pl-model-middle-layer@1.7.50
  - @platforma-sdk/block-tools@2.5.68

## 1.39.8

### Patch Changes

- Updated dependencies [4666cae]
  - @milaboratories/pl-drivers@1.6.4
  - @milaboratories/pl-client@2.11.3
  - @milaboratories/pl-errors@1.1.10
  - @milaboratories/pl-tree@1.7.1

## 1.39.7

### Patch Changes

- Updated dependencies [01c5e05]
  - @milaboratories/pl-deployments@2.4.4

## 1.39.6

### Patch Changes

- 3945904: Add duplicate block ability

## 1.39.5

### Patch Changes

- 7be8a2b: Adopt PFrameError
- Updated dependencies [7be8a2b]
  - @milaboratories/pl-model-common@1.16.3
  - @milaboratories/pl-model-middle-layer@1.7.49
  - @milaboratories/pl-drivers@1.6.3
  - @platforma-sdk/model@1.39.8
  - @platforma-sdk/block-tools@2.5.67

## 1.39.4

### Patch Changes

- Updated dependencies [dfb0086]
  - @milaboratories/pl-model-common@1.16.2
  - @milaboratories/pl-model-middle-layer@1.7.48
  - @milaboratories/pl-drivers@1.6.2
  - @platforma-sdk/model@1.39.7
  - @platforma-sdk/block-tools@2.5.66

## 1.39.3

### Patch Changes

- Updated dependencies [d525c60]
  - @milaboratories/pl-model-common@1.16.1
  - @platforma-sdk/model@1.39.6
  - @milaboratories/pl-model-middle-layer@1.7.47
  - @milaboratories/pl-drivers@1.6.1
  - @platforma-sdk/block-tools@2.5.65

## 1.39.2

### Patch Changes

- Updated dependencies [9a4b895]
  - @platforma-sdk/workflow-tengo@4.9.3

## 1.39.1

### Patch Changes

- 98d48f6: PFrame driver - limit calculateTableData results cache by disk footprint
- Updated dependencies [98d48f6]
  - @milaboratories/pl-model-middle-layer@1.7.46
  - @platforma-sdk/block-tools@2.5.64

## 1.39.0

### Minor Changes

- 4c6785c: Introduces path for output caluculation with early dispose of QuickJS VM (will be engaged in most cases)

## 1.38.1

### Patch Changes

- a0c607a: PFrames version bump
- Updated dependencies [a0c607a]
  - @milaboratories/pl-model-middle-layer@1.7.45
  - @platforma-sdk/block-tools@2.5.63

## 1.38.0

### Minor Changes

- 3b46d33: SDK and ML support for lazy retrieval of args and uiState by model outputs

### Patch Changes

- Updated dependencies [3b46d33]
- Updated dependencies [3b46d33]
- Updated dependencies [3b46d33]
- Updated dependencies [3b46d33]
- Updated dependencies [3b46d33]
  - @milaboratories/pl-tree@1.7.0
  - @platforma-sdk/model@1.39.0
  - @milaboratories/pl-model-common@1.16.0
  - @milaboratories/computable@2.6.0
  - @milaboratories/pl-drivers@1.6.0
  - @milaboratories/pl-model-middle-layer@1.7.44
  - @platforma-sdk/block-tools@2.5.62

## 1.37.100

### Patch Changes

- bd788f9: PFrames driver - accept partitionFilters separately from all other fields
- Updated dependencies [bd788f9]
- Updated dependencies [bd788f9]
  - @platforma-sdk/model@1.38.0
  - @milaboratories/pl-model-common@1.15.9
  - @milaboratories/pl-model-middle-layer@1.7.43
  - @milaboratories/pl-drivers@1.5.79
  - @platforma-sdk/block-tools@2.5.61

## 1.37.99

### Patch Changes

- Updated dependencies [e6d4998]
  - @milaboratories/pl-deployments@2.4.3

## 1.37.98

### Patch Changes

- Updated dependencies [d60b0fe]
  - @milaboratories/pl-drivers@1.5.78
  - @milaboratories/pl-config@1.6.1
  - @milaboratories/pl-model-backend@1.1.2
  - @milaboratories/pl-tree@1.6.12
  - @platforma-sdk/model@1.37.18
  - @platforma-sdk/workflow-tengo@4.9.2
  - @milaboratories/pl-deployments@2.4.2

## 1.37.97

### Patch Changes

- @milaboratories/pl-drivers@1.5.77

## 1.37.96

### Patch Changes

- Updated dependencies [5e85fea]
  - @platforma-sdk/workflow-tengo@4.9.2

## 1.37.95

### Patch Changes

- Updated dependencies [8236387]
  - @milaboratories/pl-model-common@1.15.8
  - @milaboratories/pl-model-middle-layer@1.7.42
  - @milaboratories/pl-drivers@1.5.76
  - @platforma-sdk/model@1.37.14
  - @platforma-sdk/block-tools@2.5.60

## 1.37.94

### Patch Changes

- Updated dependencies [10e5841]
  - @platforma-sdk/model@1.37.11

## 1.37.93

### Patch Changes

- Updated dependencies [2e3c3ab]
  - @platforma-sdk/workflow-tengo@4.9.1

## 1.37.92

### Patch Changes

- Updated dependencies [964ba27]
  - @platforma-sdk/workflow-tengo@4.9.0

## 1.37.91

### Patch Changes

- Updated dependencies [1004519]
  - @platforma-sdk/workflow-tengo@4.8.1

## 1.37.90

### Patch Changes

- Updated dependencies [5f10370]
  - @milaboratories/pl-config@1.6.0
  - @milaboratories/pl-deployments@2.4.1

## 1.37.89

### Patch Changes

- Updated dependencies [e2f106b]
  - @milaboratories/pl-deployments@2.4.0
  - @milaboratories/pl-config@1.5.0

## 1.37.88

### Patch Changes

- 37800c5: Public tools packages
- Updated dependencies [37800c5]
  - @milaboratories/pl-deployments@2.3.3
  - @milaboratories/pl-model-middle-layer@1.7.41
  - @milaboratories/computable@2.5.1
  - @milaboratories/pl-drivers@1.5.75
  - @milaboratories/ts-helpers@1.4.1
  - @milaboratories/pl-client@2.11.2
  - @milaboratories/pl-config@1.4.15
  - @milaboratories/pl-errors@1.1.9
  - @milaboratories/pl-model-backend@1.1.1
  - @platforma-sdk/block-tools@2.5.59
  - @milaboratories/pl-model-common@1.15.7
  - @milaboratories/pl-http@1.1.4
  - @milaboratories/pl-tree@1.6.11
  - @platforma-sdk/model@1.37.2
  - @platforma-sdk/workflow-tengo@4.8.0

## 1.37.87

### Patch Changes

- Updated dependencies [6ffe944]
- Updated dependencies [6ffe944]
- Updated dependencies [6ffe944]
  - @milaboratories/pl-model-common@1.15.6
  - @platforma-sdk/model@1.37.0
  - @milaboratories/pl-model-middle-layer@1.7.40
  - @milaboratories/pl-drivers@1.5.74
  - @platforma-sdk/block-tools@2.5.58

## 1.37.86

### Patch Changes

- df1a454: PFrames driver - cancel all downloads on computable unref
- Updated dependencies [df1a454]
  - @milaboratories/pl-drivers@1.5.73

## 1.37.85

### Patch Changes

- Updated dependencies [295e939]
  - @milaboratories/pl-drivers@1.5.72

## 1.37.84

### Patch Changes

- Updated dependencies [3d34876]
  - @milaboratories/pl-drivers@1.5.71
  - @milaboratories/pl-client@2.11.1
  - @milaboratories/pl-errors@1.1.8
  - @milaboratories/pl-tree@1.6.10

## 1.37.83

### Patch Changes

- b210d3d: PFrames version bump

## 1.37.82

### Patch Changes

- 2d5b5c9: PFrames driver - fix cancelation

## 1.37.81

### Patch Changes

- @milaboratories/pl-drivers@1.5.70

## 1.37.80

### Patch Changes

- @milaboratories/pl-drivers@1.5.69

## 1.37.79

### Patch Changes

- 68978fb: PFrames version bump

## 1.37.78

### Patch Changes

- 45e6054: PFrames version bump

## 1.37.77

### Patch Changes

- 2bcc47f: PFrames version bump
- Updated dependencies [2bcc47f]
  - @milaboratories/pl-model-middle-layer@1.7.39
  - @platforma-sdk/block-tools@2.5.57

## 1.37.76

### Patch Changes

- Updated dependencies [619f490]
  - @milaboratories/pl-model-middle-layer@1.7.38
  - @platforma-sdk/block-tools@2.5.56

## 1.37.75

### Patch Changes

- Updated dependencies [c570fd4]
  - @platforma-sdk/model@1.34.10

## 1.37.74

### Patch Changes

- Updated dependencies [23f719d]
  - @platforma-sdk/model@1.34.8

## 1.37.73

### Patch Changes

- 0fcaae2: PFrames version bump

## 1.37.72

### Patch Changes

- Updated dependencies [e18117d]
  - @platforma-sdk/workflow-tengo@4.8.0

## 1.37.71

### Patch Changes

- Updated dependencies [2d2a39d]
  - @platforma-sdk/workflow-tengo@4.7.5

## 1.37.70

### Patch Changes

- Updated dependencies [5ac72c3]
  - @platforma-sdk/workflow-tengo@4.7.4

## 1.37.69

### Patch Changes

- Updated dependencies [2c52dc7]
  - @platforma-sdk/workflow-tengo@4.7.3

## 1.37.68

### Patch Changes

- c243d64: Main change: V2 project schema, resource-based uiState storage, uiState compression.
  Minor changes:
  - better stats reporting env vars
  - better tree pruning for StreamWorkdir/\* resources
- Updated dependencies [c243d64]
- Updated dependencies [babb3eb]
- Updated dependencies [c7894c2]
- Updated dependencies [babb3eb]
  - @milaboratories/pl-client@2.11.0
  - @milaboratories/pl-drivers@1.5.68
  - @milaboratories/pl-http@1.1.3
  - @milaboratories/computable@2.5.0
  - @milaboratories/ts-helpers@1.4.0
  - @milaboratories/pl-errors@1.1.7
  - @milaboratories/pl-tree@1.6.9
  - @platforma-sdk/block-tools@2.5.55
  - @milaboratories/pl-config@1.4.14
  - @milaboratories/pl-deployments@2.3.2
  - @platforma-sdk/workflow-tengo@4.7.2

## 1.37.67

### Patch Changes

- Updated dependencies [35ce863]
  - @platforma-sdk/model@1.34.0

## 1.37.66

### Patch Changes

- Updated dependencies [49cf7ee]
  - @milaboratories/computable@2.4.12
  - @milaboratories/pl-drivers@1.5.67
  - @milaboratories/ts-helpers@1.3.3
  - @milaboratories/pl-client@2.10.2
  - @milaboratories/pl-errors@1.1.6
  - @milaboratories/pl-model-common@1.15.5
  - @milaboratories/pl-tree@1.6.8
  - @milaboratories/pl-config@1.4.13
  - @milaboratories/pl-deployments@2.3.1
  - @platforma-sdk/block-tools@2.5.54
  - @milaboratories/pl-model-middle-layer@1.7.37
  - @platforma-sdk/model@1.33.17
  - @platforma-sdk/workflow-tengo@4.7.2

## 1.37.65

### Patch Changes

- Updated dependencies [1c10475]
  - @platforma-sdk/model@1.33.16

## 1.37.64

### Patch Changes

- Updated dependencies [2dad052]
  - @platforma-sdk/workflow-tengo@4.7.2

## 1.37.63

### Patch Changes

- Updated dependencies [61aa680]
  - @milaboratories/pl-model-common@1.15.4
  - @milaboratories/pl-model-middle-layer@1.7.36
  - @milaboratories/pl-drivers@1.5.66
  - @platforma-sdk/model@1.33.14
  - @platforma-sdk/block-tools@2.5.53

## 1.37.62

### Patch Changes

- Updated dependencies [f6e9a33]
  - @milaboratories/pl-deployments@2.3.0

## 1.37.61

### Patch Changes

- Updated dependencies [f0ea01c]
  - @platforma-sdk/model@1.33.10

## 1.37.60

### Patch Changes

- Updated dependencies [f191f2a]
  - @milaboratories/pl-drivers@1.5.65
  - @milaboratories/ts-helpers@1.3.2
  - @milaboratories/pl-model-common@1.15.3
  - @milaboratories/computable@2.4.11
  - @milaboratories/pl-client@2.10.1
  - @milaboratories/pl-config@1.4.12
  - @milaboratories/pl-deployments@2.2.5
  - @milaboratories/pl-errors@1.1.5
  - @milaboratories/pl-tree@1.6.7
  - @platforma-sdk/block-tools@2.5.52
  - @milaboratories/pl-model-middle-layer@1.7.35
  - @platforma-sdk/model@1.33.8
  - @platforma-sdk/workflow-tengo@4.7.1

## 1.37.59

### Patch Changes

- 041a2c4: PFrames version bump

## 1.37.58

### Patch Changes

- Updated dependencies [b1bf419]
- Updated dependencies [f7dedbe]
  - @platforma-sdk/workflow-tengo@4.7.1
  - @milaboratories/pl-client@2.10.0
  - @milaboratories/pl-drivers@1.5.64
  - @milaboratories/pl-errors@1.1.4
  - @milaboratories/pl-tree@1.6.6

## 1.37.57

### Patch Changes

- Updated dependencies [9b15f24]
  - @platforma-sdk/model@1.33.2

## 1.37.56

### Patch Changes

- Updated dependencies [2d5ee55]
  - @milaboratories/pl-client@2.9.3
  - @milaboratories/pl-drivers@1.5.63
  - @milaboratories/pl-errors@1.1.3
  - @milaboratories/pl-tree@1.6.5

## 1.37.55

### Patch Changes

- c746c79: PFrames version bump

## 1.37.54

### Patch Changes

- Updated dependencies [e1227f9]
  - @milaboratories/pl-deployments@2.2.4

## 1.37.53

### Patch Changes

- Updated dependencies [42a9492]
  - @platforma-sdk/workflow-tengo@4.7.0

## 1.37.52

### Patch Changes

- Updated dependencies [73b9f26]
  - @milaboratories/computable@2.4.10
  - @milaboratories/pl-drivers@1.5.62
  - @milaboratories/pl-tree@1.6.4

## 1.37.51

### Patch Changes

- Updated dependencies [daaaf08]
  - @platforma-sdk/workflow-tengo@4.6.5

## 1.37.50

### Patch Changes

- Updated dependencies [f8e88c1]
  - @platforma-sdk/workflow-tengo@4.6.4

## 1.37.49

### Patch Changes

- Updated dependencies [d8db125]
  - @platforma-sdk/workflow-tengo@4.6.3

## 1.37.48

### Patch Changes

- a72e303: Running computable resetState for deleted blocks

## 1.37.47

### Patch Changes

- a6e4f5c: Apply concurrency limiting to PFrames requests

## 1.37.46

### Patch Changes

- 0f511ff: Support for logging from the block model
- Updated dependencies [0f511ff]
  - @milaboratories/ts-helpers@1.3.1
  - @platforma-sdk/model@1.32.1
  - @milaboratories/computable@2.4.9
  - @milaboratories/pl-client@2.9.2
  - @milaboratories/pl-config@1.4.11
  - @milaboratories/pl-deployments@2.2.3
  - @milaboratories/pl-drivers@1.5.61
  - @milaboratories/pl-errors@1.1.2
  - @milaboratories/pl-tree@1.6.3
  - @platforma-sdk/block-tools@2.5.51
  - @platforma-sdk/workflow-tengo@4.6.2

## 1.37.45

### Patch Changes

- Updated dependencies [ac02ffd]
  - @platforma-sdk/workflow-tengo@4.6.2

## 1.37.44

### Patch Changes

- Updated dependencies [8bd34d1]
  - @platforma-sdk/model@1.31.17

## 1.37.43

### Patch Changes

- 1cbbd66: PFrame driver - accept range in calculateTableData
- Updated dependencies [1cbbd66]
  - @milaboratories/pl-model-common@1.15.2
  - @platforma-sdk/model@1.31.16
  - @milaboratories/pl-model-middle-layer@1.7.34
  - @milaboratories/pl-drivers@1.5.60
  - @platforma-sdk/block-tools@2.5.50

## 1.37.42

### Patch Changes

- Updated dependencies [bf88576]
  - @platforma-sdk/model@1.31.15

## 1.37.41

### Patch Changes

- Updated dependencies [e25600e]
  - @platforma-sdk/model@1.31.14

## 1.37.40

### Patch Changes

- dfcce31: "Accept undefined as QuickJS function param"
- 5a5b65d: "Revert PFrameDriver changes"

## 1.37.39

### Patch Changes

- Updated dependencies [0ce0375]
  - @platforma-sdk/workflow-tengo@4.6.1

## 1.37.38

### Patch Changes

- Updated dependencies [d40d65e]
  - @platforma-sdk/workflow-tengo@4.6.0

## 1.37.37

### Patch Changes

- e50f178: PFrames abort all operations on computable destruction

## 1.37.36

### Patch Changes

- Updated dependencies [cf508e9]
  - @platforma-sdk/workflow-tengo@4.5.3

## 1.37.35

### Patch Changes

- Updated dependencies [ce87da7]
  - @milaboratories/ts-helpers@1.3.0
  - @milaboratories/computable@2.4.8
  - @milaboratories/pl-client@2.9.1
  - @milaboratories/pl-config@1.4.10
  - @milaboratories/pl-deployments@2.2.2
  - @milaboratories/pl-drivers@1.5.59
  - @milaboratories/pl-errors@1.1.1
  - @milaboratories/pl-tree@1.6.2
  - @platforma-sdk/block-tools@2.5.49
  - @platforma-sdk/workflow-tengo@4.5.2

## 1.37.34

### Patch Changes

- Updated dependencies [0f084c1]
  - @platforma-sdk/workflow-tengo@4.5.2

## 1.37.33

### Patch Changes

- 89fd5d3: drivers: download: implement definitions in middle layer
- Updated dependencies [89fd5d3]
- Updated dependencies [7878cb5]
  - @milaboratories/pl-deployments@2.2.1
  - @milaboratories/pl-model-common@1.15.1
  - @platforma-sdk/model@1.31.6
  - @milaboratories/pl-drivers@1.5.58
  - @milaboratories/pl-model-middle-layer@1.7.33
  - @platforma-sdk/block-tools@2.5.48

## 1.37.32

### Patch Changes

- d52e33f: Remove 1gb blob cache from PFrame driver

## 1.37.31

### Patch Changes

- b72b704: PFrames version bump

## 1.37.30

### Patch Changes

- 7e6ea05: PFrames version bump

## 1.37.29

### Patch Changes

- Updated dependencies [1d20d57]
  - @platforma-sdk/workflow-tengo@4.5.1

## 1.37.28

### Patch Changes

- Updated dependencies [5d50fb1]
  - @platforma-sdk/model@1.30.37

## 1.37.27

### Patch Changes

- d9dfd5f: PFrames version bump

## 1.37.26

### Patch Changes

- Updated dependencies [541b174]
  - @milaboratories/pl-deployments@2.2.0

## 1.37.25

### Patch Changes

- Updated dependencies [efd2b56]
  - @platforma-sdk/workflow-tengo@4.5.0

## 1.37.24

### Patch Changes

- Updated dependencies [4c9384b]
  - @platforma-sdk/workflow-tengo@4.4.5

## 1.37.23

### Patch Changes

- Updated dependencies [8c4b1ea]
  - @platforma-sdk/workflow-tengo@4.4.4

## 1.37.22

### Patch Changes

- Updated dependencies [3c851df]
  - @platforma-sdk/workflow-tengo@4.4.3

## 1.37.21

### Patch Changes

- Updated dependencies [d531d7d]
  - @platforma-sdk/workflow-tengo@4.4.2

## 1.37.20

### Patch Changes

- Updated dependencies [7dece07]
  - @milaboratories/pl-deployments@2.1.3

## 1.37.19

### Patch Changes

- Updated dependencies [3e5845b]
  - @platforma-sdk/workflow-tengo@4.4.1

## 1.37.18

### Patch Changes

- Updated dependencies
- Updated dependencies [3f9187f]
  - @platforma-sdk/workflow-tengo@4.4.0

## 1.37.17

### Patch Changes

- Updated dependencies [4b685d6]
  - @platforma-sdk/model@1.30.26

## 1.37.16

### Patch Changes

- Updated dependencies [b0b80af]
  - @milaboratories/pl-model-common@1.15.0
  - @platforma-sdk/model@1.30.24
  - @milaboratories/pl-model-middle-layer@1.7.32
  - @milaboratories/pl-drivers@1.5.57
  - @platforma-sdk/block-tools@2.5.47

## 1.37.15

### Patch Changes

- 94468e0: PFrames version bump
- Updated dependencies [ec15bb1]
- Updated dependencies [94468e0]
  - @platforma-sdk/model@1.30.21
  - @milaboratories/pl-model-middle-layer@1.7.31
  - @milaboratories/pl-model-common@1.14.1
  - @platforma-sdk/block-tools@2.5.46
  - @milaboratories/pl-drivers@1.5.56

## 1.37.14

### Patch Changes

- 6ab1be8: more check_network checks
- 6ab1be8: updated check network
- Updated dependencies [6ab1be8]
- Updated dependencies [6ab1be8]
  - @platforma-sdk/workflow-tengo@4.3.2
  - @milaboratories/pl-drivers@1.5.55

## 1.37.13

### Patch Changes

- Updated dependencies [8e23a2e]
  - @milaboratories/pl-model-middle-layer@1.7.30
  - @platforma-sdk/block-tools@2.5.45

## 1.37.12

### Patch Changes

- Updated dependencies [b8c7847]
  - @milaboratories/pl-drivers@1.5.54

## 1.37.11

### Patch Changes

- b82d4de: check network: storages check; drivers: download: range query initial
- Updated dependencies [b82d4de]
  - @milaboratories/pl-drivers@1.5.53
  - @platforma-sdk/workflow-tengo@4.3.1

## 1.37.10

### Patch Changes

- Updated dependencies [56df55f]
  - @platforma-sdk/workflow-tengo@4.3.0

## 1.37.9

### Patch Changes

- Updated dependencies [8f9a534]
  - @platforma-sdk/workflow-tengo@4.2.3

## 1.37.8

### Patch Changes

- 48c061b: PFrames version bump
- Updated dependencies [8c3b22b]
  - @platforma-sdk/model@1.30.11

## 1.37.7

### Patch Changes

- Updated dependencies [afe3583]
  - @platforma-sdk/workflow-tengo@4.2.2

## 1.37.6

### Patch Changes

- Updated dependencies [3cfc320]
  - @milaboratories/pl-errors@1.1.0
  - @milaboratories/pl-tree@1.6.1
  - @milaboratories/pl-drivers@1.5.52

## 1.37.5

### Patch Changes

- 5277219: Deeper network check with templates for downloading and uploading files and running binaries and Python.
- Updated dependencies [5277219]
  - @milaboratories/pl-drivers@1.5.51
  - @platforma-sdk/workflow-tengo@4.2.1

## 1.37.4

### Patch Changes

- ab9fefd: PFrames version bump
- Updated dependencies [ab9fefd]
  - @milaboratories/pl-model-middle-layer@1.7.29
  - @platforma-sdk/block-tools@2.5.44

## 1.37.3

### Patch Changes

- Updated dependencies [60b6702]
  - @platforma-sdk/workflow-tengo@4.2.0

## 1.37.2

### Patch Changes

- Updated dependencies [d42b276]
  - @platforma-sdk/model@1.30.3

## 1.37.1

### Patch Changes

- Updated dependencies [fc7d156]
  - @milaboratories/pl-model-middle-layer@1.7.28
  - @platforma-sdk/block-tools@2.5.43

## 1.37.0

### Minor Changes

- 01a558e: Significant refactoring of project mutation and project reading logic to support explicit enrichment modelling.
  - separation of computable environment context for quickjs sandbox
  - support of light non-computable functions executin with quickjs sandbox
  - ProjectHelper as a common caching and logic place for block state computations
  - dependency graph construction logic supporting explicit enrichment targeting and enrichment attaching references

### Patch Changes

- Updated dependencies [01a558e]
- Updated dependencies [01a558e]
- Updated dependencies [01a558e]
- Updated dependencies [01a558e]
  - @milaboratories/pl-client@2.9.0
  - @milaboratories/pl-model-common@1.14.0
  - @platforma-sdk/model@1.30.0
  - @milaboratories/ts-helpers@1.2.0
  - @milaboratories/pl-tree@1.6.0
  - @milaboratories/pl-drivers@1.5.50
  - @milaboratories/pl-errors@1.0.9
  - @milaboratories/pl-model-middle-layer@1.7.27
  - @milaboratories/computable@2.4.7
  - @milaboratories/pl-config@1.4.9
  - @milaboratories/pl-deployments@2.1.2
  - @platforma-sdk/block-tools@2.5.42
  - @platforma-sdk/workflow-tengo@4.1.4

## 1.36.4

### Patch Changes

- aca0f21: PFramesDriver limit concurrency to 4
- Updated dependencies [4ea9a4e]
  - @platforma-sdk/workflow-tengo@4.1.4

## 1.36.3

### Patch Changes

- 5240867: Clear pframes cache directory on session start
- Updated dependencies [5240867]
  - @milaboratories/ts-helpers@1.1.7
  - @milaboratories/computable@2.4.6
  - @milaboratories/pl-client@2.8.2
  - @milaboratories/pl-config@1.4.8
  - @milaboratories/pl-deployments@2.1.1
  - @milaboratories/pl-drivers@1.5.49
  - @milaboratories/pl-errors@1.0.8
  - @milaboratories/pl-tree@1.5.8
  - @platforma-sdk/block-tools@2.5.41
  - @platforma-sdk/workflow-tengo@4.1.3

## 1.36.2

### Patch Changes

- 1558f36: PFrames version bump

## 1.36.1

### Patch Changes

- Updated dependencies [5281304]
  - @platforma-sdk/workflow-tengo@4.1.3

## 1.36.0

### Minor Changes

- aaf40e8: Fix to dependency graph construction logic to include potential anchored dependencies as upstreams

## 1.35.2

### Patch Changes

- Updated dependencies [56c7b92]
  - @milaboratories/pl-deployments@2.1.0

## 1.35.1

### Patch Changes

- @milaboratories/pl-model-common@1.13.8
- @milaboratories/computable@2.4.5
- @milaboratories/pl-errors@1.0.7
- @milaboratories/pl-tree@1.5.7
- @platforma-sdk/model@1.29.22
- @milaboratories/pl-model-middle-layer@1.7.26
- @milaboratories/pl-drivers@1.5.48
- @platforma-sdk/block-tools@2.5.40

## 1.35.0

### Minor Changes

- 1223f93: Stale state now ignored top level arg fields that starts with two underscores "\_\_".

### Patch Changes

- Updated dependencies [56d021e]
  - @milaboratories/ts-helpers@1.1.6
  - @milaboratories/computable@2.4.4
  - @milaboratories/pl-client@2.8.1
  - @milaboratories/pl-config@1.4.7
  - @milaboratories/pl-deployments@2.0.1
  - @milaboratories/pl-drivers@1.5.47
  - @milaboratories/pl-errors@1.0.7
  - @milaboratories/pl-tree@1.5.6
  - @platforma-sdk/block-tools@2.5.39
  - @platforma-sdk/workflow-tengo@4.1.2

## 1.34.22

### Patch Changes

- Updated dependencies [9848afc]
- Updated dependencies [9ca5b8d]
  - @milaboratories/pl-deployments@2.0.0

## 1.34.21

### Patch Changes

- Updated dependencies [3a4637b]
  - @milaboratories/pl-deployments@1.8.2

## 1.34.20

### Patch Changes

- Updated dependencies [0840772]
  - @milaboratories/pl-deployments@1.8.1
  - @milaboratories/pl-config@1.4.6

## 1.34.19

### Patch Changes

- Updated dependencies [37b84a5]
  - @platforma-sdk/model@1.29.17

## 1.34.18

### Patch Changes

- Updated dependencies [e51c9bb]
  - @platforma-sdk/model@1.29.16

## 1.34.17

### Patch Changes

- Updated dependencies [dfa3dcd]
- Updated dependencies [6314f67]
- Updated dependencies [564e8d6]
  - @platforma-sdk/workflow-tengo@4.1.2
  - @platforma-sdk/model@1.29.14

## 1.34.16

### Patch Changes

- Updated dependencies [f9bc9a8]
- Updated dependencies [37e6f75]
  - @milaboratories/pl-model-common@1.13.7
  - @platforma-sdk/model@1.29.13
  - @milaboratories/pl-model-middle-layer@1.7.25
  - @milaboratories/pl-drivers@1.5.46
  - @platforma-sdk/block-tools@2.5.38

## 1.34.15

### Patch Changes

- Updated dependencies [621e15a]
  - @milaboratories/pl-model-common@1.13.6
  - @platforma-sdk/model@1.29.12
  - @milaboratories/pl-model-middle-layer@1.7.24
  - @milaboratories/pl-drivers@1.5.45
  - @platforma-sdk/block-tools@2.5.37

## 1.34.14

### Patch Changes

- Updated dependencies [30b6803]
  - @milaboratories/pl-deployments@1.9.0

## 1.34.13

### Patch Changes

- Updated dependencies [ba0f7d4]
  - @milaboratories/pl-errors@1.0.6
  - @milaboratories/pl-tree@1.5.5
  - @milaboratories/pl-drivers@1.5.44

## 1.34.12

### Patch Changes

- Updated dependencies [7cd6249]
  - @platforma-sdk/workflow-tengo@4.1.1

## 1.34.11

### Patch Changes

- Updated dependencies [a34b2ef]
  - @platforma-sdk/workflow-tengo@4.1.0

## 1.34.10

### Patch Changes

- 6506dec: templates: support v3 version where we store source code in a hash map rather than in every leaf of the template tree. It will help a lot with build times and loading times of "Add Block" button
- Updated dependencies [6506dec]
  - @milaboratories/pl-model-backend@1.1.0
  - @platforma-sdk/workflow-tengo@4.0.9

## 1.34.9

### Patch Changes

- Updated dependencies [e432092]
  - @milaboratories/pl-deployments@1.8.0

## 1.34.8

### Patch Changes

- Updated dependencies [dfa3dcd]
  - @platforma-sdk/workflow-tengo@4.0.9

## 1.34.7

### Patch Changes

- Updated dependencies [edc25d1]
  - @platforma-sdk/workflow-tengo@4.0.8

## 1.34.6

### Patch Changes

- Updated dependencies [21233c2]
  - @platforma-sdk/workflow-tengo@4.0.7
  - @milaboratories/pl-model-common@1.13.5
  - @milaboratories/pl-model-middle-layer@1.7.23
  - @milaboratories/pl-drivers@1.5.43
  - @platforma-sdk/model@1.29.2
  - @platforma-sdk/block-tools@2.5.36

## 1.34.5

### Patch Changes

- Updated dependencies [204cf5d]
  - @platforma-sdk/workflow-tengo@4.0.6

## 1.34.4

### Patch Changes

- Updated dependencies [fed27f0]
  - @platforma-sdk/model@1.29.0

## 1.34.3

### Patch Changes

- Updated dependencies [9c1dc19]
  - @platforma-sdk/workflow-tengo@4.0.5

## 1.34.2

### Patch Changes

- Updated dependencies [e65a1a6]
  - @milaboratories/pl-client@2.8.0
  - @milaboratories/pl-drivers@1.5.42
  - @milaboratories/pl-errors@1.0.5
  - @milaboratories/pl-tree@1.5.4

## 1.34.1

### Patch Changes

- a196a26: PFrames version bump

## 1.34.0

### Minor Changes

- 29113ba: QuickJS execution deadline

### Patch Changes

- Updated dependencies [8142f77]
- Updated dependencies [8142f77]
  - @platforma-sdk/model@1.28.4
  - @platforma-sdk/workflow-tengo@4.0.4

## 1.33.4

### Patch Changes

- Updated dependencies [c021ce8]
  - @platforma-sdk/workflow-tengo@4.0.3

## 1.33.3

### Patch Changes

- Updated dependencies [69bd963]
  - @platforma-sdk/model@1.28.1

## 1.33.2

### Patch Changes

- Updated dependencies [43e1c65]
- Updated dependencies [611bb3d]
- Updated dependencies [43e1c65]
- Updated dependencies [43e1c65]
  - @platforma-sdk/workflow-tengo@4.0.2
  - @milaboratories/pl-deployments@1.7.2
  - @milaboratories/pl-model-common@1.13.4
  - @platforma-sdk/model@1.28.0
  - @milaboratories/pl-model-middle-layer@1.7.22
  - @milaboratories/pl-drivers@1.5.41
  - @platforma-sdk/block-tools@2.5.35

## 1.33.1

### Patch Changes

- Updated dependencies [11f6e3e]
  - @platforma-sdk/model@1.27.17

## 1.33.0

### Minor Changes

- e8ade9c: Force arg and uiState canonicalization on set. Fixes incorrect value for uiState in resetBlockArgsAndUiState.

## 1.32.11

### Patch Changes

- Updated dependencies [1564354]
  - @platforma-sdk/workflow-tengo@4.0.1

## 1.32.10

### Patch Changes

- Updated dependencies [8b4a614]
  - @platforma-sdk/workflow-tengo@4.0.0

## 1.32.9

### Patch Changes

- Updated dependencies [68809d4]
  - @platforma-sdk/workflow-tengo@3.3.0

## 1.32.8

### Patch Changes

- 6e3329e: extract parsed_errors from pl-tree for future using it in computable
- Updated dependencies [6e3329e]
  - @milaboratories/computable@2.4.3
  - @milaboratories/pl-errors@1.0.4
  - @milaboratories/pl-model-common@1.13.3
  - @milaboratories/pl-tree@1.5.3
  - @platforma-sdk/model@1.27.10
  - @milaboratories/pl-drivers@1.5.40
  - @milaboratories/pl-model-middle-layer@1.7.21
  - @platforma-sdk/block-tools@2.5.34

## 1.32.7

### Patch Changes

- 2e8b782: Use non-blocking gunzip to extract template content
- da38aad: Move parse template operations to worker thread, use vitest instead of jest
- Updated dependencies [2e8b782]
  - @milaboratories/pl-model-backend@1.0.4
  - @platforma-sdk/workflow-tengo@3.2.1

## 1.32.6

### Patch Changes

- 962c620: Full migration to PFrames Rust
- Updated dependencies [962c620]
  - @milaboratories/pl-model-middle-layer@1.7.20
  - @milaboratories/pl-model-common@1.13.2
  - @platforma-sdk/block-tools@2.5.33
  - @milaboratories/pl-drivers@1.5.39
  - @platforma-sdk/model@1.27.8

## 1.32.5

### Patch Changes

- Updated dependencies [2490c21]
  - @milaboratories/pl-model-middle-layer@1.7.19
  - @platforma-sdk/block-tools@2.5.32

## 1.32.4

### Patch Changes

- Updated dependencies [2fc07ba]
  - @milaboratories/pl-model-common@1.13.1
  - @milaboratories/pl-model-middle-layer@1.7.18
  - @milaboratories/pl-drivers@1.5.38
  - @platforma-sdk/model@1.27.6
  - @platforma-sdk/block-tools@2.5.31

## 1.32.3

### Patch Changes

- Updated dependencies [d8a33ab]
  - @platforma-sdk/workflow-tengo@3.2.1

## 1.32.2

### Patch Changes

- Updated dependencies [e82d0b8]
  - @milaboratories/pl-model-middle-layer@1.7.17
  - @platforma-sdk/block-tools@2.5.30

## 1.32.1

### Patch Changes

- cd7d43a: PFrames version bump

## 1.32.0

### Minor Changes

- d559029: Implementation of explicit column definition in createPFrame and createPTable exposed to model runtime

### Patch Changes

- Updated dependencies [c57f609]
- Updated dependencies [7c52bb5]
  - @platforma-sdk/model@1.26.0
  - @milaboratories/pl-model-common@1.13.0
  - @milaboratories/pl-model-middle-layer@1.7.16
  - @milaboratories/pl-drivers@1.5.37
  - @platforma-sdk/block-tools@2.5.29

## 1.31.9

### Patch Changes

- Updated dependencies [cd57569]
  - @platforma-sdk/workflow-tengo@3.2.0

## 1.31.8

### Patch Changes

- Updated dependencies [f0f6a8b]
- Updated dependencies [88cebeb]
- Updated dependencies [88cebeb]
- Updated dependencies [88cebeb]
  - @platforma-sdk/workflow-tengo@3.1.0
  - @milaboratories/pl-model-common@1.12.0
  - @platforma-sdk/model@1.25.0
  - @milaboratories/pl-model-middle-layer@1.7.15
  - @milaboratories/pl-drivers@1.5.36
  - @platforma-sdk/block-tools@2.5.28

## 1.31.7

### Patch Changes

- 9e9a70f: Configure eslint to all "node" packages
- Updated dependencies [9e9a70f]
  - @milaboratories/pl-deployments@1.7.1
  - @milaboratories/computable@2.4.2
  - @milaboratories/ts-helpers@1.1.5
  - @milaboratories/pl-client@2.7.14
  - @milaboratories/pl-config@1.4.5
  - @milaboratories/pl-errors@1.0.3
  - @milaboratories/pl-model-common@1.11.4
  - @milaboratories/pl-http@1.1.2
  - @milaboratories/pl-tree@1.5.2
  - @platforma-sdk/block-tools@2.5.27
  - @milaboratories/pl-drivers@1.5.35
  - @milaboratories/pl-model-backend@1.0.3
  - @milaboratories/pl-model-middle-layer@1.7.14
  - @platforma-sdk/model@1.24.11

## 1.31.6

### Patch Changes

- Updated dependencies [4812a12]
  - @milaboratories/pl-model-backend@1.0.3
  - @milaboratories/pl-model-common@1.11.3
  - @platforma-sdk/model@1.24.10
  - @milaboratories/pl-config@1.4.4
  - @milaboratories/pl-deployments@1.7.0
  - @milaboratories/pl-drivers@1.5.34
  - @milaboratories/pl-errors@1.0.2
  - @milaboratories/pl-model-middle-layer@1.7.13
  - @platforma-sdk/workflow-tengo@3.0.3
  - @platforma-sdk/block-tools@2.5.26

## 1.31.5

### Patch Changes

- Updated dependencies [5f0fb1d]
  - @milaboratories/pl-model-common@1.11.2
  - @platforma-sdk/model@1.24.9
  - @milaboratories/pl-model-middle-layer@1.7.12
  - @milaboratories/pl-drivers@1.5.33
  - @platforma-sdk/block-tools@2.5.25

## 1.31.4

### Patch Changes

- 4a604e7: bump pframes for keeping with a change in pl-model-middle-layer
- Updated dependencies [4a604e7]
  - @platforma-sdk/workflow-tengo@3.0.3

## 1.31.3

### Patch Changes

- Updated dependencies [71b2935]
  - @milaboratories/pl-deployments@1.7.0

## 1.31.2

### Patch Changes

- 4b04041: skip exporting files when we have a certain annotation from UI for pframes.
- Updated dependencies [4b04041]
  - @platforma-sdk/workflow-tengo@3.0.2

## 1.31.1

### Patch Changes

- a505bdb: Upgrade network and tool dependencies:
  - undici: ~7.4.0 → ~7.5.0
  - @grpc/grpc-js: ~1.12.6 → ~1.13.1
  - @protobuf-ts/plugin: 2.9.5 → 2.9.6
  - @aws-sdk/client-s3: 3.758.0 → 3.775.0
  - lru-cache: ^11.0.2 → ^11.1.0
  - yaml: ^2.6.1 → ^2.7.0
  - remeda: ^2.21.1 → ^2.21.2
  - vite-plugin-dts: ^4.4.0 → ^4.5.3
  - eslint: ^9.22.0 → ^9.23.0
  - @vitejs/plugin-vue: ^5.2.1 → ^5.2.3
- Updated dependencies [a505bdb]
  - @platforma-sdk/model@1.24.5
  - @platforma-sdk/block-tools@2.5.24
  - @milaboratories/pl-client@2.7.13
  - @milaboratories/pl-http@1.1.1
  - @milaboratories/pl-drivers@1.5.32
  - @milaboratories/pl-deployments@1.6.1
  - @milaboratories/pl-config@1.4.4
  - @milaboratories/pl-model-middle-layer@1.7.11
  - @milaboratories/pl-model-common@1.11.1
  - @milaboratories/pl-model-backend@1.0.2
  - @milaboratories/pl-errors@1.0.2
  - @platforma-sdk/workflow-tengo@3.0.1
  - @milaboratories/pl-tree@1.5.1
  - @milaboratories/computable@2.4.1
  - @milaboratories/ts-helpers@1.1.4

## 1.31.0

### Minor Changes

- dc4f10a: MI_DUMP_INITIAL_TREE_STATE=true flag to produce a dump file on initial project load

### Patch Changes

- Updated dependencies [dc4f10a]
  - @milaboratories/pl-tree@1.5.0
  - @milaboratories/pl-drivers@1.5.31

## 1.30.33

### Patch Changes

- 7d2be5d: Set huge timeout for inital project loading
- Updated dependencies [7d2be5d]
  - @milaboratories/pl-tree@1.4.34
  - @milaboratories/pl-drivers@1.5.30

## 1.30.32

### Patch Changes

- Updated dependencies [fb5a9ff]
  - @platforma-sdk/workflow-tengo@3.0.1

## 1.30.31

### Patch Changes

- Updated dependencies [b084260]
- Updated dependencies [b084260]
  - @milaboratories/pl-model-common@1.11.1
  - @platforma-sdk/model@1.24.0
  - @milaboratories/pl-model-middle-layer@1.7.10
  - @milaboratories/pl-drivers@1.5.29
  - @platforma-sdk/block-tools@2.5.23

## 1.30.30

### Patch Changes

- Updated dependencies [7034617]
  - @platforma-sdk/workflow-tengo@3.0.0

## 1.30.29

### Patch Changes

- 2a0fb91: parse errors so they could be distinguished
- d6a49b2: extract parsed_errors from pl-tree for future using it in computable
- Updated dependencies [2a0fb91]
- Updated dependencies [d6a49b2]
  - @milaboratories/pl-tree@1.4.33
  - @milaboratories/computable@2.4.1
  - @milaboratories/pl-errors@1.0.1
  - @milaboratories/pl-drivers@1.5.28

## 1.30.28

### Patch Changes

- Updated dependencies [133e962]
  - @platforma-sdk/model@1.23.4

## 1.30.27

### Patch Changes

- Updated dependencies [af43efe]
- Updated dependencies [af43efe]
  - @milaboratories/resolve-helper@1.1.0
  - @platforma-sdk/workflow-tengo@2.16.1
  - @platforma-sdk/block-tools@2.5.22

## 1.30.26

### Patch Changes

- Updated dependencies [ecf6caf]
  - @milaboratories/pl-deployments@1.6.0

## 1.30.25

### Patch Changes

- Updated dependencies [1016b99]
- Updated dependencies [1016b99]
- Updated dependencies [1016b99]
  - @milaboratories/pl-model-common@1.11.0
  - @platforma-sdk/model@1.23.0
  - @platforma-sdk/workflow-tengo@2.16.0
  - @milaboratories/pl-model-middle-layer@1.7.9
  - @milaboratories/pl-drivers@1.5.27
  - @platforma-sdk/block-tools@2.5.21

## 1.30.24

### Patch Changes

- Updated dependencies [f4ec096]
  - @milaboratories/pl-model-middle-layer@1.7.8
  - @platforma-sdk/block-tools@2.5.20

## 1.30.23

### Patch Changes

- Updated dependencies [1f60e0f]
  - @platforma-sdk/workflow-tengo@2.15.16

## 1.30.22

### Patch Changes

- Updated dependencies [a9d38f3]
  - @platforma-sdk/workflow-tengo@2.15.15

## 1.30.21

### Patch Changes

- 182e830: PFrames version update

## 1.30.20

### Patch Changes

- Updated dependencies [14b832c]
  - @platforma-sdk/workflow-tengo@2.15.14

## 1.30.19

### Patch Changes

- Updated dependencies [5828a76]
  - @platforma-sdk/workflow-tengo@2.15.13

## 1.30.18

### Patch Changes

- f07e632: Use PFrames Rust for complex filters

## 1.30.17

### Patch Changes

- Updated dependencies [624af88]
  - @milaboratories/pl-model-middle-layer@1.7.7
  - @platforma-sdk/block-tools@2.5.19

## 1.30.16

### Patch Changes

- Updated dependencies [638ab88]
  - @milaboratories/pl-deployments@1.5.0

## 1.30.15

### Patch Changes

- Updated dependencies [809c8d7]
  - @platforma-sdk/workflow-tengo@2.15.12

## 1.30.14

### Patch Changes

- Updated dependencies [553693d]
  - @milaboratories/pl-deployments@1.4.1

## 1.30.13

### Patch Changes

- Updated dependencies [63c66c8]
  - @platforma-sdk/model@1.22.97

## 1.30.12

### Patch Changes

- Updated dependencies [ca12fd4]
  - @milaboratories/pl-deployments@1.4.0

## 1.30.11

### Patch Changes

- fdd58fd: Isolate possible errors in “sections”, “title” and “argsValid”
- Updated dependencies [fdd58fd]
  - @milaboratories/computable@2.4.0
  - @milaboratories/pl-drivers@1.5.26
  - @milaboratories/pl-tree@1.4.32

## 1.30.10

### Patch Changes

- Updated dependencies [755f6f2]
  - @platforma-sdk/workflow-tengo@2.15.11

## 1.30.9

### Patch Changes

- 2dee61b: Monetization Component Demo
- Updated dependencies [2dee61b]
- Updated dependencies [36e4ae8]
  - @platforma-sdk/workflow-tengo@2.15.10

## 1.30.8

### Patch Changes

- 85e05bc: PFrames - use Rust for GetUniqueValues request

## 1.30.7

### Patch Changes

- Updated dependencies [eb4aa78]
  - @platforma-sdk/workflow-tengo@2.15.9

## 1.30.6

### Patch Changes

- Updated dependencies [21465ea]
  - @platforma-sdk/workflow-tengo@2.15.8

## 1.30.5

### Patch Changes

- 9bad43d: Removes fallback behaviour for blocks with no stable versions. No such are removed from the list completely, if showing stable blocks only.

## 1.30.4

### Patch Changes

- Updated dependencies [5bc719a]
  - @platforma-sdk/workflow-tengo@2.15.7

## 1.30.3

### Patch Changes

- 3944280: PFrames engine upgrade to increase compatibility with old glibc versions
- Updated dependencies [3944280]
- Updated dependencies [3944280]
  - @platforma-sdk/workflow-tengo@2.15.6
  - @milaboratories/pl-client@2.7.12
  - @milaboratories/pl-drivers@1.5.25
  - @milaboratories/pl-tree@1.4.31

## 1.30.2

### Patch Changes

- Updated dependencies [f3438f1]
  - @milaboratories/pl-deployments@1.3.0

## 1.30.1

### Patch Changes

- Updated dependencies [990841d]
  - @platforma-sdk/workflow-tengo@2.15.5

## 1.30.0

### Minor Changes

- 0efcec2: Increase model QuickJS memory limit to 8 Mb

## 1.29.5

### Patch Changes

- Updated dependencies [4dead9e]
  - @platforma-sdk/workflow-tengo@2.15.4

## 1.29.4

### Patch Changes

- Updated dependencies [4dc7670]
  - @platforma-sdk/workflow-tengo@2.15.3

## 1.29.3

### Patch Changes

- Updated dependencies [b86270f]
  - @platforma-sdk/workflow-tengo@2.15.2

## 1.29.2

### Patch Changes

- 0839ee6: PFrames driver - no concurrencyLimiter for rust calls

## 1.29.1

### Patch Changes

- Updated dependencies [ed96fa8]
  - @milaboratories/pl-deployments@1.2.4

## 1.29.0

### Minor Changes

- 3bf8838: Fix hash override template materialization code
  Additional caching in block pack prepare

### Patch Changes

- 6614d61: increase blob cache size for pframes
- Updated dependencies [3bf8838]
  - @milaboratories/pl-http@1.1.0
  - @milaboratories/pl-client@2.7.11
  - @platforma-sdk/block-tools@2.5.18
  - @milaboratories/pl-drivers@1.5.24
  - @milaboratories/pl-tree@1.4.30

## 1.28.21

### Patch Changes

- Updated dependencies [e6ad278]
- Updated dependencies [e6ad278]
  - @milaboratories/pl-http@1.0.7
  - @platforma-sdk/workflow-tengo@2.15.1
  - @milaboratories/pl-client@2.7.10
  - @platforma-sdk/block-tools@2.5.17
  - @milaboratories/pl-drivers@1.5.23
  - @milaboratories/pl-tree@1.4.29

## 1.28.20

### Patch Changes

- Updated dependencies [4726310]
  - @milaboratories/pl-deployments@1.2.3

## 1.28.19

### Patch Changes

- e5b5271: PFrames version bump

## 1.28.18

### Patch Changes

- Updated dependencies [2c75b72]
- Updated dependencies [2c75b72]
  - @platforma-sdk/workflow-tengo@2.15.0
  - @milaboratories/pl-client@2.7.9
  - @milaboratories/pl-drivers@1.5.22
  - @milaboratories/pl-tree@1.4.28

## 1.28.17

### Patch Changes

- Updated dependencies [78ba96c]
  - @platforma-sdk/workflow-tengo@2.14.0

## 1.28.16

### Patch Changes

- 121f031: Use PFrame rust for most of join requests
- e0d8153: PFrames version bump
- Updated dependencies [e0d8153]
  - @platforma-sdk/workflow-tengo@2.13.6

## 1.28.15

### Patch Changes

- Updated dependencies [0839de6]
  - @milaboratories/pl-deployments@1.2.2

## 1.28.14

### Patch Changes

- Updated dependencies [5b3f215]
  - @milaboratories/pl-deployments@1.2.1

## 1.28.13

### Patch Changes

- Updated dependencies [39c113b]
  - @milaboratories/pl-deployments@1.2.0

## 1.28.12

### Patch Changes

- Updated dependencies [2b7923e]
  - @platforma-sdk/workflow-tengo@2.13.5

## 1.28.11

### Patch Changes

- Updated dependencies [ba246f9]
  - @platforma-sdk/workflow-tengo@2.13.4

## 1.28.10

### Patch Changes

- Updated dependencies [1628eec]
  - @milaboratories/pl-client@2.7.8
  - @milaboratories/pl-drivers@1.5.21
  - @milaboratories/pl-tree@1.4.27

## 1.28.9

### Patch Changes

- e06efcd: Pin and standardize dependency versions for network and utility libraries to ensure consistent builds and prevent unexpected behavior from minor version changes. Changes include:

  - Pin `@protobuf-ts/*` packages to version 2.9.4 using YAML anchors
  - Pin AWS SDK packages to version 3.750.0
  - Change `undici` from `^7.2.3` to `~7.2.3` (only patch updates)
  - Change `@grpc/grpc-js` from `^1.12.6` to `~1.12.6` (only patch updates)
  - Change `cacheable-lookup` from `^6.1.0` to `~6.1.0` (only patch updates)
  - Change `canonicalize` from `^2.0.0` to `~2.0.0` (only patch updates)
  - Pin `quickjs-emscripten` to exact version 0.31.0

- Updated dependencies [e06efcd]
  - @milaboratories/pl-model-backend@1.0.2
  - @milaboratories/pl-config@1.4.3
  - @milaboratories/pl-client@2.7.7
  - @milaboratories/pl-http@1.0.6
  - @milaboratories/pl-drivers@1.5.20
  - @milaboratories/pl-deployments@1.1.16
  - @platforma-sdk/block-tools@2.5.16
  - @milaboratories/pl-tree@1.4.26
  - @platforma-sdk/workflow-tengo@2.13.3

## 1.28.8

### Patch Changes

- Updated dependencies [bb03724]
  - @platforma-sdk/workflow-tengo@2.13.3

## 1.28.7

### Patch Changes

- Updated dependencies [d1f4acf]
  - @milaboratories/pl-client@2.7.6
  - @milaboratories/pl-http@1.0.5
  - @platforma-sdk/block-tools@2.5.15
  - @milaboratories/pl-drivers@1.5.19
  - @milaboratories/pl-tree@1.4.25

## 1.28.6

### Patch Changes

- Updated dependencies [e9a6ef1]
  - @milaboratories/pl-deployments@1.1.15
  - @platforma-sdk/workflow-tengo@2.13.2

## 1.28.5

### Patch Changes

- Updated dependencies [cb18f69]
  - @platforma-sdk/workflow-tengo@2.13.1

## 1.28.4

### Patch Changes

- Updated dependencies [819c13c]
- Updated dependencies [819c13c]
- Updated dependencies [819c13c]
  - @platforma-sdk/workflow-tengo@2.13.0
  - @milaboratories/pl-model-common@1.10.6
  - @milaboratories/pl-drivers@1.5.18
  - @milaboratories/pl-model-middle-layer@1.7.6
  - @platforma-sdk/model@1.22.59
  - @platforma-sdk/block-tools@2.5.14

## 1.28.3

### Patch Changes

- Updated dependencies [2a749e0]
  - @milaboratories/pl-deployments@1.1.14

## 1.28.2

### Patch Changes

- Updated dependencies [f67f1b2]
  - @milaboratories/pl-deployments@1.1.13

## 1.28.1

### Patch Changes

- Updated dependencies [1b37b62]
  - @milaboratories/pl-deployments@1.1.12

## 1.28.0

### Minor Changes

- 0099c7f: Changes staging (pre-calculation) ctx propagation algorithm, by linking it with production ctx tree. This fixes absence of production exports in staging ctx.

## 1.27.27

### Patch Changes

- Updated dependencies [467a150]
  - @milaboratories/pl-deployments@1.1.11
  - @milaboratories/pl-config@1.4.2

## 1.27.26

### Patch Changes

- Updated dependencies [ddced5d]
  - @platforma-sdk/workflow-tengo@2.12.1

## 1.27.25

### Patch Changes

- 1de72a0: "InternalPFrameDriver interface"
- a25f1b8: PFrameDriver AbortSignal support

## 1.27.24

### Patch Changes

- 23dd55f: Adopt PFrameV3 interface
- Updated dependencies [23dd55f]
  - @milaboratories/pl-model-middle-layer@1.7.5
  - @platforma-sdk/block-tools@2.5.13

## 1.27.23

### Patch Changes

- Updated dependencies [1789f1e]
  - @milaboratories/pl-model-middle-layer@1.7.4
  - @platforma-sdk/block-tools@2.5.12

## 1.27.22

### Patch Changes

- Updated dependencies [7b6b2bd]
  - @milaboratories/pl-deployments@1.1.10

## 1.27.21

### Patch Changes

- Updated dependencies [ecd1522]
  - @platforma-sdk/workflow-tengo@2.12.0

## 1.27.20

### Patch Changes

- Updated dependencies [aee59da]
  - @milaboratories/pl-model-middle-layer@1.7.3
  - @platforma-sdk/block-tools@2.5.11

## 1.27.19

### Patch Changes

- Updated dependencies [12600dd]
  - @milaboratories/pl-deployments@1.1.9

## 1.27.18

### Patch Changes

- Updated dependencies [e66f726]
  - @milaboratories/pl-deployments@1.1.8

## 1.27.17

### Patch Changes

- Updated dependencies [b069ecd]
  - @milaboratories/pl-deployments@1.1.7

## 1.27.16

### Patch Changes

- Updated dependencies [144ed1e]
  - @platforma-sdk/workflow-tengo@2.11.0

## 1.27.15

### Patch Changes

- Updated dependencies [33ea5a0]
  - @milaboratories/pl-deployments@1.1.6

## 1.27.14

### Patch Changes

- a77b40a: add `any` everywhere, ssh: persistent connection; upload: dynamic part chooser
- Updated dependencies [a77b40a]
  - @milaboratories/pl-deployments@1.1.5
  - @milaboratories/pl-drivers@1.5.17
  - @milaboratories/ts-helpers@1.1.4
  - @platforma-sdk/block-tools@2.5.10
  - @milaboratories/computable@2.3.5
  - @milaboratories/pl-client@2.7.5
  - @milaboratories/pl-config@1.4.1
  - @milaboratories/pl-tree@1.4.24

## 1.27.13

### Patch Changes

- Updated dependencies [832f3ba]
  - @platforma-sdk/workflow-tengo@2.10.2

## 1.27.12

### Patch Changes

- Updated dependencies [ccff13a]
  - @platforma-sdk/workflow-tengo@2.10.1

## 1.27.11

### Patch Changes

- Updated dependencies [205c17e]
  - @platforma-sdk/workflow-tengo@2.10.0

## 1.27.10

### Patch Changes

- Updated dependencies [0b92139]
  - @milaboratories/pl-deployments@1.1.4

## 1.27.9

### Patch Changes

- c0a3935: Run PFrames Rust spec requests without concurrency limiter

## 1.27.8

### Patch Changes

- 2197537: PFrames version bump, PFConv docs update
- Updated dependencies [2197537]
  - @platforma-sdk/workflow-tengo@2.9.10

## 1.27.7

### Patch Changes

- Updated dependencies [19c273b]
  - @milaboratories/pl-drivers@1.5.16

## 1.27.6

### Patch Changes

- Updated dependencies [9cf0459]
  - @milaboratories/pl-deployments@1.1.3

## 1.27.5

### Patch Changes

- Updated dependencies [6a50f96]
  - @milaboratories/pl-deployments@1.1.2
  - @milaboratories/pl-drivers@1.5.15

## 1.27.4

### Patch Changes

- Updated dependencies [8e92e78]
  - @milaboratories/pl-http@1.0.4
  - @milaboratories/pl-client@2.7.4
  - @platforma-sdk/block-tools@2.5.9
  - @milaboratories/pl-drivers@1.5.14
  - @milaboratories/pl-tree@1.4.23

## 1.27.3

### Patch Changes

- 388c9d2: add getProgressLogWithInfo to log driver
- Updated dependencies [388c9d2]
  - @milaboratories/pl-deployments@1.1.1
  - @milaboratories/pl-drivers@1.5.13
  - @milaboratories/pl-model-common@1.10.5
  - @platforma-sdk/model@1.22.18
  - @milaboratories/pl-model-middle-layer@1.7.2
  - @platforma-sdk/block-tools@2.5.8

## 1.27.2

### Patch Changes

- b7dfd25: PFrames driver - fix error messages, skip column duplicates

## 1.27.1

### Patch Changes

- 7955cb0: PFrameRs version bump, log full pframe creation request on error

## 1.27.0

### Minor Changes

- dc94ca3: pl-deployments: add ssh support

### Patch Changes

- Updated dependencies [dc94ca3]
  - @milaboratories/pl-deployments@1.1.0
  - @milaboratories/pl-config@1.4.0

## 1.26.6

### Patch Changes

- 42e8e09: Use PFrames Rust for spec requests (feature MI_USE_PFRAMES_RS)

## 1.26.5

### Patch Changes

- Updated dependencies [3c474bd]
  - @milaboratories/pl-drivers@1.5.12

## 1.26.4

### Patch Changes

- 7228856: PFrame driver fix logger forwarding

## 1.26.3

### Patch Changes

- 36a365b: Recreate PFrame on each data request

## 1.26.2

### Patch Changes

- ce558f9: add blob to url driver that decompress the folder and returns url to the blob
- b41709a: new driver: blob to url that unarchive things
- Updated dependencies [ce558f9]
- Updated dependencies [b41709a]
  - @milaboratories/pl-drivers@1.5.11
  - @milaboratories/pl-model-common@1.10.4
  - @platforma-sdk/model@1.22.2
  - @milaboratories/pl-model-middle-layer@1.7.1
  - @platforma-sdk/block-tools@2.5.7

## 1.26.1

### Patch Changes

- Updated dependencies [02860e7]
- Updated dependencies [32c7f91]
  - @milaboratories/pl-http@1.0.3
  - @milaboratories/pl-client@2.7.3
  - @platforma-sdk/block-tools@2.5.6
  - @milaboratories/pl-drivers@1.5.10
  - @milaboratories/pl-tree@1.4.22

## 1.26.0

### Minor Changes

- c0d5856: Model lambda ctx now have activeArgs field, that can be used to retrieve arguments with which block was executed.

### Patch Changes

- Updated dependencies [c0d5856]
  - @platforma-sdk/model@1.22.0

## 1.25.6

### Patch Changes

- Updated dependencies [0d1ffc8]
  - @platforma-sdk/workflow-tengo@2.9.9

## 1.25.5

### Patch Changes

- 659a62a: Fixes problem where block update watcher ignored preferred channel setting

## 1.25.4

### Patch Changes

- Updated dependencies [87453b5]
  - @platforma-sdk/workflow-tengo@2.9.8

## 1.25.3

### Patch Changes

- Updated dependencies [37ecd10]
  - @platforma-sdk/workflow-tengo@2.9.7

## 1.25.2

### Patch Changes

- 9ad75ac: Fix: now project schema migrations are applied during project open

## 1.25.1

### Patch Changes

- Updated dependencies [c4dd069]
  - @platforma-sdk/block-tools@2.5.5

## 1.25.0

### Minor Changes

- 3da2292: BlockSettings, update locking, version skipping & detailed UpdateInfo

### Patch Changes

- Updated dependencies [3da2292]
  - @milaboratories/pl-model-middle-layer@1.7.0
  - @platforma-sdk/block-tools@2.5.4

## 1.24.0

### Minor Changes

- a9b0749: Minor fix for direct template creation method

### Patch Changes

- Updated dependencies [a9b0749]
  - @milaboratories/pl-client@2.7.2
  - @milaboratories/pl-drivers@1.5.9
  - @milaboratories/pl-tree@1.4.21

## 1.23.19

### Patch Changes

- Updated dependencies [32966e6]
  - @milaboratories/pl-model-common@1.10.3
  - @milaboratories/pl-model-middle-layer@1.6.11
  - @milaboratories/pl-drivers@1.5.8
  - @platforma-sdk/model@1.21.20
  - @platforma-sdk/block-tools@2.5.3

## 1.23.18

### Patch Changes

- f129da8: PFrames update
- Updated dependencies [f129da8]
  - @platforma-sdk/workflow-tengo@2.9.6

## 1.23.17

### Patch Changes

- Updated dependencies [5067916]
  - @platforma-sdk/workflow-tengo@2.9.5

## 1.23.16

### Patch Changes

- Updated dependencies [be4e18a]
  - @platforma-sdk/workflow-tengo@2.9.4

## 1.23.15

### Patch Changes

- 5f504ad: PFrames update

## 1.23.14

### Patch Changes

- Updated dependencies [c2161da]
  - @milaboratories/pl-model-middle-layer@1.6.10
  - @platforma-sdk/block-tools@2.5.2

## 1.23.13

### Patch Changes

- Updated dependencies [762425d]
  - @platforma-sdk/workflow-tengo@2.9.3

## 1.23.12

### Patch Changes

- Updated dependencies [9d8f87b]
  - @platforma-sdk/model@1.21.10

## 1.23.11

### Patch Changes

- Updated dependencies [9be2ff2]
  - @platforma-sdk/workflow-tengo@2.9.2

## 1.23.10

### Patch Changes

- Updated dependencies [ddb29cf]
  - @milaboratories/pl-drivers@1.5.7

## 1.23.9

### Patch Changes

- 5aa245a: PFrames driver findColumns fix - return only exactly matching columns

## 1.23.8

### Patch Changes

- d6f8a4c: PFrames update
- Updated dependencies [d6f8a4c]
  - @platforma-sdk/workflow-tengo@2.9.1

## 1.23.7

### Patch Changes

- Updated dependencies [4fc63d8]
  - @platforma-sdk/workflow-tengo@2.9.0

## 1.23.6

### Patch Changes

- c367623: Fixes PTable handle derivation algorithm, now also takes into account parent pFrameHandle

## 1.23.5

### Patch Changes

- Updated dependencies [05c8c1c]
  - @platforma-sdk/model@1.21.0

## 1.23.4

### Patch Changes

- 3e516a3: Now block will be actually restarted if it had errors but all the args remained the same
- Updated dependencies [3e516a3]
  - @platforma-sdk/workflow-tengo@2.8.8

## 1.23.3

### Patch Changes

- Updated dependencies [ca3e9fa]
  - @platforma-sdk/workflow-tengo@2.8.7

## 1.23.2

### Patch Changes

- 5bf3799: Additional logging for PFrames driver
- Updated dependencies [079f50e]
- Updated dependencies [079f50e]
- Updated dependencies [079f50e]
  - @platforma-sdk/model@1.20.27
  - @milaboratories/pl-model-common@1.10.2
  - @platforma-sdk/workflow-tengo@2.8.6
  - @milaboratories/pl-model-middle-layer@1.6.9
  - @milaboratories/pl-drivers@1.5.6
  - @platforma-sdk/block-tools@2.5.1

## 1.23.1

### Patch Changes

- Updated dependencies [95bdff7]
  - @milaboratories/pl-local@1.10.0

## 1.23.0

### Minor Changes

- 87790da: Middle layer now renders template tree on its own instead of uploading template pack to the server

### Patch Changes

- Updated dependencies [87790da]
  - @milaboratories/pl-model-backend@1.0.1
  - @platforma-sdk/workflow-tengo@2.8.5

## 1.22.6

### Patch Changes

- 7942c42: PObjectId schema change
- Updated dependencies [8043f5d]
  - @platforma-sdk/model@1.20.24

## 1.22.5

### Patch Changes

- Updated dependencies [f2899c9]
  - @platforma-sdk/workflow-tengo@2.8.5

## 1.22.4

### Patch Changes

- Updated dependencies [95d7801]
  - @milaboratories/pl-drivers@1.5.5

## 1.22.3

### Patch Changes

- Updated dependencies [345d088]
  - @platforma-sdk/workflow-tengo@2.8.4

## 1.22.2

### Patch Changes

- Updated dependencies [0be0012]
  - @platforma-sdk/workflow-tengo@2.8.3

## 1.22.1

### Patch Changes

- Updated dependencies [ead0e68]
  - @platforma-sdk/model@1.20.11

## 1.22.0

### Minor Changes

- 69b15fe: Multiple for block registry reader

### Patch Changes

- Updated dependencies [69b15fe]
  - @platforma-sdk/block-tools@2.5.0
  - @platforma-sdk/workflow-tengo@2.8.2

## 1.21.5

### Patch Changes

- Updated dependencies [f2f1d12]
  - @platforma-sdk/workflow-tengo@2.8.2

## 1.21.4

### Patch Changes

- 8903a30: Dependency upgrade
- Updated dependencies [8903a30]
  - @milaboratories/pl-model-common@1.10.1
  - @milaboratories/pl-model-middle-layer@1.6.8
  - @milaboratories/pl-drivers@1.5.4
  - @milaboratories/pl-http@1.0.2
  - @platforma-sdk/model@1.20.6
  - @platforma-sdk/block-tools@2.4.12
  - @milaboratories/pl-client@2.7.1
  - @milaboratories/pl-tree@1.4.20

## 1.21.3

### Patch Changes

- 2a74806: Added option to set a preferredUpdateChannel
- Updated dependencies [7734966]
  - @platforma-sdk/workflow-tengo@2.8.1

## 1.21.2

### Patch Changes

- d0af7b8: Fix fake stable spec channel name

## 1.21.1

### Patch Changes

- Updated dependencies [1c8631b]
  - @platforma-sdk/model@1.20.0

## 1.21.0

### Minor Changes

- 4d9885b: pFrameDriver inline columns support

### Patch Changes

- Updated dependencies [4d9885b]
  - @milaboratories/pl-model-common@1.10.0
  - @platforma-sdk/model@1.19.0
  - @milaboratories/pl-model-middle-layer@1.6.7
  - @milaboratories/pl-drivers@1.5.3
  - @platforma-sdk/block-tools@2.4.11

## 1.20.5

### Patch Changes

- Updated dependencies [9405947]
  - @platforma-sdk/workflow-tengo@2.8.0

## 1.20.4

### Patch Changes

- Updated dependencies [6efea3d]
  - @milaboratories/pl-model-common@1.9.0
  - @milaboratories/pl-model-middle-layer@1.6.6
  - @milaboratories/pl-drivers@1.5.2
  - @platforma-sdk/model@1.18.0
  - @platforma-sdk/block-tools@2.4.10

## 1.20.3

### Patch Changes

- Updated dependencies [2f3f37f]
  - @platforma-sdk/workflow-tengo@2.7.0

## 1.20.2

### Patch Changes

- Updated dependencies [b1a3abc]
  - @platforma-sdk/model@1.17.0

## 1.20.1

### Patch Changes

- Updated dependencies [02feb1a]
  - @milaboratories/pl-model-common@1.8.1
  - @milaboratories/pl-model-middle-layer@1.6.5
  - @milaboratories/pl-drivers@1.5.1
  - @platforma-sdk/model@1.15.4
  - @platforma-sdk/block-tools@2.4.9

## 1.20.0

### Minor Changes

- dac7e27: undici and grpc libraries upgrade

### Patch Changes

- Updated dependencies [81a1ad7]
- Updated dependencies [93a363a]
- Updated dependencies [dac7e27]
- Updated dependencies [dac7e27]
- Updated dependencies [dac7e27]
  - @milaboratories/pl-client@2.7.0
  - @milaboratories/pl-http@1.0.1
  - @milaboratories/pl-drivers@1.5.0
  - @platforma-sdk/block-tools@2.4.8
  - @milaboratories/ts-helpers@1.1.3
  - @milaboratories/pl-tree@1.4.19
  - @milaboratories/computable@2.3.4
  - @milaboratories/pl-config@1.3.3
  - @milaboratories/pl-local@1.9.1

## 1.19.11

### Patch Changes

- Updated dependencies [606f494]
  - @milaboratories/pl-local@1.9.0

## 1.19.10

### Patch Changes

- Updated dependencies [7eb5aa3]
  - @milaboratories/pl-local@1.8.2

## 1.19.9

### Patch Changes

- ed6b79c: BlockPackRegistry.getOverview method to retrieve block overview for specific version
- Updated dependencies [ed6b79c]
  - @platforma-sdk/block-tools@2.4.7

## 1.19.8

### Patch Changes

- 7cf4db8: PTable filters final
- Updated dependencies [7cf4db8]
  - @milaboratories/pl-model-middle-layer@1.6.4
  - @platforma-sdk/block-tools@2.4.6

## 1.19.7

### Patch Changes

- Updated dependencies [5692733]
  - @milaboratories/pl-model-middle-layer@1.6.3
  - @platforma-sdk/block-tools@2.4.5

## 1.19.6

### Patch Changes

- Updated dependencies [7be05ec]
  - @milaboratories/pl-model-middle-layer@1.6.2
  - @platforma-sdk/block-tools@2.4.4

## 1.19.5

### Patch Changes

- c0f2421: Fixes bug leading to wrong block spec in dev block registry

## 1.19.4

### Patch Changes

- Updated dependencies [32c3157]
  - @platforma-sdk/block-tools@2.4.3

## 1.19.3

### Patch Changes

- Updated dependencies [6240ac0]
  - @milaboratories/pl-model-middle-layer@1.6.1
  - @platforma-sdk/block-tools@2.4.2

## 1.19.2

### Patch Changes

- Updated dependencies [885c08b]
  - @platforma-sdk/workflow-tengo@2.6.0

## 1.19.1

### Patch Changes

- Updated dependencies [f5b996c]
- Updated dependencies [3dd3a5c]
  - @milaboratories/pl-drivers@1.4.0
  - @milaboratories/ts-helpers@1.1.2
  - @milaboratories/computable@2.3.3
  - @milaboratories/pl-client@2.6.3
  - @milaboratories/pl-config@1.3.2
  - @milaboratories/pl-local@1.8.1
  - @milaboratories/pl-tree@1.4.18
  - @platforma-sdk/block-tools@2.4.1

## 1.19.0

### Minor Changes

- 3b138a4: Block registry now supports channels

### Patch Changes

- Updated dependencies [3b138a4]
- Updated dependencies [80d74a1]
  - @milaboratories/pl-model-middle-layer@1.6.0
  - @platforma-sdk/block-tools@2.4.0
  - @milaboratories/pl-client@2.6.2
  - @milaboratories/pl-drivers@1.3.26
  - @milaboratories/pl-tree@1.4.17

## 1.18.1

### Patch Changes

- Updated dependencies [a886400]
  - @platforma-sdk/model@1.14.1

## 1.18.0

### Minor Changes

- dfad2d0: PFrames case insensitive filters

### Patch Changes

- Updated dependencies [dfad2d0]
  - @platforma-sdk/workflow-tengo@2.5.0
  - @milaboratories/pl-model-common@1.8.0
  - @milaboratories/pl-model-middle-layer@1.5.13
  - @milaboratories/pl-drivers@1.3.25
  - @platforma-sdk/model@1.14.0
  - @platforma-sdk/block-tools@2.3.30

## 1.17.1

### Patch Changes

- Updated dependencies [ea8761e]
  - @platforma-sdk/workflow-tengo@2.4.1

## 1.17.0

### Minor Changes

- a5100ac: PFrames case insensitive filters

### Patch Changes

- Updated dependencies [a5100ac]
  - @milaboratories/pl-model-common@1.7.0
  - @platforma-sdk/block-tools@2.3.29
  - @milaboratories/pl-model-middle-layer@1.5.12
  - @milaboratories/pl-drivers@1.3.24
  - @platforma-sdk/model@1.13.15

## 1.16.9

### Patch Changes

- Updated dependencies [c1ea333]
  - @milaboratories/computable@2.3.2
  - @milaboratories/pl-drivers@1.3.23
  - @milaboratories/pl-tree@1.4.16

## 1.16.8

### Patch Changes

- Updated dependencies [e56a9be]
  - @platforma-sdk/workflow-tengo@2.4.0

## 1.16.7

### Patch Changes

- Updated dependencies [cd9ca74]
  - @milaboratories/resolve-helper@1.0.2
  - @platforma-sdk/block-tools@2.3.28

## 1.16.6

### Patch Changes

- Updated dependencies [3adf776]
  - @platforma-sdk/workflow-tengo@2.3.1

## 1.16.5

### Patch Changes

- Updated dependencies [e0f0eed]
- Updated dependencies [a071779]
- Updated dependencies [6208826]
  - @milaboratories/pl-model-common@1.6.4
  - @platforma-sdk/model@1.13.5
  - @milaboratories/pl-model-middle-layer@1.5.11
  - @milaboratories/pl-drivers@1.3.22
  - @platforma-sdk/block-tools@2.3.27

## 1.16.4

### Patch Changes

- Updated dependencies [6f56890]
  - @milaboratories/pl-model-common@1.6.3
  - @milaboratories/pl-model-middle-layer@1.5.10
  - @milaboratories/pl-drivers@1.3.21
  - @platforma-sdk/model@1.13.2
  - @platforma-sdk/block-tools@2.3.26

## 1.16.3

### Patch Changes

- Updated dependencies [3a6f0d4]
  - @milaboratories/pl-local@1.8.0

## 1.16.2

### Patch Changes

- Updated dependencies [3157ecd]
  - @platforma-sdk/model@1.13.0

## 1.16.1

### Patch Changes

- Updated dependencies [c05f946]
- Updated dependencies [b207f86]
- Updated dependencies [ebad1d5]
- Updated dependencies [b207f86]
  - @platforma-sdk/workflow-tengo@2.3.0
  - @milaboratories/pl-client@2.6.1
  - @platforma-sdk/model@1.12.0
  - @milaboratories/pl-drivers@1.3.20
  - @milaboratories/pl-tree@1.4.15

## 1.16.0

### Minor Changes

- 7686cde: Fixes non-reloading of outputs and other block computables on block-pack update

## 1.15.14

### Patch Changes

- b29bc1c: PFrame driver - log errors in resolveBlobContent

## 1.15.13

### Patch Changes

- Updated dependencies [5113fe4]
- Updated dependencies [5113fe4]
  - @milaboratories/pl-client@2.6.0
  - @milaboratories/pl-tree@1.4.14
  - @milaboratories/pl-drivers@1.3.19

## 1.15.12

### Patch Changes

- Updated dependencies [ade3acf]
  - @platforma-sdk/model@1.10.12

## 1.15.11

### Patch Changes

- 75b734d: PFrames - filter out unsupported columns

## 1.15.10

### Patch Changes

- Updated dependencies [1c6e7aa]
  - @platforma-sdk/workflow-tengo@2.2.1

## 1.15.9

### Patch Changes

- Updated dependencies [9470bfb]
  - @milaboratories/pl-local@1.7.1

## 1.15.8

### Patch Changes

- 83caf43: PFrames version bump, enabled fixed filters

## 1.15.7

### Patch Changes

- 98e8a52: Fix for computable keys and illegal block context reuse.

## 1.15.6

### Patch Changes

- 8187ba2: PlAgDataTable filters implementation
- Updated dependencies [8187ba2]
  - @platforma-sdk/model@1.10.2

## 1.15.5

### Patch Changes

- ebb29e9: network_check: add ga, add ui downloading, add undici logs

## 1.15.4

### Patch Changes

- Updated dependencies [b089273]
  - @platforma-sdk/model@1.10.0

## 1.15.3

### Patch Changes

- Updated dependencies [49d3fc5]
  - @milaboratories/pl-local@1.7.0

## 1.15.2

### Patch Changes

- e70d0db: Minor fixes for output status logging.
- Updated dependencies [e70d0db]
  - @milaboratories/computable@2.3.1
  - @milaboratories/pl-drivers@1.3.18
  - @milaboratories/pl-tree@1.4.13

## 1.15.1

### Patch Changes

- Updated dependencies [327d3bd]
  - @milaboratories/pl-local@1.6.1

## 1.15.0

### Minor Changes

- b04a78a: Upgrades to accomodate new model SDK features

### Patch Changes

- Updated dependencies [b04a78a]
- Updated dependencies [b04a78a]
- Updated dependencies [b04a78a]
- Updated dependencies [b04a78a]
- Updated dependencies [b04a78a]
  - @milaboratories/computable@2.3.0
  - @milaboratories/pl-drivers@1.3.17
  - @platforma-sdk/model@1.9.0
  - @milaboratories/pl-model-common@1.6.2
  - @milaboratories/pl-model-middle-layer@1.5.9
  - @milaboratories/pl-tree@1.4.12
  - @platforma-sdk/block-tools@2.3.25

## 1.14.33

### Patch Changes

- 0382abe: Undici & AWS SDK upgrades.
- Updated dependencies [0382abe]
  - @milaboratories/pl-client@2.5.10
  - @milaboratories/pl-drivers@1.3.16
  - @milaboratories/pl-tree@1.4.11
  - @platforma-sdk/block-tools@2.3.24

## 1.14.32

### Patch Changes

- Updated dependencies [7d52fca]
  - @platforma-sdk/workflow-tengo@2.2.0

## 1.14.31

### Patch Changes

- Updated dependencies [8f916f2]
  - @platforma-sdk/model@1.8.19

## 1.14.30

### Patch Changes

- Updated dependencies [82ae8b6]
  - @milaboratories/pl-local@1.6.0

## 1.14.29

### Patch Changes

- Updated dependencies [7ccecce]
  - @platforma-sdk/workflow-tengo@2.1.0

## 1.14.28

### Patch Changes

- 94d0b71: refactor and add comments to network_check

## 1.14.27

### Patch Changes

- Updated dependencies [55d1125]
  - @platforma-sdk/workflow-tengo@2.0.1

## 1.14.26

### Patch Changes

- 64b95c8: add network checks

## 1.14.25

### Patch Changes

- 10e3c83: pfconv importCsv API changed
- Updated dependencies [10e3c83]
  - @platforma-sdk/workflow-tengo@2.0.0

## 1.14.24

### Patch Changes

- Updated dependencies [be7caff]
  - @milaboratories/pl-model-middle-layer@1.5.8
  - @platforma-sdk/block-tools@2.3.24

## 1.14.23

### Patch Changes

- Updated dependencies [2643471]
  - @platforma-sdk/workflow-tengo@1.8.1

## 1.14.22

### Patch Changes

- Updated dependencies [b846960]
  - @platforma-sdk/workflow-tengo@1.8.0

## 1.14.21

### Patch Changes

- 59bf8ea: Re-export of InternalLsDriver from pl-drivers

## 1.14.20

### Patch Changes

- Updated dependencies [a5af4f2]
  - @platforma-sdk/model@1.8.0
  - @platforma-sdk/workflow-tengo@1.7.6
  - @milaboratories/pl-model-common@1.6.1
  - @milaboratories/pl-model-middle-layer@1.5.7
  - @milaboratories/pl-drivers@1.3.15
  - @platforma-sdk/block-tools@2.3.23

## 1.14.19

### Patch Changes

- Updated dependencies [05751fa]
  - @milaboratories/pl-model-common@1.6.0
  - @milaboratories/pl-model-middle-layer@1.5.6
  - @milaboratories/pl-drivers@1.3.14
  - @platforma-sdk/model@1.7.53
  - @platforma-sdk/block-tools@2.3.22

## 1.14.18

### Patch Changes

- Updated dependencies [83b50e0]
- Updated dependencies [83b50e0]
  - @milaboratories/pl-client@2.5.9
  - @platforma-sdk/workflow-tengo@1.7.5
  - @milaboratories/pl-drivers@1.3.13
  - @milaboratories/pl-tree@1.4.10

## 1.14.17

### Patch Changes

- 554e5d3: PFrames version bump
- Updated dependencies [554e5d3]
  - @platforma-sdk/workflow-tengo@1.7.4

## 1.14.16

### Patch Changes

- Updated dependencies [5a4d01b]
  - @milaboratories/pl-drivers@1.3.12
  - @milaboratories/pl-local@1.5.2

## 1.14.15

### Patch Changes

- Updated dependencies [68de5a5]
  - @platforma-sdk/workflow-tengo@1.7.3

## 1.14.14

### Patch Changes

- Updated dependencies [0573960]
  - @milaboratories/pl-client@2.5.8
  - @milaboratories/pl-drivers@1.3.11
  - @milaboratories/pl-tree@1.4.9

## 1.14.13

### Patch Changes

- Updated dependencies [75b1646]
  - @milaboratories/ts-helpers@1.1.1
  - @milaboratories/computable@2.2.1
  - @milaboratories/pl-client@2.5.7
  - @milaboratories/pl-config@1.3.1
  - @milaboratories/pl-drivers@1.3.10
  - @milaboratories/pl-local@1.5.1
  - @milaboratories/pl-tree@1.4.8
  - @platforma-sdk/block-tools@2.3.21

## 1.14.12

### Patch Changes

- 50f7459: Dep upgrade, vitest in particular
- Updated dependencies [50f7459]
  - @milaboratories/pl-client@2.5.6
  - @platforma-sdk/workflow-tengo@1.7.2
  - @platforma-sdk/block-tools@2.3.20
  - @milaboratories/pl-drivers@1.3.9
  - @milaboratories/pl-tree@1.4.7

## 1.14.11

### Patch Changes

- Updated dependencies [681efa7]
  - @platforma-sdk/workflow-tengo@1.7.1

## 1.14.10

### Patch Changes

- 1f6b3b8: PFrames version bump

## 1.14.9

### Patch Changes

- 58fa87c: fix no progress in mixcr clonotyping logs
- Updated dependencies [58fa87c]
  - @milaboratories/pl-drivers@1.3.8

## 1.14.8

### Patch Changes

- Updated dependencies [d49c764]
  - @platforma-sdk/workflow-tengo@1.7.0

## 1.14.7

### Patch Changes

- Updated dependencies [e4eb816]
  - @milaboratories/pl-local@1.5.0

## 1.14.6

### Patch Changes

- 612a9be: PFrame driver concurrency changed to 1
- Updated dependencies [612a9be]
- Updated dependencies [612a9be]
  - @platforma-sdk/workflow-tengo@1.6.4
  - @milaboratories/pl-model-common@1.5.2
  - @milaboratories/pl-model-middle-layer@1.5.5
  - @milaboratories/pl-drivers@1.3.7
  - @platforma-sdk/model@1.7.20
  - @platforma-sdk/block-tools@2.3.19

## 1.14.5

### Patch Changes

- aa064db: PFrames version bump

## 1.14.4

### Patch Changes

- Updated dependencies [ddb92ea]
  - @platforma-sdk/workflow-tengo@1.6.3

## 1.14.3

### Patch Changes

- Updated dependencies [8e0ef1f]
- Updated dependencies [8e9424a]
  - @milaboratories/pl-drivers@1.3.6
  - @milaboratories/pl-model-common@1.5.1
  - @milaboratories/pl-model-middle-layer@1.5.4
  - @platforma-sdk/model@1.7.16
  - @platforma-sdk/block-tools@2.3.18

## 1.14.2

### Patch Changes

- Updated dependencies [ef02b23]
  - @platforma-sdk/workflow-tengo@1.6.2

## 1.14.1

### Patch Changes

- ce6d188: PFrames version bump

## 1.14.0

### Minor Changes

- 21df064: Fixes runnable state if block has errors

### Patch Changes

- Updated dependencies [1d5f1e2]
- Updated dependencies [1d5f1e2]
  - @milaboratories/pl-client@2.5.5
  - @milaboratories/pl-drivers@1.3.5
  - @milaboratories/pl-tree@1.4.6

## 1.13.8

### Patch Changes

- Updated dependencies [f5fc8ab]
  - @platforma-sdk/workflow-tengo@1.6.1

## 1.13.7

### Patch Changes

- Updated dependencies [e70b473]
  - @platforma-sdk/workflow-tengo@1.6.0

## 1.13.6

### Patch Changes

- 9dae9aa: migration to new LS SDK model
- Updated dependencies [9dae9aa]
- Updated dependencies [9dae9aa]
- Updated dependencies [9dae9aa]
  - @milaboratories/pl-drivers@1.3.4
  - @milaboratories/pl-local@1.4.3
  - @milaboratories/pl-model-common@1.5.0
  - @milaboratories/pl-model-middle-layer@1.5.3
  - @platforma-sdk/model@1.7.9
  - @platforma-sdk/block-tools@2.3.17

## 1.13.5

### Patch Changes

- 4598cac: drivers: ls: more storages for Windows
- Updated dependencies [4598cac]
  - @milaboratories/pl-drivers@1.3.3

## 1.13.4

### Patch Changes

- Updated dependencies [28429fa]
  - @milaboratories/pl-client@2.5.4
  - @milaboratories/pl-drivers@1.3.2
  - @milaboratories/pl-tree@1.4.5

## 1.13.3

### Patch Changes

- Updated dependencies [1e57f5b]
  - @milaboratories/pl-drivers@1.3.1

## 1.13.2

### Patch Changes

- Updated dependencies [a1f7909]
  - @milaboratories/pl-local@1.4.2

## 1.13.1

### Patch Changes

- Updated dependencies [97e2682]
  - @milaboratories/pl-local@1.4.1

## 1.13.0

### Minor Changes

- 66383b6: Migration to new optiona structure

### Patch Changes

- Updated dependencies [66383b6]
- Updated dependencies [352e182]
- Updated dependencies [d9f6d13]
- Updated dependencies [66383b6]
- Updated dependencies [66383b6]
  - @milaboratories/computable@2.2.0
  - @milaboratories/pl-drivers@1.3.0
  - @milaboratories/pl-local@1.4.0
  - @milaboratories/pl-config@1.3.0
  - @milaboratories/pl-client@2.5.3
  - @milaboratories/pl-model-common@1.4.0
  - @milaboratories/pl-tree@1.4.4
  - @milaboratories/pl-model-middle-layer@1.5.2
  - @platforma-sdk/model@1.7.0
  - @platforma-sdk/block-tools@2.3.16

## 1.12.4

### Patch Changes

- Updated dependencies [eb079e9]
  - @milaboratories/pl-model-common@1.3.15
  - @platforma-sdk/model@1.6.0
  - @milaboratories/pl-model-middle-layer@1.5.1
  - @milaboratories/pl-drivers@1.2.35
  - @platforma-sdk/block-tools@2.3.15

## 1.12.3

### Patch Changes

- Updated dependencies [073c259]
  - @milaboratories/pl-local@1.3.0

## 1.12.2

### Patch Changes

- 11d30ad: Pre-warming of block content cache if update is detected, fixes #128
- 11d30ad: Common final predicate function for pl-client and pl-tree
- Updated dependencies [11d30ad]
  - @milaboratories/pl-client@2.5.2
  - @milaboratories/pl-tree@1.4.3
  - @milaboratories/pl-drivers@1.2.34

## 1.12.1

### Patch Changes

- Updated dependencies [0b6fac6]
  - @platforma-sdk/workflow-tengo@1.5.0

## 1.12.0

### Minor Changes

- 9e6e912: PFrame concurrency limited to prevent deadlock with Node's IO threads, PFrame upgrade.

### Patch Changes

- Updated dependencies [0899a98]
- Updated dependencies [9e6e912]
- Updated dependencies [9e6e912]
  - @milaboratories/pl-config@1.2.7
  - @milaboratories/ts-helpers@1.1.0
  - @milaboratories/pl-model-middle-layer@1.5.0
  - @milaboratories/computable@2.1.13
  - @milaboratories/pl-client@2.5.1
  - @milaboratories/pl-drivers@1.2.33
  - @milaboratories/pl-local@1.2.6
  - @milaboratories/pl-tree@1.4.2
  - @platforma-sdk/block-tools@2.3.14

## 1.11.6

### Patch Changes

- 4a6e11f: Cached raw blob data provider for PFrame library.
- Updated dependencies [4a6e11f]
- Updated dependencies [33e8fbc]
  - @milaboratories/pl-model-middle-layer@1.4.5
  - @milaboratories/pl-local@1.2.5
  - @platforma-sdk/block-tools@2.3.13

## 1.11.5

### Patch Changes

- Updated dependencies [dd26f39]
- Updated dependencies [4e5c436]
  - @milaboratories/pl-client@2.5.0
  - @platforma-sdk/workflow-tengo@1.4.2
  - @milaboratories/pl-drivers@1.2.32
  - @milaboratories/pl-tree@1.4.1

## 1.11.4

### Patch Changes

- Updated dependencies [7207876]
  - @milaboratories/pl-config@1.2.6

## 1.11.3

### Patch Changes

- Updated dependencies [2716eb1]
  - @milaboratories/pl-config@1.2.5

## 1.11.2

### Patch Changes

- Updated dependencies [ba7fd8a]
- Updated dependencies [37e5128]
  - @platforma-sdk/workflow-tengo@1.4.1

## 1.11.1

### Patch Changes

- Updated dependencies [c7dc613]
- Updated dependencies [dddf97f]
  - @milaboratories/pl-local@1.2.4
  - @milaboratories/pl-config@1.2.4
  - @platforma-sdk/block-tools@2.3.12

## 1.11.0

### Minor Changes

- a5562e9: Significant performance enhancement for project tree synchronization, prunning of tree and final resource detection

### Patch Changes

- Updated dependencies [a5562e9]
- Updated dependencies [a5562e9]
  - @milaboratories/pl-tree@1.4.0
  - @milaboratories/pl-client@2.4.21
  - @milaboratories/pl-drivers@1.2.31

## 1.10.49

### Patch Changes

- Updated dependencies [8c0d6fe]
- Updated dependencies [d6edf35]
  - @milaboratories/pl-config@1.2.3
  - @milaboratories/pl-local@1.2.3
  - @milaboratories/pl-model-common@1.3.14
  - @milaboratories/pl-model-middle-layer@1.4.4
  - @milaboratories/computable@2.1.12
  - @milaboratories/pl-client@2.4.20
  - @milaboratories/pl-drivers@1.2.30
  - @milaboratories/pl-tree@1.3.19
  - @milaboratories/ts-helpers@1.0.30
  - @platforma-sdk/model@1.5.40
  - @platforma-sdk/block-tools@2.3.12

## 1.10.48

### Patch Changes

- Updated dependencies [4982844]
  - @platforma-sdk/workflow-tengo@1.4.0

## 1.10.47

### Patch Changes

- Updated dependencies [8dae1d6]
- Updated dependencies [76f51e5]
  - @milaboratories/pl-local@1.2.2
  - @platforma-sdk/workflow-tengo@1.3.0

## 1.10.46

### Patch Changes

- pl-config: remove ml dep, add more auths
- Updated dependencies
  - @milaboratories/pl-config@1.2.2
  - @milaboratories/pl-local@1.2.1

## 1.10.45

### Patch Changes

- 36736de: Close pl client and retry http dispacher in ml close routine
- Updated dependencies [13013ee]
- Updated dependencies [36736de]
  - @milaboratories/pl-model-common@1.3.14
  - @platforma-sdk/model@1.5.40
  - @milaboratories/pl-client@2.4.20
  - @milaboratories/pl-model-middle-layer@1.4.4
  - @milaboratories/pl-drivers@1.2.30
  - @milaboratories/pl-tree@1.3.19
  - @platforma-sdk/block-tools@2.3.12

## 1.10.44

### Patch Changes

- 7a04201: tree stats aggregation and logging
- Updated dependencies [7a04201]
- Updated dependencies [89cf026]
- Updated dependencies [7a04201]
  - @milaboratories/ts-helpers@1.0.30
  - @milaboratories/computable@2.1.12
  - @milaboratories/pl-tree@1.3.18
  - @milaboratories/pl-client@2.4.19
  - @milaboratories/pl-drivers@1.2.29
  - @platforma-sdk/block-tools@2.3.11

## 1.10.43

### Patch Changes

- 23215d9: Fix super-partitioning key processing

## 1.10.42

### Patch Changes

- Updated dependencies [d5ef69e]
- Updated dependencies [1e10161]
- Updated dependencies [d5ef69e]
  - @platforma-sdk/workflow-tengo@1.2.11
  - @milaboratories/pl-drivers@1.2.28
  - @milaboratories/ts-helpers@1.0.29
  - @milaboratories/computable@2.1.11
  - @milaboratories/pl-client@2.4.18
  - @milaboratories/pl-tree@1.3.17
  - @platforma-sdk/block-tools@2.3.10

## 1.10.41

### Patch Changes

- Updated dependencies [892ef23]
  - @platforma-sdk/model@1.2.32

## 1.10.40

### Patch Changes

- Updated dependencies [7812ae6]
  - @platforma-sdk/model@1.2.31

## 1.10.39

### Patch Changes

- Updated dependencies [3c85025]
  - @platforma-sdk/model@1.2.30

## 1.10.38

### Patch Changes

- bfd40b4: Additional logging and fixes for block watcher & poll pool
- Updated dependencies [bfd40b4]
  - @milaboratories/computable@2.1.10
  - @platforma-sdk/block-tools@2.3.9
  - @milaboratories/pl-drivers@1.2.27
  - @milaboratories/pl-tree@1.3.16

## 1.10.37

### Patch Changes

- a8bd20e: fix for equality function in updates

## 1.10.36

### Patch Changes

- Updated dependencies [05cd19b]
  - @platforma-sdk/block-tools@2.3.8
  - @platforma-sdk/workflow-tengo@1.2.10

## 1.10.35

### Patch Changes

- Updated dependencies [094fbf7]
  - @milaboratories/pl-model-middle-layer@1.4.3
  - @platforma-sdk/block-tools@2.3.7

## 1.10.34

### Patch Changes

- 86c8d0f: watcher for v2 block updates (fixes #38) & central logger in middle layer
- Updated dependencies [86c8d0f]
- Updated dependencies [86c8d0f]
  - @milaboratories/computable@2.1.9
  - @platforma-sdk/block-tools@2.3.6
  - @milaboratories/pl-drivers@1.2.26
  - @milaboratories/pl-tree@1.3.15

## 1.10.33

### Patch Changes

- Updated dependencies [e65f21d]
- Updated dependencies [e65f21d]
  - @milaboratories/ts-helpers@1.0.28
  - @milaboratories/computable@2.1.8
  - @milaboratories/pl-client@2.4.17
  - @milaboratories/pl-drivers@1.2.25
  - @milaboratories/pl-tree@1.3.14
  - @platforma-sdk/block-tools@2.3.5

## 1.10.32

### Patch Changes

- Updated dependencies [4bb85dc]
  - @milaboratories/pl-drivers@1.2.24

## 1.10.31

### Patch Changes

- 1d1ff16: increased stability of http requests
- Updated dependencies [60dc4db]
- Updated dependencies [864a686]
- Updated dependencies [1d1ff16]
- Updated dependencies [164fc89]
  - @milaboratories/pl-drivers@1.2.23
  - @milaboratories/pl-client@2.4.16
  - @platforma-sdk/model@1.2.29
  - @milaboratories/pl-tree@1.3.13

## 1.10.30

### Patch Changes

- Updated dependencies [15a545d]
  - @platforma-sdk/workflow-tengo@1.2.10

## 1.10.29

### Patch Changes

- Updated dependencies [838493b]
- Updated dependencies [8e9727f]
  - @platforma-sdk/model@1.2.28
  - @platforma-sdk/workflow-tengo@1.2.9

## 1.10.28

### Patch Changes

- Updated dependencies [1654819]
  - @platforma-sdk/block-tools@2.3.4

## 1.10.27

### Patch Changes

- Updated dependencies [7f86668]
  - @milaboratories/pl-model-middle-layer@1.4.2
  - @platforma-sdk/block-tools@2.3.3

## 1.10.26

### Patch Changes

- Updated dependencies [314e9ed]
  - @platforma-sdk/block-tools@2.3.2

## 1.10.25

### Patch Changes

- 3faf729: export v2 registry types

## 1.10.24

### Patch Changes

- 2ea865e: final implementation for registry v2 reader and block materializer
- Updated dependencies [2ea865e]
  - @milaboratories/pl-model-middle-layer@1.4.1
  - @platforma-sdk/block-tools@2.3.1

## 1.10.23

### Patch Changes

- fa6d0f2: V2 Registry API
- Updated dependencies [fa6d0f2]
- Updated dependencies [5eb6127]
- Updated dependencies [5f95b40]
  - @milaboratories/pl-model-middle-layer@1.4.0
  - @platforma-sdk/block-tools@2.3.0
  - @milaboratories/ts-helpers@1.0.27
  - @milaboratories/pl-tree@1.3.12
  - @platforma-sdk/model@1.2.27
  - @milaboratories/computable@2.1.7
  - @milaboratories/pl-client@2.4.15
  - @milaboratories/pl-drivers@1.2.22

## 1.10.22

### Patch Changes

- 81aa0c7: cosmetics & model migration
- Updated dependencies [81aa0c7]
- Updated dependencies [81aa0c7]
  - @platforma-sdk/block-tools@2.2.0
  - @milaboratories/pl-model-middle-layer@1.3.0

## 1.10.21

### Patch Changes

- 43f07a1: another fix for EXM/CJS compatibility

## 1.10.20

### Patch Changes

- fcbc2df: fixes for proper bundling and require/import compatibility
- 41b10cd: another set of fixes for ESM / CJS compatibility
- Updated dependencies [fcbc2df]
- Updated dependencies [41b10cd]
  - @milaboratories/ts-helpers@1.0.26
  - @platforma-sdk/workflow-tengo@1.2.8
  - @platforma-sdk/block-tools@2.1.11
  - @milaboratories/pl-tree@1.3.11
  - @milaboratories/computable@2.1.6
  - @milaboratories/pl-client@2.4.14
  - @milaboratories/pl-drivers@1.2.21

## 1.10.19

### Patch Changes

- bd7a10e: pframes-node version bump
- Updated dependencies [6d4cf3e]
  - @milaboratories/pl-model-common@1.3.13
  - @milaboratories/pl-model-middle-layer@1.2.20
  - @milaboratories/pl-drivers@1.2.20
  - @platforma-sdk/model@1.2.26
  - @platforma-sdk/workflow-tengo@1.2.7
  - @platforma-sdk/block-tools@2.1.10

## 1.10.18

### Patch Changes

- da1e029: add isolatedModules true to the root tsonfig
- Updated dependencies [da1e029]
  - @milaboratories/pl-model-common@1.3.12
  - @milaboratories/pl-model-middle-layer@1.2.19
  - @milaboratories/computable@2.1.5
  - @milaboratories/pl-client@2.4.13
  - @milaboratories/pl-drivers@1.2.19
  - @milaboratories/pl-tree@1.3.10
  - @milaboratories/ts-helpers@1.0.25
  - @platforma-sdk/model@1.2.25
  - @platforma-sdk/workflow-tengo@1.2.7
  - @platforma-sdk/block-tools@2.1.9

## 1.10.17

### Patch Changes

- aa8d4c0: test fix (isolated modules)

## 1.10.16

### Patch Changes

- Updated dependencies [1a71473]
  - @milaboratories/pl-tree@1.3.9
  - @milaboratories/pl-drivers@1.2.18

## 1.10.15

### Patch Changes

- a3c2b60: semver in dependant @platforma-sdk/block-tools has been moved to dev deps

## 1.10.14

### Patch Changes

- Updated dependencies [e019b36]
  - @platforma-sdk/block-tools@2.1.8

## 1.10.13

### Patch Changes

- 5da95a8: pframes-node version bump

## 1.10.12

### Patch Changes

- Updated dependencies [bb145f7]
  - @platforma-sdk/workflow-tengo@1.2.6

## 1.10.11

### Patch Changes

- Updated dependencies [5e9a36c]
  - @platforma-sdk/workflow-tengo@1.2.5
