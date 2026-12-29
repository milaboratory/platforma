# @platforma-sdk/model

## 1.99.1

### Patch Changes

- Updated dependencies [2ac5e45]
  - @milaboratories/pl-model-middle-layer@1.42.0

## 1.99.0

### Minor Changes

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

- 98cbee1: The table state stores only what the user changed about the columns: the optional columns they show, the other columns they hide, and the columns they moved (`columnChanges` in a `PlDataTableStateV2CacheEntry`). It no longer grows with the number of columns, and a table nobody touched stores nothing about them. A column that appears later takes its default place instead of the last one.

  Saved states keep the user's order and visibility; the table rewrites them in the new form when it first shows them. `hiddenColIds` and `gridState` written by a block still work.

### Patch Changes

- 1b694d3: A final columns collection reads its column specs and builds its spec frame once per host bindings object, and every later query through the same object reuses them. The middle layer passes one such object per render. The frame is released with the collection handle, or when a query comes through another bindings object. Before, each query rebuilt both, so a table that matches many rules on thousands of columns spent most of its rule time on that setup. `ColumnsCollectionDriverHost` states the rule: one bindings object resolves each id to one spec.
- 28dc191: `createPlDataTableV3` ignores a saved sorting or filter on a column that is no longer in the table, such as a split column whose sample left the data, or a column that the block now shows split. Before, it used another column of the same source, such as another sample. A saved filter still moves to a column of the same source with the same fixed values, when exactly one fits.

  The table keeps such a sorting and filter in its state, so they apply again when the column comes back. Before, the table cleared the sorting. `createPlDataTableV2` ignores such a saved sorting too; the block's default sorting still means the first column of its source.

- 45663d2: `deriveDistinctLabels` no longer throws when a column's trace annotation is not a valid trace. Such a column is labeled as if it had no trace, and the other columns keep their labels. Before, one such column made label derivation fail for the whole table.
- 148b6ca: `createPlDataTableV3` builds the definition of a table with thousands of split columns in linear time.
- 5b4e4d9: `createPlDataTableV3` matches visibility and ordering rules on each column by its own spec, so a rule that selects one sample's value applies to that sample's split column only. Label discovery no longer sends split columns as anchors: they never matched a column, and with thousands of samples the request was large.
- Updated dependencies [1b694d3]
- Updated dependencies [91c209e]
- Updated dependencies [5b20b58]
- Updated dependencies [6f19e97]
  - @milaboratories/pl-model-common@1.63.0
  - @milaboratories/pl-model-middle-layer@1.41.10
  - @milaboratories/ptabler-expression-js@1.2.59

## 1.98.9

### Patch Changes

- 6f45dc7: - pl-model-common: `PFrameUnknownHandleError` and `isPFrameUnknownHandleError`, the PFrame driver's error for a handle it does not know, told apart by its `code`; `serializeError` / `deserializeError` carry an error's string `code` (`SerializedError.code`), so the error is still recognised after a process round trip; `columnIdQuery` and the per-layer builders (`filteredColumnQuery`, `overriddenColumnQuery`, `discoveredColumnQuery`, `rebrandQueryLeaf`) by which a column id stands for a query, with `LeafSpecOf`
  - pf-driver: unknown PFrame and PTable handles throw `PFrameUnknownHandleError` (same name and message as before); `hasPFrameHandleForm`
  - pl-drivers: `isLocalBlobHandle`, `isRemoteBlobHandle` and `remoteBlobHandleSize` exported (no signer needed)
  - pl-middle-layer: re-exports the blob handle predicates and `hasPFrameHandleForm`; `richColumnQuery` is `columnIdQuery` of pl-model-common
  - sdk/model: the column recipes' `getQuery` builds with the pl-model-common layer builders; the queries are unchanged
  - pl-mcp-server: tools working on a project use the middle layer of their call; unknown handles, blob handles and the handle form come from the packages that own them. A malformed `blob+remote://` handle given to `read_file` is now refused as `invalid-handle` ("Not a handle read_file reads.") instead of failing as a read; real handles are unaffected
- 4e5e5c1: Putting params onto a live block is one middle-layer operation, `Project.setBlockParams`: it runs the block's `applyParams` or the three-way merge, checks that the new data gives the params back and that data which is an object stays one, and writes in one transaction only while the stored data is still at the version the new data was computed for (a typed `data-version-changed` refusal otherwise, after which the project tree is refreshed). Refusals carry a typed `code` and a message naming the paths. What a model can do with params is read in one place, used by `addBlock`, template apply and the params write. `getBlockInitializationParams` reads the project tree instead of a write transaction. The paths the params write and the MCP data tools name come from one set of helpers, now exported: `childPath`, `elementPath`, `namedPath`, `ownValue`, `forEachDifference`. The MCP `set_block_params` handler calls `setBlockParams`.

  - **BREAKING:** `Project.getBlockParamsModel` is removed, and with it the exported types `BlockParamsModel` and `VersionedBlockData`. Write params with `Project.setBlockParams`; read them with `Project.getBlockInitializationParams`.

- Updated dependencies [6f45dc7]
  - @milaboratories/pl-model-common@1.62.0
  - @milaboratories/pl-model-middle-layer@1.41.9
  - @milaboratories/ptabler-expression-js@1.2.58

## 1.98.6

### Patch Changes

- 5a0d26a: Blocks no longer set `requiresFieldErrors`, so desktop apps with an older middle layer load them again. The middle layer now reports `fieldErrorsSupport` in the render context's feature flags. Without it, `TreeNodeAccessor.getField` reads the field as models before 1.98 did, with `traverse` and `ignoreError`: a column whose data failed is not reported as failed there.
- Updated dependencies [5a0d26a]
  - @milaboratories/pl-model-common@1.61.2
  - @milaboratories/pl-model-middle-layer@1.41.8
  - @milaboratories/ptabler-expression-js@1.2.57

## 1.98.5

### Patch Changes

- Updated dependencies [3232c73]
  - @milaboratories/helpers@1.15.0
  - @milaboratories/pl-model-common@1.61.1
  - @milaboratories/pl-model-middle-layer@1.41.7
  - @milaboratories/ptabler-expression-js@1.2.56

## 1.98.0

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
  - @milaboratories/pl-model-middle-layer@1.41.6
  - @milaboratories/ptabler-expression-js@1.2.55

## 1.97.0

### Minor Changes

- 64a1de9: A block may declare `applyParams(data, params) → data` next to `templateParams`, its inverse: the block itself puts its kind's params onto live data and keeps what they do not describe.

  - @platforma-sdk/model: `BlockModelV3.applyParams((data, params) => data)`, typed by the kind's `Params` and the data model's data like `templateParams`. With it, data from params is `applyParams(defaults, params)`, `defaults` being the data model's default data (its `init` called without params), so template apply and creation with params run the block's own code; the data model's `init` is unchanged. The JSDoc states the two laws and shows a careful `applyParams` (list items matched by id, their files and view state kept); a shallow spread `({ ...data, ...params })` is usually wrong. New lifecycle callback `__pl_storage_applyParams` (`BlockStorageFacadeCallbacks.StorageApplyParams`): storage and params in, storage with the params applied out; the readable reference spelling is expanded and the kind's parser checks the params first, data at another version than the data model's current one is refused, plugins are kept. It is registered, and listed in the config's `blockLifecycleCallbacks`, only when the block declares `applyParams`; `BlockStorageFacadeHandles` now holds the callbacks every block registers, `BlockStorageFacadeOptionalHandles` the others. Blocks without `applyParams` behave as before.
  - pl-middle-layer: `BlockParamsModel.appliesParams` and `BlockParamsModel.applyParams(data, params)` run the callback in the VM and give the data with its version; nothing is written. `ProjectHelper.applyParamsInVM`.
  - pl-mcp-server: `set_block_params` on a block that declares `applyParams` writes `applyParams(current data, new params)` instead of the three-way merge, and refuses, with nothing changed, when the result does not give back the params the new params alone give (the block's `applyParams` does not give its params back). Other blocks keep the merge.

### Patch Changes

- c6a4ba7: `QueryColumnIdAxis.id` is a `SingleAxisSelector`: a whole axis id as before, or a selector (a name, with a domain or context domain when needed) that the engine matches against the axes of the query, refusing one that matches no axis or several. `filterSpecToSpecQueryExpr` passes it on unchanged.
  - @milaboratories/pl-model-common@1.60.0
  - @milaboratories/pl-model-middle-layer@1.41.5
  - @milaboratories/pl-error-like@1.12.11
  - @milaboratories/ptabler-expression-js@1.2.54
  - @milaboratories/helpers@1.14.7

## 1.96.4

### Patch Changes

- Updated dependencies [f2c3ab5]
  - @milaboratories/pl-model-middle-layer@1.41.5

## 1.96.1

### Patch Changes

- Updated dependencies [6829a2c]
  - @milaboratories/pl-model-common@1.60.0
  - @milaboratories/pl-model-middle-layer@1.41.4
  - @milaboratories/ptabler-expression-js@1.2.54

## 1.95.0

### Minor Changes

- 0f8e73f: Experiment designs as result-pool objects

  A block can publish an experiment design as its own object, and an analysis block can pick
  one the way it picks a dataset. The design carries the tensors derived from its graph
  (trajectories, partitions, panels, recurrence) and the names meant for a reader; it carries
  no edges, so nothing downstream has to learn the graph vocabulary.

  - `pl-model-common`: the spec and data types; `DesignTensorLocalKey`, a tensor inside one
    design, which every reader of the data takes (`designTensorKeys`, `designTensor`,
    `designTensorLabel`, `designSamples`, `designTensorSamples`); `designAnalyses`, which groups
    the tensors an analysis block runs in one pass, with `designFactors` for the columns that tell
    one group's members apart; and `DesignTensorId` (a design's pool address plus a local key)
    with its create, parse and guard functions, for a choice that leaves the design.
  - `@platforma-sdk/model`: `ExperimentDesign` with the `ref` a block stores and the `id` a
    `DesignTensorId` carries, `experimentDesign(ref)`, `listExperimentDesigns()` and
    `deriveExperimentDesignOptions()` for a block model.
  - `workflow-tengo`: `experiment-design.publish({ label, sampleAxis, data })`, and
    `ID_DOMAIN` for the publisher's own design id.

### Patch Changes

- Updated dependencies [0f8e73f]
  - @milaboratories/pl-model-common@1.59.0
  - @milaboratories/pl-model-middle-layer@1.41.3
  - @milaboratories/ptabler-expression-js@1.2.53

## 1.94.0

### Minor Changes

- a8e8cbd: getLogHandle on a `StreamCollection/1` (the `fileStreams` entry of an exec with fallbacks) returns a composite log handle: every attempt's log in order, each failed attempt followed by a delimiter line built from its outcome (`--- attempt 0 (root) failed: SoftwareError, exit code 2 ---`), the last attempt live while it runs. `readText` and `lastLines` read it as one text, with offsets in the joined text. The handle keeps the `log+live://` / `log+ready://` prefixes, so `PlLogView` and `isLiveLog` work unchanged; `isCompositeLogHandle` tells it apart. A bare `StreamManager/2` gets the same handle as before. A stream whose file the run never wrote (the workflow SDK sets a JSON stand-in as its final content) reads as no log.

