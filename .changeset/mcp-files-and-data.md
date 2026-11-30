---
"@milaboratories/pl-mcp-server": minor
---

Files and bounded data queries.

- New `list_files`: with no arguments the storages (`id`, `name`, `kind: local | remote`, `initialPath`); with `storage` and `path`, or `path` alone for this computer, a folder's entries `{name, type, path, size?}` sorted by name, filtered by `pattern` (a JavaScript regular expression tested against the name) and `type`, a page at a time (`offset`, `limit` 100 by default and at most 500, `total`, `hasMore`, `nextOffset`). Local sizes come from one `stat` per file of the page; remote sizes from the storage listing. It gives no handles.
- New `get_file_handles`: import handles for at most 200 files per call, local absolute paths or paths in a storage (`index://` handles of a data library come from its listing). The description says this is how files are given to a block.
- New `read_file`: a ranged read of a local file, an `upload://` handle or a block-output blob handle (`blob+local://`, `blob+remote://`): 16384 bytes by default, at most 65536 (4 MiB with `transform`), cut to the file's size (`eof`, `nextOffset`) and to the result size limit. UTF-8 content comes as `text`; other content as its byte count, or `base64` on request. An `index://` handle gets an error that points to the block's output blob.
- `set_block_data` refuses a write whose new import handles do not check out (signed elsewhere, or a file changed, moved or deleted since), naming them by path. Handles the stored data already holds are not checked again.
- The block view of `get_block_state`, `await_block_done` and `set_block_data` adds `imports`, when the block's outputs carry import progress: `{total, done, inProgress, notStarted, failed?, foreign?, bytesProcessed, bytesTotal, pending?}`, at most 20 pending entries. `await_block_done` takes `waitForImports` (default false) to wait, within the same timeout, until no import is left to finish.
- The server keeps holding a project past its idle time while its running blocks have imports left to finish, so an upload an agent started finishes without further calls; each such extension writes a `mcp-project-keep` log line (instance, project, reason, pending count).
- New `get_column_values`: distinct values of a column of a PFrame or of one of its axes (by index or name), `limit` 100 by default and at most 10000, `search` as a case-insensitive filter in the engine, NA left out, `overflow` when there are more.
- `list_columns` pages (`offset`, `limit` 100 by default, at most 1000), filters by `name` (name or label), `valueType` and `annotations` in the server, and gives `detail: "brief"` (default) or `"full"`.
- `query_table` returns at most 10000 rows whatever `maxLimit` says, adds `totalRows`, `hasMore` and `nextOffset`, refuses column indices out of range, and answers a failed read with an error result and a next step (before, a non-error `{error}`). `transform` also gets `totalRows`.
- `get_block_outputs` takes `keys` and `resolveHandles` (`full`, the default, or `none`); PFrame and PTable summaries give each column's `columnId`; an output that failed or has no value gives `{ok, status, error?}`.
- `execute_js` no longer points to a `lsDriver.getLocalFileHandle` that does not exist; it points to the file tools. The server instructions name the file tools and `get_column_values`.
- Driver reads of `get_column_values` and `query_table` are ended by the request's cancellation or after 60 s.
