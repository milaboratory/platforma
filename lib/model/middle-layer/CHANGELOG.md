# @milaboratories/pl-model-middle-layer

## 1.42.0

### Minor Changes

- 2ac5e45: The project list, and the folder listing built from it, report the statuses of each project's blocks: `ProjectListEntry.blocksStatuses` counts the blocks whose production results are still running and those that failed, by the rule the project overview uses. The list tree reaches one level further, to each block's production results and nothing under them, and only on a backend that polls trees by delta (`treeChangedSince:v2`), where a finished result leaves the poll. Elsewhere `blocksStatuses` is absent and the tree is unchanged. `MiddleLayer.projectListTracksBlocksStatuses` tells which. A running block does not make the list unstable, so a reader waiting for a stable list still gets one.

  `PlTreeNodeAccessor.getIsReadyOrError` takes `stableIfNotReady`: a reader that reports readiness itself reads a resource still being computed without making its computable unstable.

  Field reads take `stableIfNotResolved`: a field that exists but holds neither a value nor an error yet does not make the computable unstable. The project list reads a block's production results with it, since a run in progress leaves its context field unresolved.

## 1.41.10

### Patch Changes

- Updated dependencies [1b694d3]
- Updated dependencies [91c209e]
- Updated dependencies [5b20b58]
- Updated dependencies [6f19e97]
  - @milaboratories/pl-model-common@1.63.0

## 1.41.9

### Patch Changes

- Updated dependencies [6f45dc7]
  - @milaboratories/pl-model-common@1.62.0

## 1.41.8

### Patch Changes

- Updated dependencies [5a0d26a]
  - @milaboratories/pl-model-common@1.61.2

## 1.41.7

### Patch Changes

- Updated dependencies [3232c73]
  - @milaboratories/helpers@1.15.0
  - @milaboratories/pl-model-common@1.61.1

## 1.41.6

### Patch Changes

- Updated dependencies [bf22672]
  - @milaboratories/pl-model-common@1.61.0

## 1.41.5

### Patch Changes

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

## 1.41.4

### Patch Changes

- Updated dependencies [6829a2c]
  - @milaboratories/pl-model-common@1.60.0

## 1.41.3

### Patch Changes

- Updated dependencies [0f8e73f]
  - @milaboratories/pl-model-common@1.59.0

## 1.41.2

### Patch Changes

- Updated dependencies [a8e8cbd]
  - @milaboratories/pl-model-common@1.58.0

## 1.41.1

### Patch Changes

- Updated dependencies [067b04b]
  - @milaboratories/pl-model-common@1.57.0

## 1.41.0

### Minor Changes

- 26adc15: `BlockStatusSummary.usage`: the peak CPU and RAM of the block's jobs and what they were granted, summed over the runner's `exec/telemetry` readings. Absent until a job reports; only the k8s runner does.

## 1.40.0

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

## 1.39.0

### Minor Changes

- 1bea6a2: Add `watchBlockStatusTree`: the live action-context tree of a block run with per-context state, readings and subtree counters plus the heaviest branches, built from the same per-context folds as the summary. A context's children are present only while it is expanded via `setBlockStatusTreeExpanded`.

## 1.38.0

### Minor Changes

- 9aea514: `Project.watchBlockStatus()` folds a block's action-context tree into a live `BlockStatusSummary`, with the run's jobs counted per state as the backend reports it, one computable per context so a report re-reads only its own context, and the project tree prunes the action-context fields. `PlTreeNodeAccessor` gains `listKeyValuesAsString(prefix)` and `listFields()`.

### Patch Changes

- Updated dependencies [9aea514]
  - @milaboratories/pl-model-common@1.55.2

## 1.37.0

### Minor Changes

- 82dd041: Rename `InstanceStats.availability` to `status` (type `InstanceStatsStatus`), and its "read" value to "ok".

## 1.36.0

### Minor Changes

- efac5cc: `MiddleLayer.instanceStats` reads the backend's instance statistics context (allocated CPU, RAM, GPUs and GPU memory out of capacity, running and queued jobs) every 10s, only when the backend advertises `instanceStats:v1`. `PlClient.listSharedResourcesByType` lists the resources of a type shared with the user.

### Patch Changes

- b278e85: Build on windows, iter 1. Technical release
- Updated dependencies [b278e85]
  - @milaboratories/pl-model-common@1.55.1
  - @milaboratories/helpers@1.14.7

## 1.35.0

### Minor Changes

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

## 1.34.6

### Patch Changes

- Updated dependencies [9cff344]
  - @milaboratories/pl-model-common@1.54.2

## 1.34.5

### Patch Changes

- Updated dependencies [4cc1e4e]
  - @milaboratories/helpers@1.14.6
  - @milaboratories/pl-model-common@1.54.1

## 1.34.4

### Patch Changes

- Updated dependencies [bb4e8d4]
  - @milaboratories/pl-model-common@1.54.0

## 1.34.3

### Patch Changes

- 5d27046: Stop building the block storage debug view in the project overview and the block state. It evaluated the model bundle of every Model API v2 block in a new QuickJS VM on each overview update, which blocked the middle layer for about 3 s per edit in a 36-block project. `storageDebugView` is now deprecated and left undefined; debug tools read `blockStorage`.

## 1.34.2

### Patch Changes

- Updated dependencies [de59755]
  - @milaboratories/pl-model-common@1.53.0

## 1.34.1

### Patch Changes

- Updated dependencies [f4567dd]
  - @milaboratories/pl-model-common@1.52.0

## 1.34.0

### Minor Changes

- 61aefa1: Names are unique per kind inside a folder: a folder, a project and a template beside each other may share a name, while two folders, two projects or two templates still may not. `foldersSiblingNames` takes an optional `{ kind }` to list the names of one kind only (without it, it lists every kind, as before), the `duplicate-name` violation names the kind, and a refused name says which kind already carries it (`A folder named "X" is already here.`).

## 1.33.0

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

### Patch Changes

- Updated dependencies [cadf144]
  - @milaboratories/pl-model-common@1.51.0

## 1.32.2

### Patch Changes

- Updated dependencies [3716dcb]
  - @milaboratories/pl-model-common@1.50.0

## 1.32.1

### Patch Changes

- Updated dependencies [e8f26d6]
  - @milaboratories/pl-model-common@1.49.0

## 1.32.0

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
  - @milaboratories/helpers@1.14.5

## 1.31.0

### Minor Changes