### Patch Changes

- Updated dependencies [a8e8cbd]
  - @milaboratories/pl-model-common@1.58.0
  - @milaboratories/pl-model-middle-layer@1.41.2
  - @milaboratories/ptabler-expression-js@1.2.52

## 1.92.0

### Minor Changes

- de76be5: `buildDatasetOptions` finds datasets, filters and enrichments through `ColumnsCollection` instead of the deprecated `ctx.resultPool`. A `primary` selector is now matched by the host. Result pool columns with the same name, domain and axes are offered once. `filterMatchesToOptions` derives each filter's ref from the column id, so `FilterMatchOptions.refsByObjectId` and `buildRefMap` are removed.
- 067b04b: A dataset's enrichment is named by its column id. `DatasetOption.enrichments` and `DatasetSelection.enrichments` hold `{ id, label }` entries (`DatasetEnrichment`), where `id` is the id of the discovered column. `tableBuilder.addColumn` / `addColumns` take a column id — a block output or a discovered column — and `{ id, label }` entries. `EnrichmentRef`, `EnrichmentStep`, `LabeledEnrichmentRef`, `createEnrichmentRef` and `isEnrichmentRef` are removed; `tableBuilder` no longer takes `{ __isEnrichment: "v1" }` maps. A dataset selection saved with enrichments in the old format has to be picked again.

### Patch Changes

- Updated dependencies [067b04b]
  - @milaboratories/pl-model-common@1.57.0
  - @milaboratories/pl-model-middle-layer@1.41.1
  - @milaboratories/ptabler-expression-js@1.2.51

## 1.91.0

### Minor Changes

- 976564c: PlAgDataTableV2 sheets can show several values at once, and blocks can fix filters and sorting the user cannot remove.

  - `createPlDataTableSheet` takes `{ selection: "multiple" }`: the user then picks any number of the sheet's values, or all of them, in a multi-select dropdown. `PlDataTableSheet` carries `selection`, `"single"` by default. Such a sheet saves the picked `{ axisId, values }`, or `{ axisId, allValues: true }`, which also takes values that appear later.
  - While a sheet shows several values, the table shows its axis and label column, and the fast search looks into the axis. `isSheetFixedToOneValue` tells whether a sheet's saved state picks a single value.
  - New `createPlDataTableV3` options `fixedFilters` and `fixedSorting`: applied on every render, not stored, not shown and not removable by the user. The fixed sorting orders the rows first, and the user's sorting, or the block's default while the user has not sorted, orders them within it.

## 1.90.20

### Patch Changes

- Updated dependencies [26adc15]
  - @milaboratories/pl-model-middle-layer@1.41.0

## 1.90.2

### Patch Changes

- fd21724: `createPFrameForGraphs` no longer fails with `Duplicate column id … in provider ResultPool` when a block passes result pool columns among its own columns under their result pool ids. A column offered by several column providers is taken once, from the first of them; the same id is an error only within one provider, or when two providers give it to different columns.

## 1.90.0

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

- Updated dependencies [92cf16f]
  - @milaboratories/pl-model-common@1.56.0
  - @milaboratories/pl-model-middle-layer@1.40.0
  - @milaboratories/ptabler-expression-js@1.2.50

## 1.89.0

### Minor Changes

- 470744c: PlAgDataTableV2 no longer hangs on "Data is not computed" or "Loading data…" when it mounts on a source its saved state does not name.

  - The model builds the table from the saved settings of the source the UI shows, including the fast search; `pTableParams` keeps only the pointer to that source, and its other fields are now typed `null`.
  - Each source's cache entry keeps its sorting and hidden columns in its own `sorting` and `hiddenColIds` fields. `gridState` stays the grid's own state, kept only to restore the grid; nothing but the grid reads it.
  - The table writes its state through one path: every write brings the saved state in line with the source on screen and applies the user's pending edits, so mounting on a new source writes the same way a sort does. Edits the platform has not reported back yet survive a re-push of the older state.
  - Grid state reports are stored under the source the grid's columns belong to.
  - While the model computes, the table shows the running placeholder instead of "Data is not computed".

## 1.88.16

### Patch Changes

- b556b15: PlDataTable: carry table state saved before the column-access rework over to the current column ids.

  Sorting, hidden columns, column order and filters saved before the rework kept discovered column ids without the `__isDiscovered` marker. The current id parser rejects them, so a block with such a saved sorting failed its whole table output with `extractPObjectId: unrecognized column id structure`.

  - A new state version (v9) rewrites those ids to the current form, so the saved choices survive. Pre-rework anchored and filtered ids, which name a column relative to an anchor the state does not hold, are dropped; a sorting left empty this way falls back to the default.
  - The table's column resolver now drops a reference whose id it cannot parse instead of throwing.

## 1.88.15

### Patch Changes

- Updated dependencies [1bea6a2]
  - @milaboratories/pl-model-middle-layer@1.39.0

## 1.88.14

### Patch Changes

- Updated dependencies [9aea514]
  - @milaboratories/pl-model-common@1.55.2
  - @milaboratories/pl-model-middle-layer@1.38.0
  - @milaboratories/ptabler-expression-js@1.2.49

## 1.88.13

### Patch Changes

- Updated dependencies [82dd041]
  - @milaboratories/pl-model-middle-layer@1.37.0

## 1.88.10

### Patch Changes

- d3a7b19: The block subtitle now renders with the result pool, so `.subtitle()` can name the inputs a block reads (for example `ctx.resultPool.getPColumnSpecByRef(ref)`) without the UI caching that text in block data. The title stays args-only.

## 1.88.8

### Patch Changes

- b278e85: Build on windows, iter 1. Technical release
- Updated dependencies [efac5cc]
- Updated dependencies [b278e85]
  - @milaboratories/pl-model-middle-layer@1.36.0
  - @milaboratories/pl-error-like@1.12.11
  - @milaboratories/pl-model-common@1.55.1
  - @milaboratories/helpers@1.14.7
  - @milaboratories/ptabler-expression-js@1.2.48

## 1.88.0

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
  - @milaboratories/pl-model-middle-layer@1.35.0
  - @milaboratories/ptabler-expression-js@1.2.47

## 1.87.0

### Minor Changes

- e813654: `Column`, `ColumnRecipe`, `DataColumn` and its `fromId`, `fromPlRef` and `fromAccessor` factories return `undefined` for a column that is absent from the render ctx, as they already did for one still resolving and now do for an export that is not a column. A missing column is an ordinary state — the upstream block has not run yet, or a reference made by a project template points at a block that does not provide it — and the thrown `ColumnAbsentError` made `Column(ref)?.getSpec()` fail the whole output instead. `ColumnAbsentError` is removed. To tell an absent column from a resolving one, use `ColumnRecipe.getStatus` or the `DataColumn.getStatus*` functions. A block picks this up when it is rebuilt with this SDK.

## 1.86.5

### Patch Changes

- 9cff344: `ColumnsCollection` holds columns only: its driver lists an id only once it has read a column spec for it, so it skips ids whose spec is not readable in the current render and exports that are not columns, such as the `kind: "File"` library of MiXCR Clonotyping. `AccessorColumnsProvider`, `ResultPoolColumnsProvider` and `buildDatasetOptions` skip them too. For such an export, `Column(id)`, `DataColumn.fromId`, `DataColumn.fromPlRef` and `DataColumn.fromAccessor` throw `ColumnAbsentError`; the status getters still report `present`, since status tells only whether the spec is readable. The driver ships with the desktop app; the rest reaches a block when it is rebuilt with this SDK. `ColumnsCollectionDriverHost.resolveSpec` now returns any `PObjectSpec`, and `ColumnsCollectionDriver.isEmpty` takes the host.
- Updated dependencies [9cff344]
  - @milaboratories/pl-model-common@1.54.2
  - @milaboratories/pl-model-middle-layer@1.34.6
  - @milaboratories/ptabler-expression-js@1.2.46

## 1.86.3

### Patch Changes

- Updated dependencies [4cc1e4e]
  - @milaboratories/helpers@1.14.6
  - @milaboratories/pl-model-common@1.54.1
  - @milaboratories/pl-model-middle-layer@1.34.5
  - @milaboratories/pl-error-like@1.12.10
  - @milaboratories/ptabler-expression-js@1.2.45

## 1.86.0

### Minor Changes

- bb4e8d4: Mark columns reached through a peer link with a link icon. A peer link joins two datasets' main axes (the second axis of a `pl7.app/isAnchor` column), e.g. a clonotype to its nearest known antibody, so the columns behind it describe a different clonotype than the row. Hovering the icon shows "Reached via <link label>".

  - `PlColumnLabel` (uikit) takes an option (`{ label, linkHint }`) and draws the label with the link icon and its hover text. Every table and dropdown below uses it.
  - Tables: the header, Manage Columns and the table filter show the icon, and list peer-linked columns after the others. `PlDataTableColumnMeta.linkHint` carries the hover text, the same field dropdown options use. Same-named columns reached through different links, or one through a link and one directly, no longer get a "via" postfix; the icon and its hover text tell them apart.
  - Dropdowns: options take an optional `linkHint`, the hover text. `PlDropdown` shows it on the icon, and on the closed field's tooltip. `deriveColumnOptions` and the new `deriveRecipeOptions` set it and list peer-linked options last.
  - New helpers: `collectDatasetAxes`, `getResultPoolDatasetAxes`, `findPeerLinks`, `describePeerLinks`, `createPeerLinkFinder`, `peerLinkedLast`.

### Patch Changes

- Updated dependencies [bb4e8d4]
  - @milaboratories/pl-model-common@1.54.0
  - @milaboratories/pl-model-middle-layer@1.34.4
  - @milaboratories/ptabler-expression-js@1.2.44

## 1.85.2

### Patch Changes

- Updated dependencies [5d27046]
  - @milaboratories/pl-model-middle-layer@1.34.3

## 1.85.0

### Minor Changes

- 2a781e0: tableBuilder: setColumnJoin("left" | "full" | "inner") and a per-column join option control how columns added with addColumn / addColumns are joined onto the primaries. The default stays "full". Use "left" with a filtered primary so added columns don't bring back keys the filter removed.

  buildDatasetOptions: new requireEnrichments option (default true). Set it to false for blocks that only need the dataset and its filters, so blocks that enrich the dataset no longer make them stale when they run.

  PlDatasetSelector: a stored selection whose requireEnrichments flag differs from the options' is now shown instead of appearing empty.

## 1.84.20

### Patch Changes

