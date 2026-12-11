---
"@milaboratories/pl-model-middle-layer": minor
"@milaboratories/pl-middle-layer": minor
---

The project list, and the folder listing built from it, report where each project's calculation stands: `ProjectListEntry.calculation` counts the blocks whose production results are still running and those that failed, by the rule the project overview uses. The list tree reaches one level further, to each block's production results and nothing under them, and only on a backend that polls trees by delta (`treeChangedSince:v2`), where a finished result leaves the poll. Elsewhere `calculation` is absent and the tree is unchanged. `MiddleLayer.projectListTracksCalculation` tells which.
