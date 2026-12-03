---
"@platforma-sdk/model": minor
"@milaboratories/pl-middle-layer": minor
"@milaboratories/pl-mcp-server": minor
---

A block may declare `applyParams(data, params) → data` next to `templateParams`, its inverse: the block itself puts its kind's params onto live data and keeps what they do not describe.

- @platforma-sdk/model: `BlockModelV3.applyParams((data, params) => data)`, typed by the kind's `Params` and the data model's data like `templateParams`. With it, data from params is `applyParams(defaults, params)`, `defaults` being the data model's default data (its `init` called without params), so template apply and creation with params run the block's own code; the data model's `init` is unchanged. The JSDoc states the two laws and shows a careful `applyParams` (list items matched by id, their files and view state kept); a shallow spread `({ ...data, ...params })` is usually wrong. New lifecycle callback `__pl_storage_applyParams` (`BlockStorageFacadeCallbacks.StorageApplyParams`): storage and params in, storage with the params applied out; the readable reference spelling is expanded and the kind's parser checks the params first, data at another version than the data model's current one is refused, plugins are kept. It is registered, and listed in the config's `blockLifecycleCallbacks`, only when the block declares `applyParams`; `BlockStorageFacadeHandles` now holds the callbacks every block registers, `BlockStorageFacadeOptionalHandles` the others. Blocks without `applyParams` behave as before.
- pl-middle-layer: `BlockParamsModel.appliesParams` and `BlockParamsModel.applyParams(data, params)` run the callback in the VM and give the data with its version; nothing is written. `ProjectHelper.applyParamsInVM`.
- pl-mcp-server: `set_block_params` on a block that declares `applyParams` writes `applyParams(current data, new params)` instead of the three-way merge, and refuses, with nothing changed, when the result does not give back the params the new params alone give (the block's `applyParams` does not give its params back). Other blocks keep the merge.
