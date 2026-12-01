---
"@milaboratories/pl-middle-layer": minor
---

`Project.mutateBlockStorage` takes an optional `precondition` (new `MutateBlockStorageOps`): a check of the block's stored storage, run inside the write transaction before the mutation. When it returns false nothing is written and the new `BlockStorageChangedError` is thrown, carrying the block id (as `BlockId`, pl-model-common) and the storage the transaction found. A caller that computed the new value from an earlier read writes only if the storage still holds what it read. Without the option nothing changes.
