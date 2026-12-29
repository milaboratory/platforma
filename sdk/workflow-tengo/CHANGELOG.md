# @platforma-sdk/workflow-tengo

## 7.8.0

### Minor Changes

- 6f19e97: A `splitByAxes` column has its own id kind, `ColumnSplitId`: the source and the fixed values, nothing else. Renaming a sample or adding its label later keeps the user's sorting, filters and column settings for its columns, and tables with thousands of split columns need less memory. Saved table state is converted.

  The spec of a split column follows from its id alone, the same in `splitByAxes`, `ColumnRecipe(id)`, `reconstructSpecFromId`, the table and the workflow's column bundle: the fixed values in the domain, and a `split:` trace entry with the raw value for each fixed axis. The sample labels are display data and no part of a split column: neither its id nor its recipe holds them. They are looked up where columns are labelled, from the `pl7.app/label` column of the axis that the split fixes, so a split column gets the same labels however it was built, also from its id.

  In a table the labels are read as the cells of a labelled axis are. `createPlDataTableV3` reads no label. The `label` of a column's `columnsMeta` entry is now text or a list of parts (`PlDataTableLabel`): a label that names a split value holds the value and the id of its label column as a part, `{ type: "valueLabel", value, labelColumn }`, and the table's PFrame holds that column. `PlAgDataTableV2` reads the labels from the PFrame and shows them in the headers, the Columns panel, the Filters panel and the CSV export, however the label column stores its data. Update `@platforma-sdk/ui-vue` together with `@platforma-sdk/model`. `findAxisLabelColumns` gives the label column of an axis from the specs alone.

  Code that read `columnsMeta.columns[id].label` as a string no longer type-checks. Call `resolveColumnLabels(fullPframeHandle, columnsMeta)` from `@platforma-sdk/ui-vue`: it reads the labels and gives the metadata with every label as text, `PlDataTableColumnsMeta<string>`. The `columnsMeta` prop of `PlTableFiltersV2` and `PlAgCsvExporter` takes that type.

  `deriveDistinctLabelParts` gives the labels of `deriveDistinctLabels` as the parts each is made of: the column's own label, the trace entries with their types, qualification tags, the linker postfix and the separators. `derivedLabelText` gives the text of one label's parts. `deriveDistinctLabels` gives the same text as before.

  `deriveColumnOptions` and `deriveRecipeOptions` read the labels in the model, so they show them only for label columns stored as inline JSON. `deriveDistinctLabels` takes such labels as an entry's `traceLabels`, which a `createSplitTraceLabelsFinder()` finder gives for a recipe; over the specs alone it shows the raw values. `hasColumnSplitLayer` tells whether a column id is one column of a split.

  `splitByAxes` no longer takes the `axisValuesLabels` option, and `SplitByAxesOpts` is gone. To take the labels from another source, pass it to `createSplitTraceLabelsFinder`.

  Update `@platforma-sdk/workflow-tengo` together with `@platforma-sdk/model`: an older workflow does not find a split column in its column bundle.

  A filter group that the user emptied stays empty when an older saved state is converted. Before, the default filters came back.

### Patch Changes

- @platforma-open/milaboratories.software-ptabler@2.3.2
- @platforma-open/milaboratories.software-ptexter@1.2.8

## 7.7.1

### Patch Changes

- 4256173: `oomRetry()` also retries MMseqs2's own out-of-memory errors: "Cannot fit databases into ..." and failed allocations.

## 7.7.0

### Minor Changes

- 1a947ef: `pt.workflow().memSlope()` and the `memSlope` option of `xsv.importFile` accept a fractional slope, e.g. `0.03` GiB of RAM per GiB of input. Before, the slope had to be an integer, so a step that needs far less than 1 GiB per GiB of input could only take slope 0, which stops the request from growing with input, or slope 1, which over-requests on large inputs. A fraction keeps three decimals and is rounded up, and the request is rounded up to the byte. An integer slope gives the same formula as before, so existing requests and template hashes do not change.

## 7.6.0

### Minor Changes

- 05de11e: pt: auto-sized steps retry up to 2 times after an out-of-memory failure (`exec.builder().oomRetry()`: 2x, then 4x the memory) where the backend and the queue support it. There the default request is 2 GiB + 7 x input size, floor 2 GiB (was 4 GiB + 10 x, floor 4 GiB). Elsewhere the defaults are unchanged and there is no retry. A step with `.mem()` runs once, as given. `.memIntercept()` accepts 2 GiB and up. `pt.sizing.ramFormula` takes an optional `canRetry` (default false: the defaults as before). Auto-sized steps recompute once in existing projects.

## 7.5.1

### Patch Changes

- 617a9ad: `pframes.processColumn` splits inputs with many groups over child template runs, so one run no longer exceeds the backend's 1-minute template limit. Option `maxGroupsPerShard` overrides the shard size.

## 7.5.0

### Minor Changes

- 77e85eb: Exec time limits: `exec.builder().timeLimit(v)` and the `timeLimit` key of `.resources({ ... })` bound how
  long one run may take once the software starts (seconds, or a duration string such as `"30m"`, `"24h"`,
  `"1h30m"`). The limit travels in the compute quota as whole seconds; a backend that enforces it
  (`exec.hasRunTimeLimit`) kills a run that goes over and reports `TimeIsUp`, which a `.fallbacks()` handler
  can catch — for example with a copy of the builder that has a larger limit. Without a limit the backend's
  default applies; a backend without time limits ignores the field.

### Patch Changes

- 0d7c7a4: The exec time limit travels in the compute quota as `timeLimitSeconds`, the key the backend reads.
  - @platforma-open/milaboratories.software-ptabler@2.3.2
  - @platforma-open/milaboratories.software-ptexter@1.2.8

## 7.4.0

### Minor Changes