- 7dc8428: Derived labels no longer tell same-named columns apart only by what one of them lacks. When a column's shown label parts are a strict subset of a same-named column's (for example "Enrichment Quality" next to "Enrichment Quality / Sequence clustering"), either the group is re-labelled from the parts all its members carry, such as each enrichment block's subtitle, or the bare column adds a part that differs from its peer (a trace entry or a qualification tag), preferring the same kind of part the peer shows. The more important of the two distinctions wins. When the native label is shown, the added part also appears on every same-named column that carries it, so the group reads consistently; when it is not, only the bare column changes. Qualification tags are kept, labels stay unique across the list, and a single repair pass replaces the previous by-presence repair.

## 1.84.19

### Patch Changes

- fc41fe4: Table filters: suggest values for axis columns, merged across every table column carrying the axis, instead of failing with "Data loading error"; offer "In List" / "Not In List" predicates. New `getUniqueAxisValuesWithLabels` in `@platforma-sdk/model`.

## 1.84.17

### Patch Changes

- Updated dependencies [de59755]
  - @milaboratories/pl-model-common@1.53.0
  - @milaboratories/pl-model-middle-layer@1.34.2
  - @milaboratories/ptabler-expression-js@1.2.43

## 1.84.10

### Patch Changes

- Updated dependencies [f4567dd]
  - @milaboratories/pl-model-common@1.52.0
  - @milaboratories/pl-model-middle-layer@1.34.1
  - @milaboratories/ptabler-expression-js@1.2.42

## 1.84.3

### Patch Changes

- Updated dependencies [61aefa1]
  - @milaboratories/pl-model-middle-layer@1.34.0

## 1.84.1

### Patch Changes

- Updated dependencies [cadf144]
  - @milaboratories/pl-model-common@1.51.0
  - @milaboratories/pl-model-middle-layer@1.33.0
  - @milaboratories/ptabler-expression-js@1.2.41

## 1.84.0

### Minor Changes

- 3716dcb: Graph aesthetic annotations: new `pl7.app/graph/shape` carries a default dot shape per column value (R shape codes). `pl7.app/graph/palette` gains `midPoint`, `min`, `max` and `log` for continuous columns, and its `mapping` is now optional so a continuous default needs no per-value entries. Both annotations are defaults a user can override in the interface.

### Patch Changes

- Updated dependencies [3716dcb]
  - @milaboratories/pl-model-common@1.50.0
  - @milaboratories/pl-model-middle-layer@1.32.2
  - @milaboratories/ptabler-expression-js@1.2.40

## 1.83.17

### Patch Changes

- Updated dependencies [e8f26d6]
  - @milaboratories/pl-model-common@1.49.0
  - @milaboratories/pl-model-middle-layer@1.32.1
  - @milaboratories/ptabler-expression-js@1.2.39

## 1.83.9

### Patch Changes

- 1b1c13c: Drop the "Ambiguous PObjectId" warning from the PlDataTable column resolver. Several recipes wrapping the same underlying column is expected (e.g. one column filtered by different axis values), so the message was noise. First match still wins.

## 1.83.0

### Minor Changes

- be89730: Remove everything that _created_ the v1/v2 block format.

  SDK-version backward compatibility is already broken, so nothing is left to serve.
  `BlockModelV3` + `defineAppV3` are the only way to author a block now.

  Removed from `@platforma-sdk/model`:

  - `BlockModel` (the v1/v2 builder) and `RenderCtxLegacy` / `RenderFunctionLegacy`
  - the `TypedConfig` builder DSL — `config/actions.ts` (`makeObject`, `getJsonField`,
    `mapArrayValues`, `getBlobContent*`, `Args`/`It`/`MainOutputs`, …) and the
    type-level machinery that existed only to type it (`actions_kinds.ts`,
    `type_util.ts`, `ConfigResult`, `ExtractAction`, the `TypedConfig` brand)
  - `ref_util.ts` (`fromPlRef`, `fromPlOption`)
  - `ResolveCfgType`, `InferOutputType`, `InferOutputsFromConfigs`

  Removed from `@platforma-sdk/ui-vue`:

  - `defineApp` (the v1/v2 entry point), `createAppV1`, `createAppV2`, `createAppModel`
  - `AppV1`/`AppV2`/`SdkPluginV1`/`SdkPluginV2`; `SdkPlugin` is now `SdkPluginV3`
  - the v1/v2 test helpers (`BlockMock`, `createMockApi`) and static tests

  Reading the old format is untouched: `Cfg`, `PlResourceEntry`, `StdCtx`,
  `downgradeCfgOrLambda`, the middle layer's `cfg_render` executor, `PlatformaV1` /
  `PlatformaV2` / `BlockApiV1` / `BlockApiV2`, the `configVersion: 3` branch in
  block-config normalization, `block_storage` schema version 1 and
  `DataModel.upgradeLegacy()` all stay — the desktop app still runs blocks published
  before this change, and existing projects still carry their state.

## 1.82.0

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
  - @milaboratories/pl-error-like@1.12.10
  - @milaboratories/ptabler-expression-js@1.2.38
  - @milaboratories/helpers@1.14.5

## 1.81.1

### Patch Changes

- 252a3d2: Fix `evaluateRules` discarding every display rule when one selector matches
  nothing. A rule whose selector hits zero columns is now skipped instead of
  aborting the whole evaluation, so the remaining `displayOptions.ordering` /
  `displayOptions.visibility` rules still apply.

## 1.81.0

### Minor Changes

- 62c1418: Name the column predicates after what a caller can do, not after the recipe classes

  `isLeafColumn` and `isColumnLazy` answered two different questions ("does this
  column need other columns to resolve?" and "can I read its data?") under names
  that suggested a third one, so picking the right guard meant reading the
  implementation. Three call sites out of four in the first consumer block picked
  the wrong one.

  New predicates:

  - `hasReachableData(recipe)` — narrows to `DataColumnRecipe`, the interface that
    exposes `getData()`. True for a bare leaf and for a spec override over one:
    the only shapes whose data still matches their spec.
  - `hasSingleDataColumn(recipe)` — whether the column resolves without pulling in
    other columns, i.e. depends on exactly one storage column. Replaces
    `isLeafColumn`.
  - `isDataColumn(value)` — whether the value is a bare leaf, whose `id` is a
    `PObjectId` naming a real storage column. Use it only where a type forces that
    id shape (`PColumn.id`, `PColumnIdAndSpec.columnId`).

  A spec override over a leaf is now readable: `ColumnOverriddenRecipe.wrap` picks
  a data-bearing variant when the wrapped recipe carries data, so `getData()`
  exists exactly where it can be called and there is no throwing path behind the
  guard. The choice is structural — it follows from the id — so the same id always
  yields the same class whether it came from `withSpecs` or from parsing a string.

  **Breaking renames.** `ColumnLazy` → `DataColumn` (the factory) plus
  `DataColumnRecipe` (the interface), `ColumnLazyImpl` → `DataColumnImpl`,
  `ColumnLazyId` → `DataColumnId`, `ColumnLazyData` → `ColumnData`.

  **Removed.**

  - `isColumnLazy` → `isDataColumn` (same check, contract-shaped name).
  - `getLeafColumnData` — it walked past an axis-filtered layer and returned the
    underlying leaf's _unsliced_ data, inconsistent with the recipe's spec;
    replace with `hasReachableData(c) ? c.getData() : undefined`.
  - `isColumnRecipe` → `isColumn`.
  - The `ColumnLazy*` names above are gone rather than aliased.

  `isLeafColumn` remains as a deprecated alias of `hasSingleDataColumn`.

## 1.80.17

### Patch Changes

- Updated dependencies [da11734]
  - @milaboratories/pl-model-middle-layer@1.31.0
  - @milaboratories/pl-model-common@1.47.3
  - @milaboratories/pl-error-like@1.12.10
  - @milaboratories/ptabler-expression-js@1.2.37
  - @milaboratories/helpers@1.14.5

## 1.80.13

### Patch Changes

- 597ca40: PlDataTable: allow the default filter group to be fully cleared, and harden filter merging.

  - `PlAdvancedFilter`: when the last leaf of a non-removable group (e.g. the pinned default-filters group) is deleted, keep it as an empty group instead of splicing the whole group out. This lets the default-filters group be emptied (previously the last default filter could not be removed); the group's reset still restores the defaults.
  - `createPlDataTableV3.concatFilters`: AND-combine operands that are not `and` groups (a bare leaf, a `not`, or an `or` group) by treating them as single members, instead of assuming every operand has a `.filters` array. Fixes a `TypeError` crash when the persisted filter state is a lone leaf (e.g. a single sheet selection) and a case where an `or` root was incorrectly OR-merged with the defaults.

## 1.80.10

### Patch Changes

- Updated dependencies [4ac0df5]
  - @milaboratories/pl-model-common@1.47.3
  - @milaboratories/pl-model-middle-layer@1.30.15
  - @milaboratories/ptabler-expression-js@1.2.37

## 1.80.8

### Patch Changes

- 27600c3: Escape including label columns for non primary columns
- Updated dependencies [27600c3]
  - @milaboratories/pl-model-middle-layer@1.30.14
  - @milaboratories/pl-model-common@1.47.2
  - @milaboratories/helpers@1.14.5
  - @milaboratories/ptabler-expression-js@1.2.36
  - @milaboratories/pl-error-like@1.12.10

## 1.80.2

### Patch Changes

- Updated dependencies [3314d0c]
  - @milaboratories/helpers@1.14.4
  - @milaboratories/pl-model-common@1.47.1
  - @milaboratories/pl-model-middle-layer@1.30.13
  - @milaboratories/ptabler-expression-js@1.2.35

## 1.80.0

### Minor Changes

- 881d6ba: ColumnLazy / ColumnsCollection API that bring new way to work with columns in model part

### Patch Changes

- Updated dependencies [881d6ba]
  - @milaboratories/pl-model-common@1.47.0
  - @milaboratories/pl-model-middle-layer@1.30.12
  - @milaboratories/ptabler-expression-js@1.2.34

## 1.79.27

### Patch Changes

- Updated dependencies [c07d2bb]
  - @milaboratories/helpers@1.14.3
  - @milaboratories/pl-model-common@1.46.4
  - @milaboratories/pl-model-middle-layer@1.30.11
  - @milaboratories/ptabler-expression-js@1.2.33

## 1.79.24

### Patch Changes

- Updated dependencies [3df748f]
  - @milaboratories/pl-model-common@1.46.3
  - @milaboratories/pl-model-middle-layer@1.30.10
  - @milaboratories/ptabler-expression-js@1.2.32

## 1.79.20

### Patch Changes

- Updated dependencies [534a237]
  - @milaboratories/pl-model-middle-layer@1.30.9
  - @milaboratories/pl-model-common@1.46.2
  - @milaboratories/pl-error-like@1.12.10
  - @milaboratories/ptabler-expression-js@1.2.31
  - @milaboratories/helpers@1.14.2

## 1.79.17

### Patch Changes

- Updated dependencies [3a4036d]
  - @milaboratories/pl-model-middle-layer@1.30.8

## 1.79.15

### Patch Changes

- 1d11fb7: Make the plugin↔block handshake symbol (`CREATE_PLUGIN_MODEL`) a global registry symbol (`Symbol.for`) instead of a unique `Symbol(...)`, so it stays identical across multiple copies of `@platforma-sdk/model` in one process. Fixes `instance[CREATE_PLUGIN_MODEL] is not a function` when a block registers a plugin defined in a separate package (e.g. `@milaboratories/graph-maker`) — the plugin instance and the consuming block could otherwise resolve different module copies (bundled vs externalized in `block-tools build-model`, pnpm peer-hash duplicates) and the handshake would miss.
- Updated dependencies [2760ae1]
- Updated dependencies [b863d05]
  - @milaboratories/pl-model-common@1.46.2
  - @milaboratories/pl-model-middle-layer@1.30.7
  - @milaboratories/ptabler-expression-js@1.2.31

## 1.79.14

### Patch Changes

- 22830cc: Fix "axes sets are disjoint" errors in graph PFrames. `getRelatedColumns` now gates its candidate columns through the spec-driver discover engine, dropping result-pool columns that share only a low-cardinality context axis (e.g. `pl7.app/sampleId`) with the block but are otherwise a disconnected column universe.

## 1.79.6

### Patch Changes

- Updated dependencies [508fdcb]
  - @milaboratories/pl-model-middle-layer@1.30.6

## 1.79.3

### Patch Changes

- Updated dependencies [48f8210]
  - @milaboratories/pl-model-middle-layer@1.30.5

## 1.79.2

### Patch Changes

- Updated dependencies [958289c]
  - @milaboratories/pl-model-common@1.46.1
  - @milaboratories/pl-model-middle-layer@1.30.4
  - @milaboratories/ptabler-expression-js@1.2.30

## 1.79.0

### Minor Changes

- d4622fa: Add `getNumberOfRows(data)` helper returning a PColumn's row count as `number | undefined`. Sums per-chunk `stats.numberOfRows` for `ParquetPartitioned` columns (no blob download) and counts entries for inline `Json` / `PColumnValues` data; returns `undefined` for `JsonPartitioned`/`BinaryPartitioned`, when data is still computing, or when any parquet chunk lacks the stat.

## 1.78.16

### Patch Changes

- Updated dependencies [f7c21df]
  - @milaboratories/pl-model-middle-layer@1.30.3

## 1.78.13

### Patch Changes

- Updated dependencies [51c4c8e]
  - @milaboratories/pl-model-middle-layer@1.30.2

## 1.78.12

### Patch Changes

- Updated dependencies [d314bbb]
  - @milaboratories/pl-model-middle-layer@1.30.1

## 1.78.9

### Patch Changes

- Updated dependencies [5eb93c5]
  - @milaboratories/pl-model-middle-layer@1.30.0

## 1.78.7

### Patch Changes

- Updated dependencies [60b13d1]
  - @milaboratories/pl-model-common@1.46.0
  - @milaboratories/pl-model-middle-layer@1.29.2
  - @milaboratories/ptabler-expression-js@1.2.29

## 1.78.6

### Patch Changes

- Updated dependencies [c9dccff]
  - @milaboratories/pl-model-middle-layer@1.29.1

## 1.78.4

### Patch Changes

- Updated dependencies [b0c2b5f]
  - @milaboratories/pl-model-common@1.45.0
  - @milaboratories/pl-model-middle-layer@1.29.0
  - @milaboratories/ptabler-expression-js@1.2.28

## 1.78.2

### Patch Changes

- Updated dependencies [fbff717]
  - @milaboratories/pl-model-common@1.44.0
  - @milaboratories/pl-model-middle-layer@1.28.0
  - @milaboratories/ptabler-expression-js@1.2.27

## 1.78.1

### Patch Changes

- 9650c2b: MILAB-6318: on error, `getDataAsJsonOrUndefined` now throws the resource's error message (unwrapped from the backend's `{"message": ...}` envelope, tagged with the resolve path) instead of `getDataAsJson`'s generic "Resource has no content." Not-ready returns `undefined` (loading); ready returns the parsed value.

