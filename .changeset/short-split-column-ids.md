---
"@milaboratories/pl-model-common": minor
"@milaboratories/pl-middle-layer": patch
"@platforma-sdk/model": minor
"@platforma-sdk/ui-vue": patch
"@platforma-sdk/workflow-tengo": minor
---

A `splitByAxes` column has its own id kind, `ColumnSplitId`: the source and the fixed values, nothing else. Renaming a sample or adding its label later keeps the user's sorting, filters and column settings for its columns, and tables with thousands of split columns need less memory. Saved table state is converted.

The spec of a split column follows from its id alone, the same in `splitByAxes`, `ColumnRecipe(id)`, `reconstructSpecFromId`, the table and the workflow's column bundle: the fixed values in the domain, and a `split:` trace entry with the raw value for each fixed axis. The sample labels are display data that the recipe keeps apart from the spec. Table headers, `deriveColumnOptions` and `deriveRecipeOptions` show them, and the Filters panel takes them from the table's `columnsMeta`. A `ColumnsCollection` keeps the recipes it was given, so its columns keep their labels after `filter` and `discover`. `deriveDistinctLabels` takes such labels as an entry's `traceLabels`, which `splitTraceLabels` gives for a recipe; over the specs alone it shows the raw values. A split rebuilt from its id alone, as by `ColumnRecipe(id)`, shows the raw value, such as the sample id. `hasColumnSplitLayer` tells whether a column id is one column of a split.

Update `@platforma-sdk/workflow-tengo` together with `@platforma-sdk/model`: an older workflow does not find a split column in its column bundle.

A filter group that the user emptied stays empty when an older saved state is converted. Before, the default filters came back.
