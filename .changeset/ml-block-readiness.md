---
"@milaboratories/pl-middle-layer": minor
---

Block readiness without changing the stored project.

- `Project.getBlockReadiness(blockId)`: a lazy computable of what keeps a block on model API version 2 from running or from being staged: the args derivation (`runnable`, `blocked` with the issues of `argsIssues()`, or `absent` with the message of `args()`), the prerun args derivation (`staged`, `skipped`, `blocked`, `failed`, with the issues and the model's message), and the references in the args to blocks the project does not have or that are not above the block. It takes the block id as `BlockId` (pl-model-common), and the references name their blocks as `BlockId`.
- `DerivedArgs` carries every issue found (`issues`, warnings included); new `parsePrerunArgsDeriveResult` and `ProjectHelper.derivePrerunArgsDetailedFromStorage` (`derivePrerunArgsFromStorage` is now a wrapper of it).
- Args derivations run from the compiled bytecode cache that block outputs already use: a readiness check of a real block takes about 9 ms instead of about 60 ms, and every write of block storage gets faster the same way.