## 1.78.0

### Minor Changes

- cddf5a8: MILAB-6318: add `TreeNodeAccessor.getDataAsJsonOrUndefined<T>()`, a not-ready-safe reader. It returns `undefined` while a resource is still computing instead of throwing "Resource has no content." — the error `getDataAsJson` raises for a field that resolves before its resource is ready, which surfaces a transient "Some outputs have errors" banner during calculation on remote backends. A terminal-but-empty resource still throws, matching `getDataAsJson`.

## 1.77.20

### Patch Changes

- Updated dependencies [d2d7fe5]
  - @milaboratories/pl-model-middle-layer@1.27.0

## 1.77.18

### Patch Changes

- Updated dependencies [98092a6]
  - @milaboratories/pl-model-common@1.43.0
  - @milaboratories/pl-model-middle-layer@1.26.0
  - @milaboratories/ptabler-expression-js@1.2.26

## 1.77.17

### Patch Changes

- Updated dependencies [0a3af02]
  - @milaboratories/pl-model-middle-layer@1.25.0

## 1.77.16

### Patch Changes

- Updated dependencies [7a8aeea]
  - @milaboratories/pl-model-middle-layer@1.24.0

## 1.77.15

### Patch Changes

- Updated dependencies [a5bc059]
  - @milaboratories/pl-model-middle-layer@1.23.0

## 1.77.11

### Patch Changes

- Updated dependencies [d9ede09]
  - @milaboratories/pl-model-middle-layer@1.22.0

## 1.77.10

### Patch Changes

- Updated dependencies [62e11be]
  - @milaboratories/pl-model-middle-layer@1.21.0

## 1.77.4

### Patch Changes

- Updated dependencies [030e8c2]
  - @milaboratories/pl-model-middle-layer@1.20.0

## 1.77.0

### Minor Changes

- f302c2f: PlAgDataTableV2: shrink persisted grid colIds by ~16×

  The AG Grid `colId` produced by `PlAgDataTableV2` is now `canonicalizeJson<PTableColumnId>(getPTableColumnId(spec))` instead of `canonicalizeJson<PTableColumnSpec>(spec)`. The full column spec (including all annotations and the `pl7.app/trace` chain) used to be embedded in every entry of `orderedColIds` and `hiddenColIds`; for tables with ~1,500+ columns this could push persisted block storage past 10 MB and trip the QuickJS heap cap during `mutate-block-storage`.

  Measured on a real ~1,600-column overlap table: persisted block-storage payload drops from 11.5 MB to 0.7 MB.

  The full `PTableColumnSpec` remains available on each `ColDef.context` for callsites that have a live ColDef (`useFilterableColumns`, CSV export). State-only callsites (sort model, hidden column ids) now parse the colId directly as a `PTableColumnId` instead of a full spec.

  State version bumped to 7; a v6→v7 migration rewrites every persisted colId in place. v4 and v5 chains pass through v6 first.

### Patch Changes

- f302c2f: Fix O(anchors × columns) anchor resolution in `AnchoredColumnCollectionImpl`

  `resolveAnchorMap` previously called `deriveNativeId(col.spec)` once per column per spec-based anchor, doing a full JSON serialize each time. For tables with many anchors (e.g. `createPlDataTableV3` → `discoverLabelColumnVariants`, where every primary column becomes an anchor), this could exceed the 10 s QuickJS deadline and surface as `InternalError: interrupted` from block models.

  Anchor lookups now use lazily-built `Map<PObjectId, …>` and `Map<NativePObjectId, …>` instead of linear `.find(...)` scans, dropping the work to `O(columns + anchors)` total serializations.

## 1.76.5

### Patch Changes

- b4f9e33: `PlDatasetSelector` filter rows used to render as the dataset's name (e.g.
  "Bulk") instead of the producing block's name (e.g. "Top 10"). Root cause:
  the parent dataset's trace ends with a high-importance
  `samples-and-data/dataset` step ("Bulk", importance 100); with a single
  filter `deriveDistinctLabels` had no peer to disambiguate against and
  picked that step.

  Fix: `filterMatchesToOptions` now includes the dataset spec as an extra
  entry when calling `deriveDistinctLabels`, then discards its label. The
  algorithm is forced to pick types that distinguish each filter from the
  dataset, surfacing the filter-specific trace step. Filter labels carry the
  dataset name as a prefix (e.g. "Bulk / Top 10"); `PlDatasetSelector` drops
  the now-redundant dataset-name subtitle on filter rows.

  Filter columns inherit the dataset's `pl7.app/label` annotation; the
  filter-discovery code now suppresses native labels via
  `formatters.native` so the algorithm reaches into the trace for
  disambiguation.

  `filterMatchesToOptions` signature: `(matches, options)` where
  `FilterMatchOptions = { refsByObjectId, datasetSpec }`. The previous
  trailing `labelOptions?` positional is removed — it had no real callers,
  and the function's native-label suppression is load-bearing so accepting
  arbitrary formatter overrides would risk regressing the fix.

## 1.76.4

### Patch Changes

- Updated dependencies [2b928af]
  - @milaboratories/pl-model-common@1.42.0
  - @milaboratories/pl-model-middle-layer@1.19.4
  - @milaboratories/ptabler-expression-js@1.2.25

## 1.75.10

### Patch Changes

- b631ce0: Fix `deriveDistinctLabels` adding redundant "via …" linker suffix to records whose native label is already unique when other records collide on a shared linker.

## 1.75.8

### Patch Changes

- dd5db77: public outputs for plugins

## 1.75.5

### Patch Changes

- 63dc54d: Filter out hidden columns when deriving labels in createPlDataTableV3

## 1.75.2

### Patch Changes

- 641c845: Fix table migration to v6
- Updated dependencies [641c845]
  - @milaboratories/pl-model-common@1.41.2
  - @milaboratories/pl-model-middle-layer@1.19.3
  - @milaboratories/ptabler-expression-js@1.2.24

## 1.75.1

### Patch Changes

- Updated dependencies [6bac267]
  - @milaboratories/helpers@1.14.2
  - @milaboratories/pl-model-common@1.41.1
  - @milaboratories/pl-model-middle-layer@1.19.2
  - @milaboratories/ptabler-expression-js@1.2.23

## 1.75.0

### Minor Changes

- cb9e0ba: Label columns for predefined columns and show in table label columns always

### Patch Changes

- Updated dependencies [cb9e0ba]
  - @milaboratories/pl-model-common@1.41.0
  - @milaboratories/pl-model-middle-layer@1.19.1
  - @milaboratories/ptabler-expression-js@1.2.22

## 1.74.0

### Patch Changes

- Updated dependencies [72a9e61]
  - @milaboratories/pl-model-middle-layer@1.19.0
  - @milaboratories/pl-model-common@1.40.0
  - @milaboratories/pl-error-like@1.12.10
  - @milaboratories/ptabler-expression-js@1.2.21
  - @milaboratories/helpers@1.14.1