- da11734: Remove the `PFrameInternal.PFrameWasm*` interfaces and `EvaluateQueryResponse`

  `PFrameWasmAPIV2`–`V5` and `PFrameWasmV2`–`V4` described the spec-plane WASM surface. The
  SDK used these interfaces to work with the pframes version that a host shipped. The SDK
  negotiated that version across a package boundary that had its own version. That boundary
  is now gone. The implementation is in `@milaboratories/pf-spec`, and the two packages
  release together. Use the `PFrame` type from that package instead.

  Four of the seven interfaces had no consumers.

  This change also removes `EvaluateQueryResponse`, because it is a duplicate.
  `@milaboratories/pl-model-common` already declares an identical type for the
  `PFrameSpecDriver` contract.

  `LegacyQuery` moves to `@milaboratories/pf-spec`, next to the method that accepts it.

### Patch Changes

- @milaboratories/pl-model-common@1.47.3
- @milaboratories/helpers@1.14.5

## 1.30.15

### Patch Changes

- Updated dependencies [4ac0df5]
  - @milaboratories/pl-model-common@1.47.3

## 1.30.14

### Patch Changes

- 27600c3: Escape including label columns for non primary columns
- Updated dependencies [27600c3]
  - @milaboratories/pl-model-common@1.47.2
  - @milaboratories/helpers@1.14.5

## 1.30.13

### Patch Changes

- Updated dependencies [3314d0c]
  - @milaboratories/helpers@1.14.4
  - @milaboratories/pl-model-common@1.47.1

## 1.30.12

### Patch Changes

- Updated dependencies [881d6ba]
  - @milaboratories/pl-model-common@1.47.0

## 1.30.11

### Patch Changes

- Updated dependencies [c07d2bb]
  - @milaboratories/helpers@1.14.3
  - @milaboratories/pl-model-common@1.46.4

## 1.30.10

### Patch Changes

- Updated dependencies [3df748f]
  - @milaboratories/pl-model-common@1.46.3

## 1.30.9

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

  - @milaboratories/pl-model-common@1.46.2
  - @milaboratories/helpers@1.14.2

## 1.30.8

### Patch Changes

- 3a4036d: Bump `@milaboratories/pframes-rs-*` to 1.1.52, which now populates `bytesMissed` in the serv cache counters. Make `bytesMissed` required on `CacheCounters` accordingly.

## 1.30.7

### Patch Changes

- b863d05: Add `bytesMissed` to cache counters: bytes requested by clients that were not cached, for measuring read-ahead amplification against `bytesFetched`.
- Updated dependencies [2760ae1]
  - @milaboratories/pl-model-common@1.46.2

## 1.30.6

### Patch Changes

- 508fdcb: Adopt PFrames 1.1.46: bump `@milaboratories/pframes-rs-{node,wasip2,wasm}` to 1.1.46 and migrate the pf-driver to the new internal interfaces (`PFrameFactoryV9` / `PFrameV18` / `PTableV12`). `PTable.export` now takes `headers` as an ordered `[unifiedColumnIndex, headerName][]` list inside `ops` instead of a `Record<number, string>` map. The superseded `PFrameFactoryV8`, `PFrameV17`, `PTableV11`, and `PFrameReadAPIV14` interfaces are removed.

## 1.30.5

### Patch Changes

- 48f8210: Add the caching object store contract to `PFrameInternal`: `CacheConfig`, `CacheCounters`, `CacheMetrics`, `CachingObjectStore`, `CachingObjectStoreOptions`, and `HttpHelpers.createCachingObjectStore`. These declare the type surface for a persistent byte-range cache that wraps an upstream `ObjectStore` and exposes metrics/reset/disposal; the runtime implementation lands in `@milaboratories/pframes-rs-node`. The reserved caching slot is dropped from `RequestHandlerOptions` — caching is composed by wrapping the store before it reaches the request handler.

  Wire `getCacheMetrics()` / `resetCache()` through the driver: declared on `AbstractInternalPFrameDriver` alongside `pprofDump`, added to the internal `RemoteBlobProvider` interface, and delegated from `AbstractPFrameDriver` to its remote blob provider. Until the cache is wired into the parquet object store, both the production and test-double providers return `null` metrics and treat reset as a no-op.

## 1.30.4

### Patch Changes

- Updated dependencies [958289c]
  - @milaboratories/pl-model-common@1.46.1

## 1.30.3

### Patch Changes

- f7c21df: PFrames internal API: add self-contained `PFrameV18` and `PFrameFactoryV9` node interfaces that wire the V15 read side into the combined frame/factory surface. `PFrameV18` combines `PFrameFactoryAPIV6` with `PFrameReadAPIV15` (whose tables' `export` takes an ordered `[columnIndex, headerName][]` list); `PFrameFactoryV9.createPFrame` returns `PFrameV18`. They supersede `PFrameV17` / `PFrameFactoryV8` and will replace them once the new PFrames build is adopted.

## 1.30.2

### Patch Changes

- 51c4c8e: PFrames internal API: add self-contained Vx+1 interfaces that supersede the current ones and will replace them once the new PFrames build is adopted.

  - wasm: `PFrameWasmAPIV5` factory and `PFrameWasmV4` per-frame interface. `PFrameWasmV4` adds `getColumn(columnId)` for O(1) single-column lookup by id; both `getColumn` and `listColumns` return `PColumnIdAndSpec` (the new interfaces drop `PColumnInfo`).
  - node: `PFrameReadAPIV15` read interface and `PTableV12` table view. `PTableV12.export` moves `headers` into `ops` as an ordered `[columnIndex, headerName][]` list instead of a positional `Record<number, string>` map.

## 1.30.1

### Patch Changes

- d314bbb: PFrames update: adopt self-contained datainfo (V6/V17/V8) interfaces and drop the superseded V5/V16/V7 ones.

## 1.30.0

### Minor Changes

- 5eb93c5: Declare self-contained PFrame data info interfaces (V6/V17/V8). Adds
  `PColumnValueTypeSpec` (single-column `{ axes, column }`), `DataInfoV2`
  (self-contained data info with an embedded `typeSpec`), `AddColumnEntryV2`,
  `PFrameFactoryAPIV6`, `PFrameV17`, and `PFrameFactoryV8`. The legacy plural
  type info is preserved as `ValueTypeSpec` for the existing `AddColumnEntry`.
  Additive only — V5/V16/V7 are unchanged.

## 1.29.2

### Patch Changes

- Updated dependencies [60b13d1]
  - @milaboratories/pl-model-common@1.46.0

## 1.29.1

### Patch Changes

- c9dccff: Bump `@milaboratories/pframes-rs-*` to 1.1.42 and migrate the PFrame driver to the `PTableV11` / `PFrameReadAPIV14` / `PFrameV16` / `PFrameFactoryV7` interface family.

  `exportPTable` now honours `columnIndices`: it builds a unified column-index → header-name map and passes it to `PTableV11.export`, which both selects the columns to export and names them (emitted in ascending index order). The superseded `PTableV10` / `PFrameReadAPIV13` / `PFrameV15` / `PFrameFactoryV6` interfaces are removed.

## 1.29.0

### Minor Changes

- b0c2b5f: Add `PFrameDriver.exportPTable(handle, { path, columnIndices })` — exports the table to a file natively via `PTableV10.export`, selecting the format from the `path` extension (`csv`/`tsv`/`parquet`/`xlsx`). `columnIndices` selects the columns to export; column headers are derived on the driver side from each field's label annotation (falling back to its spec name), the same way `writePTableToFs` builds CSV/TSV headers. For `xlsx`, the driver checks the table shape and rejects exports whose data rows exceed the 1,000,000-row per-sheet limit (below Excel's hard cap of 1,048,576). The driver currently voids `columnIndices` and exports the full table — it will be honoured once the `PTableV11` native update lands.

  Add the next PFrames addon interface version — `PFrameFactoryV7` / `PFrameV16` / `PFrameReadAPIV14` / `PTableV11` — where `PTableV11.export` takes `headers` as a `Record<number, string>` (unified column index → header name) that both selects the columns to export (its keys) and names them (its values), instead of a positional `string[]`. The current `V6`/`V15`/`V13`/`V10` surface is unchanged and still used by the driver; the new version is defined ahead of its PFrames implementation, after which the monorepo will migrate and drop the old one.

  `PlAgCsvExporter` no longer hardcodes the output format — it offers the available formats as save-dialog file-type filters and derives the format from the chosen path. When the runtime advertises `exportPTable` it exports the visible table handle directly (`csv`/`tsv`/`parquet`/`xlsx`, no gzip); otherwise it falls back to `writePTableToFs` (`csv`/`tsv`, plain or gzip-compressed depending on the chosen `.gz` extension).

