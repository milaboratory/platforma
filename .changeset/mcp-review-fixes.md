---
"@milaboratories/pl-mcp-server": patch
"@milaboratories/pl-middle-layer": patch
---

MCP: fixes from the final review.

- Expressions (`transform`, `update`) run at most 10 s, whatever timeout is asked for. An expression whose value is `undefined` gives `null`; one that ends in a `//` comment works. The sandbox gets only the variables the expression names, and only the outputs it reads by name (`outputs.<key>`); when the values still do not fit, the error says to read less.
- Uploads keep their project loaded wherever they started: the pre-run of a block that never ran counts too. Only uploads in progress or not started count (not failed ones, not files of a data library), and a project whose uploads make no progress for 5 idle times in a row (15 minutes by default) is let go, with a log line saying so.
- `await_block_done` with `waitForImports` waits for the uploads of a block that has not run; its progress notifications grow across the run and the uploads. `get_file_handles` says uploads start when the block uses the file, in its pre-run or its run.
- Results say when they are out of date: `await_block_done` answers a finished block whose data (or the data of a block above) changed after its run with `stale: true` and a note to run it again. `get_block_outputs` now answers `{ calculationStatus, stale, note?, outputs }`.
- After a write, the wait for the outputs ends at once when they wait for a block above that has not run, and says so, instead of waiting out its timeout. When the block cannot be read after a write or an added block, the answer is still `ok` (`settled: false`, `settleError`): the change was made and must not be repeated.
- `set_block_data` refuses any `{bytes: N}` stub the stored data does not hold at the same place when the stored data holds binary data, so a stub moved by an array shift or to another key is caught too.
- The server's own changes of one block (data writes, `update_block`, `remove_block`) run one at a time, and changes of the block list (`add_block`, `reorder_blocks`) run alone; a change stuck for 5 minutes no longer holds up the next. `reorder_blocks` marks its change as the server's.
- `delete_project` is refused while another call of the same server works on the project (two agents on one application), with the same message as for other holders.
- `get_block_logs` finds a log that is an output's value or sits at any depth, keys each log by its output (`<output key>/<sample id>`) so logs of one sample in two outputs no longer overwrite each other, and no longer fails on outputs whose `data` is not a list.
- `run_block` refuses a block that cannot run, naming its blockers, and starts nothing; it answers with the blocks it started, or `nothingToRun: true` when everything is up to date. `Project.runBlock` returns the ids of the blocks it started, as `BlockId` (pl-model-common).
- `update_block` refuses a block pack on block API 1 with the error `add_block` and `set_block_data` give; its `resetArgs` says it discards the block's data and its plugins' data. `Project.updateBlockPack` takes `requireModelAPIVersion`.
- `query_table` gives the values of a binary column by their size instead of failing, and refuses an empty `columns`. `get_block_outputs` reads table sizes under the request's signal and a timeout.
- Texts: the server instructions and `add_block` describe configuring a block from scratch (add it bare, read its options outputs, write its data) and when a reference may be written by hand; `set_block_data` says `data` replaces the stored value whole and `update` edits some fields; a rejected `params` points to `get_block_contract`; `get_block_info` and `list_available_blocks` without the application say why.
- `get_block_params` takes `transform` (variables `kind` and `params`) and `transformTimeout`, as `get_block_state` does.
- The call log no longer reports as slow a `set_block_data` or `add_block` that was asked to wait.
- Block storage is read through the SDK's `normalizeBlockStorage`; a numeric data version of early storage is shown as it is.
- A tool call on a known project no longer reads the project list from the backend first, and reading a table handle whose project is not loaded no longer loads the project: it answers at once that the handle is stale.