## 1.73.3

### Patch Changes

- 114448e: Fix `createPlDataTableV3` collapsing linker variants that share axis name + domain. Linked columns are now emitted as nested `linkerJoin` `SpecQueryJoinEntry`s instead of flat sibling leaves under one `outerJoin`, binding each hit column to its own linker chain.

## 1.73.0

### Minor Changes

- 2df0aff: `buildDatasetOptions`: scope filter discovery to the result pool only (block outputs and prerun no longer pollute the filter dropdown), add a `filter` predicate to restrict eligible filter columns, and skip filter matches without a PlRef instead of throwing. Removes the need for callers to wrap `buildDatasetOptions` in try/catch.

  `tableBuilder.addPrimary`: drop a `PrimaryRef.filter` whose `resolveColumn` produced no spec, so a stale or malformed filter ref no longer causes `pframes.build-table` to panic with `field "spec" not found and inputs locked`.

  `PlDatasetSelector`: always render the filter dropdown, regardless of whether the selected dataset has compatible filters; the dropdown is clearable and uses an empty selection (instead of a synthetic "No filter" entry) to mean "no filter applied". Removed the `noFilterLabel` prop.

## 1.72.0

### Minor Changes

- 731ab44: Add `requiresPFramesVersion` block feature flag. Blocks can declare a minimum PFrames version requirement; the middle layer registers the supported version as a runtime capability.

### Patch Changes

- Updated dependencies [731ab44]
  - @milaboratories/pl-model-common@1.39.0
  - @milaboratories/pl-model-middle-layer@1.18.10
  - @milaboratories/ptabler-expression-js@1.2.20

## 1.71.0

### Minor Changes

- 6369956: Show table with partial data

### Patch Changes

- Updated dependencies [6369956]
  - @milaboratories/pl-model-common@1.38.0
  - @milaboratories/pl-model-middle-layer@1.18.9
  - @milaboratories/ptabler-expression-js@1.2.19

## 1.70.0

### Minor Changes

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

### Patch Changes

- Updated dependencies [a40505e]
  - @milaboratories/pl-model-common@1.37.0
  - @milaboratories/pl-model-middle-layer@1.18.8
  - @milaboratories/ptabler-expression-js@1.2.18

## 1.69.0

### Minor Changes

- d8f985a: Correct show label columns and simplify join for big projects

## 1.68.8

### Patch Changes

- Updated dependencies [f28bb32]
  - @milaboratories/pl-error-like@1.12.10
  - @milaboratories/pl-model-common@1.36.2
  - @milaboratories/pl-model-middle-layer@1.18.7
  - @milaboratories/ptabler-expression-js@1.2.17

## 1.68.7

### Patch Changes

- e1bb3ba: hide axes from label columns

## 1.68.6

### Patch Changes

- 557d174: Adopt labels for usage qualifications

## 1.68.5

### Patch Changes

- c1baeb8: fix broken table query

## 1.68.4

### Patch Changes

- Updated dependencies [e5596f5]
  - @milaboratories/pl-model-common@1.36.1
  - @milaboratories/ptabler-expression-js@1.2.16
  - @milaboratories/pl-model-middle-layer@1.18.6

## 1.68.0

### Minor Changes

- 5420fea: Expose native PTable download via `PFrameDriver.downloadPTable(handle, options)` (optional, present only in the desktop runtime). `DownloadPTableCsvOptions` moved to `@milaboratories/pl-model-common`. The earlier `PlatformaV3.downloadPTableCsv` bridge is removed in favor of the driver-level method.
- 5420fea: Replace legacy `PFrameDriver.writePTableToFs?` with two modern services:
  `Dialog.showSaveDialog` (new `main`-kind service for native save dialogs)
  and `PFrame.writePTableToFs` (now a required method on the UI-facing
  driver, accepting a caller-provided `path`). `exportCsv` in `ui-vue`
  now opens the save dialog and invokes the write as two separate
  service calls.

### Patch Changes

- Updated dependencies [5420fea]
- Updated dependencies [5420fea]
- Updated dependencies [5420fea]
  - @milaboratories/pl-model-common@1.36.0
  - @milaboratories/pl-model-middle-layer@1.18.5
  - @milaboratories/ptabler-expression-js@1.2.15

## 1.67.0

### Minor Changes

- 10eec21: Add filter discovery helpers: `findFilterColumns` for subset column matching, `filterMatchesToOptions` for converting matches to labeled options, and `buildRefMap` for PObjectId→PlRef lookup. Fix `wrapOutputs` Proxy to skip symbol keys and non-existent keys, preventing crashes when the proxy crosses `await` boundaries.

### Patch Changes

- Updated dependencies [10eec21]
  - @milaboratories/pl-model-common@1.35.0
  - @milaboratories/pl-model-middle-layer@1.18.4
  - @milaboratories/ptabler-expression-js@1.2.14

## 1.66.2

### Patch Changes

- a2304be: refactoring column_collection_builder
- Updated dependencies [a2304be]
  - @milaboratories/pl-model-common@1.34.1
  - @milaboratories/pl-model-middle-layer@1.18.3
  - @milaboratories/ptabler-expression-js@1.2.13

## 1.65.10

### Patch Changes

- Updated dependencies [8eb112a]
- Updated dependencies [8eb112a]
  - @milaboratories/pl-model-common@1.34.0
  - @milaboratories/pl-model-middle-layer@1.18.2
  - @milaboratories/ptabler-expression-js@1.2.12

## 1.65.9

### Patch Changes

- Updated dependencies [1411dea]
  - @milaboratories/pl-model-common@1.33.0
  - @milaboratories/pl-model-middle-layer@1.18.1
  - @milaboratories/ptabler-expression-js@1.2.11

## 1.65.8

### Patch Changes

- Updated dependencies [49485fd]
  - @milaboratories/pl-model-middle-layer@1.18.0
  - @milaboratories/pl-model-common@1.32.1
  - @milaboratories/ptabler-expression-js@1.2.10

## 1.65.6

### Patch Changes

- Updated dependencies [436d4a9]
  - @milaboratories/pl-model-common@1.32.0
  - @milaboratories/pl-model-middle-layer@1.17.0
  - @milaboratories/ptabler-expression-js@1.2.9

## 1.65.4

### Patch Changes

- @milaboratories/ptabler-expression-js@1.2.8

## 1.65.3

### Patch Changes

- @milaboratories/ptabler-expression-js@1.2.7

## 1.65.0

### Minor Changes

- 92ef20f: Default filters available from UI

## 1.64.0

### Minor Changes

- 559d124: Support display options and lables options for createPlDataTableV3

## 1.63.12

### Patch Changes

- Updated dependencies [9c3b6c2]
  - @milaboratories/pl-model-common@1.31.2
  - @milaboratories/pl-model-middle-layer@1.16.4
  - @milaboratories/ptabler-expression-js@1.2.6

## 1.63.1

### Patch Changes

- Updated dependencies [6dc9e0d]
  - @milaboratories/helpers@1.14.1
  - @milaboratories/pl-model-common@1.31.1
  - @milaboratories/pl-model-middle-layer@1.16.3
  - @milaboratories/ptabler-expression-js@1.2.5

## 1.63.0

### Minor Changes

- 5becf87: Remove PTableAbsent concept — absent values are now null (same as NA)

### Patch Changes

- Updated dependencies [5becf87]
  - @milaboratories/pl-model-common@1.31.0
  - @milaboratories/pl-model-middle-layer@1.16.2
  - @milaboratories/ptabler-expression-js@1.2.4

## 1.62.0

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
  - @milaboratories/pl-model-middle-layer@1.16.1
  - @milaboratories/ptabler-expression-js@1.2.3

## 1.61.1

### Patch Changes

- 616323d: plugin update

## 1.61.0

### Minor Changes

- cfee265: Drop V1 DiscoverColumnsRequest/PFrameWasm/PFrameWasmAPI, adopt V2 interfaces; update DiscoverColumnsRequest in common with includeColumns/excludeColumns/maxHops fields; extract SpecDriver into @milaboratories/pf-spec-driver package; rename specFrameDispose to disposeSpecFrame for API consistency

### Patch Changes

- Updated dependencies [cfee265]
  - @milaboratories/pl-model-common@1.29.0
  - @milaboratories/pl-model-middle-layer@1.16.0
  - @milaboratories/ptabler-expression-js@1.2.2

## 1.60.2

### Patch Changes

- Updated dependencies [e1d62fe]
  - @milaboratories/pl-model-common@1.28.0
  - @milaboratories/pl-model-middle-layer@1.15.0
  - @milaboratories/ptabler-expression-js@1.2.1

## 1.60.0

### Minor Changes

- d59f5fe: New collection columns implementation

### Patch Changes

- Updated dependencies [d59f5fe]
  - @milaboratories/pl-model-middle-layer@1.14.0
  - @milaboratories/pl-model-common@1.27.0
  - @milaboratories/helpers@1.14.0
  - @milaboratories/ptabler-expression-js@1.2.0

## 1.59.3

### Patch Changes

- Updated dependencies [227002e]
  - @milaboratories/pl-model-common@1.26.1
  - @milaboratories/ptabler-expression-js@1.1.27

## 1.59.0

### Minor Changes

- b4036fb: Add contextDomain support across the platform

  - Add `contextDomain` field to AxisId, AxisSpec, PColumnSpec and related types
  - Add `contextDomainAnchor` to AnchoredPColumnSelector with full pack-based optimization in AnchoredIdDeriver
  - Extend spec distiller, matchers, xsv-builder, and query resolution to handle contextDomain
  - Add contextDomain to discoverColumns API types (MultiColumnSelector, MultiAxisSelector)
  - Add feature-flag-gated ContextDomain query predicate in query-anchored template
  - Add client-side contextDomain post-filter template for old backends without ContextDomain query support
  - Rename `additionalDomains` to `contextDomain` in SpecQueryJoinEntry and AxisQualification

### Patch Changes

- Updated dependencies [b4036fb]
  - @milaboratories/pl-model-common@1.26.0
  - @milaboratories/ptabler-expression-js@1.1.26

## 1.58.22

### Patch Changes

- 15959f8: Add support feature flags for UI
- Updated dependencies [15959f8]
  - @milaboratories/pl-model-common@1.25.3
  - @milaboratories/ptabler-expression-js@1.1.25

## 1.58.19

### Patch Changes

- a93de45: Fix table filters bugs
- Updated dependencies [a93de45]
  - @milaboratories/helpers@1.13.7

## 1.58.11

### Patch Changes

- 79156bc: fix dense axis
- Updated dependencies [79156bc]
  - @milaboratories/pl-model-common@1.25.2
  - @milaboratories/pl-error-like@1.12.9
  - @milaboratories/ptabler-expression-js@1.1.24
  - @milaboratories/helpers@1.13.6

## 1.58.9

### Patch Changes

- 4d83b3c: Transfer data from block to plugin

## 1.58.5