### Patch Changes

- Updated dependencies [b0c2b5f]
  - @milaboratories/pl-model-common@1.45.0

## 1.28.0

### Minor Changes

- fbff717: Switch the PFrames addon surface to the `PFrameFactoryV6`/`PFrameV15`/`PTableV10` interface (`@milaboratories/pframes-rs-*` bumped to `1.1.41`) and drop the superseded `PFrameFactoryV5`/`PFrameV14`/`PFrameReadAPIV12`/`PTableV9` declarations.

  Add `PFrameDriver.exportPTable(handle, path)` to the driver surface and wire it through the service bridge. The method is a placeholder that always rejects with "not implemented" — the native export implementation will be added separately.

### Patch Changes

- Updated dependencies [fbff717]
  - @milaboratories/pl-model-common@1.44.0

## 1.27.0

### Minor Changes

- d2d7fe5: Declare next-generation PFrame addon interfaces (`PTableV10`, `PFrameReadAPIV13`, `PFrameV15`, `PFrameFactoryV6`). `PTableV10` adds an `export(path, headers, ops?)` method that streams the full, sorted table to a file, selecting the output format from the file extension (`csv`/`tsv`/`parquet`/`xlsx`). The new interfaces are fully self-contained and do not reference the V9-era interfaces (`PTableV9`, `PFrameReadAPIV12`, `PFrameV14`, `PFrameFactoryV5`), which will be removed once the published addon implements the new surface.

## 1.26.0

### Minor Changes

- 98092a6: Migrate pf-driver to the pframes-rs 1.1.38 V5 addon surface.

  - Bump `@milaboratories/pframes-rs-{node,wasip2,wasm}` to `1.1.38`.
  - `pf-driver` switches off the V4 addon API: `createTableV2({ tableSpec, dataQuery })` → `createTable(dataQuery)`, the per-column `addColumnSpec`/`setColumnData` loop → a single bulk `addColumns(...)`, and `getUniqueValues` now sends pre-resolved indices (`UniqueValuesRequestV2`) — axis indices via `expandAxes` + `findTableColumn`, filters via WASM-spec's stateless `rewriteLegacyFilters`. `params.tableSpec` is retained on the JS-side cache only.
  - `pl-model-middle-layer` drops the obsolete V4-era `PFrameInternal` interfaces (`PFrameFactoryAPIV4`, `PFrameReadAPIV11`, `PTableV8`, `PFrameV13`, `PFrameFactoryV4`); the published addon now implements `PFrameV14`/`PFrameFactoryV5`.
  - `pf-spec-driver` / `pl-model-common` expose `rewriteLegacyFilters` on `PFrameSpecDriver` (wired through the service registry and workflow VM bridge).

### Patch Changes

- Updated dependencies [98092a6]
  - @milaboratories/pl-model-common@1.43.0

## 1.25.0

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

## 1.24.0

### Minor Changes

- 7a8aeea: PFrame internal API: add `PFrameWasmAPIV4` — a self-contained WASM-spec factory that adds a stateless `rewriteLegacyFilters`, which upgrades selector-based legacy record filters into index-based data-layer boolean expressions for a given unified table spec (usable both for `getUniqueValues` and for composing a `filter` over a `table` query node). Also drop the `V2` suffix from the data-side create method on the (unreleased) `PFrameReadAPIV12`: `createTableV2` → `createTable`.

## 1.23.0

### Minor Changes

