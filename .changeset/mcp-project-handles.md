---
"@milaboratories/pl-middle-layer": minor
"@milaboratories/pl-mcp-server": major
"@milaboratories/pl-model-middle-layer": patch
---

Shared project handles: a project stays loaded as long as anyone holds it, and nobody's close takes it from another holder.

Middle layer:

- `MiddleLayer.acquireProject(id, holder)` returns a `ProjectHandle` (`project`, `signal`, `ended`, `release()`, `[Symbol.asyncDispose]`). Concurrent acquires share one load; the project is destroyed when the last handle is released; an acquire during a destroy waits for it and loads the project anew. `projectHolders(id)` lists the labels of the live holds and of the acquires still loading the project. A holder is a `ProjectHolder`, a branded label made once with `asProjectHolder`, e.g. `asProjectHolder("desktop")`; `projectHolders`, `ProjectHandle.holder`, `ProjectInUseError.holders` and the `refuseIfHeldBy` predicate carry the same type.
- `deleteProject`, `deleteFolder`, a delete seen by the project's maintenance loop, and `close()` take the project from every holder: the handles end with `signal.reason` `deleted` or `closed`, and a deleted project is not snapshotted. `close()` resolves after the projects of loads in flight are destroyed too. An acquire whose load fails because the project was deleted meanwhile rejects with `Project <id> not found in the project list.`
- `deleteProject(id, { refuseIfHeldBy })` refuses the delete with a `ProjectInUseError` (`projectId`, `holders`; `isProjectInUseError` recognises it) when the predicate is `true` for any holder, loading ones included. The check and the delete are one step: acquires that come during a delete wait for it. Without the option holds do not prevent a delete.
- `openProject` and `closeProject` (deprecated) are one `legacy` hold: a second `openProject` is a no-op instead of throwing `already opened`, `closeProject` destroys the project only when nobody else holds it, and closing a project it does not hold does nothing. `getOpenedProject` and `isProjectOpened` answer for a loaded project whoever holds it.
- A project write whose transaction committed resolves even when the project is destroyed before the write's refresh of the project tree, instead of failing with `tree synchronization is terminated`.

MCP server:

- `open_project` and `close_project` are removed. Every tool that takes a `projectId` loads the project when needed and holds it while it runs, and for `projectIdleReleaseMs` (new option, default 3 minutes) after the last call on it.
- `list_projects` no longer returns `opened`.
- `delete_project` is refused while another agent (another MCP server included) or the application holds the project, also while it is still loading it. The server's own hold ends with the delete; no snapshot of the deleted project is written.
- `query_table` and `list_columns` hold a project the handle came from and restart its idle time. The server records a handle's projects from the block outputs `get_block_outputs`, `get_block_state` and `await_block_done` read; two projects can return the same handle, and the read holds one the middle layer has loaded, else the one that returned it last, skipping deleted ones. A handle with no project known (never returned, or one of the 4096 least recently used forgotten) is read with no project held. Only the driver's unknown-handle error reports a handle as not valid; other driver errors are reported as they are.
- A call running when the server stops or gets another middle layer gives its hold back when it ends instead of keeping it.
- Requires `@milaboratories/pl-middle-layer` 2.9.0 or newer. The `onProjectOpened` and `onProjectClosed` callbacks are deprecated and never called.

Model: the doc of `ProjectListEntry.opened` says what it now means: the project is loaded in the middle layer, whoever holds it.
