---
"@milaboratories/pl-mcp-server": major
---

Strict BlockModelV3 writes and one block view.

- `set_block_data` writes the block's data whole, or one plugin's data with the new `pluginId` (a handle the block registers; an unknown one is refused). The new value is `data` or the value of the new `update` expression, evaluated in the sandbox against the current data. A write that leaves out a top-level key of the current data is refused unless the key is named in the new `removeKeys`; a write equal to the current data is skipped (`unchanged: true`). The result lists the changed paths (`changes`, at most 50, `moreChanges` past them). Breaking: `data.args` is no longer unwrapped, and a block on the legacy block API gets an error instead of a `setBlockArgs` write.
- `get_block_state` and `await_block_done` return one block view: `modelApiVersion`, `dataVersion`, `data` (or `dataOutline` with a hint above about 6000 estimated tokens), `plugins` (handle → `{name, dataVersion, data}`) and `outputs`. A legacy block shows `{modelApiVersion: 1, legacy: true, note, outputs}`, no data. `transform` of `get_block_state` also gets `plugins`.
- Output summaries carry `status` (`ok`, `pending`, `error`) and the error text of failed outputs (400 characters, at most 10 per call); `ok` is kept.
- `get_project_overview` adds per block `subtitle`, `modelApiVersion`, `status` (`running`, `limbo`, `up-to-date`, `ready`, `blocked`, from stored fields), `missingReference`, `outputsError` and `exportsError` (300 characters each).
- Every tool result replaces binary data (typed arrays, Buffers and their JSON forms) with `{bytes: N}`, and a result over 60000 characters with an outline of its keys, types and sizes plus a hint. `get_block_info` no longer returns the organisation logo's bytes.