- a5bc059: PFrames PTableV9: remove `filter` / `sort` methods from the interface.

  `PTableV9` previously declared `filter(tableId, request: PTableRecordFilter[])`
  and `sort(tableId, request: PTableSorting[])`, both taking spec-based
  selectors. Implementing those would force `pframes-rs-node` to either keep
  a JS-side spec→data adapter or retain `pframes_rs_spec` in its exec crate
  purely to translate filter / sort selectors — defeating the broader effort
  to push selector resolution to the caller side via WASM-spec.

  The cleaner cut, made now while `V9` is still pre-adoption: drop the two
  methods. Callers compose filtering and sorting into the input `DataQuery`
  of the next `createTableV2` call (via `QueryData::Filter` / `Sort` over a
  `QueryData::Table` leaf) — exactly the same vocabulary already used by
  `getUniqueValues` V2.

  No production caller depends on `V9.filter` / `.sort` yet (the interface
  shipped with PR #1658 but hasn't been adopted). `PTableV8` retains both
  methods unchanged.

## 1.22.0

### Minor Changes

- d9ede09: Decouple Zod from TypeScript types in the block-meta / block-tools-v2 layer:

  - Domain types in `pl-model-middle-layer/block_meta` are now canonical TS
    declarations (with a single `Content` discriminated-union as the source of
    truth for content shapes). Schemas that survive are pegged to TS types via
    `satisfies z.ZodType<T>`; transform-bearing boundary schemas use
    `satisfies z.ZodType<T, z.ZodTypeDef, any>`.
  - The `Workflow<>` and `BlockComponents<>` Zod factories in
    `pl-model-middle-layer` are replaced by plain TS generics (`Workflow<T>`,
    `BlockComponents<W, U>`) plus a concrete `BlockComponentsDescriptionRaw`
    boundary schema with a normalizing `string → {type:"workflow-v1", main:...}`
    coercion for `package.json` authoring.
  - In `@platforma-sdk/block-tools/v2`, every `.transform(...)`/`.pipe(...)`
    pipeline becomes a named async function: `resolveBlockPackDescription`,
    `consolidateBlockPackDescription`, `embedBlockPackMetaAbsoluteBase64`,
    `embedBlockPackMetaAbsoluteBytes`, `embedBlockPackMetaBytes`,
    `blockComponentsManifestToAbsoluteUrl`, `addRelativePathPrefix`,
    `parseGlobalOverviewReg`. The unused `BlockDescriptionToExplicitBinaryBytes`,
    `GlobalOverviewToExplicitBinaryBytes`, `GlobalOverviewToExplicitBinaryBase64`
    Zod factories are deleted.
  - The `BlockComponentsAbsoluteUrl` Zod factory that lived in
    `pl-model-middle-layer/block_components.ts` (input: `ContentRelativeBinary`)
    is removed — it was unreachable from any caller. The block-tools variant
    is replaced by `blockComponentsManifestToAbsoluteUrl(manifest, prefix)`.

  All exported TS type names and shapes are preserved; downstream consumers
  (`@milaboratories/pl-middle-layer`, blocks) keep compiling without source
  changes beyond the `@platforma-sdk/block-tools` import-name updates already
  applied in this PR.

## 1.21.0

### Minor Changes

- 62e11be: Prepare pf-driver for the next pframes-rs-node addon revision.

  - Declare V5 addon interfaces (`PFrameFactoryAPIV5`, `PTableV9`,
    `PFrameReadAPIV12`, `PFrameV14`, `PFrameFactoryV5`) alongside the V4
    ones so the next addon publish has a concrete TS contract to
    implement. The current V4 surface is unchanged.
  - Cache the WASM-spec frame on `PFrameHolder` and route
    `driver.findColumns`, `getColumnSpec`, `listColumns` through it
    instead of round-tripping through the addon. `getColumnSpec` and
    `listColumns` now return only value-typed columns — the queryable
    subset that exec can plan against.
  - Lower V1 `createPTable` inputs via WASM-spec at construction time
    and unify the def shape: `FullPTableDef` is now flat
    `{ pFrameHandle, tableSpec, dataQuery }` for both V1 and V2 entry
    points. The recursive sort/filter peeling in `createNewResourceV1`
    is dropped; the existing `createTableV2` path materialises the
    lowered query end-to-end.
  - Switch the `driver.getSpec` PTable read to a JS-side lookup from the
    cached def — no addon roundtrip.

  After this PR every existing V4 addon call still works; pf-driver
  just stops needing several of them. The remaining cutover (drop V4
  interface declarations, switch to V5 addon calls, send pre-resolved
  indices for `getUniqueValues`, bulk `addColumns`) lands in a follow-up
  once the addon publishes V5.

## 1.20.0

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

## 1.19.4

### Patch Changes

- Updated dependencies [2b928af]
  - @milaboratories/pl-model-common@1.42.0

## 1.19.3

### Patch Changes

- Updated dependencies [641c845]
  - @milaboratories/pl-model-common@1.41.2

## 1.19.2

### Patch Changes

- Updated dependencies [6bac267]
  - @milaboratories/helpers@1.14.2
  - @milaboratories/pl-model-common@1.41.1

## 1.19.1

### Patch Changes

- Updated dependencies [cb9e0ba]
  - @milaboratories/pl-model-common@1.41.0

## 1.19.0

### Minor Changes

- 72a9e61: Support signatures tracking and strict security mode of backend

### Patch Changes

- Updated dependencies [72a9e61]
  - @milaboratories/pl-model-common@1.40.0
  - @milaboratories/helpers@1.14.1

## 1.18.10

### Patch Changes

- Updated dependencies [731ab44]
  - @milaboratories/pl-model-common@1.39.0

## 1.18.9

### Patch Changes

- Updated dependencies [6369956]
  - @milaboratories/pl-model-common@1.38.0

## 1.18.8

### Patch Changes

- Updated dependencies [a40505e]
  - @milaboratories/pl-model-common@1.37.0

## 1.18.7

### Patch Changes

- @milaboratories/pl-model-common@1.36.2

## 1.18.6

### Patch Changes

- Updated dependencies [e5596f5]
  - @milaboratories/pl-model-common@1.36.1

## 1.18.5

### Patch Changes

- Updated dependencies [5420fea]
- Updated dependencies [5420fea]
- Updated dependencies [5420fea]
  - @milaboratories/pl-model-common@1.36.0

## 1.18.4

### Patch Changes

- Updated dependencies [10eec21]
  - @milaboratories/pl-model-common@1.35.0

## 1.18.3

### Patch Changes

- Updated dependencies [a2304be]
  - @milaboratories/pl-model-common@1.34.1

## 1.18.2

### Patch Changes

- Updated dependencies [8eb112a]
- Updated dependencies [8eb112a]
  - @milaboratories/pl-model-common@1.34.0

## 1.18.1

### Patch Changes

- Updated dependencies [1411dea]
  - @milaboratories/pl-model-common@1.33.0

## 1.18.0

### Minor Changes

- 49485fd: Correct `PFrameWasmV3` shape:

  - Move `buildQuery` from the per-frame interface to the API factory
    (`PFrameWasmAPIV3`). It is pure over its input and does not consult
    frame state, so it should not require a frame instance.
  - Add the missing `listColumns(): PColumnInfo[]` on the per-frame
    interface, mirroring `PFrameReadApi.listColumns` on the data layer.

  `PFrameWasmV2` / `PFrameWasmAPIV2` are kept as legacy shims until the V3
  surface is implemented on the pframes-rs side and `pframes-rs-wasm`
  stops returning V2 from its top-level exports.

  Requires a matching `pframes-rs-wasm` release that exposes `buildQuery`
  as a top-level export and `listColumns` on the frame resource.

### Patch Changes

- Updated dependencies [49485fd]
  - @milaboratories/pl-model-common@1.32.1

## 1.17.0

### Minor Changes

- 436d4a9: Add LinkerJoin query node (spec + data layers) mirroring OuterJoin's shape,
  with a specialized linker sub-struct and a non-empty array of secondary join
  entries. Introduces `PFrameWasmV3` adding `buildQuery`: a pure spec-layer
  assembler that turns a terminal column plus an ordered path of wrapping
  steps (linker hops, filter joins) into a ready-to-compose
  `SpecQueryJoinEntry`. Extends `DiscoverColumnsStepInfo` with a `filter`
  variant and adds `BuildQueryInput` in `pl-model-common`. V2 interfaces
  remain as legacy shims pointing to V3 and will be removed in a future
  PFrames update.

### Patch Changes

- Updated dependencies [436d4a9]
  - @milaboratories/pl-model-common@1.32.0

## 1.16.4

### Patch Changes

- Updated dependencies [9c3b6c2]
  - @milaboratories/pl-model-common@1.31.2

## 1.16.3

### Patch Changes

- Updated dependencies [6dc9e0d]
  - @milaboratories/helpers@1.14.1
  - @milaboratories/pl-model-common@1.31.1

## 1.16.2

### Patch Changes

- Updated dependencies [5becf87]
  - @milaboratories/pl-model-common@1.31.0

## 1.16.1

### Patch Changes

- Updated dependencies [74a2ffa]
  - @milaboratories/pl-model-common@1.30.0

## 1.16.0

### Minor Changes

- cfee265: Drop V1 DiscoverColumnsRequest/PFrameWasm/PFrameWasmAPI, adopt V2 interfaces; update DiscoverColumnsRequest in common with includeColumns/excludeColumns/maxHops fields; extract SpecDriver into @milaboratories/pf-spec-driver package; rename specFrameDispose to disposeSpecFrame for API consistency

### Patch Changes

- Updated dependencies [cfee265]
  - @milaboratories/pl-model-common@1.29.0

## 1.15.0

### Minor Changes

- e1d62fe: Add V2 discover columns WASM interface: PFrameWasmV2/PFrameWasmAPIV2 with separate include/exclude column filters, maxHops parameter, linker path traversal in response hits, and DiscoverColumnsLinkerStep/StepInfo types

### Patch Changes

- Updated dependencies [e1d62fe]
  - @milaboratories/pl-model-common@1.28.0

## 1.14.0

### Minor Changes

- d59f5fe: New collection columns implementation

### Patch Changes

- Updated dependencies [d59f5fe]
  - @milaboratories/pl-model-common@1.27.0
  - @milaboratories/helpers@1.14.0

## 1.13.1

### Patch Changes

- Updated dependencies [227002e]
  - @milaboratories/pl-model-common@1.26.1
  - @platforma-sdk/model@1.59.3

## 1.13.0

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
  - @platforma-sdk/model@1.59.0

## 1.12.12

### Patch Changes

- Updated dependencies [15959f8]
  - @milaboratories/pl-model-common@1.25.3
  - @platforma-sdk/model@1.58.22

## 1.12.11

### Patch Changes

- Updated dependencies [a93de45]
  - @platforma-sdk/model@1.58.19

## 1.12.10

### Patch Changes

- 79156bc: fix dense axis
- Updated dependencies [79156bc]
  - @milaboratories/pl-model-common@1.25.2
  - @platforma-sdk/model@1.58.11

## 1.12.9

### Patch Changes

- Updated dependencies [4d83b3c]
  - @platforma-sdk/model@1.58.9

## 1.12.8

### Patch Changes

- Updated dependencies [c2d9319]
  - @platforma-sdk/model@1.58.5

## 1.12.7

### Patch Changes

- Updated dependencies [327444c]
  - @platforma-sdk/model@1.58.3

## 1.12.6

### Patch Changes

- Updated dependencies [523a59f]
  - @milaboratories/pl-model-common@1.25.1
  - @platforma-sdk/model@1.58.2

## 1.12.5

### Patch Changes

- Updated dependencies [d318a76]
  - @platforma-sdk/model@1.58.1

## 1.12.4

### Patch Changes

- Updated dependencies [b5d19c6]
  - @platforma-sdk/model@1.58.0

## 1.12.3

### Patch Changes

- Updated dependencies [6ba4c69]
  - @platforma-sdk/model@1.57.2

## 1.12.2

### Patch Changes

- Updated dependencies [8baa2b3]
  - @platforma-sdk/model@1.57.0

## 1.12.1

### Patch Changes

- Updated dependencies [f2daf69]
  - @platforma-sdk/model@1.56.0

## 1.12.0

### Minor Changes

- 2ad9783: Add `findTableColumn` method to `PFrameWasmAPI` interface

## 1.11.14

### Patch Changes

- Updated dependencies [01d0b52]
  - @milaboratories/pl-model-common@1.25.0
  - @platforma-sdk/model@1.55.0

## 1.11.13

### Patch Changes

- Updated dependencies [cb28fde]
  - @milaboratories/pl-model-common@1.24.11
  - @platforma-sdk/model@1.54.13

## 1.11.12

### Patch Changes

- Updated dependencies [866a323]
  - @milaboratories/pl-model-common@1.24.10
  - @platforma-sdk/model@1.54.10

## 1.11.11

### Patch Changes

- Updated dependencies [a3659cd]
  - @milaboratories/pl-model-common@1.24.9
  - @platforma-sdk/model@1.54.9

## 1.11.10

### Patch Changes

- Updated dependencies [4f04561]
  - @milaboratories/pl-model-common@1.24.8
  - @platforma-sdk/model@1.54.8

## 1.11.9

### Patch Changes

- 0ae1854: createPTableV2 + Advanced filter in AgTable
- Updated dependencies [0ae1854]
  - @milaboratories/pl-model-common@1.24.7
  - @platforma-sdk/model@1.54.7

## 1.11.8

### Patch Changes

- 6689b53: PFrameReadAPIV11 fix type

## 1.11.7

### Patch Changes

- c620234: remove unused packages
- Updated dependencies [c620234]
  - @platforma-sdk/model@1.53.15
  - @milaboratories/pl-model-common@1.24.6

## 1.11.6

### Patch Changes

- a6ea24f: silent ci tests
- Updated dependencies [a6ea24f]
  - @milaboratories/pl-model-common@1.24.5
  - @platforma-sdk/model@1.53.14

## 1.11.5

### Patch Changes

- f89a883: full integration oxc
- Updated dependencies [f89a883]
  - @milaboratories/pl-model-common@1.24.4
  - @platforma-sdk/model@1.53.13

## 1.11.4

### Patch Changes

- 77db818: Rename joinEntry to dataQuery in WASM API

## 1.11.3

### Patch Changes

- Updated dependencies [209554d]
  - @platforma-sdk/model@1.53.11

## 1.11.2

### Patch Changes

- Updated dependencies [d963d19]
  - @platforma-sdk/model@1.53.10

## 1.11.1

### Patch Changes

- b069fbe: Update createTableByDataQuery to accept a structured request with tableSpec and joinEntry.

## 1.11.0

### Minor Changes

- 7cca3e8: Added WASM API definition

## 1.10.8

### Patch Changes

- db932b2: add changeset

## 1.10.7

### Patch Changes

- Updated dependencies [0099ff7]
  - @milaboratories/pl-model-common@1.24.3
  - @platforma-sdk/model@1.53.5

## 1.10.6

### Patch Changes

- Updated dependencies [4713838]
  - @milaboratories/pl-model-common@1.24.2
  - @platforma-sdk/model@1.53.4

## 1.10.5

### Patch Changes

- Updated dependencies [f459e5a]
  - @platforma-sdk/model@1.53.3

## 1.10.4

### Patch Changes

- Updated dependencies [57799dd]
  - @platforma-sdk/model@1.53.2

## 1.10.3

### Patch Changes

- a748b92: Updated the migrations for DataModel
- Updated dependencies [a748b92]
  - @platforma-sdk/model@1.53.1

## 1.10.2

### Patch Changes

- Updated dependencies [f819dfd]
- Updated dependencies [43b4247]
  - @milaboratories/pl-model-common@1.24.1
  - @platforma-sdk/model@1.53.0

## 1.10.1

### Patch Changes

- 48e8984: Removed **pl_storage_normalize, **pl_storage_getInfo changed to \_\_pl_storage_debugView
- Updated dependencies [48e8984]
  - @platforma-sdk/model@1.52.7

## 1.10.0

### Minor Changes

- 1694d1a: Platforma API v3

### Patch Changes

- Updated dependencies [1694d1a]
  - @milaboratories/pl-model-common@1.24.0

## 1.9.1

### Patch Changes

- Updated dependencies [fc75a16]
  - @milaboratories/pl-model-common@1.23.0

## 1.9.0

### Minor Changes

- 88f33fa: Block model upgrade: subtitle, tags, and section badges

### Patch Changes

- Updated dependencies [88f33fa]
  - @milaboratories/pl-model-common@1.22.0

## 1.8.45

### Patch Changes

- Updated dependencies [5deb79a]
  - @milaboratories/pl-model-common@1.21.10

## 1.8.44

### Patch Changes

- Updated dependencies [bf6fe49]
  - @milaboratories/pl-model-common@1.21.9

## 1.8.43

### Patch Changes

- 4bfd1a7: PFrames version bump

## 1.8.42

### Patch Changes

- 2c07d5a: Return null instead of error when column not found
- Updated dependencies [2c07d5a]
  - @milaboratories/pl-model-common@1.21.8

## 1.8.41

### Patch Changes

- Updated dependencies [d088e83]
  - @milaboratories/pl-model-common@1.21.7

## 1.8.40

### Patch Changes

- Updated dependencies [17e5fe7]
  - @milaboratories/pl-model-common@1.21.6

## 1.8.39

### Patch Changes

- 8996bed: Publish again, previous publish failed

## 1.8.38

### Patch Changes

- 6af87a6: Node json helpers moved, new type exports from PFrameDriverDouble

## 1.8.37

### Patch Changes

- c3ce3ce: Project cleanup: replaced destroyed flag with getter, made destroy() method never throw, and added graceful error handling during shutdown

## 1.8.36

### Patch Changes

- 55b218b: PFrameDriver decomposed
- Updated dependencies [55b218b]
  - @milaboratories/pl-model-common@1.21.5

## 1.8.35

### Patch Changes

- Updated dependencies [38da155]
  - @milaboratories/pl-model-common@1.21.4

## 1.8.34

### Patch Changes

- Updated dependencies [bb07805]
  - @milaboratories/pl-model-common@1.21.3

## 1.8.33

### Patch Changes

- Updated dependencies [d5a8713]
  - @milaboratories/pl-model-common@1.21.2

## 1.8.32

### Patch Changes

- Updated dependencies [e8adc3b]
  - @milaboratories/pl-model-common@1.21.1

## 1.8.31

### Patch Changes

- Updated dependencies [ef22c49]
- Updated dependencies [5ecb368]
  - @milaboratories/pl-model-common@1.21.0

## 1.8.30

### Patch Changes

- Updated dependencies [5d4774c]
  - @milaboratories/pl-model-common@1.20.1

## 1.8.29

### Patch Changes

- Updated dependencies [916de57]
  - @milaboratories/pl-model-common@1.20.0

## 1.8.28

### Patch Changes

- 0432c59: Server platforma info for backend and blocks

## 1.8.27

### Patch Changes

- fb57534: PFrames version bump

## 1.8.26

### Patch Changes

- 662eee0: PFrames - spec update to support artificialColumn join entry
- Updated dependencies [662eee0]
  - @milaboratories/pl-model-common@1.19.19

## 1.8.25

### Patch Changes

- Updated dependencies [49160c4]
  - @milaboratories/pl-model-common@1.19.18

## 1.8.24

### Patch Changes

- Updated dependencies [6bc20d1]
  - @milaboratories/pl-model-common@1.19.17

## 1.8.23

### Patch Changes

- 3d9638e: PFramesDriver run HTTP parquet server
- Updated dependencies [3d9638e]
  - @milaboratories/pl-model-common@1.19.16

## 1.8.22

### Patch Changes

- 0ff2a1b: **Registry Overview Snapshots & Enhanced Schema Backward Compatibility**

  Added comprehensive snapshot functionality for registry overviews and improved Zod schema compatibility across the entire codebase.

  ## Registry Snapshots (minor)

  - **Automatic backup creation**: Overview files are automatically backed up during every registry update with gzipped compression
  - **Organized storage structure**: Snapshots stored in `_overview_snapshots_v2/global/` and `per_package/` folders mirroring main hierarchy
  - **Security features**: Millisecond timestamps with random suffixes prevent CDN retrieval attacks
  - **CLI management tools**: Added `list-overview-snapshots` and `restore-overview-from-snapshot` commands with safety confirmations
  - **Configurable behavior**: `skipSnapshotCreation` setting allows disabling snapshots when needed
  - **Comprehensive testing**: Full test coverage ensures reliability

  ## Schema Backward Compatibility (patch)

  - **Strategic schema improvements**: Enhanced Zod schemas to prevent data loss during version transitions
  - **Smart classification**: Applied `.passthrough()` to evolving data structures (overviews, manifests, registries, errors) while maintaining `.strict()` for closed types (content types, identifiers)
  - **Wide compatibility coverage**: Updated schemas across block metadata, registry specifications, error structures, and deployment configurations
  - **Forward compatibility**: Older versions will now preserve unknown fields instead of stripping them during parsing

  These improvements ensure robust registry management with automatic backup capabilities and seamless schema evolution without breaking changes.

  - @milaboratories/pl-model-common@1.19.15

## 1.8.21

### Patch Changes

- f848ca0: PFrames http object store - documentation for abort response

## 1.8.20

### Patch Changes

- a14b8c8: PFrame http helpers interface update

## 1.8.19

### Patch Changes

- f5bcdbe: Improved PFrames HttpServer interface

## 1.8.18

### Patch Changes

- 9acf386: PFrames version bump

## 1.8.17

### Patch Changes

- ef18158: PFrames version bump

## 1.8.16

### Patch Changes

- Updated dependencies [2a21be5]
  - @milaboratories/pl-model-common@1.19.14

## 1.8.15

### Patch Changes

- 10a5439: PFrame HttpHelpers interface updated

## 1.8.14

### Patch Changes

- dc289eb: Require to accept logger parameter in PFrame ObjectStore

## 1.8.13

### Patch Changes

- 9508f78: PFrames module interface declared

## 1.8.12

### Patch Changes

- c792469: Set type to module for packages used by PFrames
- c792469: PFrames HttpHelpers interface update
- Updated dependencies [c792469]
  - @milaboratories/pl-model-common@1.19.13

## 1.8.11

### Patch Changes

- 26a9471: PFrames HttpHelpers interface update

## 1.8.10

### Patch Changes

- b14b2fb: update dist builder
- Updated dependencies [b14b2fb]
  - @milaboratories/pl-model-common@1.19.11

## 1.8.9

### Patch Changes

- ee2f5ad: PFrames HttpHelpers interface

## 1.8.8

### Patch Changes

- 3f93434: Packages configuration normalization
- Updated dependencies [3f93434]
  - @milaboratories/pl-model-common@1.19.8

## 1.8.7

### Patch Changes

- b8105fb: PFrames - Different public and internal types for ParquetDataInfo
- Updated dependencies [b8105fb]
  - @milaboratories/pl-model-common@1.19.4

## 1.8.6

### Patch Changes

- Updated dependencies [6d6c4ba]
  - @milaboratories/pl-model-common@1.19.3

## 1.8.5

### Patch Changes

- Updated dependencies [017a888]
  - @milaboratories/pl-model-common@1.19.2

## 1.8.4

### Patch Changes

- 636088d: Removed PValue type everywhere, use PTableValue for UI operations instead
- 636088d: PFrames - update PTableVector format
- Updated dependencies [636088d]
- Updated dependencies [636088d]
  - @milaboratories/pl-model-common@1.19.1

## 1.8.3

### Patch Changes

- Updated dependencies [98b0ded]
  - @milaboratories/pl-model-common@1.19.0

## 1.8.2

### Patch Changes

- Updated dependencies [3271446]
  - @milaboratories/pl-model-common@1.18.0

## 1.8.1

### Patch Changes

- ef9f418: Fix PFrames setColumnData method signature

## 1.8.0

### Minor Changes

- e7c0edb: Platforma API v2 (long pooling) + support v1 api in sdk

### Patch Changes

- Updated dependencies [e7c0edb]
  - @milaboratories/pl-model-common@1.17.0

## 1.7.52

### Patch Changes

- Updated dependencies [9bb26ff]
  - @milaboratories/pl-model-common@1.16.5

## 1.7.51

### Patch Changes

- Updated dependencies [c12345a]
  - @milaboratories/pl-model-common@1.16.4

## 1.7.50

### Patch Changes

- 7afc448: Add optional "deprecated" flag to the block meta

## 1.7.49

### Patch Changes

- Updated dependencies [7be8a2b]
  - @milaboratories/pl-model-common@1.16.3

## 1.7.48

### Patch Changes

- Updated dependencies [dfb0086]
  - @milaboratories/pl-model-common@1.16.2

## 1.7.47

### Patch Changes

- Updated dependencies [d525c60]
  - @milaboratories/pl-model-common@1.16.1

## 1.7.46

### Patch Changes

- 98d48f6: PFrame driver - limit calculateTableData results cache by disk footprint

## 1.7.45

### Patch Changes

- a0c607a: PFrames version bump

## 1.7.44

### Patch Changes

- Updated dependencies [3b46d33]
  - @milaboratories/pl-model-common@1.16.0

## 1.7.43

### Patch Changes

- Updated dependencies [bd788f9]
  - @milaboratories/pl-model-common@1.15.9

## 1.7.42

### Patch Changes

- Updated dependencies [8236387]
  - @milaboratories/pl-model-common@1.15.8

## 1.7.41

### Patch Changes

- 37800c5: Public tools packages
- Updated dependencies [37800c5]
  - @milaboratories/pl-model-common@1.15.7

## 1.7.40

### Patch Changes

- Updated dependencies [6ffe944]
- Updated dependencies [6ffe944]
  - @milaboratories/pl-model-common@1.15.6

## 1.7.39

### Patch Changes

- 2bcc47f: Remove old PFrame interface

## 1.7.38

### Patch Changes

- 619f490: PFrames make getShape truly asynchronous

## 1.7.37

### Patch Changes

- Updated dependencies [49cf7ee]
  - @milaboratories/pl-model-common@1.15.5

## 1.7.36

### Patch Changes

- Updated dependencies [61aa680]
  - @milaboratories/pl-model-common@1.15.4

## 1.7.35

### Patch Changes

- Updated dependencies [f191f2a]
  - @milaboratories/pl-model-common@1.15.3

## 1.7.34

### Patch Changes

- Updated dependencies [1cbbd66]
  - @milaboratories/pl-model-common@1.15.2

## 1.7.33

### Patch Changes

- Updated dependencies [89fd5d3]
- Updated dependencies [7878cb5]
  - @milaboratories/pl-model-common@1.15.1

## 1.7.32

### Patch Changes

- Updated dependencies [b0b80af]
  - @milaboratories/pl-model-common@1.15.0

## 1.7.31

### Patch Changes

- 94468e0: PFrames version bump
- Updated dependencies [94468e0]
  - @milaboratories/pl-model-common@1.14.1

## 1.7.30

### Patch Changes

- 8e23a2e: PFrames support inline columns in joins

## 1.7.29

### Patch Changes

- ab9fefd: PFrames version bump

## 1.7.28

### Patch Changes

- fc7d156: PFrames support AbortSignal in getData method

## 1.7.27

### Patch Changes

- Updated dependencies [01a558e]
  - @milaboratories/pl-model-common@1.14.0

## 1.7.26

### Patch Changes

- @milaboratories/pl-model-common@1.13.8

## 1.7.25

### Patch Changes

- Updated dependencies [f9bc9a8]
  - @milaboratories/pl-model-common@1.13.7

## 1.7.24

### Patch Changes

- Updated dependencies [621e15a]
  - @milaboratories/pl-model-common@1.13.6

## 1.7.23

### Patch Changes

- Updated dependencies [21233c2]
  - @milaboratories/pl-model-common@1.13.5

## 1.7.22

### Patch Changes

- Updated dependencies [43e1c65]
  - @milaboratories/pl-model-common@1.13.4

## 1.7.21

### Patch Changes

- @milaboratories/pl-model-common@1.13.3

## 1.7.20

### Patch Changes

- 962c620: Full migration to PFrames Rust
- Updated dependencies [962c620]
  - @milaboratories/pl-model-common@1.13.2

## 1.7.19

### Patch Changes

- 2490c21: Fix PFrames internal API definition

## 1.7.18

### Patch Changes

- Updated dependencies [2fc07ba]
  - @milaboratories/pl-model-common@1.13.1

## 1.7.17

### Patch Changes

- e82d0b8: SlicedColumnJoinEntry definition

## 1.7.16

### Patch Changes

- Updated dependencies [7c52bb5]
  - @milaboratories/pl-model-common@1.13.0

## 1.7.15

### Patch Changes

- Updated dependencies [88cebeb]
  - @milaboratories/pl-model-common@1.12.0

## 1.7.14

### Patch Changes

- Updated dependencies [9e9a70f]
  - @milaboratories/pl-model-common@1.11.4

## 1.7.13

### Patch Changes

- Updated dependencies [4812a12]
  - @milaboratories/pl-model-common@1.11.3

## 1.7.12

### Patch Changes

- Updated dependencies [5f0fb1d]
  - @milaboratories/pl-model-common@1.11.2

## 1.7.11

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

## 1.7.10

### Patch Changes

- Updated dependencies [b084260]
  - @milaboratories/pl-model-common@1.11.1

## 1.7.9

### Patch Changes

- Updated dependencies [1016b99]
  - @milaboratories/pl-model-common@1.11.0

## 1.7.8

### Patch Changes

- f4ec096: Added projectResourceId to block overview structure

## 1.7.7

### Patch Changes

- 624af88: Add "termsOfServiceUrl" to block pack meta

## 1.7.6

### Patch Changes

- Updated dependencies [819c13c]
  - @milaboratories/pl-model-common@1.10.6

## 1.7.5

### Patch Changes

- 23dd55f: Adopt PFrameV3 interface

## 1.7.4

### Patch Changes

- 1789f1e: PFrameV3 interface export

## 1.7.3

### Patch Changes

- aee59da: Add AbortSignal parameter to cancelable PFrames requests

## 1.7.2

### Patch Changes

- Updated dependencies [388c9d2]
  - @milaboratories/pl-model-common@1.10.5

## 1.7.1

### Patch Changes

- Updated dependencies [ce558f9]
- Updated dependencies [b41709a]
  - @milaboratories/pl-model-common@1.10.4

## 1.7.0

### Minor Changes

- 3da2292: BlockSettings, update locking, version skipping & detailed UpdateInfo

## 1.6.11

### Patch Changes

- Updated dependencies [32966e6]
  - @milaboratories/pl-model-common@1.10.3

## 1.6.10

### Patch Changes

- c2161da: PFrameInternal export Logger type

## 1.6.9

### Patch Changes

- Updated dependencies [079f50e]
  - @milaboratories/pl-model-common@1.10.2

## 1.6.8

### Patch Changes

- 8903a30: Dependency upgrade
- Updated dependencies [8903a30]
  - @milaboratories/pl-model-common@1.10.1

## 1.6.7

### Patch Changes

- Updated dependencies [4d9885b]
  - @milaboratories/pl-model-common@1.10.0

## 1.6.6

### Patch Changes

- Updated dependencies [6efea3d]
  - @milaboratories/pl-model-common@1.9.0

## 1.6.5

### Patch Changes

- Updated dependencies [02feb1a]
  - @milaboratories/pl-model-common@1.8.1

## 1.6.4

### Patch Changes

- 7cf4db8: PTable filters final

## 1.6.3

### Patch Changes

- 5692733: force stable channel in block listings even for any channel when converting to legacy

## 1.6.2

### Patch Changes

- 7be05ec: PTable filter method implemented

## 1.6.1

### Patch Changes

- 6240ac0: PTable filter

## 1.6.0

### Minor Changes

- 3b138a4: Block registry now supports channels

## 1.5.13

### Patch Changes

- Updated dependencies [dfad2d0]
  - @milaboratories/pl-model-common@1.8.0

## 1.5.12

### Patch Changes

- Updated dependencies [a5100ac]
  - @milaboratories/pl-model-common@1.7.0

## 1.5.11

### Patch Changes

- Updated dependencies [e0f0eed]
  - @milaboratories/pl-model-common@1.6.4

## 1.5.10

### Patch Changes

- Updated dependencies [6f56890]
  - @milaboratories/pl-model-common@1.6.3

## 1.5.9

### Patch Changes

- b04a78a: Block overview label -> title
- Updated dependencies [b04a78a]
  - @milaboratories/pl-model-common@1.6.2

## 1.5.8

### Patch Changes

- be7caff: Add optional marketplaceRanking field to the BlockPackMeta

## 1.5.7

### Patch Changes

- Updated dependencies [a5af4f2]
  - @milaboratories/pl-model-common@1.6.1

## 1.5.6

### Patch Changes

- Updated dependencies [05751fa]
  - @milaboratories/pl-model-common@1.6.0

## 1.5.5

### Patch Changes

- Updated dependencies [612a9be]
  - @milaboratories/pl-model-common@1.5.2

## 1.5.4

### Patch Changes

- Updated dependencies [8e9424a]
  - @milaboratories/pl-model-common@1.5.1

## 1.5.3

### Patch Changes

- Updated dependencies [9dae9aa]
  - @milaboratories/pl-model-common@1.5.0

## 1.5.2

### Patch Changes

- Updated dependencies [66383b6]
  - @milaboratories/pl-model-common@1.4.0

## 1.5.1

### Patch Changes

- Updated dependencies [eb079e9]
  - @milaboratories/pl-model-common@1.3.15

## 1.5.0

### Minor Changes

- 9e6e912: PFrames factory resolveBlob returning local blob file name dropped in favor of direct blob reading viw Node's API with additional layer of caching

## 1.4.5

### Patch Changes

- 4a6e11f: Added API, to allow PFrame to request raw data for blobs, instead of requesting file names.

## 1.4.4

### Patch Changes

- Updated dependencies [13013ee]
  - @milaboratories/pl-model-common@1.3.14

## 1.4.3

### Patch Changes

- 094fbf7: block id equality methods

## 1.4.2

### Patch Changes

- 7f86668: Added `changelog` field to block description model

## 1.4.1

### Patch Changes

- 2ea865e: final implementation for registry v2 reader and block materializer

## 1.4.0

### Minor Changes

- fa6d0f2: V2 Registry API

## 1.3.0

### Minor Changes

- 81aa0c7: model for V2 registry

## 1.2.20

### Patch Changes

- Updated dependencies [6d4cf3e]
  - @milaboratories/pl-model-common@1.3.13

## 1.2.19

### Patch Changes

- da1e029: add isolatedModules true to the root tsonfig
- Updated dependencies [da1e029]
  - @milaboratories/pl-model-common@1.3.12

## 1.2.18

### Patch Changes

- 0f3f25f: fallback "types", "main" and "module" in package.json
- Updated dependencies [0f3f25f]
  - @milaboratories/pl-model-common@1.3.11

## 1.2.17

### Patch Changes

- 244e3dc: Migration to vite-based build & downgrading lib packages to commonjs package.json type
- Updated dependencies [244e3dc]
  - @milaboratories/pl-model-common@1.3.10