- 6575740: `exec.builder().oomRetry()`: retry an OOM twice with more RAM, without building the retry copies by hand. `.oomRetryMultiplier(x)` sets the step (default 2; a decimal keeps 3 places and rounds up). A RAM formula scales as a formula. Out-of-memory errors a program reports itself (a full Java heap, MiXCR's "Not enough memory", a Python `MemoryError`) get the same retries. Off unless called.

  ts-builder: `lint` and `fmt` find their default configs in the bundled CLI.

## 7.3.1

### Patch Changes

- b72aad4: A custom metric that only a fallback plan reads runs only when that plan runs. Before, the builder rendered
  every plan's metric jobs up front and passed them in a regular input, so such a metric ran on every job,
  even when the first attempt succeeded, and the first attempt started only after it finished. A fallback
  plan now carries its metric jobs unrendered; the outcome router renders them when it runs the plan, and
  exec-impl waits for them as it does for the first attempt's.

## 7.3.0

### Minor Changes

- 97e91ce: Custom metrics for resource formulas. `exec.formula.customMetric(name, tag | files, tpl, { default }?)` is a
  formula leaf like `size` / `lineCount`, computed before the sized job by the author's template over input
  files. The template gets `files` and returns `output`: a JSON object with a non-negative number per metric
  (a float is floored), or one number when a single metric reads it. Metrics of one template over the same files
  share one run, so one run can feed several metrics. Fallback plans read custom metrics too. A backend that
  cannot evaluate formulas uses the dimension's `.staticFallback()`, so the template never runs there.

  The metric outputs are meta inputs, like the formulas: neither the metric values nor which formula a block
  picks change the exec's identity, so a finished job is reused. exec-impl waits for them and evaluates the
  formulas that read them. `exec.formula.evaluateWith(formula, values)` evaluates a formula with given metric
  values, for block tests. Ephemeral templates can await an optional input (`awaitState("name,?", ...)`), and
  find meta inputs by name.

- 5623b18: Output metrics for resource formulas. An exec result's `metric(name, fileName, { key, default })`
  reads a number from a JSON file the exec saved with `saveFileContent()`,
  for the resources of a later exec: no template, no extra job. `stdoutMetric(name, opts)` does the same over
  stdout saved with `saveStdoutContent()`. Like custom metrics, the saved output is a meta input of the later
  exec, so its value stays out of the exec's identity.

  A formula's `.times()` takes a decimal multiplier (3 places, product rounded up), so coefficients like 8.3
  need no integer scaling. `exec.formula.planMetrics()` resolves the formulas of one exec and lists the metric
  inputs it needs.

## 7.2.1

### Patch Changes

- 05edf8c: Fix every exec on backends 5.0.0–5.0.6 failing with `PermissionDenied: writing "Service" field in "RunCommand/executor:3" is restricted`. An exec runs on RunCommand v3 only on backends that report `oomFailReason` (5.1.0 and later), whose v3 schema takes the action context link. On 5.0.x it runs on RunCommand v2.

## 7.2.0

### Minor Changes

- 1b914cb: Exec fallbacks on a backend that does not report OOM (no `oomFailReason` feature: Kubernetes backends before it, or one whose job watch reads no pods): the OOM plan with the most RAM runs in place of the root, since an OOM there reads as `UnknownError` and no OOM handler would fire. Handlers of the other reasons stay. New feature flag `feats.oomFailReason`.

## 7.1.0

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

- @platforma-open/milaboratories.software-ptabler@2.3.2
- @platforma-open/milaboratories.software-ptexter@1.2.8

## 7.0.0

### Major Changes

- b511609: Every exec must state its CPU and RAM requests: `.cpu()` and `.mem()`, or `.resources({ cpu, ram })`
  with numbers or formulas. An exec that leaves either out is refused when the workflow is rendered
  ("exec.builder: a cpu request is required" / "a ram request is required"), instead of running on its
  queue's defaults (16 cores and 32 GiB on the heavy queue), which fit no command in particular. The
  block run telemetry shows what a command really uses. A zero RAM or VRAM size string (`.mem("0GiB")`)
  is refused the same way.

### Minor Changes

- 25f446f: Exec fallbacks. `exec.builder()` gains `copy()`, `fallbacks(policy)`, `verify()` and `plan()`;
  the run result gains `getAttempts()`. On a backend with RunCommand v3 a software failure is an
  outcome: the outcome router runs the plan the policy names for the failure reason (SoftwareError
  by exit code or log match, OOM, GPUMissed with backendHasGPU / timeout, ...), up to the backend's attempt cap, and raises the
  same error text as before plus the attempt history when nothing applies. A successful attempt is
  saved with WorkdirSave v3, when the backend has it, and restarted from a fresh working directory when that directory was
  lost (a database restored from a snapshot), within the backend's infrastructure attempt budget. An
  attempt the infrastructure failed (`InfraError`: a launch the cluster or the host refused, an image
  that could not be pulled) is restarted the same way, on RunCommand v3: the workflow decides on every
  infrastructure failure, and the backend relaunches nothing itself, an OOM kill included (a block
  without an OOM handler fails on it). Infrastructure failures do not count against the attempt cap. With fallbacks the
  stdout / stderr stream is a `StreamCollection/1` that follows the running attempt. An exec without
  fallbacks renders the same `exec.exec` inputs as before. On a backend without RunCommand v3 no
  failure is seen: a GPU plan gives way to its GPUMissed plan, then the OOM plan with the most RAM
  runs in place of the plan reached, or that plan when there is no OOM handler, with a notice.

  A job that no plan can continue fails with every attempt's log kept: each attempt's stream ends on
  its own saved file, and so does the stream a viewer follows. The backend numbers the attempts of a job: a
  fallback or a restart links the outcome of the run it continues, and the outcome carries the job's
  counts. An attempt whose GPU was never granted does not count against the attempt cap, and a restart
  (the RunCommand option `restarted`) spends the backend's infrastructure attempt budget
  (`infraAttemptLimit`). Needs a backend with milaboratory/pl#2502.

  Every command, RunCommand v3 included, is linked to the block's action context, so its run records
  carry the block. RunCommand v3 needs a backend whose v3 schema takes the link (milaboratory/pl#2471).

  `getAttempts()` is a record of how a run went, not a completion signal: on a result reused from an
  exec rendered by an SDK before this one it never resolves, so do not await it.

### Patch Changes

- @platforma-open/milaboratories.software-ptabler@2.3.2
- @platforma-open/milaboratories.software-ptexter@1.2.8

## 6.25.0

### Minor Changes

- 067b04b: A dataset's enrichment is named by its column id. `DatasetOption.enrichments` and `DatasetSelection.enrichments` hold `{ id, label }` entries (`DatasetEnrichment`), where `id` is the id of the discovered column. `tableBuilder.addColumn` / `addColumns` take a column id — a block output or a discovered column — and `{ id, label }` entries. `EnrichmentRef`, `EnrichmentStep`, `LabeledEnrichmentRef`, `createEnrichmentRef` and `isEnrichmentRef` are removed; `tableBuilder` no longer takes `{ __isEnrichment: "v1" }` maps. A dataset selection saved with enrichments in the old format has to be picked again.

### Patch Changes

- @platforma-open/milaboratories.software-ptabler@2.3.2
- @platforma-open/milaboratories.software-ptexter@1.2.8

## 6.24.3

### Patch Changes

- 3c6a385: Fix annotations failing with "tpl.body() callback must return the same list of outputs". The annotations template no longer imports :workflow, whose outputs were added to it now that the backend evaluates each module once per run.

  Subsets exported by annotations now show their rule label in dataset pickers instead of "Unlabeled", once the annotation block is rerun.

## 6.24.2

### Patch Changes

- 8515c5b: A multi-result query result also links its data map as `dataMap`, and the `PColumnBundle` await state waits for it. A template that reads a bundle with `addMulti` no longer runs before the data map of the query reaches the result, for family-2 queries too. `data` is kept for templates that await it; the unmarshaller reads the map from whichever of the two is set.

## 6.24.1

### Patch Changes

- 02dc91f: Fix `smart.field.getValue: field "data" is not set` when a template that awaits only the specs of a multi-result query (for example the `PColumnBundle` state over a bundle with `addMulti`) runs before the data map of the query is set. The items of such a result now carry a future of their data.

## 6.24.0

### Minor Changes

- a992704: pt.workflow().name(...) names the ptabler run in telemetry and job listings

### Patch Changes

- 3bc40f8: pframes.processColumn batch mode: size batches from the real post-filter row count, not the pre-filter input.

  When a filtered column (a subset) was passed to batch mode, the orchestrator estimated the batch count from the unfiltered input and raised the batch size to keep the total under `batch.maxBatches`. The split step re-derives the count from the true post-filter rows, but it can only grow the batch size, never shrink it, so the inflated size was never undone. A small subset of a large inline-JSON column then ran as a few large batches instead of many small parallel ones (same results, lower parallelism).

  The orchestrator no longer sizes batches from any pre-count — it has none it can trust (partition counts for partitioned inputs, pre-filter counts for filtered ones). The cap is enforced per isolation scope in `:pframes.process-pcolumn-batch-split`, which has the true count. Batch boundaries change for filtered inputs, so previously cached per-batch results are invalidated once.

## 6.23.0

### Minor Changes

- 863d3f0: `xsv.importFile` accepts `memFloor`, `memSlope` and `memIntercept`. They set the auto-sized RAM request of the import, the same way the setters of `pt.workflow()` do, and apply to "Parquet" storage. Before, a block could only replace the request with a fixed `mem`, so an import of a large table kept the default slope of 10 and asked for more memory than a node has.

## 6.22.5

### Patch Changes

- 3a7d90c: exec: `getStdoutStream()` / `getStderrStream()` now read the stream from a dedicated exec output with a single pure getter. Before, the stream went through the `fileStreams` map with an ephemeral getter, which deduplication cannot see, so an exec whose log a block output referenced was re-executed on every re-run instead of being recovered.

  exec: remove the unused `streamFile()` builder method, `getFileStream()` and the exec template's `fileStreams` output. A stream of an arbitrary file could only be read through the `fileStreams` map, which becomes final only when the command exits, so it had the same recovery problem and could not be fixed the same way.

## 6.22.4

### Patch Changes

- c1869c8: Update pframes-rs-node, pframes-rs-wasip2 and polars-pf to 1.3.1. pframes-rs-node and polars-pf get fixes for security advisories in the Rust crates arrow, parquet, rustix and zstd. pframes-rs-wasip2 has no functional change. polars-pf also gets the spec engine changes of pframes-rs 1.3.0 (reverse linker traversal, an axis mapping underflow fix), which pframes-rs-wasip2 already has. Bump runenv-python-3 to 1.16.2, which bundles polars-pf 1.3.1 for ptabler.
- Updated dependencies [c1869c8]
- Updated dependencies [c1869c8]
  - @platforma-open/milaboratories.software-ptabler@2.3.2
  - @platforma-open/milaboratories.software-ptexter@1.2.8

## 6.22.3

### Patch Changes

- e628f46: Update pframes-rs-wasip2 to 1.3.0, which adds the `discoverRoots` request. `discoverColumns` and `buildQuery` behave as in 1.2.0.
  - @platforma-open/milaboratories.software-ptabler@2.3.1
  - @platforma-open/milaboratories.software-ptexter@1.2.7

## 6.22.2

### Patch Changes

- 581be9f: v2 workflow: the `effect` output omits its `imports` section when the body imports nothing, leaving an empty map; an effect that lists imports is unchanged.
  - @platforma-open/milaboratories.software-ptabler@2.3.1
  - @platforma-open/milaboratories.software-ptexter@1.2.7

## 6.22.1

### Patch Changes

- b278e85: Build on windows, iter 1. Technical release
- Updated dependencies [b278e85]
  - @platforma-open/milaboratories.software-ptabler@2.3.1
  - @platforma-open/milaboratories.software-ptexter@1.2.7

## 6.22.0

### Minor Changes

- daa13ed: `v2.workflow` renders a third output, `effect`, and calls the body as `fn(args, effect)`. `effect.importFile(source)` imports an upload grant (`upload://upload/…`) or a library file (`index://index/…`) and returns the imported file. The render lists each import under `effect.imports.<source>` as an `ImportEntry/1` with the fields `upload` (upload grants only), `progress` and `file`, so the engine reports the import and, for an upload grant, sends the upload; no block output has to. A body that succeeds always sets `effect`, with an empty `imports` map when nothing is imported, and `importFile` refuses calls made after the body has returned.

  Breaking for v2 workflows: a body declared as `func(args)` must become `func(args, effect)` — until it does, the render fails with `wrong number of arguments: want=1, got=2` — and the output guard now requires exactly `result`, `exports` and `effect`.

### Patch Changes

- bb23557: `validation`: a tag value may contain `=`, so a schema such as `string,regex=^x=y$` checks the whole regex instead of the part before its first `=`.

## 6.21.1

### Patch Changes

- fe4ff52: exec: `cache()` is deprecated. Use `cacheMillis`, `cacheSeconds`, `cacheMinutes`, `cacheHours` or `cacheDays`. The `cache()` doc comment now tells to build the duration with the 'times' library constants

## 6.21.0

### Minor Changes

- 3ba694e: Add `canonicalId()` to the template object (`tpl`): a pure template reads the canonical ID of its own renderer from the template body. The function fails in ephemeral templates, which have no canonical ID. Add `canonicalIdExposure` to `feats`: true when the backend reports `canonicalIDExposure`, `supportsScratchSpaceRequests` or `scratchSpace`.

  On backends that do not give final canonical IDs, the new internal `ll.canonical-id` library calculates a missing canonical ID on the template level with the backend formula. `anonymize` uses it, so it gives correct field names also on backends v4.2.0 to v4.3.0, which did not give the canonical ID of value resources. On those backends, anonymized names change one time. On backends before v1.34.0, which cannot calculate SHA-256, a missing canonical ID causes an error that tells to update the backend.

### Patch Changes

- @platforma-open/milaboratories.software-ptabler@2.3.0
- @platforma-open/milaboratories.software-ptexter@1.2.6

## 6.20.0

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

- @platforma-open/milaboratories.software-ptabler@2.3.0
- @platforma-open/milaboratories.software-ptexter@1.2.6

## 6.19.0

### Minor Changes

- c40e26d: Block action context in templates. `render()` sets the action context of the rendered template from the action context of the current renderer: a new `ActionContext` with a copy of the parent context baggage and its own `name` (the imported template name, or the new `name` option), linked from the parent context; a new sinkhole with the same baggage when the current renderer is in the sinkhole; nothing when it has no action context. The link is the render's optional `actionContext` service field, set once, so the template cannot change it. `render(tpl, inputs, { actionContext: false })` puts a template and everything below it into the sinkhole: reports are dropped, but the baggage passes down. `self.actionContext()` and `smart.resource.actionContext()` return a handle with `record(namespace, state, ...detail)` and `setReading(namespace, key, value)`, which write to the context with `tx.resourceKeyValueSetAsync`; `self.actionContext().baggage()` returns the baggage of the current context or sinkhole (e.g. `run-id`, `block-id`), and `render(tpl, inputs, { actionContext: { ...baggage } })` gives a render a new action context, for templates rendered outside a block. Exec and workdir resources a template creates (ComputeRequest, RunCommand, WorkdirFill, WorkdirSave) are linked to the template's action context with `actionContext.inherit(rid)`, so the runner and the data controller report into it. Every link is created in the transaction that creates the resource, before its inputs are locked. Everything is a no-op unless the backend has the primitives (`feats.kvAsync`, `feats.optionalFieldsInSchemas`).

## 6.18.0

### Minor Changes

- eff75ea: The v2 layer (`:v2.*`) for platforma2 workflows, unstable. platforma2 is the next block runtime: a block exports a typed values tree and downstream blocks read it through BContext/2 contexts. The layer has the `v2.workflow` entry (outputs `result` and `exports`), typed export constructors in `v2.exports`, the BContext/2 query API in `v2.bquery`, and the `v2.export-for-ui` template. In it a ref is `{block, workflow, name}`; a single lookup finds exactly one value or fails; query options are checked.

  `workflow.bquery` gains `forFamily(n)`, the query API of resolver family `n`: 1 is the existing functions (BResolveSingle/1, BResolveChoice/1 over BContext/1), 2 resolves over BContext/2; the shared result decoder decodes family-2 results. `pframes.bundle` gains `createBuilderWith` and `pframes.table-builder` gains `tableBuilderWith`, which take the query API to resolve with. The `:tpl` API gains `definedOutputs()`. Existing public signatures and the family-1 path are preserved, except that `resolve` no longer writes into the caller's options map.

## 6.17.3

### Patch Changes

- 1cb516a: pt.run() sends the ptabler workflow as gzip-compressed JSON. A workflow with many steps (for example, one frame for each sample) can be larger than the 4 MiB gRPC message limit of the platform. Before this change, such a workflow failed with "grpc: received message larger than max". On a backend without gzipEncode, pt.run() sends plain JSON as before. ptabler reads a workflow file with a ".gz" suffix (for example, "workflow.json.gz") as gzip-compressed.
- Updated dependencies [1cb516a]
  - @platforma-open/milaboratories.software-ptabler@2.3.0

## 6.17.2

### Patch Changes

- 089402e: Write the keys of a Json column's `.jdata` file in axis value order: numbers as numbers (so `[9]` comes before `[10]`, and `[-10]` before `[-1]`) and strings in byte order. Writing the file is also faster than with `canonical.encode`, which `writeFile` used before: 0.55 s instead of 14.8 s for 70,000 rows. The file bytes change, so ptabler steps that read such a column run again once after the update.
- 79f8dbc: Update pframes-rs-node, pframes-rs-wasip2 and polars-pf to 1.2.0. JsonPartitioned parts are sorted by axes on read, so a part written in another key order no longer gives wrong join rows. Same-axes outer joins no longer re-sort. pframes-rs-node requires Node 24. Bump runenv-python-3 to 1.16.1, which bundles polars-pf 1.2.0 for ptabler.
- Updated dependencies [79f8dbc]
  - @platforma-open/milaboratories.software-ptabler@2.2.1
  - @platforma-open/milaboratories.software-ptexter@1.2.6

## 6.17.1

### Patch Changes

- 2157f48: Fix `slices.quickSort` and `slices.quickSortFn` overflowing the Tengo stack on sorted input. The sort used the last element as the pivot, so a sorted list of about 290 elements failed with `index out of range [2048] with length 2048`. `resolveAst` sorts the already sorted input file list of every exec with a resource formula, so a ptabler run with about 283 or more input files failed. The sort now uses Hoare partitioning around the middle element and recurses only into the smaller part, so the recursion depth is at most log2(n).

## 6.17.0

### Minor Changes

- 48fd5df: Add a DuckDB engine for Parquet PColumn imports, lifting the row ceilings that kept
  large long-format columns from importing at all (MILAB-7195).

  Polars indexes rows with a u32, so the step chain the SDK emits for a Parquet import
  refuses any file over 2^32 rows. The new `import_parquet_frame` step does the
  projection, cast, null filter and sort in one out-of-core DuckDB pass and hands the
  result to `polars_pf.convert`, which `write_frame` already used for the write. Opt in
  per import with `importEngine: "duckdb"`; it covers plain projection-and-cast specs,
  and anything using preProcess, naRegex, filterOutRegex or an index axis keeps the
  Polars chain.

  Two further limits sit behind that one and are also addressed. DuckDB's sort keeps
  per-thread buffers, so the thread count is now derived from the memory budget rather
  than the core count. Parquet stores a row group's ordinal as an i16, capping a file
  at 32767 groups, so the row group size is derived from the row count; frames that fit
  the default are unchanged. Because sorting at this size is expensive in scratch, the
  step first checks whether the input is already ordered by its axes and streams
  straight through when it is.

  The sort tuning is scoped to the new step. `write_frame` issues the same ORDER BY
  and has the same exposure, but only at a row count no caller has reached, and capping
  its threads would slow every PFrame the platform writes.

### Patch Changes

- Updated dependencies [48fd5df]
  - @platforma-open/milaboratories.software-ptabler@2.2.0

## 6.16.0

### Minor Changes

- 2a781e0: tableBuilder: setColumnJoin("left" | "full" | "inner") and a per-column join option control how columns added with addColumn / addColumns are joined onto the primaries. The default stays "full". Use "left" with a filtered primary so added columns don't bring back keys the filter removed.

  buildDatasetOptions: new requireEnrichments option (default true). Set it to false for blocks that only need the dataset and its filters, so blocks that enrich the dataset no longer make them stale when they run.

  PlDatasetSelector: a stored selection whose requireEnrichments flag differs from the options' is now shown instead of appearing empty.

## 6.15.0

### Minor Changes

- e69c8e8: `pt.workflow()` gains setters for the auto-sized CPU request, `between(intercept + slope × size, floor, ceiling)`:

  - `.cpuFloor(cores)`: the floor. Default 2.
  - `.cpuIntercept(cores)`: the intercept. Default 2.
  - `.cpuSlope(slope)`: cores per GiB of input, at least 0, kept to two decimals. Default 1 core per 16 GiB.
  - `.cpuCeiling(cores)`: the ceiling. Default 8 on the default curve. `.cpuSlope()` or `.cpuIntercept()` removes the default ceiling.

  `.cpu(n)` still replaces the formula. The default CPU request does not change.

## 6.14.0

### Minor Changes

- 06ada71: ptabler auto-sized RAM request is now `max(intercept + slope × size, floor)`, with no upper limit:

  - Slope: 10 GiB per input GiB (was 6). `.memSlope(slope)` sets it. It must be an integer of at least 0. Slope 0 gives a flat request of `max(intercept, floor)`.
  - Intercept: 4 GiB (was 2 GiB). `.memIntercept(bytes)` sets it. It must be at least 4 GiB.
  - Floor: 4 GiB (was 2 GiB). `.memFloor(bytes)` sets it. A floor above 256 GiB is now accepted.
  - The 256 GiB ceiling is removed. The backend still clamps a request that no node can give.
  - The static fallback, for backends that cannot evaluate resource formulas, is `max(intercept, floor)` in bytes.
  - `RAM_CAP_GIB` is removed from the `:pt.sizing` exports. `ramFormula` takes an options map `{ floor, slope, intercept }`.

## 6.13.0

### Minor Changes

- 7dde18a: `pt.workflow()` gains `.polarsMaxThreads(threads)`. It sets the Polars thread count of a ptabler run.

  - `.polarsMaxThreads(n)` uses n threads, or the granted cores if fewer. n must be an integer of at least 2.
  - `.polarsMaxThreads("granted")` uses all granted cores, and never fewer than 2.
  - The default stays at 8 threads, or the granted cores if fewer.

  More threads use more memory. The auto-sized RAM request does not change with this setting.

## 6.12.1

### Patch Changes

- 893ee62: ptabler runs clamp `POLARS_MAX_THREADS` to 8, whatever cpu the run is granted. The auto-sized RAM request is calibrated at 8 Polars threads; above 12 threads a run could need more than it was granted.

## 6.12.0

### Minor Changes

- 1c11af2: pt: put the ptabler spill on scratch space, sized from the plan

  ptabler spills into `{system.scratch.path}/ptabler-spill`: the tables pframes-rs writes for each `read_frame`, the DuckDB sort files, and now also the `unsorted.parquet` and `intermediate.parquet` files of `write_frame`. Before, all of it went to the working directory, which on AWS is EFS in Elastic Throughput mode and bills every GB read and written.

  The run requests scratch space with a formula in `:pt.sizing`:

      scratch = size * (16 * (read_frames + 1) + 2 * write_frames)

  and 0 below 16 GiB, so a small run keeps its spill on the working directory's filesystem and does not wait for a volume. The factors cover the measured peak of every tested data shape by 1.8x or more. `pt.workflow().scratchFreeSpace(amount)` sets the request by hand.

  `exec`: a `scratchFreeSpace` formula may now evaluate to 0, which asks for the temporary directory without a sized device, as a static 0 does. Before, 0 failed the positive-integer check.

### Patch Changes

- Updated dependencies [974b2c1]
- Updated dependencies [1c11af2]
  - @platforma-open/milaboratories.software-ptabler@2.1.14

## 6.11.1

### Patch Changes

- 946a752: fix: xsv converter can be launched in k8s installations.
- Updated dependencies [7b5f8f1]
  - @platforma-open/milaboratories.software-ptabler@2.1.13
  - @platforma-open/milaboratories.software-ptexter@1.2.6

## 6.11.0

### Minor Changes

- ff119f5: pt: size the default ptabler RAM request from the measured plan shapes, and add `memFloor()`

  The default request becomes `between(2 GiB + 6 * size, 2 GiB, 256 GiB)`, from
  `between(2 GiB + 4 * size, 2 GiB, 64 GiB)`. The CPU formula, the 2 GiB floor and the
  `4GiB` static fallback do not change. An explicit `mem()` still wins.

  The old `4 x` slope sat below the steepest plan shape. Measured need per GiB of input,
  at 8 Polars threads:

  | plan shape                       | need per input GiB        |
  | -------------------------------- | ------------------------- |
  | concat + aggregate with `max_by` | **4.94**                  |
  | bulk export                      | 2.92                      |
  | single-cell export               | 1.40                      |
  | `write_frame`                    | `4.13 x^0.68`, sub-linear |

  Each law is fitted on real inputs, R2 0.97 or better. One formula serves every shape,
  so it carries the steepest.

  8 threads is the ceiling this formula runs at. The CPU formula clamps to 8, and no call
  site in the SDK or in any block sets `cpu` without also setting `mem`. The same
  aggregate shape needs `6.85 x` at 32 threads, which only a site that pins `cpu` above 8
  and leaves `mem` auto would reach.

  The slope is 6 rather than 5. The margin covers a known unit mismatch: the fits are
  against uncompressed TSV bytes, and `f.size()` reports stored blob bytes, so a parquet
  input understates the volume the plan decodes. Splitting the two input classes is
  separate work.

  The shallower shapes are now over-granted. This is deliberate. The backend clamps an
  oversized request without a log and sets pod requests == limits, so an over-grant costs
  concurrency and an under-grant costs an OOM kill with no traceback.

  `pt.workflow().memFloor(bytes)` raises the lower bound of the auto-sized request and
  leaves auto-sizing on. `annotations/compute` used a flat `.mem("12GiB")`, which ignored
  input volume even though the run reads a column bundle. It now takes 12 GiB as a floor
  and the measured slope above it. Use `memFloor()` rather than `mem()` when the intent
  is "at least this much".

  `memFloor()` rejects a floor above the 256 GiB ceiling. Raising the ceiling to match
  would make `between(floor, floor)` return the floor for every input, which is the flat
  pin the setter exists to avoid. Use `mem()` for a fixed request above the ceiling.

  The two formulas move out of the template body into `:pt.sizing`, so they can be unit
  tested against a fake metric resolver rather than only read. `pt/sizing.test.tengo`
  covers the floor, the slope, both ceilings and the CPU curve.

### Patch Changes

- Updated dependencies [e4f6443]
  - @platforma-open/milaboratories.software-ptabler@2.1.12
  - @platforma-open/milaboratories.software-ptexter@1.2.5

## 6.10.5

### Patch Changes

- 17536f5: `pl-tengo imports` replaces the clean-imports shell script.

  Unused tengo imports used to be found by a bash script that only `workflow-tengo` could run.
  It needed bash, `mapfile` and a GNU-ish `grep` and `awk`, so no block had access to it, and it
  read the source with a plain text search. That search had no idea what a comment is, so an
  alias left behind in a comment counted as a usage and the import survived. It also had no word
  boundary, so `ll` looked used whenever an unrelated `xll.` appeared, and it only looked at
  Platforma artifact imports — the whole tengo standard library was invisible to it.

  The check now runs inside the builder, on the parser the compiler itself uses. Comments come
  back empty from that parser, so an alias mentioned only in a comment is correctly reported as
  unused. Every import is checked, the standard library included.

  An import counts as used when its alias appears with a dot somewhere else in the code:
  `text.split(...)`. A module passed around as a plain value is not recognised as a usage, so
  such an import is reported. This is deliberate. Keeping an import the source no longer needs
  costs nothing at runtime, while dropping one it does need breaks the build.

  The command has three modes. `--check` reports and fails without touching a file, `--fix`
  removes the unused imports, and with neither option it fixes the sources for a person and
  checks them for CI. CI must report the problem, not make a change nobody reviewed.

  A source the parser cannot read is reported and left as it is, while the other sources are
  still cleaned and the command exits with an error. One broken source no longer blocks the
  cleanup of everything else, and `pl-tengo check` reports the parse problem in full right after.

  `workflow-tengo` now calls the command instead of the script, so both `scripts/clean-imports.sh`
  and the `scripts/build.sh` wrapper around it are gone.

  - @platforma-open/milaboratories.software-ptabler@2.1.11
  - @platforma-open/milaboratories.software-ptexter@1.2.4

## 6.10.4

### Patch Changes

- 31a3f60: Update pframes-rs-node, pframes-rs-wasip2, and polars-pf to 1.1.61. The Linux pframes-rs-node addon no longer ships debug info. Its download shrinks from 208 MB to about 28 MB. Bump runenv-python-3 to 1.13.2, which bundles polars-pf 1.1.61 for ptabler.
- d326918: The TMPDIR compatibility layer now also works on Windows.

  A backend from before the temporary-directory contract has the SDK provide `TMPDIR` itself, through
  a wrapper script staged into the working directory. That wrapper is a POSIX shell script, so a
  Windows host used to be a hard error telling the user to update the backend — which stopped blocks
  that were running fine before the contract existed.

  Windows now gets a wrapper of its own: a `.cmd` batch file that creates `<workdir>\.pl\tmp` and sets
  `TMPDIR`, `TMP` and `TEMP` to it. `TEMP` is the one the POSIX wrapper has no reason to set and this
  one must — Win32 `GetTempPath`, which most native software reaches its temporary directory through,
  reads `TMP` then `TEMP` and never `TMPDIR`.

  Which wrapper is staged follows the shape that will actually run, not the host: a command in a
  container gets the shell script even on a Windows machine, because the container is Linux. Only the
  one that runs is written, so no command's identity — and no command's cache — changes on a host that
  was already working.

  One consequence worth knowing on Windows: the runner already starts every local command through
  `cmd.exe /c`, and the batch file forwards its arguments with `%*`, so an argument is parsed by
  cmd.exe twice instead of once. A literal `%name%` inside an argument is therefore expanded one more
  time than before. Quoted arguments, spaces and `&`, `|`, `>` are unaffected.

- Updated dependencies [31a3f60]
  - @platforma-open/milaboratories.software-ptabler@2.1.11

## 6.10.3

### Patch Changes

- Updated dependencies [cdbc497]
  - @platforma-open/milaboratories.software-ptabler@2.1.10

## 6.10.2

### Patch Changes

- 7104497: Save python dependency specs into the run environment so its identity reflects them

  A python run environment was saved holding only the bare venv, and its dependencies were installed
  afterwards. Its content hash was therefore a function of the interpreter alone, so two environments
  built from one interpreter were indistinguishable and deduplication handed every software whichever
  was registered first — a script could run under another package's venv and fail to import a
  dependency it declares.

  The dependency files are now written into the environment before it is saved, as conda already does
  with `env-spec.yaml` and R with `renv.lock`.

## 6.10.1

### Patch Changes

- f2ed96c: Update pframes-rs-node, pframes-rs-wasip2, and polars-pf to 1.1.60. Wide tables with hundreds of same-axis columns no longer overflow the engine thread stack (balanced join fold).
- Updated dependencies [f2ed96c]
  - @platforma-open/milaboratories.software-ptabler@2.1.9
  - @platforma-open/milaboratories.software-ptexter@1.2.4

## 6.10.0

### Minor Changes

- f107d76: A command that asks for scratch space always gets TMPDIR and TMP, on every backend.

  `exec.builder().resources({ onCPU: { scratchFreeSpace: … } })` now guarantees both variables,
  pointed at `<workdir>/.pl/tmp` — the same location `{system.scratch.path}` names. A size is still
  what decides whether a fast device sits behind that path; `0` asks for the directory alone.

  Backends that provide this themselves are used directly. On one that does not, the SDK stages a
  small POSIX shell script into the working directory and routes the command through it: the script
  creates the directory, exports both variables, and `exec`s the command with its arguments
  untouched. `{system.scratch.path}` is rewritten to a workdir-relative path on those backends too,
  where the expression would otherwise fail to evaluate at all rather than render empty.

  Two consequences worth knowing:

  - A block no longer needs to branch on `hasScratchSpace` to arrange its own temporary storage.
  - On Windows the workaround cannot run, so an old backend there is refused with an error naming
    the fix. Windows ships only as a built-in backend, whose version is ours to update.
  - Which backends get the workaround is decided per request, not per backend. 4.4.0 through 4.4.3
    report scratch storage but still decide `TMPDIR` from the _size_ asked for, so a sized request
    there is left alone — it already names the real scratch device — while a request of `0`, which
    those backends answer with no `TMPDIR` and a scratch path naming the working directory root, gets
    the wrapper like any older backend.

## 6.9.0

### Minor Changes

- a578da8: Add `scratchFreeSpace` to `exec.builder().resources({ ... })`.

  A command can now ask for disposable disk space for its temporary files, in either the `onCPU`
  or the `onGPU` block, and the backend points `TMPDIR` at storage sized for the request instead
  of the small temporary directory every job shares. Ask for it when a command writes large
  intermediate data — sorting, indexing, alignment. The size can be a fixed value or an
  `exec.formula` computed from the input data, and the command reads back the location it really
  got with `{system.scratch.path}` and the size with `{system.scratch.gib}`.

  Scratch space is an optimisation, never a precondition: a deployment that cannot serve the size
  caps it, one that has no scratch storage ignores the request, and a scratch formula that cannot
  be evaluated drops the request rather than failing the exec — where a `ram` or `cpu` formula
  would error. A `.staticFallback(...)` on a scratch formula is inert, since the backends that
  would consult it are the same ones that ignore the request altogether.

## 6.8.3

### Patch Changes

- 7179e9d: pframes.processColumn batch mode: make `batch.maxBatches` actually bind, and stop dropping rows on the `passContent: true` path.

  The cap was decided in the orchestrator from `recordsInGroup`, which returns an exact row count only for inline `PColumnData/Json`. For `JsonPartitioned` / `ParquetPartitioned` it returns the _partition_ count (and partitions/2 for `BinaryPartitioned`), so a single-partition column of 500k rows reported 1 record. The inflation gate `totalBatches > maxBatches` then never fired and the cap silently did nothing — precisely for the large, partitioned inputs that need it. Observed in the sequence-embeddings block: 553789 sequences with `maxBatches: 50` produced ~185 batches of 3000.

  The cap is now enforced per isolation scope inside `:pframes.process-pcolumn-batch-split`, which has the true row count. Each scope receives its share of the global budget (`maxBatches / isolationScopeCount`) and inflates batch size deterministically, so batch boundaries stay reproducible and per-batch dedup is preserved. The orchestrator's estimate remains only as a floor on batch size.

  This also fixes silent data loss with `batch.passContent: true` on partitioned input: that path took the undercounted `batchCount` verbatim and the slice loop clamps `endLine` without ever extending `batchCount`, so every row past the first batch was dropped. It now recomputes the count from the real data like the `passContent: false` path.

  Blocks relying on `maxBatches` will see different (larger, fewer) batches than before — that is the fix. Batch boundaries change, so previously cached per-batch results are invalidated once.

## 6.8.2

### Patch Changes

- db6bbfa: PFrames bump
- Updated dependencies [db6bbfa]
  - @platforma-open/milaboratories.software-ptabler@2.1.8

## 6.8.1

### Patch Changes

- 27600c3: Escape including label columns for non primary columns
- Updated dependencies [27600c3]
  - @platforma-open/milaboratories.software-ptabler@2.1.7
  - @platforma-open/milaboratories.software-ptexter@1.2.4

## 6.8.0

### Minor Changes

- 5824c5e: pt: size the ptabler run's CPU and RAM from the input data volume by default. When a block does not set an explicit `.cpu()`/`.mem()`, the `pt` runner now requests resources via `exec.formula` derived from the total input blob size (`f.size()`):

  - `ram = between(2 GiB + 4 × size, 2 GiB, 64 GiB)` (fallback 4 GiB)
  - `cpu = between(2 + size / 16 GiB, 2, 8)` (fallback 2)

  An explicit `.cpu()`/`.mem()` still wins. Both dimensions carry a `.staticFallback`, so the run also resolves on backends that cannot evaluate resource formulas (no `getBlobSize`). Sizing is deliberately moderate because ptabler runs Polars in lazy + streaming mode with disk spill (`--spill-dir`), so peak RAM is a modest multiple of the input rather than the whole dataset.

## 6.7.2

### Patch Changes

- d65b190: PFrames bump
- Updated dependencies [d65b190]
  - @platforma-open/milaboratories.software-ptabler@2.1.6

## 6.7.1

### Patch Changes

- Updated dependencies [26f1dbb]
  - @platforma-open/milaboratories.software-ptabler@2.1.5

## 6.7.0

### Minor Changes

- 8bbf418: exec resource formulas: replace the per-dimension setters with a single `.resources({ ... })` entry point, add a fluent formula chain, and add GPU/VRAM formulas.

  **BREAKING:** `exec.builder().memFormula(ast, { fallback })` and `.cpuFormula(ast, { fallback })` are removed. Declare RAM / CPU / GPU in one call instead:

  ```go
  exec := import("@platforma-sdk/workflow-tengo:exec")
  f := exec.formula

  // CPU only (onCPU alone)
  builder.resources({
      queue: "heavy",
      onCPU: {
          cpu: f.size("input").dividedBy(f.gib(4)).between(4, 16).staticFallback(16),
          ram: f.size("input").times(12).plus(f.gib(8)).atLeast(f.gib(16)).staticFallback(f.gib(64)),
      },
  })

  // GPU required (onGPU alone — runs only on a GPU node, errors fast otherwise)
  builder.resources({ onGPU: { cpu: ..., ram: ..., vram: ... } })

  // GPU preferred (both blocks — adaptive: onGPU when the backend has a GPU, else onCPU)
  builder.resources({
      onCPU: { cpu: ..., ram: ... },
      onGPU: { cpu: ..., ram: ..., vram: ... },
  })
  ```

  - `onCPU` takes `{ cpu, ram }`; `onGPU` takes `{ cpu, ram, vram }` (vram is what makes it a GPU allocation, so it is required). Which blocks are present decides the mode.
  - Each dimension takes a static value (number / size string) or a data-driven `exec.formula` chain. A formula should end in `.staticFallback(...)` — the value used on backends that cannot evaluate formulas at run time.
  - The formula DSL is **fluent-only**: a formula starts from a leaf (`f.size`/`f.lineCount`/`f.gib`/…/`f.const`) and chains. The prefix operator constructors (`f.add`, `f.clamp`, `f.if`, …) are removed. Chain methods:

    - arithmetic: `.plus` / `.minus` / `.times` / `.dividedBy` (÷, ceiling) / `.dividedByFloor` (÷, truncating)
    - bounds: `.atLeast` (max) / `.atMost` (min) / `.between(lo, hi)` (clamp)
    - comparisons (produce a boolean — only valid inside a `when` branch): `.gt` / `.gte` / `.lt` / `.lte`
    - logic: `.and` / `.or` / `.not`
    - multi-branch conditional: `f.when(cond, value).when(cond2, value2).otherwise(default)` — compiles to a nested conditional; the first truthy branch wins. Only `.when` / `.otherwise` are exposed, so a bare boolean can never reach a quota.
    - terminal: `.staticFallback(value)` — the value used on backends that cannot evaluate formulas at run time.

    The AST op strings mirror these method names (`plus`/`dividedBy`/`between`/`when`/…), so a raw formula dump reads like the source.

  ```go
  // conditional + comparison example: bucket RAM by input size, then pin a fallback
  ram: f.when(f.size("input").gt(f.gib(50)), f.gib(128)).
         when(f.size("input").gt(f.gib(5)),  f.gib(64)).
         otherwise(f.gib(16)).
       staticFallback(f.gib(64))
  ```

  - GPU/VRAM formulas compute VRAM from input metrics like RAM/CPU. `onGPU` alone errors at workflow render time on a GPU-less backend; the adaptive `onCPU`+`onGPU` form resolves against `exec.hasGpu` at workflow render time (no backend plan-selection needed).
  - Resource formulas remain CID-transparent (they do not affect exec deduplication). The static `.gpuMemory()` / `.cpu()` / `.mem()` setters are unchanged.

### Patch Changes

- Updated dependencies [45706c3]
- Updated dependencies [25ae090]
  - @platforma-open/milaboratories.software-ptexter@1.2.3
  - @platforma-open/milaboratories.software-ptabler@2.1.4

## 6.6.5

### Patch Changes

- Updated dependencies [b564ea2]
  - @platforma-open/milaboratories.software-ptabler@2.1.3

## 6.6.4

### Patch Changes

- 907f87c: Drop the redundant axis sort from the PFrame export paths (`xsv.exportFrame`, `tableBuilder.build()`). The `read_frame` source is already sorted by its full axis tuple (the PFrame primary key) per the pframes-rs PTable contract, so the extra `sort` step only added a pipeline-breaker. Because the Polars source is a non-spillable io-source generator, that sort materialized the whole frame in memory and OOMed on large exports (billions of rows). Removing it makes these exports stream with bounded memory; output order is unchanged (`select`/`save` preserve row order, and the unique axis key leaves no ties).
- 3a4036d: Bump `@milaboratories/pframes-rs-*` to 1.1.52, which now populates `bytesMissed` in the serv cache counters. Make `bytesMissed` required on `CacheCounters` accordingly.

## 6.6.3

### Patch Changes

- Updated dependencies [9abbfd5]
  - @platforma-open/milaboratories.software-ptabler@2.1.2

## 6.6.2

### Patch Changes

- 4df307e: PFrames bump

## 6.6.1

### Patch Changes

- cb68219: Fix workdir/exec builder `mkDir` creating a literal `["name"]` directory instead of `name`

## 6.6.0

### Minor Changes

- 673e3c8: pframes.processColumn batch-mode Xsv outputs: two improvements.

  - **Additional axes.** Batch Xsv outputs can now declare additional body-produced axes via `settings.axes`, alongside `settings.batchKeyColumns`. Previously the two were mutually exclusive, so a body that emitted new axes beyond the batch keys had no way to declare them (only ResourceMap outputs supported this). The combined output key is `[isolation…, batchKey…, additional…]`.

  - **Honor `storageFormat`.** The batch path now respects the output's `storageFormat` (`Json` / `Binary` / `Parquet`) when building the partition / super-partition resources, matching the standard `processColumn` path. Previously it hardcoded Json super-partitioning, which (a) forced large outputs down pfconv's O(n²) single-partition Json import and (b) silently corrupted any output that requested `Parquet`/`Binary` (a `ParquetPartitioned` wrapped in a `JsonSuperPartitioned` container). The default is now `Parquet` (columnar, scales linearly); an unknown `storageFormat` is rejected with a clear error.

## 6.5.1

### Patch Changes

- 067437a: Do not use 'blobRef' from software info. It never had non-empty value

## 6.5.0

### Minor Changes

- 83f99e5: Resource formulas (Phase 3): compute exec memory and CPU from input file metrics at run time.

  - `exec.formula` builds resource expressions — arithmetic (`add`/`sub`/`mul`/`div`/`divCeil`), bounds (`max`/`min`/`clamp`), conditionals (`if`/`gt`/`lt`/`and`/…`), and unit constants (`gib`/`mib`/…) — as plain AST nodes.
  - `exec.builder().memFormula(ast, { fallback })` and `.cpuFormula(ast, { fallback })` set RAM/CPU from a formula, evaluated on the backend at run time. On backends without `getBlobSize`, the formula is skipped and a static request is used instead — the `{ fallback }` value (validated like `.mem()`/`.cpu()`, so an invalid amount is rejected up front) or a static `.mem()`/`.cpu()` set on the same builder; a formula dimension with neither raises a clear error.
  - `addFile(name, ref, { tag })` groups files for aggregation. `f.size(tag?)` sums blob sizes (no pre-exec); `f.lineCount(tag?)` counts newlines via the inline `line-counter` binary (line-oriented text formats, optionally `.gz`/`.bz2`/`.zst`, matched case-insensitively).
  - The formula is CID-transparent on backends with `serviceFields` support — adding or changing a `memFormula`/`cpuFormula` does not change exec deduplication. (The formula AST rides a meta input; line-count metrics are derived from the input files, so they add no differentiation either.) Without `serviceFields` the formula enters the CID and dedup is lost, but evaluation is still correct.
  - mem/cpu formulas must evaluate to a positive integer; a bool, negative, or zero result is rejected at run time with a message naming the offending dimension (floor metric-derived values with `f.max`/`f.clamp`).
  - pt `wf.frame()` gains a `delimiter` option that overrides the format-derived default.

  Live evaluation requires a backend with `getBlobSize`; otherwise pass `{ fallback }`. `f.lineCount()` decompression requires `software-small-binaries >= 2.1.1`.

## 6.4.0

### Minor Changes

- d43acf1: Support multi-step progress reports from data controller

## 6.3.3

### Patch Changes

- d314bbb: PFrames update: adopt self-contained datainfo (V6/V17/V8) interfaces and drop the superseded V5/V16/V7 ones.
- Updated dependencies [d314bbb]
  - @platforma-open/milaboratories.software-ptabler@2.1.1

## 6.3.2

### Patch Changes

- 89f248c: Make UI-tasks work in google batch-only setups

## 6.3.1

### Patch Changes

- c9dccff: Bump `@milaboratories/pframes-rs-*` to 1.1.42 and migrate the PFrame driver to the `PTableV11` / `PFrameReadAPIV14` / `PFrameV16` / `PFrameFactoryV7` interface family.

  `exportPTable` now honours `columnIndices`: it builds a unified column-index → header-name map and passes it to `PTableV11.export`, which both selects the columns to export and names them (emitted in ascending index order). The superseded `PTableV10` / `PFrameReadAPIV13` / `PFrameV15` / `PFrameFactoryV6` interfaces are removed.

## 6.3.0

### Minor Changes

- ad20256: Bump ptabler to `polars-pf==1.1.40` and the python runenv to `1.10.0`, which add the `metadataSize` field to each part's `stats` in the `ParquetPartitioned` `.datainfo` output.

  `pt/import-dir` now asserts `metadataSize` is present in the datainfo stats, so the workflow fails fast if the column data was produced by an older ptabler that does not emit it.

### Patch Changes

- Updated dependencies [ad20256]
  - @platforma-open/milaboratories.software-ptabler@2.1.0

## 6.2.0

### Minor Changes

- c179f25: MILAB-6145: per-call memory-cap override on `assets.importWasm`.

  - `assets.importWasm(name, opts?)` — new optional `opts` argument. Today
    `opts.memoryLimit` (bytes) overrides the install-time per-instance
    memory cap for just this sandbox; backend silently clamps to
    `[16 MiB, 64 MiB]`. Omit `opts` (or omit the option) to keep the
    install-time default (32 MiB unless the WasmV1 resource was created
    with a different value).
  - `pl-tengo` regex/substitution now passes multi-arg `import*` calls
    through untouched. Previously the substitution rewrote
    `assets.importWasm("name", opts)` into `assets.importWasm("normalized") opts)`
    — a syntax error. Single-arg call sites are unchanged.

  Tengo parser quirk worth knowing: `assets.importWasm("name", { ... })`
  inline trips a parse error around `{`. Hoist the opts map into a local
  first:

  ```go
  opts := { memoryLimit: 50 * 1024 * 1024 }
  api := assets.importWasm("name", opts)["iface"]
  ```

## 6.1.0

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

## 6.0.0

### Major Changes

- 7a5f121: ptabler: emit Parquet Page Index, bloom filters on every column, `sorting_columns` and DataPage v2 from `WriteFrame`. Lets DataFusion's HashJoin DynamicFilter pushdown prune the right side of a left join at sub-row-group granularity (e.g. Lead Selection block on `pframes-rs`), and lets the UI's exact-match lookups skip pages on value columns too. Switches the writer from `duckdb COPY ... TO ...` (which does not emit the Page Index) to a streaming `pyarrow.parquet.ParquetWriter` fed by `duckdb_conn.execute(...).fetch_record_batch(...)`. Requires `pyarrow==24.0.0` — bloom-filter writing was only exposed to Python in PyArrow 24.

  `Stats.numberOfBytes` semantics changed to be data-only (`SUM(LENGTH(CAST(col AS BLOB)))` over written rows) instead of `total_uncompressed_size` from the parquet column chunk. Identical data now produces identical `numberOfBytes`, regardless of writer encoder settings. **Breaking** for any consumer that compared raw byte numbers across writer versions; `dataDigest` is unaffected (content-only).

  `@platforma-sdk/workflow-tengo` is bumped major because the `:pt` module's templates (`pt.import-dir`, `pt.workflow-run`, transitively `pt/index.lib`) call ptabler. Their on-disk output bytes change with this ptabler version, so any downstream block that pinned a workflow-tengo template hash must repin against the new version to avoid CID drift against cached artifacts.

### Patch Changes

- Updated dependencies [7a5f121]
  - @platforma-open/milaboratories.software-ptabler@2.0.0

## 5.26.0

### Minor Changes

- 0ce161f: `exec.builder().addFile(name, ref, opts)` and `exec.builder().writeFile(name, data, opts)` (and the plural `addFiles` / `writeFiles`) now accept a `{ writable: true }` option that lands the file as `0o600` in the workdir.

  By default the workdir fill rule stays read-only (`0o400`), so the backend hardlinks the entry from the content-addressable archive cache — fast, inode-shared with the archive, immutable. Passing `writable: true` flips the rule to `0o600`, which forces the backend to copy the file to a fresh inode in the workdir, leaving the archive entry untouched. Use it only when the tool legitimately mutates an input in place (rare — usually a sign the tool violates input immutability).

  The option propagates one layer down: `workdir.builder().addFile` / `writeFile` (plus plural forms) gained the same `{ writable }` option.

  Workflows that don't pass `writable` keep the previous behavior and the same exec CID — the new field is only added to the settings resource when at least one file was marked writable.

  The option is only effective against a backend that honors per-file workdir fill perms (pl PR #1830, post-3.5.0). `pl-client` exposes a `supportsWritableWorkdirFiles` getter on both `LLPlClient` and `PlClient` — true iff `serverInfo.coreVersion` is strictly after `3.5.0` (e.g. `3.5.0-224-g0ca182` or `3.5.1`). Older backends silently ignore the `writable` flag and land every file at the canonical archive perm.

## 5.25.0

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

## 5.24.0

### Minor Changes

- 40f11d2: `exec.builder().writeFile(name, data)` now accepts maps and arrays directly and serializes them via `canonical.encode` (sorted keys at every level). Previously, callers wrote `writeFile(name, json.encode(value))` and relied on Tengo stdlib `json.encode`, which preserves Go's randomized map iteration order — so the file bytes (and the exec step's dedup CID) varied across runs of identical input.

  Strings, bytes, and resource references pass through unchanged.

  Migrated all internal call sites in the SDK (`pframes/util.lib.tengo`, `pframes/xsv-import-file.lib.tengo`, `pt/workflow-run.tpl.tengo`) to pass the map/array directly. External callers that already use `writeFile(name, json.encode(value))` are not broken — but should migrate to `writeFile(name, value)` to get CID stability.

## 5.23.0

### Minor Changes

- e5e1ed5: Re-export `hasGpu` from the `exec` library so block code reads `exec.hasGpu` instead of pulling the feature-flag catalogue directly. Feature flags are an internal mechanism — exposing the public GPU-availability signal through `exec` keeps the block-developer surface aligned with `exec.builder().gpuMemory()`, the call it gates.

  ```go
  exec := import("@platforma-sdk/workflow-tengo:exec")

  builder := exec.builder().software(sw).cpu(8).mem("24GiB")
  if exec.hasGpu {
      builder = builder.gpuMemory("16GiB")
  }
  ```

  `feats.hasGpu` continues to exist; new block code should prefer `exec.hasGpu`.

## 5.22.0

### Minor Changes

- 8dd1fa4: Workdir fill rules now default to read-only (0o400). The backend hardlinks
  the input from its content-addressable archive cache to the workdir
  instead of copying — the workdir entry shares the inode with the archive
  entry and is immutable.

  Three fill-rule shapes change:

  - `_getFileFillRule.permissions`: 0o600 → 0o400
  - `_getArchiveFillRule.extractRules.filePerms`: 0o600 → 0o400
  - `_getValueFillRule.permissions`: 0o600 → 0o400

  Workflows that legitimately need a writable copy of an input (rare; it
  usually means the tool mutates the input in place, which violates
  immutability) should pass `permissions: 0o600` explicitly. The backend
  will then copy the file to a fresh inode in the workdir, leaving the
  archive entry untouched.

  Pairs with the FS-storage honor-request change in pl: `addFileToWorkdir`
  takes the hardlink fast path iff the rule's permissions exactly match
  the archive entry's canonical mode (0o400). Anything else copies. Old
  workflows built against this SDK that did not pass an explicit mode (and
  therefore relied on the previous 0o600 default) will land in the copy
  branch on upgrade — observable behaviour matches the pre-PR-1810 era for
  those flows, with the archive entry safe.

## 5.21.0

### Minor Changes

- 5d5e60e: processColumn Batch Processing API implementation

## 5.20.1

### Patch Changes

- 2df0aff: `buildDatasetOptions`: scope filter discovery to the result pool only (block outputs and prerun no longer pollute the filter dropdown), add a `filter` predicate to restrict eligible filter columns, and skip filter matches without a PlRef instead of throwing. Removes the need for callers to wrap `buildDatasetOptions` in try/catch.

  `tableBuilder.addPrimary`: drop a `PrimaryRef.filter` whose `resolveColumn` produced no spec, so a stale or malformed filter ref no longer causes `pframes.build-table` to panic with `field "spec" not found and inputs locked`.

  `PlDatasetSelector`: always render the filter dropdown, regardless of whether the selected dataset has compatible filters; the dropdown is clearable and uses an empty selection (instead of a synthetic "No filter" entry) to mean "no filter applied". Removed the `noFilterLabel` prop.

## 5.20.0

### Minor Changes

- 92727be: Add `feats.hasGpu` — true when the backend reports GPU availability via the `gpuAvailable` feature flag (driven by the new `--runner-gpu-available` CLI flag in the platforma backend). Use it to gate `.gpuMemory()` calls in blocks that have a CPU fallback path:

  ```tengo
  feats := import("@platforma-sdk/workflow-tengo:feats")

  builder := exec.builder().software(sw).cpu(8).mem("24GiB")
  if feats.hasGpu {
      builder = builder.gpuMemory("16GiB")
  }
  ```

  Calling `.gpuMemory()` against a backend that reports no GPU now produces a permanent error from the runner driver, so blocks must guard with `feats.hasGpu` to remain compatible with both GPU and non-GPU backends.

## 5.19.0

### Minor Changes

- 6369956: Show table with partial data

## 5.18.0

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
  - @platforma-open/milaboratories.software-ptabler@1.16.1

## 5.17.0

### Minor Changes

- faa0781: GPU minimal support in tengo workflow

## 5.16.0

### Minor Changes

- e5596f5: Add `pframes.build-query` — a tengo port of `pframes-rs`'s `BuildQuery`
  request. Right-folds an ordered `path` of linker/filter steps over a
  terminal column id into a `SpecQueryJoinEntry`, byte-identical on JSON
  output to the wasm `pf-spec-driver.buildQuery` (cross-checked by tests).
  Will be replaced with a wasm call once the backend exposes one.

  `pframes.build-table.tpl.tengo` now drives its per-primary filter wrap
  through `buildQuery`, translating the resulting `SpecQueryJoinEntry`
  tree (`column`, `innerJoin`, `linkerJoin`) into pt operations.

- e5596f5: Migrate `pt` emitters and ptabler `read_frame` step to the `SpecQuery` shape, and fix a TS type bug.

  **`pl-model-common` type fix:** `QuerySliceAxes.axisFilters[i].axisSelector` was typed as `QueryAxisSelector<A>` (wrapped `{type: "axis", id: A}`), which disagreed with the wire format — Rust (`pframes-rs/packages/bridge/src/query/query_slice_axes.rs`) and Python (`polars_pf.json.query_spec.SpecQuerySliceAxisFilter`) both serialize `axis_selector` as the bare selector (`SingleAxisSelector` at the spec layer, `number` at the data layer). The Rust `serialize_slice_axes` test at `pframes-rs/packages/spec/src/query_spec/query.rs:381` confirms the flat wire. Updated `QuerySliceAxes<Q, A>` to take `A` unconstrained, updated `SpecQuerySliceAxes` to use `SingleAxisSelector` directly and `DataQuerySliceAxes` to use `number` directly, and corrected the jsdoc example.

  - `pt.p.column/slicedColumn/inner/full/outer` now emit `SpecQueryJoinEntry` nodes (`column`, `sliceAxes`, `innerJoin`, `fullJoin`, `outerJoin`) byte-compatible with the output of `PFrameSpecDriver.buildQuery`.
  - Added `pt.p.linkerJoin` for emitter completeness against the `SpecQuery` union.
  - `read_frame.request` is now `PTableDefV2<PObjectId>` (`{ query: SpecQuery }`) — dropped the legacy `{ src, filters: [] }` sibling shape. The `filters` list goes away because filters live as `SpecQueryFilter` nodes inside the query tree.
  - ptabler Python step (`ptabler.steps.read_frame.ReadFrame`) takes `PTableDefV2` and forwards `request.query` directly to `polars_pf.pframe_source`, which accepts `SpecQuery` natively.
  - Bumped `polars-pf` requirement to `1.1.27` (shipped in `runenv-python-3.12.10@1.3.9`; catalog `runenv-python-3` bumped `1.7.4 → 1.8.0` to pull it in). Updated the `test_duplicate_axis_values_failure` assertion to match the new error wording ("multiple rows with the same axis key").
  - `slicedColumn` no longer uses the `new_id`/`column_id` rename pair — each slice wraps a direct `Column(name)` reference under a `sliceAxes` node with axis selectors resolved from the column's `axesSpec`. This aligns with the Rust upgrade rule that rejects `new_id != column_id` (see `pframes-rs/packages/spec/src/requests/query_upgrade/logic.rs:35`).

### Patch Changes

- e5596f5: Drop redundant forward-declaration of `_buildAxisSelector` in `pt/index.lib.tengo`.
- Updated dependencies [e5596f5]
  - @platforma-open/milaboratories.software-ptabler@1.16.0

## 5.15.1

### Patch Changes

- 425b6b3: Fix bundle.addSingle on global-form PObjectId.

## 5.15.0

### Minor Changes

- 10eec21: Add `tableBuilder` API (`wf.tableBuilder(format)`) for declarative table construction with primary-level filtering. Extend `wf.resolve()` to deep-walk any structure containing PlRefs (universal resolve). Add `PrimarySpecsReady` predefined await template for spec-only awaiting in ephemeral templates.

## 5.14.0

### Minor Changes

- 20519be: GPU minimal support in tengo workflow

## 5.13.3

### Patch Changes

- fd0b5e3: Slice operation support
- Updated dependencies [fd0b5e3]
  - @platforma-open/milaboratories.software-ptabler@1.15.2

## 5.13.2

### Patch Changes

- 54f60b7: Slice operation support
- Updated dependencies [54f60b7]
  - @platforma-open/milaboratories.software-ptabler@1.15.1

## 5.13.1

### Patch Changes

- 495939e: fix: xsv converter can be launched in k8s installations.

## 5.13.0

### Minor Changes

- aeee41f: GPU minimal support in tengo workflow

## 5.12.1

### Patch Changes

- f0ef695: No functional changes. Better assertion error text

## 5.12.0

### Minor Changes

- faa2923: Add support of custom command names in workflows. Custom command name is shown in error message if command fails and in logs of backend

## 5.11.0

### Minor Changes

- d59f5fe: New collection columns implementation

### Patch Changes

- Updated dependencies [d59f5fe]
  - @platforma-open/milaboratories.software-ptabler@1.15.0

## 5.10.1

### Patch Changes

- 598b009: fix: xsv converter can be launched in k8s installations.

## 5.10.0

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
  - @platforma-open/milaboratories.software-ptabler@1.14.3

## 5.9.1

### Patch Changes

- 79156bc: fix dense axis
- Updated dependencies [79156bc]
  - @platforma-open/milaboratories.software-ptabler@1.14.2
  - @platforma-open/milaboratories.software-ptexter@1.2.2

## 5.9.0

### Minor Changes

- 0f2bec2: Use new 'secret' argType for secrets reference in envs when backend supports it

## 5.8.3

### Patch Changes

- 8d67c06: Validate minimal memory claim in exec template

## 5.8.2

### Patch Changes

- a6ea24f: silent ci tests
- Updated dependencies [a6ea24f]
  - @platforma-open/milaboratories.software-ptabler@1.14.1
  - @platforma-open/milaboratories.software-ptexter@1.2.1

## 5.8.1

### Patch Changes

- 1f6b75c: Centralized Resource Type Logic

## 5.8.0

### Minor Changes

- 582dde9: Introduced a new mechanism to allow the backend to dynamically determine the appropriate runner

## 5.7.3

### Patch Changes

- 87251ed: Support parquet format in block-facing data export/import

## 5.7.2

### Patch Changes

- ce1303d: annotations: reorder labels execution

## 5.7.1

### Patch Changes

- 1eb721e: annotations default value

## 5.7.0

### Minor Changes

- 2e7bc1c: add unique operation for ptabler df

### Patch Changes

- Updated dependencies [2e7bc1c]
  - @platforma-open/milaboratories.software-ptabler@1.14.0

## 5.6.6

### Patch Changes

- ef2ff97: avoid save empty workdirs

## 5.6.5

### Patch Changes

- d34751a: don't allow to add undefined as column data

## 5.6.4

### Patch Changes

- 16e43c6: Small tidy-up for few tengo errors

## 5.6.3

### Patch Changes

- 220e464: Use fresh version of small-binaries with fixes cmd in docker

## 5.6.2

### Patch Changes

- Updated dependencies [dca2e4f]
  - @platforma-open/milaboratories.software-ptabler@1.13.5

## 5.6.1

### Patch Changes

- f9218b2: Fix for R run environments modification conflict (parallel renv bootstrapping)

## 5.6.0

### Minor Changes

- 5e36e07: Use python that supports older glibc-based linux

## 5.5.17

### Patch Changes

- 5814e48: Small changes in sdk

## 5.5.16

### Patch Changes

- 8b1c1cf: Switched tests to forks mode

## 5.5.15

### Patch Changes

- 5684c31: Exec save workdir - remove panicking early

## 5.5.14

### Patch Changes

- Updated dependencies [8a4a6fc]
  - @platforma-open/milaboratories.software-ptabler@1.13.4

## 5.5.13

### Patch Changes

- b3b843e: Default to Parquet instead of Binary
- 1777cfd: Better naming for exec io functions

## 5.5.12

### Patch Changes

- 7ffb0b8: Stop saving stdout and stderr by default

## 5.5.11

### Patch Changes

- 99cdbd4: The software execution plan logic now considers Docker availability. If Docker is available and a software descriptor includes a 'docker' configuration, the Docker execution path is prioritized. Otherwise, it falls back to binary or local execution.

## 5.5.10

### Patch Changes

- Updated dependencies [aa8a03e]
  - @platforma-open/milaboratories.software-ptabler@1.13.3

## 5.5.9

### Patch Changes

- 1347cf8: Set PYTHONHOME for python invocations

## 5.5.8

### Patch Changes

- 9563417: Rename columns in saveFrameDirect to sequential names

## 5.5.7

### Patch Changes

- 30114f3: PFrames version bump
- Updated dependencies [30114f3]
  - @platforma-open/milaboratories.software-ptabler@1.13.2

## 5.5.6

### Patch Changes

- e218c3d: Fix CID conflicts from xsv-builder

## 5.5.5

### Patch Changes

- c1abfc6: Fix CID conflict in xsv.export

## 5.5.4

### Patch Changes

- e1f8924: Fix for ImmuneWatch block

## 5.5.3

### Patch Changes

- 2d2f31c: Change the way how renvs get initialised before execution

## 5.5.2

### Patch Changes

- Updated dependencies [30aa61b]
  - @platforma-open/milaboratories.software-ptabler@1.13.1

## 5.5.1

### Patch Changes

- 033f2fa: Add ParquetPartitioned format support to all workflow-tengo functions

## 5.5.0

### Minor Changes

- 3ef2381: Generelazation filters and annotations

### Patch Changes

- Updated dependencies [3ef2381]
  - @platforma-open/milaboratories.software-ptabler@1.13.0
  - @platforma-open/milaboratories.software-ptexter@1.2.0

## 5.4.5

### Patch Changes

- Updated dependencies [5b9919d]
  - @platforma-open/milaboratories.software-ptabler@1.12.12

## 5.4.4

### Patch Changes

- 885f4b3: Add label duplicates validation

## 5.4.3

### Patch Changes

- Updated dependencies [ff47e1b]
  - @platforma-open/milaboratories.software-ptabler@1.12.11

## 5.4.2

### Patch Changes

- 8fff09e: SpecDistiller usage fix in pt

## 5.4.1

### Patch Changes

- 6797432: Added xsv.export assert

## 5.4.0

### Minor Changes

- 686de0b: Support conda-based software execution

## 5.3.10

### Patch Changes

- Updated dependencies [4c0c064]
  - @platforma-open/milaboratories.software-ptabler@1.12.10

## 5.3.9

### Patch Changes

- 9b1156e: Fix axis selector
- Updated dependencies [9b1156e]
  - @platforma-open/milaboratories.software-ptabler@1.12.9

## 5.3.8

### Patch Changes

- 31a1ac2: Polars fix

## 5.3.7

### Patch Changes

- 45dd202: PFrames version bump, workflow-tengo fixes for parquet support
- Updated dependencies [45dd202]
  - @platforma-open/milaboratories.software-ptabler@1.12.8

## 5.3.6

### Patch Changes

- 60083a1: Parquet write
- Updated dependencies [60083a1]
  - @platforma-open/milaboratories.software-ptabler@1.12.7

## 5.3.5

### Patch Changes

- 15d75b4: FlatBuffer validation options maxed
- Updated dependencies [15d75b4]
  - @platforma-open/milaboratories.software-ptabler@1.12.6

## 5.3.4

### Patch Changes

- bb07805: xsv.exportFrame migration to ptabler
- Updated dependencies [bb07805]
  - @platforma-open/milaboratories.software-ptabler@1.12.5

## 5.3.3

### Patch Changes

- 60b9fd9: Technical release (refresh small binaries dependency)

## 5.3.2

### Patch Changes

- eb65c7f: Add method for worflow for creating frame from bundle with filtredPColumns

## 5.3.1

### Patch Changes

- 8f68937: Drop deprecated unused code to trigger rebuild (check CI tests)

## 5.3.0

### Minor Changes

- f948c9c: Bumb runenv-python-3 v1.4.5 -> 1.4.12

## 5.2.3

### Patch Changes

- 32715b4: Pass env vars from run environment to pip install and final command execution

## 5.2.2

### Patch Changes

- Updated dependencies [d14b733]
  - @platforma-open/milaboratories.software-ptabler@1.12.4

## 5.2.1

### Patch Changes

- 349375b: Ptabler - saveFrameDirect for exporting data as Parquet PFrame
- Updated dependencies [349375b]
  - @platforma-open/milaboratories.software-ptabler@1.12.3

## 5.2.0

### Minor Changes

- fe141f9: use pframes with docker support

## 5.1.5

### Patch Changes

- Updated dependencies [d58f182]
  - @platforma-open/milaboratories.software-ptabler@1.12.2
  - @platforma-open/milaboratories.software-ptexter@1.1.1

## 5.1.4

### Patch Changes

- 06b7746: Pass 'pkg' path to command renderer when it is available in docker descriptor

## 5.1.3

### Patch Changes

- Updated dependencies [69c33c1]
  - @platforma-open/milaboratories.software-ptabler@1.12.1

## 5.1.2

### Patch Changes

- Updated dependencies [c11e4aa]
  - @platforma-open/milaboratories.software-ptabler@1.12.0
  - @platforma-open/milaboratories.software-ptexter@1.1.0

## 5.1.1

### Patch Changes

- 05d5bac: docker tag is empty on backend

## 5.1.0

### Minor Changes

- a5a0559: Added library for text file manipulation (txt), now contains one function head, allowing to retrieve specific number of lines from the file

### Patch Changes

- Updated dependencies [a5a0559]
  - @platforma-open/milaboratories.software-ptexter@1.0.1

## 5.0.3

### Patch Changes

- 60489e9: Make blocks to forcefully re-create venv when they update workflow-sdk dependency (ptabler polars dependencies issue)

## 5.0.2

### Patch Changes

- 3f93434: Packages configuration normalization

## 5.0.1

### Patch Changes

- 2c0d624: Ensure pip installs Python dependencies from local sources only by adding the `--no-index` flag. This prevents any attempts to connect to the public PyPI repository, making dependency installation more secure and reliable in isolated environments.
- 3da120c: Attach fake software descriptor to packag get requests to support packages without .sw.json inside

## 5.0.0

### Major Changes

- 1831f6d: Add `ll.getBlobSize` function to retrieve blob size.

## 4.18.2

### Patch Changes

- d1b00dc: Added expression-based argument and environment variable methods to exec builder with comprehensive documentation of available system variables (cpu, memory, secrets, env). Added argExpr() and envExpr() methods, deprecated argWithVar() and envWithVar(). Updated pt library to pass allocated CPUs to polars-based-ptabler.

## 4.18.1

### Patch Changes

- a716ccd: Fix fill null behaviour to fill null and added fill NaN to fill NaNs
- Updated dependencies [a716ccd]
  - @platforma-open/milaboratories.software-ptabler@1.11.2

## 4.18.0

### Minor Changes

- d407d12: installing cursor extension during ctag building

## 4.17.1

### Patch Changes

- bcde71e: Now uses ptabler form workspace
- Updated dependencies [bcde71e]
  - @platforma-open/milaboratories.software-ptabler@1.11.1

## 4.17.0

### Minor Changes

- b74b887: Enhanced structField expression API with native array path support and advanced options

  - Replace varargs field chaining with native array-based field paths: `structField(["coordinates", "lat"])`
  - Add optional `default` parameter for fallback values when fields are missing
  - Add optional `dtype` parameter for automatic type casting of extracted values
  - Maintain backward compatibility with single field string access
  - Improve performance by using native recursive field access instead of expression chaining

## 4.16.0

### Minor Changes

- 4ca3d94: - Fixed data parsing logic for `RTYPE_P_COLUMN_DATA_RESOURCE_MAP_PARTITIONED` by correctly handling both `partitionKeyLength` and `keyLength` properties
  - Fixed incorrect resource type reference in `flatten` method for resource map partitioned data
  - Added `treeJoin` function to pt module for joining multiple DataFrames in a tree-like pattern using recursive pairwise joins
  - Added `flatten` function to slices module for flattening nested arrays with support for both shallow and deep flattening modes
  - Added comprehensive JSDoc-style documentation to all PColumnData methods including parameter descriptions, return types, and usage examples
  - Added `structField` method to expression API for accessing nested data structures with support for single field extraction and nested path resolution using varargs (e.g., `col("location").structField("coordinates", "lat")`)
    - Implements robust error handling using `map_elements` with Python's dict `.get()` method for graceful handling of both null structs and missing fields
    - Supports deeply nested field access with automatic null propagation when intermediate structures are missing
    - Compatible with JSON import workflows where nested structures may have inconsistent schemas across records

## 4.15.0

### Minor Changes

- 7cc3e1c: Add NDJSON support to pt (PTabler) API

  Introduces NDJSON (Newline Delimited JSON) reading and writing support alongside existing CSV/TSV functionality.

  **New Features:**

  - `format` parameter in `wf.frame()` supporting "csv", "tsv", "ndjson"
  - Auto-detection from file extensions (.csv, .tsv, .ndjson, .jsonl)
  - Enhanced reading with `nRows` and `ignoreErrors` parameters
  - NDJSON writing with auto-detection and explicit format override
  - Full backward compatibility with existing `xsvType` parameter

  **Usage:**

  ```javascript
  // Reading NDJSON
  wf.frame(content, { format: "ndjson", nRows: 100 });

  // Writing NDJSON
  df.save("output.jsonl");
  df.save("data.txt", { format: "ndjson" });
  ```

## 4.14.1

### Patch Changes

- 7d7dedd: - Fixes for parseToJson logic, so that it supports raw output of getFileContent
  - Additional check in anonymization logic

## 4.14.0

### Minor Changes

- 0256548: Add support for new column kinds in TsvContent settings and PColumnData/Json processing

  **New Column Kinds:**

  - `kind: "line"` - Exports raw TSV line content as String PColumn
  - `kind: "json-line"` - Exports JSON-encoded line content as String PColumn with configurable field mapping
  - `kind: "column"` - Explicit version of existing behavior (backward compatible)

  **New parseToJson Function:**

  - **Direct TSV Parsing**: Added `pframes.parseToJson(targetContent, params)` function as a simplified wrapper around the parse-to-json template
  - **Flexible Input Support**: Accepts string content, resource references, or `{data: resourceMapRef, spec: PColumnSpec}` format
  - **TsvContent Settings**: Uses the same `TSV_CONTENT_SETTINGS_SCHEMA` format as `processColumn` for consistency
  - **All Column Kinds**: Full support for `column`, `line`, and `json-line` parsing modes
  - **Smart Object Interface**: Returns object with methods:
    - `output(columnId)` - Returns `{data: Resource, spec: PColumnSpec}`
    - `outputData(columnId)` - Returns data resource only
    - `outputSpec(columnId)` - Returns column spec only
    - `listOutputs()` - Returns array of column IDs
    - `addAllOutputsToBuilder(builder)` - Adds all outputs to pframe builder
  - **Pure Template Rendering**: Uses `render.create()` for better caching and deduplication
  - **Axes Composition**: Automatically combines base axes (from input spec) with settings axes for output specifications

  **PColumnData/Json Support:**

  - **New Resource Type Support**: Added full support for `PColumnData/Json` in `processColumn` function
  - **Embedded Data Processing**: Supports primitive data embedded directly in resource metadata (unlike partitioned types that reference external resources)
  - **Dual Mode Operation**:
    - **Mapping Mode**: Processes individual primitive values directly through automatic unmarshalling
    - **Aggregation Mode**: Groups embedded data and creates intermediate `PColumnData/Json` resources for body template processing
  - **Type Detection**: Added proper resource type detection and validation for `PColumnData/Json`
  - **Metadata Extraction**: Handles `keyLength` and embedded `data` fields from resource metadata
  - **Anonymization Restriction**: Prevents anonymization with `PColumnData/Json` (only supported for resource-based types)

  **Code Improvements:**

  - **Helper Functions**: Extracted common code into reusable helper functions:
    - `getTsvColumnId()` - Column ID extraction with backward compatibility
    - `transformTsvSettings()` - Settings transformation for parse template format
  - **Path Resolution**: Updated to use `renderResult.resolveOutput(["result", columnId])` instead of string concatenation
  - **Documentation**: Added comprehensive documentation matching `processColumn` style with detailed column kind explanations

  **Features:**

  - **Backward Compatibility**: Existing TsvContent configurations without `kind` field continue to work unchanged
  - **Schema Validation**: Added closed validation schemas with proper type enforcement
  - **String Type Enforcement**: `line` and `json-line` kinds are validated to only accept `String` valueType in specs
  - **JSON Field Mapping**: `json-line` supports custom field IDs for JSON property names via nested `columns` array

  **Breaking Changes:** None - fully backward compatible

  **Migration:** No migration required. Existing code continues to work. New `kind` field is optional and defaults to `"column"` behavior.

## 4.13.0

### Minor Changes

- 8ffee22: Added new TsvContent output type and enhanced trace injection:

  **New TsvContent Output Type:**

  - Added `TsvContent` output type to `processColumn()` function for parsing TSV content to JSON PColumn data
  - Simplified settings schema with `axes` and `columns` arrays containing `column` name and `spec` objects
  - Automatic transformation from user settings to parse template format
  - Integration with `parse-to-json.tpl.tengo` template for efficient TSV parsing
  - Similar to Xsv but simpler: no partitioning, single parse call, direct JSON output
  - Updated all output methods (`outputSpec`, `outputData`, `output`, etc.) to support TsvContent
  - Added comprehensive validation using validation library with `TSV_CONTENT_SETTINGS_SCHEMA`

  **Enhanced Trace Injection:**

  - Added `override` option to `makeTrace().inject()` function with default value of `true`
  - Added `overrideTrace` flag to `processColumn()` function with smart defaults:
    - Defaults to `true` when `traceSteps` is provided (override existing traces with new steps)
    - Defaults to `false` when no `traceSteps` are provided (preserve existing traces)
  - Updated all trace injection calls in `processColumn` to respect the override setting

  **Per-Output Trace Support:**

  - Added per-output `traceSteps` and `overrideTrace` fields to all output types
  - Output-specific `traceSteps` are appended after global `traceSteps` (global first, then output-specific)
  - Each output can override the global `overrideTrace` setting independently
  - Smart defaults for `overrideTrace`: defaults to `true` when any traceSteps (global or per-output) are provided
  - Used `slices.normalize()` for safe array concatenation regardless of undefined values
  - Cleaned up trace handling code by removing uninformative comments

  **Code Quality Improvements:**

  - Replaced manual validation checks with `validation.assertType()` for better error messages
  - Used `slices.map()` for functional array transformations instead of manual loops
  - Applied defensive copying with `copy()` for all array operations to prevent mutations

## 4.12.0

### Minor Changes

- f395ba9: Additional string manipulation functions for pt library:

  - `strContains(pattern, options)` - Check if string contains a pattern (regex or literal mode with strict validation)
  - `strContainsAny(patterns, options)` - Check if string contains any of multiple literal patterns using Aho-Corasick algorithm with optional case-insensitive matching
  - `strCountMatches(pattern, options)` - Count occurrences of a pattern in string (regex or literal mode)
  - `strExtract(pattern, options)` - Extract parts of string using regex patterns with capture group support
  - `strStartsWith(prefix)` - Check if string starts with a literal prefix
  - `strEndsWith(suffix)` - Check if string ends with a literal suffix

  All functions accept both string literals and expression objects as parameters and provide comprehensive options for different matching modes.

## 4.11.0

### Minor Changes

- a6a91a3: - Support for expressions in pt.slice\* functions
  - New pt.replaceAll and pt.substring functions

## 4.10.0

### Minor Changes

- 5d21b36: - Ability to set output cache for pure templates
  - `stepCache` parameter for `processColumn`, to set caching to allow deduplication and recovery logic to pick up previous results in quick recalculation scenarious
  - Anonymization and deanonymization logic for resource fields and PColumnKeys allows deduplication for calculation depending on things like sample ids that are different in different project, yet the data is the same
  - Support of anonymization logic in `processColumns`

## 4.9.3

### Patch Changes

- 9a4b895: improve docs

## 4.9.2

### Patch Changes

- 5e85fea: Final fixes for resource allocation logic

## 4.9.1

### Patch Changes

- 2e3c3ab: - Rename service to meta fields in developer facing API
  - Add metaExtra to process column

## 4.9.0

### Minor Changes

- 964ba27: Fix for software materialization deadlock

## 4.8.1

### Patch Changes

- 1004519: Fixes deadlock in exec between a storage and compute quotas, leading to sporadic freezes of block workflows

## 4.8.0

### Minor Changes

- e18117d: Force quota feature flags to true, added serviceFields feature flag to allow execution on previous platforma version with an issue with service fields

## 4.7.5

### Patch Changes

- 2d2a39d: Fixes cannot get element from strictMap: key "has_suffix" in xsv builder

## 4.7.4

### Patch Changes

- 5ac72c3: Allow to set CPU, Mem and Queue for pfconv jobs in various contexts

## 4.7.3

### Patch Changes

- 2c52dc7: Job scheduling options exposed for pt builde: mem, cpu and queue.

## 4.7.2

### Patch Changes

- 2dad052: tengo API enchancements: more notification filters, hashing functions, execution context, more methods in fields and resources API

## 4.7.1

### Patch Changes

- b1bf419: - significant review of await logic
  - fix via hacky workaround for "Final" resource state await
  - significant optimization of await logic, so it uses less subscriptions
  - resourceDuplicateEvent feat for future backend upgrade
  - createDynamicField method for smart resource

## 4.7.0

### Minor Changes

- 42a9492: Support batch systems execution in workflows

## 4.6.5

### Patch Changes

- daaaf08: Fixes field name type convertion and assertion

## 4.6.4

### Patch Changes

- f8e88c1: Fix for final resource state await logic

## 4.6.3

### Patch Changes

- d8db125: - Fix for PColumn data parsing logic: allow field references as input is parse = false
  - Optimization for processColumn: unwrapping result for empty grouping after aggregation

## 4.6.2

### Patch Changes

- ac02ffd: - Fix for PColumnBundle and PColumnBundleWithPartitions await aliases.
  - Separation of PColumn data parsing logic

## 4.6.1

### Patch Changes

- 0ce0375: PT library fixes:
  - fix for infetSchema parameter in pt.frame()
  - schema now can be set via opts in pt.frame()

## 4.6.0

### Minor Changes

- d40d65e: Refactored XSV table generation and improved column handling in pframe bundles.

  Key changes:

  - Major: Polars-like API to work with tables based on PTabler Python module
  - Decoupled XSV Table Generation:
    - Removed `PColumnBundle.xsvTableBuilder()`.
    - Introduced `pframes.tsvFileBuilder()` and `pframes.csvFileBuilder()` for standalone XSV file creation.
  - Enhanced Column Retrieval:
    - `PColumnBundle.getColumn()` updated for filtered ID support and axis-level data slicing, returning `{ key, spec, data }`.
    - `PColumnBundle.getColumns()` now uses `canonical.encode(r.ref)` for key generation.
  - New Spec Utility:
    - Added `spec.axisSpecToMatcher()` for converting `AxisSpec` to a matcher object.

## 4.5.3

### Patch Changes

- cf508e9: Fix error handling in \_unmarshal function

## 4.5.2

### Patch Changes

- 0f084c1: Pass service inputs to tpl.body() callback

## 4.5.1

### Patch Changes

- 1d20d57: wf: exec: renv: fix missing queue: allocation panicked

## 4.5.0

### Minor Changes

- efd2b56: add local python script to PYTHONPATH

## 4.4.5

### Patch Changes

- 4c9384b: python dependencies don't installed with slow connection

## 4.4.4

### Patch Changes

- 8c4b1ea: revert update pythonpath

## 4.4.3

### Patch Changes

- 3c851df: change pythonpath

## 4.4.2

### Patch Changes

- d531d7d: Make python work on windows 10 without system python installed

## 4.4.1

### Patch Changes

- 3e5845b: Also use dynamic bin dir name when starting python scripts inside venv

## 4.4.0

### Minor Changes

- bump small-binaries
- 3f9187f: getting pyton bin bath related to os

## 4.3.2

### Patch Changes

- 6ab1be8: more check_network checks
- 6ab1be8: updated check network

## 4.3.1

### Patch Changes

- b82d4de: check network: storages check; drivers: download: range query initial

## 4.3.0

### Minor Changes

- 56df55f: Added API to work with bundle.addMulti()

## 4.2.3

### Patch Changes

- 8f9a534: Fix for undefined annotations in anchored query

## 4.2.2

### Patch Changes

- afe3583: - fix for b-query result unmarshaller requiring data to always be available
  - macro state definitions for awaitState API: BQueryResultSingle, BQueryResultMulti, BQueryResultMultiNoData, PColumnBundle, PColumnBundleWithPartitions
  - anchor columns are now available by their ids in column bundle
  - wf.getBlockId() to retrieve string block id

## 4.2.1

### Patch Changes

- 5277219: Deeper network check with templates for downloading and uploading files and running binaries and Python.

## 4.2.0

### Minor Changes

- 60b6702: New methods for workflow template API:
  - explicit availability of parent context via self.getParentBCtx()
  - self.getBlockId() to get block id as string

## 4.1.4

### Patch Changes

- 4ea9a4e: Fix propagation of anchoredQueryOpts

## 4.1.3

### Patch Changes

- 5281304: Fixes export-pframe-for-ui template so it does not wait for data to be materialized in any form, fixes option calculation while upstream blocks are still calculating

## 4.1.2

### Patch Changes

- dfa3dcd: Multiple new features for SDK:
  - support for partitioned data columns in processColumn
  - forEach function in maps library
  - improvement of code reproducibility for better result hash consistency
  - dontSaveStdout, dontSaveStderr, dontSaveStdoutOrStderr for exec library
  - addSingle and addMulti method for column bundle with more homogeneous API
  - support of ignoreMissingDomains for anchored bqueries and column bundle

## 4.1.1

### Patch Changes

- 7cd6249: Rename “Monetization” to “Subscription” and small fixes

## 4.1.0

### Minor Changes

- a34b2ef: update tengo-builder

## 4.0.9

### Patch Changes

- dfa3dcd: forEach function in maps library

## 4.0.8

### Patch Changes

- edc25d1: Empty table fixes:
  - fix for incorrect handling of new empty xsv convert output in processColumn
  - pfconv upgrade fixes error message while handling empty-tables in some situations

## 4.0.7

### Patch Changes

- 21233c2: - Reverted wrong annotations field in anchored bquery schema (#722)
  - Fixed pColumn bundle.xsvTableBuilder for work with long file names
  - Fixed anchored axis spec in canonicalOptions
  - Allow optional domains in canonicalOptions
  - Removed do-pack from tests

## 4.0.6

### Patch Changes

- 204cf5d: PFconv version bump

## 4.0.5

### Patch Changes

- 9c1dc19: fix anchor query scema for axis (allow annotations)

## 4.0.4

### Patch Changes

- 8142f77: Minor error message correction.

## 4.0.3

### Patch Changes

- c021ce8: [mnz] Block Product Status Component

## 4.0.2

### Patch Changes

- 43e1c65: Minor additions to standard library:
  - new strings library
  - getValues for maps lib
    New methods for unmarshalled column bundle:
  - getSpec
    Additional check for xsv-import:
  - Explicit error for incorrect partitioning length

## 4.0.1

### Patch Changes

- 1564354: pframes.exportFrame schema validation

## 4.0.0

### Major Changes

- 8b4a614: Braking change in pframes.exportFrame: column order in result XSV may change

## 3.3.0

### Minor Changes

- 68809d4: Use new 'feature flags' tengo API method to check available backend features

## 3.2.1

### Patch Changes

- d8a33ab: Fix to addById in column bundle

## 3.2.0

### Minor Changes

- cd57569: Support new CPU/RAM limitation feature for commands

## 3.1.0

### Minor Changes

- 88cebeb: Column Batches (builder and unmarshaller); Full support of SUniversalPColumnId (both filtered and vanilla variants)

### Patch Changes

- f0f6a8b: Spec distiller

## 3.0.3

### Patch Changes

- 4a604e7: bump pframes

## 3.0.2

### Patch Changes

- 4b04041: skip exporting files when we have a certain annotation from UI for pframes.

## 3.0.1

### Patch Changes

- fb5a9ff: Refactor regex handling across multiple files to use the new regexp module for improved performance and consistency. This includes pre-compiling regex patterns where applicable.

## 3.0.0

### Major Changes

- 7034617: Breaking Changes:
  - `pframes.exportFrame`: for some inputs order of columns in exported CSV files could change

## 2.16.1

### Patch Changes

- af43efe: Rebuilt with new tengo-builder

## 2.16.0

### Minor Changes

- 1016b99: Added new mechanism for resolving results from pools using anchors and matchers (via anchoredQuery method)

## 2.15.16

### Patch Changes

- 1f60e0f: Fix for error message propagation logic in template

## 2.15.15

### Patch Changes

- a9d38f3: Add deepTransform function for advanced map transformations

## 2.15.14

### Patch Changes

- 14b832c: fix mnz-client in edge cases like empty arg list, empty runs

## 2.15.13

### Patch Changes

- 5828a76: fix mnz-client in edge cases like empty arg list, empty runs

## 2.15.12

### Patch Changes

- 809c8d7: Minor fixes for trace propagation logic:
  - fixes makeTrace with empty array as input for steps
  - enables trace propagation in processColumn even if trace steps are not specified, but input has tracing information

## 2.15.11

### Patch Changes

- 755f6f2: mnz: multiple run specs in dry-run

## 2.15.10

### Patch Changes

- 2dee61b: Monetization Component Demo
- 36e4ae8: Monetization demo part 1

## 2.15.9

### Patch Changes

- eb4aa78: Always override repos list for RENV when running R

## 2.15.8

### Patch Changes

- 21465ea: mnz: fixes pre-run

## 2.15.7

### Patch Changes

- 5bc719a: Force block developer to prepare dependencies on R distro side for early error discovery

## 2.15.6

### Patch Changes

- 3944280: Small-binaries dependency upgrade

## 2.15.5

### Patch Changes

- 990841d: monetization fixes

## 2.15.4

### Patch Changes

- 4dead9e: addXsvOutputToBuilder and addAllOutputsToBuilder methods for processColumn output

## 2.15.3

### Patch Changes

- 4dc7670: make pre-run monetization deduplicatable, but it depends on client's date

## 2.15.2

### Patch Changes

- b86270f: Changed the way how R environments are prepared (more static dependencies)

## 2.15.1

### Patch Changes

- e6ad278: tengo-builder upgrade

## 2.15.0

### Minor Changes

- 2c75b72: # Tools to process PColumns with optionally absent results (sparse results)

  This changeset adds support for handling sparse (nullable or absent) results in the PColumn processing pipeline. Previously, the system required each mapping iteration to return the same set of outputs, but now it can gracefully handle absent values in some iterations.

  ## Key Features

  ### Core Functionality

  - Adds support for sparse results in the `processColumn` function
  - Introduces `RNull` constant and `RTYPE_NULL` resource type for representing absent values
  - Adds `keepNulls` option in path property to preserve null values when desired

  ### New Helper Functions

  - `buildFutureField`: Central helper function with the most comprehensive feature set for optional field resolution
  - `getFutureFieldWithDefault`: Safely accesses fields that may not exist yet or may appear later in workflow
    - Resolves fields from resources that may be created dynamically
    - Provides fallback default values when fields don't exist
  - `optionalOutput` and `resolveOutput`: Manages optional fields in render outputs
  - `awaitStateIfEphemeral`

  ### Testing

  - New test cases for sparse mode with and without aggregation
  - Tests for handling null values in various scenarios

  ### Etc

  - Extensive Tengo language documentation added
  - Workflow template engine support documentation

## 2.14.0

### Minor Changes

- 78ba96c: Add 'waiter' template with common 'Ready' event sync logic

## 2.13.6

### Patch Changes

- e0d8153: PFrames version bump

## 2.13.5

### Patch Changes

- 2b7923e: fix workdirs createDirs

## 2.13.4

### Patch Changes

- ba246f9: Two fixes for processColumn function

  - fixes valudation loginc in processColumn, now data can be a field ref
  - fixes validation in outputData and outputSpec for xsv outputs

## 2.13.3

### Patch Changes

- bb03724: update mnz-client small-binary

## 2.13.2

### Patch Changes

- e9a6ef1: tengo: exec: mnz: add dry-run and n remaining runs

## 2.13.1

### Patch Changes

- cb18f69: Fix the render library implementation in workflow-tengo SDK to properly handle undefined inputs.

## 2.13.0

### Minor Changes

- 819c13c: Added high level PColumn mapping and aggregation API to simplify data transformation workflows:
  - New functions for mapping and aggregating PColumn data
  - Takes care of all column spec transformations and validation
  - Integration with CSV/TSV import/export functionality
  - Improved type safety and validation for column specifications

## 2.12.1

### Patch Changes

- ddced5d: Make R local preparation steps be more informative on error

## 2.12.0

### Minor Changes

- ecd1522: Integrate with workdir limits in data controller

## 2.11.0

### Minor Changes

- 144ed1e: Fix unnecessary prepare in staging wf run

## 2.10.2

### Patch Changes

- 832f3ba: Use validation.assertType instead of assertJsonSchema

## 2.10.1

### Patch Changes

- ccff13a: validation.assert (method rename)

## 2.10.0

### Minor Changes

- 205c17e: Added ability to filter only specific partitions on xsv export with `{partitions: {idx: [keys]}}` option.

## 2.9.10

### Patch Changes

- 2197537: PFrames version bump, PFConv docs update

## 2.9.9

### Patch Changes

- 0d1ffc8: pfconv update

## 2.9.8

### Patch Changes

- 87453b5: pfconv update

## 2.9.7

### Patch Changes

- 37ecd10: Adding quick-sort methods in slices tengo sdk

## 2.9.6

### Patch Changes

- f129da8: PFrames update

## 2.9.5

### Patch Changes

- 5067916: Correct path to R local packages index

## 2.9.4

### Patch Changes

- be4e18a: Enable R to run in restricted network on linux and mac

## 2.9.3

### Patch Changes

- 762425d: wf: exec: add new `argWithVar`, envWithVar, changing old broke forward compat

## 2.9.2

### Patch Changes

- 9be2ff2: wf: exec: revert old arg behaviour for expressions

## 2.9.1

### Patch Changes

- d6f8a4c: PFrames update

## 2.9.0

### Minor Changes

- 4fc63d8: breaking change: package builder: cmd -> command; workflow-tengo: exec expressionRefs

## 2.8.8

### Patch Changes

- 3e516a3: maps.clone utility method with removeUndefs option

## 2.8.7

### Patch Changes

- ca3e9fa: wf: exec: add monetization

## 2.8.6

### Patch Changes

- 079f50e: Fix for SmartResource.getError() method

## 2.8.5

### Patch Changes

- f2899c9: Fix line numbering

## 2.8.4

### Patch Changes

- 345d088: Set RHOME for Rscript correct execution

## 2.8.3

### Patch Changes

- 0be0012: Move rest of the scripts to 'scripts' dir

## 2.8.2

### Patch Changes

- f2f1d12: Drop unused imports

## 2.8.1

### Patch Changes

- 7734966: Safer migration errors for unmarshalled bquery results

## 2.8.0

### Minor Changes

- 9405947: Allow local python packages install using index embedded into python run environment

## 2.7.0

### Minor Changes

- 2f3f37f: BQuery result unmarshaller enabled for all templates, not only workflows

## 2.6.0

### Minor Changes

- 885c08b: R language support!

## 2.5.0

### Minor Changes

- dfad2d0: PFrames case insensitive filters

## 2.4.1

### Patch Changes

- ea8761e: Make smart fields and resources to automatically choose the best possible type of future field getter (ephemeral or not)

## 2.4.0

### Minor Changes

- e56a9be: Library for tengo unit tests

## 2.3.1

### Patch Changes

- 3adf776: Bugfixes with csv export

## 2.3.0

### Minor Changes

- c05f946: - fixes exec template hash
  - adds maps.merge and maps.deepMerge utility methods

### Patch Changes

- ebad1d5: - major bug fix in validation library
  - PFrame trace annotation helper

## 2.2.1

### Patch Changes

- 1c6e7aa: pfconv support skipping comments and empty lines

## 2.2.0

### Minor Changes

- 7d52fca: Add cache control to smart.field and assts in commands

## 2.1.0

### Minor Changes

- 7ccecce: p-frames.xsv: ability to export list of p-columns

## 2.0.1

### Patch Changes

- 55d1125: Fix for missing naRegex fields in pfconv input file

## 2.0.0

### Major Changes

- 10e3c83: pfconv importCsv API changed

## 1.8.1

### Patch Changes

- 2643471: fix cache for render

## 1.8.0

### Minor Changes

- b846960: - Support p-frames export to XSV
  - (breaking) Moved `pColumnResourceMapDataBuilder` from pframes index lib to `pframes.pcolumn` lib

## 1.7.6

### Patch Changes

- a5af4f2: Added findDataWithCompatibleSpec method for result pool

## 1.7.5

### Patch Changes

- 83b50e0: Fix for missing allowNA fields in pfconv input file

## 1.7.4

### Patch Changes

- 554e5d3: PFrames version bump

## 1.7.3

### Patch Changes

- 68de5a5: pfconv version bump

## 1.7.2

### Patch Changes

- 50f7459: Dep upgrade, vitest in particular

## 1.7.1

### Patch Changes

- 681efa7: pfconv version bump

## 1.7.0

### Minor Changes

- d49c764: Support static asset packages in execution pipelines

## 1.6.4

### Patch Changes

- 612a9be: Option splitDataAndSpec for xsv.importFile

## 1.6.3

### Patch Changes

- ddb92ea: exec: rename cache -> cacheMillis, cacheMinutes, cacheSeconds etc; deprecate .cache()

## 1.6.2

### Patch Changes

- ef02b23: PFrames conversion spec update

## 1.6.1

### Patch Changes

- f5fc8ab: workdir: fix paths

## 1.6.0

### Minor Changes

- e70b473: Add python language support

## 1.5.0

### Minor Changes

- 0b6fac6: Support table transposition in xsv.import

## 1.4.2

### Patch Changes

- 4e5c436: Use strict maps in exec inputs

## 1.4.1

### Patch Changes

- ba7fd8a: Pass secrets to running command
- 37e5128: Solve deduplication issues with pure future field getter

## 1.4.0

### Minor Changes

- 4982844: Use light queue for pfconv.

## 1.3.0

### Minor Changes

- 76f51e5: More execution queues available (heavy, medium, light, ui-tasks)

## 1.2.11

### Patch Changes

- d5ef69e: added printErrStreamToStdout() to pfconv execution to see a better error message

## 1.2.10

### Patch Changes

- 15a545d: fix for copyOptional=true and absent file extension

## 1.2.9

### Patch Changes

- 8e9727f: added support for pl secrets API

## 1.2.8

### Patch Changes

- fcbc2df: fixes for proper bundling and require/import compatibility
- 41b10cd: another set of fixes for ESM / CJS compatibility

## 1.2.7

### Patch Changes

- da1e029: add isolatedModules true to the root tsonfig

## 1.2.6

### Patch Changes

- bb145f7: pfconv pre-preocess support

## 1.2.5

### Patch Changes

- 5e9a36c: fixes export-pframe behaviour for spec-only columns
