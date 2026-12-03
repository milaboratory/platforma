---
"@milaboratories/pl-mcp-server": major
---

Strict BlockModelV3 writes and one block view.

- `set_block_data` writes the block's data whole, or one plugin's data with the new `pluginId` (a handle the block registers; an unknown one is refused). The new value is `data` or the value of the new `update` expression, evaluated in the sandbox against the current data. A write that leaves out a top-level key of the current data is refused unless the key is named in the new `removeKeys`; a write equal to the current data is skipped (`unchanged: true`). The result lists the changed paths (`changes`, at most 50, `moreChanges` past them). Breaking: `data.args` is no longer unwrapped, and a block on block API 1 is refused ("Blocks on block API 1 are not supported; nothing was changed.") instead of written with `setBlockArgs`; reading and running such blocks is not supported either.
- `get_block_state` and `await_block_done` return one block view: `dataVersion`, `data` (or `dataOutline` with a hint above about 6000 estimated tokens), `plugins` (handle → `{name, dataVersion, data}`) and `outputs`. `transform` of `get_block_state` also gets `plugins`.
- Output summaries carry `status` (`ok`, `pending`, `error`); `ok` is kept. They carry no error text: when outputs failed, `outputsNote` counts them and says how to read the error of one.
- `get_project_overview` adds per block `subtitle`, `status` (`running`, `limbo`, `failed` (the last run of the current configuration ended with output errors), `up-to-date`, `ready`, `blocked`, from stored fields), `missingReference`, `outputsError` and `exportsError` (300 characters each).
- Every tool result replaces binary data (typed arrays, Buffers and their JSON forms) with `{bytes: N}`, and a result over 60000 characters with an outline of its keys, types and sizes plus a hint. `get_block_info` no longer returns the organisation logo's bytes.

Readiness and bounded waits for outputs to settle.

- `get_block_state`, `set_block_data`, `add_block` and `await_block_done` return a `readiness`: `{status, blockers: [{kind: args | missing-reference | upstream, message, blockId?}], warnings, prerun: staged | skipped | blocked | failed, prerunReason?}`, at most 20 issues of 500 characters. The messages come from the block's own model (`args()`, `argsIssues()`, `prerunArgs()`, `prerunArgsIssues()`) and from stored project facts; `get_block_state` also gives `outputsSettled`.
- `set_block_data` waits for the block's outputs to settle on the new data (`wait`, default true; `timeout`, default 30000, 1000–120000, ended early by the request's cancellation) and returns `settled`, `waitedMs`, `readiness`, an output summary, `superseded` when a later write replaced this one, and a `note` when the pre-run outputs still show the previous configuration. A wait whose outputs wait for a running block above returns at once with `waitingOn`.
- `add_block` returns `blockId` with `readiness` and an output summary; `wait: true` waits for the outputs as `set_block_data` does.
- Breaking: `await_block_done` waits 50 s by default (at most 600000 ms), stops when the request is cancelled and sends progress notifications when the request carries a `progressToken`. A block that was never run, or is in limbo, is a result with a `note`, not an error; a wait that runs out is a `timedOut` result with `pendingOutputs`, `waitingOn` and `runningUpstreams`. Only the outputs of the block itself are waited for.
- `get_block_outputs` gives each PFrame or PTable summary once; a later place holding the same handle shows `{sameAs: "<path>"}`, the path to the first summary (`main.table`, `list[0]`).
- Every tool that takes a block id answers an unknown one with an error naming the block and pointing to `get_project_overview` (before, `run_block` threw a `TypeError`).

Concurrent writes, large lists and progress of quiet waits.

- `set_block_data` writes only if the block's data (or the plugin's) is still the value its new value was computed from. When another write came in between, the `update` expression and the guards run again on the new data, up to 3 more times; then the write is refused with "the block's data changed while writing; read it again". Writes of the server to one block run one after another, so concurrent `update` calls no longer lose each other's changes.
- Breaking: `list_projects` returns `{projects, total, offset, hasMore}`, 100 projects at a time (`limit` up to 500, `offset`), and takes `nameContains`. `get_project_overview` returns `totalBlocks`, `offset` and `hasMore` with at most 50 blocks (`limit` up to 200, `offset`) and takes `blockIds` (`notFound` lists ids the project lacks). `list_available_blocks` returns `{blocks, total, offset, hasMore}`, 100 at a time (up to 500). `get_block_logs` returns `{logs, total, offset, hasMore}`, 10 logs at a time (up to 100). A result of these tools that is still over the size limit names their narrowing arguments in its hint.
- A wait for outputs to settle looks at the block at least every 5 s, so progress notifications go out on schedule while the block does not change.