### Patch Changes

- c2d9319: distill empty leafs with empty fields

## 1.58.3

### Patch Changes

- 327444c: Move mergeFeatureFlags from pl-model-common to sdk/model (internal-only usage)

## 1.58.2

### Patch Changes

- Updated dependencies [523a59f]
  - @milaboratories/pl-model-common@1.25.1
  - @milaboratories/ptabler-expression-js@1.1.23

## 1.58.1

### Patch Changes

- d318a76: DataModelBuilder upgradeLegacy fix

## 1.58.0

### Minor Changes

- b5d19c6: Type-safe `usePlugin` composable with `PluginHandle` branded type.

  **`@platforma-sdk/model`:**

  - Added `PluginFactory` interface (public return type of `PluginModelBuilder.build()`)
  - Added `PluginHandle<F>` branded type using `Branded` from `@milaboratories/helpers`
  - Added `InferPluginHandles` type helper
  - Added `pluginIds` to `BlockModelInfo`
  - Added `pluginOutputKey`, `isPluginOutputKey`, `pluginOutputPrefix` helpers

  **`@platforma-sdk/ui-vue`:**

  - Added `usePlugin(handle)` composable — reactive `model.data`, computed `model.outputs` and `model.outputErrors`, isolated per plugin
  - Added `app.plugins` record mapping plugin IDs to typed `PluginHandle` values
  - Renamed `PluginSlot` to `PluginState<Data, Outputs>` (generic, avoids Vue naming conflict)
  - Filtered plugin output keys from block-level `outputs` and `outputErrors` via helpers
  - Removed `usePluginData` (replaced by `usePlugin`)

## 1.57.2

### Patch Changes

- 6ba4c69: Apply user sorting above options

## 1.57.0

### Minor Changes

- 8baa2b3: Add plugin outputs to block config pack

## 1.56.0

### Minor Changes

- f2daf69: Expose blockStorage to vm ctx

## 1.55.0

### Minor Changes

- 01d0b52: BlockModelV3 update

### Patch Changes

- Updated dependencies [01d0b52]
  - @milaboratories/pl-model-common@1.25.0
  - @milaboratories/ptabler-expression-js@1.1.22

## 1.54.13

### Patch Changes

- cb28fde: FilterSpec strict types, fast table search
- Updated dependencies [cb28fde]
  - @milaboratories/pl-model-common@1.24.11
  - @milaboratories/helpers@1.13.5
  - @milaboratories/ptabler-expression-js@1.1.21

## 1.54.10

### Patch Changes

- 866a323: Apply user filters, add utils method for traversing
- Updated dependencies [866a323]
  - @milaboratories/pl-model-common@1.24.10
  - @milaboratories/ptabler-expression-js@1.1.20

## 1.54.9

### Patch Changes

- a3659cd: Add well-known constants for commonly used PColumn names, PAxis names, Domain keys, and Annotation keys (VDJ clustering, scores, lead selection, etc.)
- Updated dependencies [a3659cd]
  - @milaboratories/pl-model-common@1.24.9
  - @milaboratories/ptabler-expression-js@1.1.19

## 1.54.8

### Patch Changes

- 4f04561: simplify distil , renaming
- Updated dependencies [4f04561]
  - @milaboratories/pl-model-common@1.24.8
  - @milaboratories/ptabler-expression-js@1.1.18

## 1.54.7

### Patch Changes

- 0ae1854: createPTableV2 + Advanced filter in AgTable
- Updated dependencies [0ae1854]
  - @milaboratories/pl-model-common@1.24.7
  - @milaboratories/helpers@1.13.4
  - @milaboratories/pl-error-like@1.12.8
  - @milaboratories/ptabler-expression-js@1.1.17

## 1.53.15

### Patch Changes

- c620234: remove unused packages
- Updated dependencies [c620234]
  - @milaboratories/pl-error-like@1.12.8
  - @milaboratories/pl-model-common@1.24.6
  - @milaboratories/ptabler-expression-js@1.1.16

## 1.53.14

### Patch Changes

- a6ea24f: silent ci tests
- Updated dependencies [a6ea24f]
  - @milaboratories/pl-model-common@1.24.5
  - @milaboratories/pl-error-like@1.12.7
  - @milaboratories/ptabler-expression-js@1.1.15

## 1.53.13

### Patch Changes

- f89a883: full integration oxc
- Updated dependencies [f89a883]
  - @milaboratories/pl-error-like@1.12.6
  - @milaboratories/pl-model-common@1.24.4
  - @milaboratories/ptabler-expression-js@1.1.14

## 1.53.11

### Patch Changes

- 209554d: Move fast-json-patch to regular dependencies

## 1.53.10

### Patch Changes

- d963d19: fix for not ready columns in pframe

## 1.53.5

### Patch Changes

- Updated dependencies [0099ff7]
  - @milaboratories/pl-model-common@1.24.3
  - @milaboratories/ptabler-expression-js@1.1.13

## 1.53.4

### Patch Changes

- Updated dependencies [4713838]
  - @milaboratories/pl-model-common@1.24.2
  - @milaboratories/ptabler-expression-js@1.1.12

## 1.53.3

### Patch Changes

- f459e5a: Refined DataModel

## 1.53.2

### Patch Changes

- 57799dd: Change DataModel creation interface

## 1.53.1

### Patch Changes

- a748b92: Updated the migrations for DataModel

## 1.53.0

### Minor Changes

- 43b4247: Update PColumnPredicate to distinguish between columns selected by default and not

### Patch Changes

- Updated dependencies [f819dfd]
  - @milaboratories/pl-model-common@1.24.1
  - @milaboratories/ptabler-expression-js@1.1.11

## 1.52.7

### Patch Changes

- 48e8984: Removed **pl_storage_normalize, **pl_storage_getInfo changed to \_\_pl_storage_debugView

## 1.52.3

### Patch Changes

- 1e4b72a: Replace RenderCtx with RenderCtxBase where applicable

## 1.52.0

### Minor Changes

- 1694d1a: Platforma API v3

### Patch Changes

- Updated dependencies [1694d1a]
  - @milaboratories/pl-model-common@1.24.0
  - @milaboratories/ptabler-expression-js@1.1.10

## 1.51.9

### Patch Changes

- 38534c5: Label derivation minimization now also works in fallback/degenerate cases where full label uniqueness cannot be achieved. The algorithm removes types that don't contribute to label diversity (i.e., types whose removal doesn't decrease the number of unique labels), producing shorter labels even when some duplicates are unavoidable.

## 1.51.6

### Patch Changes

- b0ceca1: Label derivation algorithm now minimizes the selected type set after finding a working combination. After the greedy selection finds types that produce unique labels, it attempts to remove types one by one (lowest importance first) while preserving label uniqueness. This produces shorter, cleaner labels when the initial selection included redundant types.

## 1.51.5

### Patch Changes

- dd9a004: prefer user table sorting instead default presetted settings

## 1.51.2

### Patch Changes

- 5dc0a70: disable default flag overriding in getColumns method

## 1.50.0

### Minor Changes

- fc75a16: - Added new `withStatus` flag for outputs and respective shortcuts
  - `BlockModel.done()` now returns platforma extended with `blockModelInfo` field

### Patch Changes

- Updated dependencies [fc75a16]
  - @milaboratories/pl-model-common@1.23.0
  - @milaboratories/ptabler-expression-js@1.1.9

## 1.49.0

### Minor Changes

- 88f33fa: Block model upgrade: subtitle, tags, and section badges

### Patch Changes

- Updated dependencies [88f33fa]
  - @milaboratories/pl-model-common@1.22.0
  - @milaboratories/ptabler-expression-js@1.1.8

## 1.48.14

### Patch Changes

- d6856e2: reexport functions

## 1.48.13

### Patch Changes

- 72bb768: separate logic for aggregating columns for graphics

## 1.48.12

### Patch Changes

- 8abf3c6: fix annotations problems

## 1.48.4

### Patch Changes

- 3e168c4: Remove extra filters from createPlDataTableV2

## 1.48.2

### Patch Changes

- @milaboratories/ptabler-expression-js@1.1.7

## 1.47.5

### Patch Changes

- 5deb79a: add linkers to column_collection
- Updated dependencies [5deb79a]
  - @milaboratories/pl-model-common@1.21.10
  - @milaboratories/ptabler-expression-js@1.1.6

## 1.46.0

### Minor Changes

- a81ce44: simplify pl autocomplete interface

## 1.45.45

### Patch Changes

- bf6fe49: Update advanced filters and types
- Updated dependencies [bf6fe49]
  - @milaboratories/pl-model-common@1.21.9
  - @milaboratories/ptabler-expression-js@1.1.5

## 1.45.42

### Patch Changes

- 2c07d5a: Return null instead of error when column not found
- Updated dependencies [2c07d5a]
  - @milaboratories/pl-model-common@1.21.8
  - @milaboratories/ptabler-expression-js@1.1.4

## 1.45.35

### Patch Changes

- d088e83: add pl-advanced-filter
- Updated dependencies [d088e83]
  - @milaboratories/pl-model-common@1.21.7
  - @milaboratories/ptabler-expression-js@1.1.3

## 1.45.30

### Patch Changes

- 17e5fe7: Get rid of circular reference
- Updated dependencies [17e5fe7]
  - @milaboratories/pl-model-common@1.21.6
  - @milaboratories/ptabler-expression-js@1.1.2

## 1.45.26

### Patch Changes

- 55b218b: PFrameDriver decomposed
- 5814e48: Small changes in sdk
- Updated dependencies [55b218b]
  - @milaboratories/pl-model-common@1.21.5
  - @milaboratories/ptabler-expression-js@1.1.1

## 1.45.23

### Patch Changes

- 6f67293: Correct annotations types

## 1.45.17

### Patch Changes

- 64cee78: Early check for columns readiness

## 1.45.0

### Minor Changes

- 3ef2381: Generelazation filters and annotations

### Patch Changes

- Updated dependencies [468b585]
- Updated dependencies [38da155]
- Updated dependencies [3ef2381]
  - @milaboratories/ptabler-expression-js@1.1.0
  - @milaboratories/pl-model-common@1.21.4

## 1.44.14

### Patch Changes

- 31a1ac2: Parquet unique keys

## 1.44.13

### Patch Changes

- fcdb249: Parquet support

## 1.44.8

### Patch Changes

- Updated dependencies [bb07805]
  - @milaboratories/pl-model-common@1.21.3

## 1.44.5

### Patch Changes

- Updated dependencies [d5a8713]
  - @milaboratories/pl-model-common@1.21.2

## 1.44.4

### Patch Changes

- Updated dependencies [e8adc3b]
  - @milaboratories/pl-model-common@1.21.1

## 1.44.1

### Patch Changes

- Updated dependencies [ef22c49]
- Updated dependencies [5ecb368]
  - @milaboratories/pl-model-common@1.21.0

## 1.43.29

### Patch Changes

