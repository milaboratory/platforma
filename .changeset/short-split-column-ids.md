---
"@milaboratories/pl-model-common": minor
"@milaboratories/pl-middle-layer": patch
"@platforma-sdk/model": minor
"@platforma-sdk/ui-vue": minor
"@platforma-sdk/workflow-tengo": minor
---

A `splitByAxes` column has its own id kind, `ColumnSplitId`: the source and the fixed values, nothing else. Renaming a sample or adding its label later keeps the user's sorting, filters and column settings for its columns, and tables with thousands of split columns need less memory. Saved table state is converted.

The spec of a split column follows from its id alone, the same in `splitByAxes`, `ColumnRecipe(id)`, `reconstructSpecFromId`, the table and the workflow's column bundle: the fixed values in the domain, and a `split:` trace entry with the raw value for each fixed axis. The sample labels are display data and no part of a split column: neither its id nor its recipe holds them. They are looked up where columns are labelled, from the `pl7.app/label` column of the axis that the split fixes, so a split column gets the same labels however it was built, also from its id.

In a table the labels are read as the cells of a labelled axis are. `createPlDataTableV3` reads no label. The `label` of a column's `columnsMeta` entry is now text or a list of parts (`PlDataTableLabel`): a label that names a split value holds the value and the id of its label column as a part, `{ type: "valueLabel", value, labelColumn }`, and the table's PFrame holds that column. `PlAgDataTableV2` reads the labels from the PFrame and shows them in the headers, the Columns panel, the Filters panel and the CSV export, however the label column stores its data. Update `@platforma-sdk/ui-vue` together with `@platforma-sdk/model`. `findAxisLabelColumns` gives the label column of an axis from the specs alone.

Code that read `columnsMeta.columns[id].label` as a string no longer type-checks. Call `resolveColumnLabels(fullPframeHandle, columnsMeta)` from `@platforma-sdk/ui-vue`: it reads the labels and gives the metadata with every label as text, `PlDataTableColumnsMeta<string>`. The `columnsMeta` prop of `PlTableFiltersV2` and `PlAgCsvExporter` takes that type.

`deriveDistinctLabelParts` gives the labels of `deriveDistinctLabels` as the parts each is made of: the column's own label, the trace entries with their types, qualification tags, the linker postfix and the separators. `derivedLabelText` gives the text of one label's parts. `deriveDistinctLabels` gives the same text as before.

`deriveColumnOptions` and `deriveRecipeOptions` read the labels in the model, so they show them only for label columns stored as inline JSON. `deriveDistinctLabels` takes such labels as an entry's `traceLabels`, which a `createSplitTraceLabelsFinder()` finder gives for a recipe; over the specs alone it shows the raw values. `hasColumnSplitLayer` tells whether a column id is one column of a split.

`splitByAxes` no longer takes the `axisValuesLabels` option, and `SplitByAxesOpts` is gone. To take the labels from another source, pass it to `createSplitTraceLabelsFinder`.

Update `@platforma-sdk/workflow-tengo` together with `@platforma-sdk/model`: an older workflow does not find a split column in its column bundle.

A filter group that the user emptied stays empty when an older saved state is converted. Before, the default filters came back.
