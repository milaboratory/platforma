# @milaboratories/uikit

## 2.18.11

### Patch Changes

- @platforma-sdk/model@1.99.1

## 2.18.10

### Patch Changes

- Updated dependencies [1b694d3]
- Updated dependencies [28dc191]
- Updated dependencies [45663d2]
- Updated dependencies [91c209e]
- Updated dependencies [5b20b58]
- Updated dependencies [6f19e97]
- Updated dependencies [148b6ca]
- Updated dependencies [5b4e4d9]
- Updated dependencies [98cbee1]
  - @platforma-sdk/model@1.99.0

## 2.18.9

### Patch Changes

- Updated dependencies [6f45dc7]
- Updated dependencies [4e5e5c1]
  - @platforma-sdk/model@1.98.9

## 2.18.8

### Patch Changes

- Updated dependencies [5a0d26a]
  - @platforma-sdk/model@1.98.6

## 2.18.7

### Patch Changes

- Updated dependencies [3232c73]
  - @milaboratories/helpers@1.15.0
  - @platforma-sdk/model@1.98.5

## 2.18.6

### Patch Changes

- Updated dependencies [bf22672]
  - @platforma-sdk/model@1.98.0

## 2.18.5

### Patch Changes

- Updated dependencies [64a1de9]
- Updated dependencies [c6a4ba7]
  - @platforma-sdk/model@1.97.0
  - @milaboratories/helpers@1.14.7

## 2.18.4

### Patch Changes

- @platforma-sdk/model@1.96.4

## 2.18.3

### Patch Changes

- @platforma-sdk/model@1.96.1

## 2.18.2

### Patch Changes

- Updated dependencies [0f8e73f]
  - @platforma-sdk/model@1.95.0

## 2.18.1

### Patch Changes

- Updated dependencies [a8e8cbd]
  - @platforma-sdk/model@1.94.0

## 2.18.0

### Minor Changes

- 1eb87ab: PlFileDialog: new `allowFolders` prop (off by default) lets a multi-file dialog import whole folders. On the "My Computer" tab they are dropped, the same way as files. Folders are walked recursively; hidden files, system entries (`__MACOSX`, `$RECYCLE.BIN`, `System Volume Information`, `lost+found`, `Thumbs.db`, `desktop.ini`, Office `~$` lock files) and files outside the allowed extensions are skipped, on both tabs. On the "Remote" tab in multi-file mode, folders can be selected like files (click, Cmd/Shift-click, Cmd+A); the folder name, its arrow or a double-click opens it. A selected folder is counted in the background, and the selection label shows the number of files, not folders; Import reuses the counts, waiting for unfinished ones with cancel. A selected folder that holds nothing to import, or cannot be read, is named and blocks Import until deselected. Without `allowFolders`, or in single-file mode (and so PlFileInput), folders are not imported on either tab, as before. PlFileDialog reports through callback props instead of emitted events; `v-model` and `@import:files` keep working unchanged. The ls driver now refuses to create an import handle for a folder instead of failing later during import.

## 2.17.14

### Patch Changes

- Updated dependencies [de76be5]
- Updated dependencies [067b04b]
  - @platforma-sdk/model@1.92.0

## 2.17.13

### Patch Changes

- Updated dependencies [976564c]
  - @platforma-sdk/model@1.91.0

## 2.17.12

### Patch Changes

- b5bbeaf: `PlSearchField`: the search icon no longer shrinks when text is entered in a `clearable` field. The icons keep a fixed size and the input takes the remaining width.
- 660fb12: `PlTooltip`: flip to the opposite side when the requested `position` has no room (top ↔ bottom, left ↔ right); the beak follows the box. Pure CSS via `position-try-fallbacks`; the beak anchors to both the target and the box, so it needs no flip state.

## 2.17.11

### Patch Changes

- @platforma-sdk/model@1.90.20

## 2.17.10

### Patch Changes

- Updated dependencies [fd21724]
  - @platforma-sdk/model@1.90.2

## 2.17.9

### Patch Changes

- Updated dependencies [92cf16f]
  - @platforma-sdk/model@1.90.0

## 2.17.8

### Patch Changes

- Updated dependencies [470744c]
  - @platforma-sdk/model@1.89.0

## 2.17.7

### Patch Changes

- Updated dependencies [b556b15]
  - @platforma-sdk/model@1.88.16

## 2.17.6

### Patch Changes

- @platforma-sdk/model@1.88.15

## 2.17.5

### Patch Changes

- @platforma-sdk/model@1.88.14

## 2.17.4

### Patch Changes

- @platforma-sdk/model@1.88.13

## 2.17.3

### Patch Changes

- Updated dependencies [d3a7b19]
  - @platforma-sdk/model@1.88.10

## 2.17.2

### Patch Changes

- b278e85: Build on windows, iter 1. Technical release
- Updated dependencies [b278e85]
  - @milaboratories/helpers@1.14.7
  - @platforma-sdk/model@1.88.8

## 2.17.1

### Patch Changes

- ad84d77: PlAlert draws its `icon` with PlIcon24, in the text colour, centred on the first row; the global icon classes it used are gone, so it showed none.

## 2.17.0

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
  - @platforma-sdk/model@1.88.0

## 2.16.3

### Patch Changes

- Updated dependencies [e813654]
  - @platforma-sdk/model@1.87.0

## 2.16.2

### Patch Changes

- Updated dependencies [9cff344]
  - @platforma-sdk/model@1.86.5

## 2.16.1

### Patch Changes

- 91af6ad: Update dependencies with security advisories: undici 7.30, @grpc/grpc-js 1.14.6, @modelcontextprotocol/sdk 1.32, AWS SDK 3.1157, tar 7.5, tar-fs 3.1, yaml 2.9, vue 3.5.44, vite 8.3, vitest 4.1.12.
- Updated dependencies [4cc1e4e]
  - @milaboratories/helpers@1.14.6
  - @platforma-sdk/model@1.86.3

## 2.16.0

### Minor Changes

- bb4e8d4: Mark columns reached through a peer link with a link icon. A peer link joins two datasets' main axes (the second axis of a `pl7.app/isAnchor` column), e.g. a clonotype to its nearest known antibody, so the columns behind it describe a different clonotype than the row. Hovering the icon shows "Reached via <link label>".

  - `PlColumnLabel` (uikit) takes an option (`{ label, linkHint }`) and draws the label with the link icon and its hover text. Every table and dropdown below uses it.
  - Tables: the header, Manage Columns and the table filter show the icon, and list peer-linked columns after the others. `PlDataTableColumnMeta.linkHint` carries the hover text, the same field dropdown options use. Same-named columns reached through different links, or one through a link and one directly, no longer get a "via" postfix; the icon and its hover text tell them apart.
  - Dropdowns: options take an optional `linkHint`, the hover text. `PlDropdown` shows it on the icon, and on the closed field's tooltip. `deriveColumnOptions` and the new `deriveRecipeOptions` set it and list peer-linked options last.
  - New helpers: `collectDatasetAxes`, `getResultPoolDatasetAxes`, `findPeerLinks`, `describePeerLinks`, `createPeerLinkFinder`, `peerLinkedLast`.

### Patch Changes

- Updated dependencies [bb4e8d4]
  - @platforma-sdk/model@1.86.0

