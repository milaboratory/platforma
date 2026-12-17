---
"@milaboratories/pl-model-common": minor
"@platforma-sdk/model": minor
"@platforma-sdk/ui-vue": patch
---

The id of a `splitByAxes` column names its source and the fixed values only, not the trace and the label. Tables with thousands of split columns need less memory, and renaming a sample keeps the user's settings for its columns. Saved table state is converted.

A split rebuilt from its id, as by `ColumnRecipe(id)`, has the raw value in its label, such as the sample id, because the id no longer holds the label. Pass the columns themselves where the label matters. The table specs of split columns no longer hold the split's trace entry either; the labels are in the table's `columnsMeta`. The Filters panel now takes them from there, so it names each column as the table header does.

A filter group that the user emptied stays empty when an older saved state is converted. Before, the default filters came back.