- Updated dependencies [5d4774c]
  - @milaboratories/pl-model-common@1.20.1

## 1.43.21

### Patch Changes

- ed7a454: createPlDataTableV2 - update to migrate Table block

## 1.43.18

### Patch Changes

- 0a11758: fix columns filtering for createPFrameForGraphs

## 1.43.14

### Patch Changes

- Updated dependencies [916de57]
  - @milaboratories/pl-model-common@1.20.0

## 1.43.2

### Patch Changes

- Updated dependencies [662eee0]
  - @milaboratories/pl-model-common@1.19.19

## 1.43.0

### Minor Changes

- d60cc17: Added support for markup highlighting with multiple sequence columns, added initial support for phylogenetic trees, revamped the MSA data generation and layout

### Patch Changes

- Updated dependencies [49160c4]
  - @milaboratories/pl-model-common@1.19.18

## 1.42.51

### Patch Changes

- 6bc20d1: add hidden for graphs columns
- Updated dependencies [6bc20d1]
  - @milaboratories/pl-model-common@1.19.17

## 1.42.47

### Patch Changes

- 3d9638e: PFramesDriver run HTTP parquet server
- Updated dependencies [3d9638e]
  - @milaboratories/pl-model-common@1.19.16

## 1.42.46

### Patch Changes

- Updated dependencies [0ff2a1b]
  - @milaboratories/pl-error-like@1.12.5
  - @milaboratories/pl-model-common@1.19.15

## 1.42.36

### Patch Changes

- Updated dependencies [2a21be5]
  - @milaboratories/pl-model-common@1.19.14

## 1.42.35

### Patch Changes

- 27c258f: update createPFrameForGraphs

## 1.42.25

### Patch Changes

- c432f9a: createPlDataTableV2 fix

## 1.42.23

### Patch Changes

- b14b2fb: update dist builder
- Updated dependencies [b14b2fb]
  - @milaboratories/pl-model-common@1.19.11
  - @milaboratories/pl-error-like@1.12.4

## 1.42.22

### Patch Changes

- 8e45911: update sdk-model

## 1.42.20

### Patch Changes

- 3f93434: Packages configuration normalization
- Updated dependencies [3f93434]
  - @milaboratories/pl-error-like@1.12.3
  - @milaboratories/pl-model-common@1.19.8

## 1.42.16

### Patch Changes

- 4468f99: add composite linker columns
- Updated dependencies [4468f99]
  - @milaboratories/pl-model-common@1.19.6

## 1.42.15

### Patch Changes

- b8105fb: PFrames - Different public and internal types for ParquetDataInfo
- Updated dependencies [b8105fb]
  - @milaboratories/pl-model-common@1.19.4

## 1.42.10

### Patch Changes

- Updated dependencies [6d6c4ba]
  - @milaboratories/pl-model-common@1.19.3

## 1.42.8

### Patch Changes

- Updated dependencies [017a888]
  - @milaboratories/pl-model-common@1.19.2

## 1.42.4

### Patch Changes

- 636088d: Removed PValue type everywhere, use PTableValue for UI operations instead
- Updated dependencies [636088d]
- Updated dependencies [636088d]
  - @milaboratories/pl-model-common@1.19.1

## 1.42.1

### Patch Changes

- Updated dependencies [98b0ded]
  - @milaboratories/pl-model-common@1.19.0

## 1.42.0

### Patch Changes

- Updated dependencies [3271446]
  - @milaboratories/pl-model-common@1.18.0

## 1.41.6

### Patch Changes

- c29b40f: use uniq custom condition
  - @milaboratories/pl-model-common@1.17.0
  - @milaboratories/pl-error-like@1.12.2

## 1.41.4

### Patch Changes

- 41140f4: PlAgDataTableV2 - selection & focusRow updated

## 1.41.3

### Patch Changes

- d469422: Use package version from json

## 1.41.2

### Patch Changes

- 28b630f: update isLinkerColumn

## 1.41.1

### Patch Changes

- e48177a: Small fix (remove package self-reference)

## 1.41.0

### Minor Changes

- e7c0edb: Platforma API v2 (long pooling) + support v1 api in sdk

### Patch Changes

- Updated dependencies [e7c0edb]
  - @milaboratories/pl-model-common@1.17.0

## 1.40.6

### Patch Changes

- 9bb26ff: PlAgDataTableV2 - linker columns handling fix
- Updated dependencies [9bb26ff]
  - @milaboratories/pl-model-common@1.16.5

## 1.40.5

### Patch Changes

- 5e69d64: Add annotations components and model

## 1.40.1

### Patch Changes

- 890240e: PlAgDataTableV2 - support sorting and filtering by label column

## 1.40.0

### Minor Changes

- 30ce5da: MSA settings

## 1.39.18

### Patch Changes

- c12345a: createPFrameForGraphs can be used without block's columns
- c12345a: createPFrameForGraphs update
- Updated dependencies [c12345a]
  - @milaboratories/pl-model-common@1.16.4

## 1.39.8

### Patch Changes

- Updated dependencies [7be8a2b]
  - @milaboratories/pl-model-common@1.16.3

## 1.39.7

### Patch Changes

- Updated dependencies [dfb0086]
  - @milaboratories/pl-model-common@1.16.2

## 1.39.6

### Patch Changes

- d525c60: PFrames - support InSet filter
- Updated dependencies [d525c60]
  - @milaboratories/pl-model-common@1.16.1

## 1.39.0

### Minor Changes

- 3b46d33: Refactored block configuration model and introduced a feature flag system. This provides a more robust way to manage different block config versions and check for feature compatibility.
- 3b46d33: SDK and ML support for lazy retrieval of args and uiState by model outputs

### Patch Changes

- Updated dependencies [3b46d33]
  - @milaboratories/pl-model-common@1.16.0

## 1.38.0

### Minor Changes

- bd788f9: PlAgDataTable V1 removed, V2 significantly changed

### Patch Changes

- Updated dependencies [bd788f9]
  - @milaboratories/pl-model-common@1.15.9

## 1.37.18

### Patch Changes

- d60b0fe: Chore: fix linter errors

## 1.37.14

### Patch Changes

- Updated dependencies [8236387]
  - @milaboratories/pl-model-common@1.15.8

## 1.37.11

### Patch Changes

- 10e5841: createPlDataTableV2 - always add linker columns to join

## 1.37.2

### Patch Changes

- 37800c5: Public tools packages
- Updated dependencies [37800c5]
  - @milaboratories/pl-error-like@1.12.2
  - @milaboratories/pl-model-common@1.15.7

## 1.37.0

### Minor Changes

- 6ffe944: PlAgDataTableV2 - significant interface change

### Patch Changes

- 6ffe944: PlAgDataTableV2 refactoring
- 6ffe944: PlAgDataTable types fixed
- Updated dependencies [6ffe944]
- Updated dependencies [6ffe944]
  - @milaboratories/pl-model-common@1.15.6

## 1.34.10

### Patch Changes

- c570fd4: createPFrameForGraphs fix

## 1.34.8

### Patch Changes

- 23f719d: add createPFrameForGraphsDescription

## 1.34.0

### Minor Changes

- 35ce863: PlMultiSequenceAlignment improvements

## 1.33.17

### Patch Changes

- Updated dependencies [49cf7ee]
  - @milaboratories/pl-model-common@1.15.5

## 1.33.16

### Patch Changes

- 1c10475: fix createPFrameForGraphs

## 1.33.14

### Patch Changes

- Updated dependencies [61aa680]
  - @milaboratories/pl-model-common@1.15.4

## 1.33.10

### Patch Changes

- f0ea01c: createPFrameForGraphs fix

## 1.33.8

### Patch Changes

- Updated dependencies [f191f2a]
  - @milaboratories/pl-model-common@1.15.3

## 1.33.2

### Patch Changes

- 9b15f24: Possible fix for excessive CPU usage in createPFrameForGraphs

## 1.32.1

### Patch Changes

- 0f511ff: Support for logging from the block model

## 1.31.17

### Patch Changes

- 8bd34d1: add linker columns to createPFramesForGraph

## 1.31.16

### Patch Changes

- 1cbbd66: PFrame driver - accept range in calculateTableData
- Updated dependencies [1cbbd66]
  - @milaboratories/pl-model-common@1.15.2

## 1.31.15

### Patch Changes

- bf88576: Fix default filters behaviour on reload with empty filters

## 1.31.14

### Patch Changes

- e25600e: Temp fix for NA in axis values

## 1.31.6

### Patch Changes

- 89fd5d3: drivers: download: implement definitions in middle layer
- Updated dependencies [89fd5d3]
- Updated dependencies [7878cb5]
  - @milaboratories/pl-model-common@1.15.1

## 1.30.37

### Patch Changes

- 5d50fb1: PlMultiSequenceAlignment component

## 1.30.26

### Patch Changes

- 4b685d6: - forceTraceElements for deriveLabels
  - exclude option for multiple methods in anchoredId API

## 1.30.24

### Patch Changes

- b0b80af: - fix for label derivation with enough diversity solaly in labels
  - fallback behaviour for derive labels function
  - deduplication of columns in column collection
- Updated dependencies [b0b80af]
  - @milaboratories/pl-model-common@1.15.0

## 1.30.21

### Patch Changes

- ec15bb1: createPFrameForGraphs support for DataInfo<TreeNodeAccessor>
- Updated dependencies [94468e0]
  - @milaboratories/pl-model-common@1.14.1

## 1.30.11

### Patch Changes

- 8c3b22b: PlAgDataTable - Skip duplicating label columns

## 1.30.3

### Patch Changes

- d42b276: GetOptionsOpts refactoring: requireEnrichments -> refsWithEnrichments

## 1.30.0

### Minor Changes

- 01a558e: Explicit enrichment tracking in model and refs:
  - requireEnrichments flag added to PlRef
  - enriches lambda added to model builder
  - ctx.getOptions(...) now allows to create options with references requiring enrichments
  - helper methods to create PlRef's and to manipulate requireEnrichments flag

### Patch Changes

- Updated dependencies [01a558e]
  - @milaboratories/pl-model-common@1.14.0

## 1.29.22

### Patch Changes

- Updated dependencies [141aebc]
  - @milaboratories/pl-error-like@1.12.1
  - @milaboratories/pl-model-common@1.13.8

## 1.29.17

### Patch Changes

- 37b84a5: Fixes label column derivation logic in createPlDataTableV2

## 1.29.16

### Patch Changes

- e51c9bb: sdk/ui-vue: stop click propagation when clicking close button in pl-notification-alert component

## 1.29.14

### Patch Changes

- 6314f67: Minor adjustment of getUniquePartitionKeys signature
- 564e8d6: Better overloads for getUniquePartitionKeys

## 1.29.13

### Patch Changes

- 37e6f75: fix doubling columns in result
- Updated dependencies [f9bc9a8]
  - @milaboratories/pl-model-common@1.13.7

## 1.29.12

### Patch Changes