## 2.15.43

### Patch Changes

- @platforma-sdk/model@1.85.2

## 2.15.42

### Patch Changes

- Updated dependencies [2a781e0]
  - @platforma-sdk/model@1.85.0

## 2.15.41

### Patch Changes

- Updated dependencies [7dc8428]
  - @platforma-sdk/model@1.84.20

## 2.15.40

### Patch Changes

- Updated dependencies [fc41fe4]
  - @platforma-sdk/model@1.84.19

## 2.15.39

### Patch Changes

- @platforma-sdk/model@1.84.17

## 2.15.38

### Patch Changes

- ad7b703: Components render default `data-testid` anchors for E2E tests: `pl-<component>` on the root and `pl-<component>-<part>` on inner parts (inputs, options, buttons, titles, chart marks, …). A `data-testid` passed by the caller replaces the root one. PlFileInput now has a single root (its file dialog moved inside), so attributes passed to it are no longer dropped.

## 2.15.37

### Patch Changes

- @platforma-sdk/model@1.84.10

## 2.15.36

### Patch Changes

- 33c1499: Remove the background from outlined control labels

## 2.15.35

### Patch Changes

- a37d7c6: PlTextArea: the textarea uses the base font instead of the browser's monospace default

## 2.15.34

### Patch Changes

- @platforma-sdk/model@1.84.3

## 2.15.33

### Patch Changes

- 43e07a3: Fix an infinite grid-remount loop in `PlAgDataTableV2` that recreated the whole
  AG Grid around twenty times a second — strobing the column headers and filling
  the console with AG Grid licence banners — on opening a page whose table had a
  saved grid state, most often right after a block rebuild.

  `computedCached`'s `writeThrough` made a set visible to readers immediately, but
  the cache was still overwritten whenever the source re-emitted. A set is
  debounced, so between the write and its arrival in the project state the source
  still holds the value the write moved away from; a running block has that state
  pushed back repeatedly, and each push reverted the cache. The stored grid state
  therefore flipped between what the grid had and what the project still held, and
  every flip made the reload watch destroy and recreate the grid — which, because
  the flips never stopped on their own, never converged.

  A write-through value now stays authoritative until the source reports it back.
  Since `get` maps set values to themselves, that is exactly when the round trip
  has completed; a change from elsewhere arriving mid-flight is dropped in favour
  of the local write that is about to land.

## 2.15.32

### Patch Changes

- @platforma-sdk/model@1.84.1

## 2.15.31

### Patch Changes

- Updated dependencies [3716dcb]
  - @platforma-sdk/model@1.84.0

## 2.15.30

### Patch Changes

- @platforma-sdk/model@1.83.17

## 2.15.29

### Patch Changes

- b659a5d: PlDropdown, PlDropdownLegacy, PlAutocomplete: show the full selected value as a native tooltip on hover when it is truncated with an ellipsis

## 2.15.28

### Patch Changes

- Updated dependencies [1b1c13c]
  - @platforma-sdk/model@1.83.9

## 2.15.27

### Patch Changes

- ddf58fa: Restore emission of `*.vue.d.ts` declarations in browser-lib builds.

  vite-plugin-dts 5 auto-detects whether to run its Vue program processor, but its detector only scans two directory levels below the package root. Our SFCs live deeper (`src/components/**`), so it fell back to the plain TypeScript processor and silently emitted no `*.vue.d.ts` — while `dist/lib.d.ts` still re-exported those `.vue` specifiers, breaking any consumer that resolves them (e.g. block model facade builds). ts-builder now picks the processor itself.

  - @milaboratories/helpers@1.14.5
  - @platforma-sdk/model@1.83.0

## 2.15.26

### Patch Changes

- Updated dependencies [be89730]
  - @platforma-sdk/model@1.83.0

## 2.15.25

### Patch Changes

- fdca274: PlElementListItem: wrap drag handle and chevron into a single container aligned to the top of the head, so icons stay on the first title line with multiline titles

## 2.15.24

### Patch Changes

- Updated dependencies [80a9963]
  - @platforma-sdk/model@1.82.0
  - @milaboratories/helpers@1.14.5

## 2.15.23

### Patch Changes

- Updated dependencies [252a3d2]
  - @platforma-sdk/model@1.81.1

## 2.15.22

### Patch Changes

- Updated dependencies [62c1418]
  - @platforma-sdk/model@1.81.0

## 2.15.21

### Patch Changes

- @platforma-sdk/model@1.80.17
- @milaboratories/helpers@1.14.5

## 2.15.20

### Patch Changes

- 462418f: Fix `required` and `clearable` ignoring valueless attributes on PlTextField and PlNumberField

  `<PlTextField required />` had no effect: neither the required marker nor the "Value is required"
  check fired. A valueless attribute compiles to the empty string, and Vue coerces that to `true`
  only when the prop's declared runtime type includes `Boolean` — but the SFC compiler cannot resolve
  a bare type parameter, so `required?: R` emitted a typeless `required: {}` and the prop stayed
  `""`. `clearable` hit the same rule from the other side: its conditional type erased the boolean
  arm, leaving `{ type: Function }`, so a valueless `clearable` warned and did nothing.

  Both props now intersect with `boolean`, which the compiler can resolve, restoring
  `{ type: Boolean }` and `{ type: [Boolean, Function] }`. The type-level guard that forbids
  `clearable` alongside `required` is unchanged.

## 2.15.19

### Patch Changes

- Updated dependencies [597ca40]
  - @platforma-sdk/model@1.80.13

## 2.15.18

### Patch Changes

- @platforma-sdk/model@1.80.10

## 2.15.17

### Patch Changes

- 27600c3: Escape including label columns for non primary columns
- Updated dependencies [27600c3]
  - @milaboratories/helpers@1.14.5
  - @platforma-sdk/model@1.80.8

## 2.15.16

### Patch Changes

- Updated dependencies [3314d0c]
  - @milaboratories/helpers@1.14.4
  - @platforma-sdk/model@1.80.2

## 2.15.15

### Patch Changes

- Updated dependencies [881d6ba]
  - @platforma-sdk/model@1.80.0

## 2.15.14

### Patch Changes

