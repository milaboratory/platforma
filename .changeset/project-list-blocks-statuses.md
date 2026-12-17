---
"@milaboratories/pl-model-middle-layer": minor
"@milaboratories/pl-middle-layer": minor
"@milaboratories/pl-tree": minor
---

The project list, and the folder listing built from it, report the statuses of each project's blocks: `ProjectListEntry.blocksStatuses` counts the blocks whose production results are still running and those that failed, by the rule the project overview uses. The list tree reaches one level further, to each block's production results and nothing under them, and only on a backend that polls trees by delta (`treeChangedSince:v2`), where a finished result leaves the poll. Elsewhere `blocksStatuses` is absent and the tree is unchanged. `MiddleLayer.projectListTracksBlocksStatuses` tells which. A running block does not make the list unstable, so a reader waiting for a stable list still gets one.

`PlTreeNodeAccessor.getIsReadyOrError` takes `stableIfNotReady`: a reader that reports readiness itself reads a resource still being computed without making its computable unstable.

Field reads take `stableIfNotResolved`: a field that exists but holds neither a value nor an error yet does not make the computable unstable. The project list reads a block's production results with it, since a run in progress leaves its context field unresolved.