- 621e15a: PlAgDataTableV2 component (does not include hidden columns in join)
- Updated dependencies [621e15a]
  - @milaboratories/pl-model-common@1.13.6

## 1.29.2

### Patch Changes

- Updated dependencies [21233c2]
  - @milaboratories/pl-model-common@1.13.5

## 1.29.0

### Minor Changes

- fed27f0: Use axisKeys to retrive axis labels

## 1.28.4

### Patch Changes

- 8142f77: Fixes a bug potentially leading to infinite loop in deriveLabels

## 1.28.1

### Patch Changes

- 69bd963: Fixes cases where empty label can be derived by deriveLabels

## 1.28.0

### Minor Changes

- 43e1c65: Significant refactoring for anchored column APIs & PColumnCollection class isolation

### Patch Changes

- Updated dependencies [43e1c65]
  - @milaboratories/pl-model-common@1.13.4

## 1.27.17

### Patch Changes

- 11f6e3e: Added find labels for p-column axis method to result pool

## 1.27.10

### Patch Changes

- Updated dependencies [ff0f92c]
  - @milaboratories/pl-error-like@1.12.0
  - @milaboratories/pl-model-common@1.13.3

## 1.27.8

### Patch Changes

- Updated dependencies [962c620]
  - @milaboratories/pl-model-common@1.13.2

## 1.27.6

### Patch Changes

- Updated dependencies [2fc07ba]
  - @milaboratories/pl-model-common@1.13.1

## 1.26.0

### Minor Changes

- c57f609: ResultPool.getAnchoredPColumns with full suppport of column axis splitting & API for explicit PColumn Data.

### Patch Changes

- Updated dependencies [7c52bb5]
  - @milaboratories/pl-model-common@1.13.0

## 1.25.0

### Minor Changes

- 88cebeb: getCanonicalOptions API returning options with SUniversalPColumnId references (full support of Anchored Columns API)

### Patch Changes

- Updated dependencies [88cebeb]
  - @milaboratories/pl-model-common@1.12.0

## 1.24.11

### Patch Changes

- Updated dependencies [9e9a70f]
  - @milaboratories/pl-model-common@1.11.4

## 1.24.10

### Patch Changes

- 4812a12: apply eslint rules to the all "model" packages
- Updated dependencies [4812a12]
  - @milaboratories/pl-model-common@1.11.3

## 1.24.9

### Patch Changes

- 5f0fb1d: [sdk/ui-vue] PlAgDataTable hidden columns are shown as visible after selecting empty dataset
- Updated dependencies [5f0fb1d]
  - @milaboratories/pl-model-common@1.11.2

## 1.24.5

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
  - @milaboratories/pl-model-common@1.11.1

## 1.24.0

### Minor Changes

- b084260: Rename getAnchoredOptions to getCanonicalOptions that now returns branded options.

### Patch Changes

- Updated dependencies [b084260]
  - @milaboratories/pl-model-common@1.11.1

## 1.23.4

### Patch Changes

- 133e962: add difference to labels with different domains

## 1.23.0

### Minor Changes

- 1016b99: Introduced AnchoredIds and generateAnchoredColumnOptions utility method

### Patch Changes

- Updated dependencies [1016b99]
  - @milaboratories/pl-model-common@1.11.0

## 1.22.97

### Patch Changes

- 63c66c8: update createPFrameForGraphs

## 1.22.59

### Patch Changes

- Updated dependencies [819c13c]
  - @milaboratories/pl-model-common@1.10.6

## 1.22.18

### Patch Changes

- 388c9d2: add getProgressLogWithInfo to log driver
- Updated dependencies [388c9d2]
  - @milaboratories/pl-model-common@1.10.5

## 1.22.2

### Patch Changes

- ce558f9: add blob to url driver that decompress the folder and returns url to the blob
- b41709a: new driver: blob to url that unarchive things
- Updated dependencies [ce558f9]
- Updated dependencies [b41709a]
  - @milaboratories/pl-model-common@1.10.4

## 1.22.0

### Minor Changes

- c0d5856: Model lambda ctx now have activeArgs field, that can be used to retrieve arguments with which block was executed.

## 1.21.20

### Patch Changes

- Updated dependencies [32966e6]
  - @milaboratories/pl-model-common@1.10.3

## 1.21.10

### Patch Changes

- 9d8f87b: add createPFrameForGraphs

## 1.21.0

### Minor Changes

- 05c8c1c: Advanced createPlDataTable

## 1.20.27

### Patch Changes

- 079f50e: uiState in model rendering context now has no forced '| undefined' type mixed into user-provided UiState template parameter
- Updated dependencies [079f50e]
  - @milaboratories/pl-model-common@1.10.2

## 1.20.24

### Patch Changes

- 8043f5d: TreeNodeAccessor track resolve path

## 1.20.11

### Patch Changes

- ead0e68: Account for domain when calculating labels in createPlDataTable

## 1.20.6

### Patch Changes

- 8903a30: Dependency upgrade
- Updated dependencies [8903a30]
  - @milaboratories/pl-model-common@1.10.1

## 1.20.0

### Minor Changes

- 1c8631b: - PlAgDataTable: allow multiple columns sharing same heterogeneous axis
  - model: bugfix related to findLabels

## 1.19.0

### Minor Changes

- 4d9885b: pFrameDriver inline columns support

### Patch Changes

- Updated dependencies [4d9885b]
  - @milaboratories/pl-model-common@1.10.0

## 1.18.0

### Patch Changes

- Updated dependencies [6efea3d]
  - @milaboratories/pl-model-common@1.9.0

## 1.17.0

### Minor Changes

- b1a3abc: PlAgDataTable sheet change

## 1.15.4

### Patch Changes

- Updated dependencies [02feb1a]
  - @milaboratories/pl-model-common@1.8.1

## 1.14.1

### Patch Changes

- a886400: PlTableFilters redesign

## 1.14.0

### Patch Changes

- Updated dependencies [dfad2d0]
  - @milaboratories/pl-model-common@1.8.0

## 1.13.15

### Patch Changes

- Updated dependencies [a5100ac]
  - @milaboratories/pl-model-common@1.7.0

## 1.13.5

### Patch Changes

- a071779: Improvement to deriveLabels (now exported) algorithm
- 6208826: Fix for createPlDataTable behaviour if some data is not yet ready.
- Updated dependencies [e0f0eed]
  - @milaboratories/pl-model-common@1.6.4

## 1.13.2

### Patch Changes

- Updated dependencies [6f56890]
  - @milaboratories/pl-model-common@1.6.3

## 1.13.0

### Minor Changes

- 3157ecd: - model: Default join used in `createPlDataTableSheet` is now a full join of data columns plus inner left join of labels
  - model: Added `getPColumnByRef` utility method in the result pool
  - model: Added `findLabels` method to get axis labels as map in the model
  - model: Added utility methods to get PColumn partition axes values in the model
  - ui/PlAgDataTable:
    - removed transitions from style
    - removed unused style.css
    - moved PlDataTableSheet to a model
    - renamed `{value, text}` to `{value, label}` in `PlDataTableSheet` options for consistency with other APIs (braking change)
    - fixed a bug with non-disappearing label column when the corresponding axis is used in the sheets

## 1.12.0

### Minor Changes

- b207f86: - automatic `Option` label derivation logic based on traces (`pl7.app/trace` annotation)

## 1.10.12

### Patch Changes

- ade3acf: PlTableFilters fixes

## 1.10.2

### Patch Changes

- 8187ba2: PlAgDataTable filters implementation

## 1.10.0

### Minor Changes

- b089273: - `resolve` method in tree accessor now assumes input field type by default
  - `parseResourceMap` helper method to parse maps of files or other entities returned from the workflow

## 1.9.0

### Minor Changes

- b04a78a: Major block config structure upgrade, simplifies future structure upgrades.
  New model features:
  - retentive outputs
  - calculated block `title`
  - initial `uiState`
  - new config lambda context methods:
    - `mapFields` and `allFieldsResolved` for tree node accessor
    - native `getDataByRef` and `getSpecByRef`

### Patch Changes

- Updated dependencies [b04a78a]
  - @milaboratories/pl-model-common@1.6.2

## 1.8.19

### Patch Changes

- 8f916f2: Support column show/hide in PlAgDataTable

## 1.8.0

### Minor Changes

- a5af4f2: Added findDataWithCompatibleSpec method for result pool

### Patch Changes

- Updated dependencies [a5af4f2]
  - @milaboratories/pl-model-common@1.6.1

## 1.7.53

### Patch Changes

- Updated dependencies [05751fa]
  - @milaboratories/pl-model-common@1.6.0

## 1.7.20

### Patch Changes

- Updated dependencies [612a9be]
  - @milaboratories/pl-model-common@1.5.2

## 1.7.16

### Patch Changes

- Updated dependencies [8e9424a]
  - @milaboratories/pl-model-common@1.5.1

## 1.7.9

### Patch Changes

- Updated dependencies [9dae9aa]
  - @milaboratories/pl-model-common@1.5.0

## 1.7.0

### Patch Changes

- Updated dependencies [66383b6]
  - @milaboratories/pl-model-common@1.4.0

## 1.6.0

### Patch Changes

- eb079e9: Support heterogeneous axes in PlAgDataTable
- Updated dependencies [eb079e9]
  - @milaboratories/pl-model-common@1.3.15

## 1.5.40

### Patch Changes

- 13013ee: PlAdDataTable auto-join label-columns
- Updated dependencies [13013ee]
  - @milaboratories/pl-model-common@1.3.14

## 1.2.32

### Patch Changes

- 892ef23: Fix bug with ref equals in resultPool.getSpecByRef

## 1.2.31

### Patch Changes

- 7812ae6: Improve result pool API

## 1.2.30

### Patch Changes

- 3c85025: getRawPlatformaInstance

## 1.2.29

### Patch Changes

- 164fc89: getEnvironmentValue for UI SDK

## 1.2.28

### Patch Changes

- 838493b: PlAgDataTable: fixed state type, display label-columns in place of labeled axes

## 1.2.27

### Patch Changes

- fa6d0f2: V2 Registry API
- 5eb6127: Default to 'Heavy' block type in BlockModel.create()
- 5f95b40: This fixes #29

## 1.2.26

### Patch Changes

- Updated dependencies [6d4cf3e]
  - @milaboratories/pl-model-common@1.3.13

## 1.2.25

### Patch Changes

- da1e029: add isolatedModules true to the root tsonfig
- Updated dependencies [da1e029]
  - @milaboratories/pl-model-common@1.3.12

## 1.2.24

### Patch Changes

- 0f3f25f: fallback "types", "main" and "module" in package.json
- Updated dependencies [0f3f25f]
  - @milaboratories/pl-model-common@1.3.11

## 1.2.23

### Patch Changes

- 244e3dc: Migration to vite-based build & downgrading lib packages to commonjs package.json type
- Updated dependencies [244e3dc]
  - @milaboratories/pl-model-common@1.3.10