- f0b5537: Fix an infinite grid-remount loop in `PlAgDataTableV2` that made the column
  headers strobe (rapid flickering of the column type icons) and flooded the
  console with AG Grid "grid has been destroyed" (#26) errors.

  The reload watch destroys and recreates the whole grid via `:key="reloadKey"`.
  The stored grid state was read through a debounced cache, so right after a
  reload the cache kept reporting the pre-reload value while the fresh grid
  already reported the state AG Grid normalized it to; the two never converged and
  the grid remounted on every frame. `computedCached` gains a `writeThrough`
  option that adopts a set value into the cache synchronously (the debounce then
  only defers the downstream write), so the reload comparison converges after the
  single remount that applies the state.

  Also guards the row-number column auto-size so it no longer calls
  `applyColumnState` on an already-destroyed grid.

## 2.15.13

### Patch Changes

- Updated dependencies [c07d2bb]
  - @milaboratories/helpers@1.14.3
  - @platforma-sdk/model@1.79.27

## 2.15.12

### Patch Changes

- @platforma-sdk/model@1.79.24

## 2.15.11

### Patch Changes

- @milaboratories/helpers@1.14.2
- @platforma-sdk/model@1.79.20

## 2.15.10

### Patch Changes

- @platforma-sdk/model@1.79.17

## 2.15.9

### Patch Changes

- Updated dependencies [1d11fb7]
  - @platforma-sdk/model@1.79.15

## 2.15.8

### Patch Changes

- Updated dependencies [22830cc]
  - @platforma-sdk/model@1.79.14

## 2.15.7

### Patch Changes

- @platforma-sdk/model@1.79.6

## 2.15.6

### Patch Changes

- @platforma-sdk/model@1.79.3

## 2.15.5

### Patch Changes

- @platforma-sdk/model@1.79.2

## 2.15.4

### Patch Changes

- Updated dependencies [d4622fa]
  - @platforma-sdk/model@1.79.0

## 2.15.3

### Patch Changes

- @platforma-sdk/model@1.78.16

## 2.15.2

### Patch Changes

- @platforma-sdk/model@1.78.13

## 2.15.1

### Patch Changes

- @platforma-sdk/model@1.78.12

## 2.15.0

### Minor Changes

- a6de7cb: Fix `PlDropdown`, `PlDropdownMulti`, `PlDropdownRef`, and `PlDropdownMultiRef`: selected values missing from the options list — typically `PlRef`s whose upstream block was deleted — now render an italic "Value not available" / "Upstream value removed" label instead of leaking the raw value. Multi variants surface missing entries as closeable chips instead of dropping them. All four components accept a `missingValueLabel` prop for custom text.

### Patch Changes

- 09a2985: `PlAlert`: center the `closeable` close button on the first line of text. The X was pinned ~6px too low on single-line alerts; it now aligns with the text on both single-line and multi-line alerts.

## 2.14.25

### Patch Changes

- @platforma-sdk/model@1.78.9

## 2.14.24

### Patch Changes

- @platforma-sdk/model@1.78.7

## 2.14.23

### Patch Changes

- @platforma-sdk/model@1.78.6

## 2.14.22

### Patch Changes

- @platforma-sdk/model@1.78.4

## 2.14.21

### Patch Changes

- @platforma-sdk/model@1.78.2

## 2.14.20

### Patch Changes

- Updated dependencies [9650c2b]
  - @platforma-sdk/model@1.78.1

## 2.14.19

### Patch Changes

- Updated dependencies [cddf5a8]
  - @platforma-sdk/model@1.78.0

## 2.14.18

### Patch Changes

- @platforma-sdk/model@1.77.20

## 2.14.17

### Patch Changes

- @platforma-sdk/model@1.77.18

## 2.14.16

### Patch Changes

- @platforma-sdk/model@1.77.17

## 2.14.15

### Patch Changes

- @platforma-sdk/model@1.77.16

## 2.14.14

### Patch Changes

- @platforma-sdk/model@1.77.15

## 2.14.13

### Patch Changes

- @platforma-sdk/model@1.77.11

## 2.14.12

### Patch Changes

- @platforma-sdk/model@1.77.10

## 2.14.11

### Patch Changes

- @platforma-sdk/model@1.77.4

## 2.14.10

### Patch Changes

- Updated dependencies [f302c2f]
- Updated dependencies [f302c2f]
  - @platforma-sdk/model@1.77.0

## 2.14.9

### Patch Changes

- Updated dependencies [b4f9e33]
  - @platforma-sdk/model@1.76.5

## 2.14.8

### Patch Changes

- @platforma-sdk/model@1.76.4

## 2.14.7

### Patch Changes

- Updated dependencies [b631ce0]
  - @platforma-sdk/model@1.75.10

## 2.14.6

### Patch Changes

- Updated dependencies [dd5db77]
  - @platforma-sdk/model@1.75.8

## 2.14.5

### Patch Changes

- 5a70c0f: Fix `@cell-button-clicked` not firing on PlAgDataTableV2 when the configured axis has a label column. Since the predefined-label change in 1.75.0, labelled axes are replaced in the grid by their label column, so the cell-button cellRendererSelector — which only matched `type:"axis"` ColDefs — never installed. Now also resolve the axis on single-axis label columns whose labeled axis equals `showCellButtonForAxisId`.

## 2.14.4

### Patch Changes

- Updated dependencies [63dc54d]
  - @platforma-sdk/model@1.75.5

## 2.14.3

### Patch Changes

- Updated dependencies [641c845]
  - @platforma-sdk/model@1.75.2

## 2.14.2

### Patch Changes

- Updated dependencies [6bac267]
  - @milaboratories/helpers@1.14.2
  - @platforma-sdk/model@1.75.1

## 2.14.1

### Patch Changes

- Updated dependencies [cb9e0ba]
  - @platforma-sdk/model@1.75.0

## 2.14.0

### Minor Changes

- 72a9e61: Support signatures tracking and strict security mode of backend

### Patch Changes

- @platforma-sdk/model@1.74.0
- @milaboratories/helpers@1.14.1

## 2.13.5

### Patch Changes

- Updated dependencies [114448e]
  - @platforma-sdk/model@1.73.3

## 2.13.4

### Patch Changes

- Updated dependencies [2df0aff]
  - @platforma-sdk/model@1.73.0

## 2.13.3

### Patch Changes

- Updated dependencies [731ab44]
  - @platforma-sdk/model@1.72.0

## 2.13.2

### Patch Changes

- Updated dependencies [6369956]
  - @platforma-sdk/model@1.71.0

## 2.13.1

### Patch Changes

- Updated dependencies [a40505e]
  - @platforma-sdk/model@1.70.0

## 2.13.0

### Minor Changes

- d8f985a: Correct show label columns and simplify join for big projects

### Patch Changes

- Updated dependencies [d8f985a]
  - @platforma-sdk/model@1.69.0

## 2.12.15

### Patch Changes

- @platforma-sdk/model@1.68.8

## 2.12.14

### Patch Changes

- Updated dependencies [e1bb3ba]
  - @platforma-sdk/model@1.68.7

## 2.12.13

### Patch Changes

- Updated dependencies [557d174]
  - @platforma-sdk/model@1.68.6

## 2.12.12

### Patch Changes

- Updated dependencies [c1baeb8]
  - @platforma-sdk/model@1.68.5

## 2.12.11

### Patch Changes

- @platforma-sdk/model@1.68.4

## 2.12.10

### Patch Changes

- Updated dependencies [5420fea]
- Updated dependencies [5420fea]
  - @platforma-sdk/model@1.68.0

## 2.12.9

### Patch Changes

- Updated dependencies [10eec21]
  - @platforma-sdk/model@1.67.0

## 2.12.8

### Patch Changes

- Updated dependencies [a2304be]
  - @platforma-sdk/model@1.66.2

## 2.12.7

### Patch Changes

- 4964b89: Choose correct label from options

## 2.12.6

### Patch Changes

- @platforma-sdk/model@1.65.10

## 2.12.5

### Patch Changes

- @platforma-sdk/model@1.65.9

## 2.12.4

### Patch Changes

- @platforma-sdk/model@1.65.8

## 2.12.3

### Patch Changes

- @platforma-sdk/model@1.65.6

## 2.12.2

### Patch Changes

- @platforma-sdk/model@1.65.4

## 2.12.1

### Patch Changes

- @platforma-sdk/model@1.65.3

## 2.12.0

### Minor Changes

- 92ef20f: Default filters available from UI

### Patch Changes

- Updated dependencies [92ef20f]
  - @platforma-sdk/model@1.65.0

## 2.11.9

### Patch Changes

- Updated dependencies [559d124]
  - @platforma-sdk/model@1.64.0

## 2.11.8

### Patch Changes

- @platforma-sdk/model@1.63.12

## 2.11.7

### Patch Changes

- cad9688: Fix "go to definition" + update build deps
  - @milaboratories/helpers@1.14.1
  - @platforma-sdk/model@1.63.1

## 2.11.6

### Patch Changes

- Updated dependencies [6dc9e0d]
  - @milaboratories/helpers@1.14.1
  - @platforma-sdk/model@1.63.1

## 2.11.5

### Patch Changes

- Updated dependencies [5becf87]
  - @platforma-sdk/model@1.63.0

## 2.11.4

### Patch Changes

- Updated dependencies [74a2ffa]
  - @platforma-sdk/model@1.62.0

## 2.11.3

### Patch Changes

- Updated dependencies [616323d]
  - @platforma-sdk/model@1.61.1

## 2.11.2

### Patch Changes

- Updated dependencies [cfee265]
  - @platforma-sdk/model@1.61.0

## 2.11.1

### Patch Changes

- @platforma-sdk/model@1.60.2

## 2.11.0

### Minor Changes

- d59f5fe: New collection columns implementation

### Patch Changes

- Updated dependencies [d59f5fe]
  - @milaboratories/helpers@1.14.0
  - @platforma-sdk/model@1.60.0

## 2.10.46

### Patch Changes

- 68bc3e4: update uikit file/number input

## 2.10.45

### Patch Changes

- @platforma-sdk/model@1.59.3

## 2.10.44

### Patch Changes

- Updated dependencies [b4036fb]
  - @platforma-sdk/model@1.59.0

## 2.10.43

### Patch Changes

- Updated dependencies [15959f8]
  - @platforma-sdk/model@1.58.22

## 2.10.42

### Patch Changes

- a93de45: Fix table filters bugs
- Updated dependencies [a93de45]
  - @milaboratories/helpers@1.13.7
  - @platforma-sdk/model@1.58.19

## 2.10.41

### Patch Changes

- f2b7989: Use shared PlCloseModalBtn in PlAlert and PlPureSlideModal instead of duplicated close button styles

## 2.10.40

### Patch Changes

- 746838c: Remove `sideEffects` field that caused Rolldown to tree-shake CSS imports from barrel modules

## 2.10.39

### Patch Changes

- 79156bc: fix dense axis
- Updated dependencies [79156bc]
  - @milaboratories/helpers@1.13.6
  - @platforma-sdk/model@1.58.11

## 2.10.38

### Patch Changes

- Updated dependencies [4d83b3c]
  - @platforma-sdk/model@1.58.9

## 2.10.37

### Patch Changes

- Updated dependencies [c2d9319]
  - @platforma-sdk/model@1.58.5

## 2.10.36

### Patch Changes

- Updated dependencies [327444c]
  - @platforma-sdk/model@1.58.3

## 2.10.35

### Patch Changes

- @platforma-sdk/model@1.58.2

## 2.10.34

### Patch Changes

- Updated dependencies [d318a76]
  - @platforma-sdk/model@1.58.1

## 2.10.33

### Patch Changes

- Updated dependencies [b5d19c6]
  - @platforma-sdk/model@1.58.0

## 2.10.32

### Patch Changes

- 0271e3f: Replace css-injected-by-js with lib-inject-css for per-component CSS imports
  - @milaboratories/helpers@1.13.5
  - @platforma-sdk/model@1.57.2

## 2.10.31

### Patch Changes

- Updated dependencies [6ba4c69]
  - @platforma-sdk/model@1.57.2

## 2.10.30

### Patch Changes

- Updated dependencies [8baa2b3]
  - @platforma-sdk/model@1.57.0

## 2.10.29

### Patch Changes

- Updated dependencies [f2daf69]
  - @platforma-sdk/model@1.56.0

## 2.10.28

### Patch Changes

- bc16fab: add helper with tooltip for table fast search

## 2.10.27

### Patch Changes

- 3e71add: update tooltips

## 2.10.26

### Patch Changes

- Updated dependencies [01d0b52]
  - @platforma-sdk/model@1.55.0

## 2.10.25

### Patch Changes

- cb28fde: FilterSpec strict types, fast table search
- Updated dependencies [cb28fde]
  - @milaboratories/helpers@1.13.5
  - @platforma-sdk/model@1.54.13

## 2.10.24

### Patch Changes

- d2e1b6b: fix overflow in PlElementList

## 2.10.23

### Patch Changes

- Updated dependencies [866a323]
  - @platforma-sdk/model@1.54.10

## 2.10.22

### Patch Changes

- Updated dependencies [a3659cd]
  - @platforma-sdk/model@1.54.9

## 2.10.21

### Patch Changes

- Updated dependencies [4f04561]
  - @platforma-sdk/model@1.54.8

## 2.10.20

### Patch Changes

- 0ae1854: createPTableV2 + Advanced filter in AgTable
- Updated dependencies [0ae1854]
  - @milaboratories/helpers@1.13.4
  - @platforma-sdk/model@1.54.7

## 2.10.19

### Patch Changes

- Updated dependencies [2dc3b33]
  - @milaboratories/helpers@1.13.3
  - @platforma-sdk/model@1.53.15

## 2.10.18

### Patch Changes

- Updated dependencies [c620234]
  - @platforma-sdk/model@1.53.15
  - @milaboratories/helpers@1.13.2

## 2.10.17

### Patch Changes

- a6ea24f: silent ci tests
- Updated dependencies [a6ea24f]
  - @milaboratories/helpers@1.13.2
  - @platforma-sdk/model@1.53.14

## 2.10.16

### Patch Changes

- f89a883: full integration oxc
- Updated dependencies [f89a883]
  - @milaboratories/helpers@1.13.1
  - @platforma-sdk/model@1.53.13

## 2.10.15

### Patch Changes

- Updated dependencies [209554d]
  - @platforma-sdk/model@1.53.11

## 2.10.14

### Patch Changes

- Updated dependencies [d963d19]
  - @platforma-sdk/model@1.53.10

## 2.10.13

### Patch Changes

- @platforma-sdk/model@1.53.5

## 2.10.12

### Patch Changes

- @platforma-sdk/model@1.53.4

## 2.10.11

### Patch Changes

- Updated dependencies [f459e5a]
  - @platforma-sdk/model@1.53.3

## 2.10.10

### Patch Changes

- Updated dependencies [57799dd]
  - @platforma-sdk/model@1.53.2

## 2.10.9

### Patch Changes

- Updated dependencies [a748b92]
  - @platforma-sdk/model@1.53.1

## 2.10.8

### Patch Changes

- Updated dependencies [43b4247]
  - @platforma-sdk/model@1.53.0

## 2.10.7

### Patch Changes

- Updated dependencies [48e8984]
  - @platforma-sdk/model@1.52.7

## 2.10.6

### Patch Changes

- Updated dependencies [1e4b72a]
  - @platforma-sdk/model@1.52.3

## 2.10.5

### Patch Changes

- Updated dependencies [1694d1a]
  - @platforma-sdk/model@1.52.0

## 2.10.4

### Patch Changes

- Updated dependencies [38534c5]
  - @platforma-sdk/model@1.51.9

## 2.10.3

### Patch Changes

- 601a869: PlDropdownMulti: don't show loading spinner when disabled

## 2.10.2

### Patch Changes

- Updated dependencies [b0ceca1]
  - @platforma-sdk/model@1.51.6

## 2.10.1

### Patch Changes

- Updated dependencies [dd9a004]
  - @platforma-sdk/model@1.51.5

## 2.10.0

### Minor Changes

- 0f0a802: PlBlockPage: Added editable subtitles and made title into a prop

## 2.9.1

### Patch Changes

- Updated dependencies [5dc0a70]
  - @platforma-sdk/model@1.51.2

## 2.9.0

### Minor Changes

- a12641f: Removed default text from PlPlaceholder, made a separate export for text variants.

## 2.8.9

### Patch Changes

- fc75a16: Updated `PlLogView` to work with `OutputWithStatus`
- Updated dependencies [fc75a16]
- Updated dependencies [fc75a16]
  - @platforma-sdk/model@1.50.0
  - @milaboratories/helpers@1.13.0

## 2.8.8

### Patch Changes

- Updated dependencies [88f33fa]
  - @platforma-sdk/model@1.49.0

## 2.8.7

### Patch Changes

- 35a16d0: use blob URL for paint worklet to comply with CSP

## 2.8.6

### Patch Changes

- Updated dependencies [d6856e2]
  - @platforma-sdk/model@1.48.14

## 2.8.5

### Patch Changes

- Updated dependencies [72bb768]
  - @platforma-sdk/model@1.48.13

## 2.8.4

### Patch Changes

- 8abf3c6: fix annotations problems
- Updated dependencies [8abf3c6]
  - @platforma-sdk/model@1.48.12

## 2.8.3

### Patch Changes

- Updated dependencies [f62e11c]
  - @milaboratories/helpers@1.12.1
  - @platforma-sdk/model@1.48.4

## 2.8.2

### Patch Changes

- Updated dependencies [3e168c4]
  - @platforma-sdk/model@1.48.4

## 2.8.1

### Patch Changes

- @platforma-sdk/model@1.48.2

## 2.8.0

### Minor Changes

- 8398f3a: Add PlPlaceholder and PlLoaderLogo components

## 2.7.3

### Patch Changes

- Updated dependencies [5deb79a]
  - @platforma-sdk/model@1.47.5

## 2.7.2

### Patch Changes

- 92439e1: ts-builder ignore customcudition for build/serve without flag
  - @milaboratories/helpers@1.12.0
  - @platforma-sdk/model@1.46.0

## 2.7.1

### Patch Changes

- 10aab62: Fix PlDropdown showing loading spinner when disabled

  When a PlDropdown is both disabled and has undefined options, it no longer shows a loading spinner. The disabled state now takes precedence over the loading state, preventing misleading UX where users think they need to wait when they actually need to interact with another control first.

## 2.7.0

### Minor Changes

- a81ce44: simplify pl autocomplete interface

### Patch Changes

- Updated dependencies [a81ce44]
  - @platforma-sdk/model@1.46.0

## 2.6.5

### Patch Changes

- bf6fe49: Update advanced filters and types
- Updated dependencies [bf6fe49]
  - @platforma-sdk/model@1.45.45

## 2.6.4

### Patch Changes

- Updated dependencies [2c07d5a]
  - @platforma-sdk/model@1.45.42

## 2.6.3

### Patch Changes

- 3d915f9: Fix vue warning in PlDropdown (update vue 3.5.13 -> v3.5.24)

## 2.6.2

### Patch Changes

- d088e83: add pl-advanced-filter
- Updated dependencies [d088e83]
  - @platforma-sdk/model@1.45.35

## 2.6.1

### Patch Changes

- 2893e7c: [sdk;desktop] Fix PlTextField height bug

## 2.6.0

### Minor Changes

- 1e9b8da: Implement the `usePollingQuery` composable with abort-aware polling, state tracking, and comprehensive test coverage mirroring upstream interval behaviour.

## 2.5.7

### Patch Changes

- Updated dependencies [17e5fe7]
  - @platforma-sdk/model@1.45.30

## 2.5.6

### Patch Changes

- 8996bed: Publish again, previous publish failed

## 2.5.5

### Patch Changes

- 38b2b47: update btnsplit icon usage

## 2.5.4

### Patch Changes

- 5814e48: Small changes in sdk
- Updated dependencies [55b218b]
- Updated dependencies [5814e48]
  - @platforma-sdk/model@1.45.26

## 2.5.3

### Patch Changes

- Updated dependencies [6f67293]
  - @platforma-sdk/model@1.45.23

## 2.5.2

### Patch Changes

- d1ee07b: Migration to vitest

## 2.5.1

### Patch Changes

- Updated dependencies [64cee78]
  - @platforma-sdk/model@1.45.17

## 2.5.0

### Minor Changes

- 3ef2381: Generelazation filters and annotations

### Patch Changes

- Updated dependencies [3ef2381]
  - @platforma-sdk/model@1.45.0

## 2.4.30

### Patch Changes

- 5da4817: Remove generated svg components to favor the PlSvg component
- c521792: autocomplete - avoid empty options list on every opening

## 2.4.29

### Patch Changes

- Updated dependencies [31a1ac2]
  - @platforma-sdk/model@1.44.14

## 2.4.28

### Patch Changes

- Updated dependencies [fcdb249]
  - @platforma-sdk/model@1.44.13

## 2.4.27

### Patch Changes

- @platforma-sdk/model@1.44.8

## 2.4.26

### Patch Changes

- Updated dependencies [18203d0]
  - @milaboratories/helpers@1.12.0
  - @platforma-sdk/model@1.44.5

## 2.4.25

### Patch Changes

- @platforma-sdk/model@1.44.5

## 2.4.24

### Patch Changes

- @platforma-sdk/model@1.44.4

## 2.4.23

### Patch Changes

- 900b8fa: fix dropdown list position

## 2.4.22

### Patch Changes

- Updated dependencies [ef22c49]
  - @milaboratories/helpers@1.11.0
  - @platforma-sdk/model@1.44.1

## 2.4.21

### Patch Changes

- Updated dependencies [261a742]
- Updated dependencies [a9517a8]
- Updated dependencies [d5cbbd8]
  - @milaboratories/helpers@1.10.0
  - @platforma-sdk/model@1.43.29

## 2.4.20

### Patch Changes

- @platforma-sdk/model@1.43.29

## 2.4.19

### Patch Changes

- Updated dependencies [ed7a454]
  - @platforma-sdk/model@1.43.21

## 2.4.18

### Patch Changes

- Updated dependencies [0a11758]
  - @platforma-sdk/model@1.43.18

## 2.4.17

### Patch Changes

- Updated dependencies [916de57]
  - @milaboratories/helpers@1.9.0
  - @platforma-sdk/model@1.43.14

## 2.4.16

### Patch Changes

- Updated dependencies [5cc2e06]
  - @milaboratories/helpers@1.8.1
  - @platforma-sdk/model@1.43.2

## 2.4.15

### Patch Changes

- @platforma-sdk/model@1.43.2

## 2.4.14

### Patch Changes

- Updated dependencies [d60cc17]
  - @platforma-sdk/model@1.43.0

## 2.4.13

### Patch Changes

- Updated dependencies [fc0eb68]
  - @milaboratories/helpers@1.8.0
  - @platforma-sdk/model@1.42.51

## 2.4.12

### Patch Changes

- Updated dependencies [6bc20d1]
  - @platforma-sdk/model@1.42.51

## 2.4.11

### Patch Changes

- Updated dependencies [3d9638e]
  - @platforma-sdk/model@1.42.47

## 2.4.10

### Patch Changes

- @platforma-sdk/model@1.42.46

## 2.4.9

### Patch Changes

- Updated dependencies [b2e7c82]
  - @milaboratories/helpers@1.7.0
  - @platforma-sdk/model@1.42.36

## 2.4.8

### Patch Changes

- @platforma-sdk/model@1.42.36

## 2.4.7

### Patch Changes

- Updated dependencies [27c258f]
  - @platforma-sdk/model@1.42.35

## 2.4.6

### Patch Changes

- e8f0e58: Added 2 new icons: analytics and file-logs

## 2.4.5

### Patch Changes

- b14b2fb: update dist builder
- Updated dependencies [b14b2fb]
  - @milaboratories/helpers@1.6.21
  - @platforma-sdk/model@1.42.23

## 2.4.4

### Patch Changes

- 6b9828a: Remove unused styles, fix lint warnings, update comments

## 2.4.3

### Patch Changes

- 56b404b: Add PlAutocompleteMulti component
- 3f93434: Packages configuration normalization
- Updated dependencies [3f93434]
  - @milaboratories/helpers@1.6.20
  - @platforma-sdk/model@1.42.20

## 2.4.2

### Patch Changes

- 604827a: [desktop] add button to save block error log to file

## 2.4.1

### Patch Changes

- Updated dependencies [b8105fb]
  - @platforma-sdk/model@1.42.15

## 2.4.0

### Minor Changes

- 5c49322: Allow any key types in PlDropdownRef

### Patch Changes

- 68776f8: Prevent Teleport-using components from triggering outside click

## 2.3.29

### Patch Changes

- @platforma-sdk/model@1.42.10

## 2.3.28

### Patch Changes

- @platforma-sdk/model@1.42.8

## 2.3.27

### Patch Changes

- Updated dependencies [636088d]
  - @platforma-sdk/model@1.42.4

## 2.3.26

### Patch Changes

- 911f928: Fix PlNumberField min/max constraint

## 2.3.25

### Patch Changes

- @platforma-sdk/model@1.42.1

## 2.3.24

### Patch Changes

- @platforma-sdk/model@1.42.0

## 2.3.23

### Patch Changes

- e2a1629: update dependencies

## 2.3.22

### Patch Changes

- 093dbda: explicit setup z-index

## 2.3.21

### Patch Changes

- c29b40f: use uniq custom condition
- Updated dependencies [c29b40f]
  - @milaboratories/helpers@1.6.19
  - @platforma-sdk/model@1.41.6

## 2.3.20

### Patch Changes

- Updated dependencies [41140f4]
  - @platforma-sdk/model@1.41.4

## 2.3.19

### Patch Changes

- Updated dependencies [d469422]
  - @platforma-sdk/model@1.41.3

## 2.3.18

### Patch Changes

- Updated dependencies [28b630f]
  - @platforma-sdk/model@1.41.2

## 2.3.17

### Patch Changes

- Updated dependencies [e48177a]
  - @platforma-sdk/model@1.41.1

## 2.3.16

### Patch Changes

- Updated dependencies [e7c0edb]
  - @platforma-sdk/model@1.41.0

## 2.3.15

### Patch Changes

- 9bb26ff: PlAgDataTableV2 - linker columns handling fix
- Updated dependencies [9bb26ff]
  - @platforma-sdk/model@1.40.6

## 2.3.14

### Patch Changes

- 5e69d64: Add annotations components and model
- Updated dependencies [5e69d64]
  - @milaboratories/helpers@1.6.18
  - @platforma-sdk/model@1.40.5

## 2.3.13

### Patch Changes

- 98eded5: Update styles

## 2.3.12

### Patch Changes

- 2273454: Dont use permament svg w/h

## 2.3.11

### Patch Changes

- Updated dependencies [890240e]
  - @platforma-sdk/model@1.40.1

## 2.3.10

### Patch Changes

- 30ce5da: Updated `PlNumberField` to handle fractional increments/decrements better
- Updated dependencies [30ce5da]
  - @platforma-sdk/model@1.40.0

## 2.3.9

### Patch Changes

- 986c20c: computedCached moved to uikit, watchCached implemented

## 2.3.8

### Patch Changes

- Updated dependencies [c12345a]
- Updated dependencies [c12345a]
  - @platforma-sdk/model@1.39.18

## 2.3.7

### Patch Changes

- bc814d2: Fix: stop click propagation from FileDialogModal

## 2.3.6

### Patch Changes

- 8aec1b5: add icons

## 2.3.5

### Patch Changes

- 66a2689: update package json deps

## 2.3.4

### Patch Changes

- @platforma-sdk/model@1.39.8

## 2.3.3

### Patch Changes

- @platforma-sdk/model@1.39.7

## 2.3.2

### Patch Changes

- Updated dependencies [d525c60]
  - @platforma-sdk/model@1.39.6

## 2.3.1

### Patch Changes

- Updated dependencies [3b46d33]
- Updated dependencies [3b46d33]
  - @platforma-sdk/model@1.39.0

## 2.3.0

### Minor Changes

- bd788f9: PlAgDataTable V1 removed, V2 significantly changed

### Patch Changes

- Updated dependencies [bd788f9]
  - @platforma-sdk/model@1.38.0

## 2.2.98

### Patch Changes

- d60b0fe: Chore: fix linter errors
- Updated dependencies [d60b0fe]
  - @platforma-sdk/model@1.37.18

## 2.2.97

### Patch Changes

- e210414: Reimplement interface for PlElementList
- Updated dependencies [e210414]
  - @milaboratories/helpers@1.6.17

## 2.2.96

### Patch Changes

- 8236387: Grouping in PlDropdown
- Updated dependencies [8236387]
  - @milaboratories/helpers@1.6.16
  - @platforma-sdk/model@1.37.14

## 2.2.95

### Patch Changes

- 70eff11: update plelementlist interface

## 2.2.94

### Patch Changes

- Updated dependencies [10e5841]
  - @platforma-sdk/model@1.37.11

## 2.2.93

### Patch Changes

- c6b4dd2: Extend interface for PlElementList

## 2.2.92

### Patch Changes

- 37800c5: Public tools packages

## 2.2.91

### Patch Changes

- 2c3bb60: Developer build ui-examples don't required build/watch for deps

## 2.2.90

### Patch Changes

- 6ffe944: PlAgDataTableV2 refactoring
- 6ffe944: PlAgDataTable types fixed

## 2.2.89

### Patch Changes

- 60540e8: Fix: return platforma variable declaration to global scope

## 2.2.88

### Patch Changes

- e9d02ae: Correct clear icon color

## 2.2.87

### Patch Changes

- 45badc9: PlElementList implementation

## 2.2.86

### Patch Changes

- 8248b67: Fix svg icons ids collisions

## 2.2.85

### Patch Changes

- 2299e3e: Fix loading icon in the PlMultiDropdown and multi path mask icons (clipboard and similar)

## 2.2.84

### Patch Changes

- 540e690: Unified svg icon component

## 2.2.83

### Patch Changes

- 697b8a5: Replace all aliases to relative paths

## 2.2.82

### Patch Changes

- 54ebbe9: PlAgDataTable: fix reset hidden columns state, remove scroll to top after reordering columns

## 2.2.81

### Patch Changes

- d707ab4: Unify error processing in uikit

## 2.2.80

### Patch Changes

- cd3b6d5: Bump vite version and related plugins

## 2.2.79

### Patch Changes

- 4ccd249: Implementation PlErrorBoundary over reusable PlErrorAlert + PlClibpboard

## 2.2.78

### Patch Changes

- 84656a6: Get rid of .cjs and .umd in ui packages

## 2.2.77

### Patch Changes

- a23199f: PlFileInput support custom errors

## 2.2.76

### Patch Changes

- 576a72e: Removed reactivity from extensions for IPC serialization

## 2.2.75

### Patch Changes

- 2aa0f3c: PlAgDataTable row selection improvements

## 2.2.74

### Patch Changes

- d82a569: Add `indeterminate` prop support for PlCheckbox\[Base\]

## 2.2.73

### Patch Changes

- 959fe5c: update autocomplete behavior

## 2.2.72

### Patch Changes

- c831288: PlLogView: do not scroll down in network check

## 2.2.71

### Patch Changes

- 02f781b: Add "refresh status" button to Monetization component

## 2.2.70

### Patch Changes

- 141aebc: Minor monetization sidebar appearance fixes

## 2.2.69

### Patch Changes

- e51c9bb: sdk/ui-vue: stop click propagation when clicking close button in pl-notification-alert component

## 2.2.68

### Patch Changes

- fc63533: Add PlRadio and PlRadioGroup components

## 2.2.67

### Patch Changes

- 468e3d6: add autocomplete component

## 2.2.66

### Patch Changes

- 168d2eb: Move useWatchFetch to uikit

## 2.2.65

### Patch Changes

- c021ce8: [mnz] Block Product Status Component

## 2.2.64

### Patch Changes

- edaadd1: Changed cursor to pointer for PlAccordionSection

## 2.2.63

### Patch Changes

- 0d465bf: Fixed: PlDropdownMulti does not keep selection order in ui

## 2.2.62

### Patch Changes

- 22871ac: uikit and ui-vue: get global platforma from preload via hook. Now we could defined a hook and return new platforma that overrides some behaviours. It's needed for keeping old compat

## 2.2.61

### Patch Changes

- b00fefd: PlFileDialog: handle absolute paths in breadcrumbs (we got them in ssh deployment)

## 2.2.60

### Patch Changes

- be32396: Fix vue warning, when useTemplateRef uses the same name as variable (https://github.com/vuejs/core/issues/11795)

## 2.2.59

### Patch Changes

- 13e3124: added new type for columns

## 2.2.58

### Patch Changes

- 2970f8d: [blocks] Move to standard QC components (progress & qc bars) in all upstream blocks

## 2.2.57

### Patch Changes

- 0c5753b: [sdk/ui-vue] create component plSplash for “Loading” splash screen

## 2.2.56

### Patch Changes

- 4f23447: [sdk/ui-vue] Fix PlAccordionSection "twitching"

## 2.2.55

### Patch Changes

- 852dcbf: add subset icon

## 2.2.54

### Patch Changes

- 30f0eed: update pl-number-field

## 2.2.53

### Patch Changes

- 9fc0f34: Added new component PlSplash

## 2.2.52

### Patch Changes

- 821c240: [sdk/ui-vue] PlFileDialog search doesn’t affect “select all”

## 2.2.51

### Patch Changes

- 3df530d: text wrap

## 2.2.50

### Patch Changes

- 56f7e84: Migrate from scss imports to use & forward rules

## 2.2.49

### Patch Changes

- ca66b2a: [ui-kit] Check that all standard components have tooltip slot

## 2.2.48

### Patch Changes

- 3ff9dcd: Enable nested source maps in dev sdk mode

## 2.2.47

### Patch Changes

- 93e9a66: [sdk/ui-vue] Align PlDialogModal with figma (size props, etc)

## 2.2.46

### Patch Changes

- 9b5a692: [sdk/ui-vue] Histogram

## 2.2.45

### Patch Changes

- 32966e6: [desktop] Custom design for “+ add graph“ etc. sections

## 2.2.44

### Patch Changes

- 178c642: fix PlAgChartStackedBarCell styling

## 2.2.43

### Patch Changes

- ad4719e: added dropdownmultiref and loading status

## 2.2.42

### Patch Changes

- af400eb: Fixed types

## 2.2.41

### Patch Changes

- 16c729a: [sdk/ui-vue] Proportion box with legend (cell)

## 2.2.40

### Patch Changes

- 78d049b: added PlProgressCell

## 2.2.39

### Patch Changes

- 32f7bf7: TabOption exported

## 2.2.38

### Patch Changes

- 28b2b5c: [sdk/ui-vue] Proportion box with legend (standalone)
- 0cce397: Add the first implementation of the PlChartStackedBar component

## 2.2.37

### Patch Changes

- 54cdf0f: added scroll support for sortable

## 2.2.36

### Patch Changes

- 4208dcf: added PlLoaderCircular

## 2.2.35

### Patch Changes

- 22685b6: uikit: forbid text wrapping in PlBtnGroup options

## 2.2.34

### Patch Changes

- 4360a85: fix: add PlAgCellStatusTag (need update platforma deps)

## 2.2.33

### Patch Changes

- 9799fa1: [Ui-kit] Proper Cursor Styles in Dropdown Fields

## 2.2.32

### Patch Changes

- 8cb8082: [sdk-ui/vue] Migrate icon in PlBtnGhost to 24px

## 2.2.31

### Patch Changes

- ddff372: [sdk/ui-vue] PlDropdownLine glitch

## 2.2.30

### Patch Changes

- ca01bd7: [sdk/ui-vue] PlDropdownLine changing options labels is not watched properly

## 2.2.29

### Patch Changes

- 07afde6: Fix PlBlockPage title overflow bug (set overflow ellipsis and title attribute if needed)

## 2.2.28

### Patch Changes

- ec69dca: added support PlAgTextAndButtonCell for axis and fixed styles

## 2.2.27

### Patch Changes

- ec3bffe: Create a shareable eslint config as an npm package (and use it)

## 2.2.26

### Patch Changes

- f38f686: fixed styles

## 2.2.25

### Patch Changes

- 63722de: Bug: Ctrl+Click selection does not work in Samples&Data on Windows

## 2.2.24

### Patch Changes

- 56421e3: Remove local storage from the list of remote storages
- 6dcee2e: [MILAB-682] Remove local storage from list of remote storages (small format fix)

## 2.2.23

### Patch Changes

- dec84ba: Fix PlTextField disabled state and support ctrl in the multiple file selection

## 2.2.22

### Patch Changes

- 6dfa829: uikit: Add technical DropdownOverlayComponent

## 2.2.21

### Patch Changes

- 2b98d93: Fix PlTextField inner input font

## 2.2.20

### Patch Changes

- 556765e: uikit: export PlCloseModalBtn

## 2.2.19

### Patch Changes

- 0cfb225: fixed styles

## 2.2.18

### Patch Changes

- 401f5f4: Add new component PlSearchField + some PlFileDialog css fixes
- b078d28: [sdk/ui-vue] New open file control, using native OS open dialog and clear UX for selecting local or remote file

## 2.2.17

### Patch Changes

- e3d4cd0: Added PlAgGridColumnManager component and fixed a bug in useSortable that caused the drag element to move without the handle class.

## 2.2.16

### Patch Changes

- 18841ab: File dialog: clear search string when dir changes

## 2.2.15

### Patch Changes

- d1b4cd1: css fix: add flex: 1 to the main BlockPage title slot

## 2.2.14

### Patch Changes

- 1631d74: [sdk/ui-vue] Create editable title component

## 2.2.13

### Patch Changes

- 158e990: [sdk/ui-vue] PlFileDialog: add substring filter in remote file selection dialog

## 2.2.12

### Patch Changes

- 6f56890: Never show full path in PlFileInput body, show full path in tooltip

## 2.2.11

### Patch Changes

- 9a1140c: Add no-body-gutters property to the PlBlockPage components

## 2.2.10

### Patch Changes

- ec5be92: Accordion + simple section separator

## 2.2.9

### Patch Changes

- 166c161: remove global hidden webkit-srollbar

## 2.2.8

### Patch Changes

- f120c91: added tooltip for copy button

## 2.2.7

### Patch Changes

- 40fe1d4: Used PlLogView to display errors and fixed a bug with the copy button

## 2.2.6

### Patch Changes

- a53abfe: updated icons
- f908594: Fix dropdown label

## 2.2.5

### Patch Changes

- 26a5c2e: Add 'closeOnOutsideClick' option to the PlDialogModal(s)

## 2.2.4

### Patch Changes

- 54b4409: Implemented Split Button and added borders for ag-grid-sidebar

## 2.2.3

### Patch Changes

- dfa2765: fix PlLogView dimensions

## 2.2.2

### Patch Changes

- d85c758: Implement PlTabs component

## 2.2.1

### Patch Changes

- c7f9363: file dialog hotfix

## 2.2.0

### Minor Changes

- 71f6910: Update icon set

## 2.1.3

### Patch Changes

- 948c9f3: Implement teleported options for the PlDropdownMulti
- 335c3ba: Implement pl-dropdown (v2)
- 9315283: Update PlLineDropdown (teleported options)

## 2.1.2

### Patch Changes

- 17d8609: Undefined options will trigger the display of a loading status for the component.

## 2.1.1

### Patch Changes

- f04b8da: Fixed styles

## 2.1.0

### Minor Changes

- 2d1f8a8: Create “numeric” mode in PlTextField

## 2.0.13

### Patch Changes

- 5df9d1a: fixed styles and messages by default showErrorsNotification will be true

## 2.0.12

### Patch Changes

- 09f0974: Fixed styles for PlBtnGroup

## 2.0.11

### Patch Changes

- 5fd8ff2: make ghost button width auto

## 2.0.10

### Patch Changes

- d81ec02: Bring password visibility icon to Adobe standard

## 2.0.9

### Patch Changes

- 5cdfeb3: Added label and changed background gradient for error

## 2.0.8

### Patch Changes

- 4a745bf: Added password type for PlTextField

## 2.0.7

### Patch Changes

- 969a083: [uikit] Initial scrolling / auto scrolling on the last line in PlLogView

## 2.0.6

### Patch Changes

- c16492e: Update icon-set

## 2.0.5

### Patch Changes

- 8de9a0b: Add max retries parameter to PlLogView (in case of AnyLogHandle source)

## 2.0.4

### Patch Changes

- d6909bf: Add "append" slot to PlBtnGhost button

## 2.0.3

### Patch Changes

- 50f7459: Dep upgrade, vitest in particular

## 2.0.2

### Patch Changes

- 478dc27: some fixes

## 2.0.1

### Patch Changes

- 7c9d23c: Add 24_delete-bin icon

## 2.0.0

### Major Changes

- cf824ad: fixed styles for modal window

### Patch Changes

- a0854a3: Small common ui fixes
- cdb6c31: uikit: dynamically generate icon types
- e62ed59: Added component PlFileInput for AgGrid cell

## 1.2.30

### Patch Changes

- 6737e02: [sdk/ui-vue] `PlLogView` support log handle as :value

## 1.2.29

### Patch Changes

- f4e8fa6: do not consider lastError as error state

## 1.2.28

### Patch Changes

- 0b11a0a: fix close modal btn border radius

## 1.2.27

### Patch Changes

- 7f90dda: bring the dialog modal in line with the design

## 1.2.26

### Patch Changes

- 2c914cc: add the Typography example page to the ui-examples block

## 1.2.25

### Patch Changes

- 9dae9aa: migration to new LS SDK model

## 1.2.24

### Patch Changes

- 485f533: Fix PlDialogModal styles

## 1.2.23

### Patch Changes

- 0bc5034: PlFileDialog: get a default storage by initialPathHome

## 1.2.22

### Patch Changes

- f782eea: add "label or text" options to PlBtnGroup and PlCheckboxGroup components

## 1.2.21

### Patch Changes

- 03933b1: fix tooltip z-index

## 1.2.20

### Patch Changes

- db794fa: fix padding in the base dropdown

## 1.2.19

### Patch Changes

- 60e38dc: Add PlDropdownRef component, update examples

## 1.2.18

### Patch Changes

- 4628369: fix new sass nesting rules

## 1.2.17

### Patch Changes

- f7f1691: Fix slide modal content scroll

## 1.2.16

### Patch Changes

- 7a12b39: Add useWatchFetch usable

## 1.2.15

### Patch Changes

- 9ea877e: modals modals modals

## 1.2.14

### Patch Changes

- 8db877c: Implement "output" prop for PlLogView component

## 1.2.13

### Patch Changes

- 09fa81a: Added settings-2 icon

## 1.2.12

### Patch Changes

- 95f1b0d: Make any dropdown option accept "label" or "text" fields (for backward compatibility)

## 1.2.11

### Patch Changes

- 60223f4: Update example blocks, fix h1-h6 colors in uikit

## 1.2.10

### Patch Changes

- aff132f: Create ui-examples block, add PlSlideModal example

## 1.2.9

### Patch Changes

- 156a72d: Add PlLogView component

## 1.2.8

### Patch Changes

- 4fe1674: add basic ui to test-enter-numbers block

## 1.2.7

### Patch Changes

- add109d: fix modal shadow click

## 1.2.6

### Patch Changes

- d9f5f2b: export useLabelNotch

## 1.2.5

### Patch Changes

- 5f95b40: This fixes #29

## 1.2.4

### Patch Changes

- da1e029: add isolatedModules true to the root tsonfig

## 1.2.3

### Patch Changes

- a58af16: minor fixes for ui repos build scripts
