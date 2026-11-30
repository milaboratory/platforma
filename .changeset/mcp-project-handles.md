---
"@milaboratories/pl-middle-layer": minor
"@milaboratories/pl-mcp-server": major
---

Shared project handles: a project stays loaded as long as anyone holds it, and nobody's close takes it from another holder.

Middle layer:

- `MiddleLayer.acquireProject(id, holder)` returns a `ProjectHandle` (`project`, `signal`, `ended`, `release()`, `[Symbol.asyncDispose]`). Concurrent acquires share one load; the project is destroyed when the last handle is released; an acquire during a destroy waits for it and loads the project anew. `projectHolders(id)` lists the labels of the live holds.
- `deleteProject`, `deleteFolder`, a delete seen by the project's maintenance loop, and `close()` take the project from every holder: the handles end with `signal.reason` `deleted` or `closed`. Holds never prevent a delete.
- `openProject` and `closeProject` (deprecated) are one `legacy` hold: a second `openProject` is a no-op instead of throwing `already opened`, `closeProject` destroys the project only when nobody else holds it, and closing a project it does not hold does nothing. `getOpenedProject` and `isProjectOpened` answer for a loaded project whoever holds it.
- A project write whose transaction committed resolves even when the project is destroyed before the write's refresh of the project tree, instead of failing with `tree synchronization is terminated`.

MCP server:

- `open_project` and `close_project` are removed. Every tool that takes a `projectId` loads the project when needed and holds it while it runs, and for `projectIdleReleaseMs` (new option, default 3 minutes) after the last call on it.
- `list_projects` no longer returns `opened`.
- `delete_project` is refused while another agent or the application holds the project.
- Requires `@milaboratories/pl-middle-layer` 2.9.0 or newer. The `onProjectOpened` and `onProjectClosed` callbacks are deprecated and never called.
