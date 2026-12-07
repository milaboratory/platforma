---
"@milaboratories/pl-mcp-server": patch
"@milaboratories/pl-middle-layer": patch
---

MCP tools share their paging, transform and wait arguments: one fragment each, one reader, one set of bounds per kind. A `limit`, `offset` or timeout out of bounds is taken as the nearest bound on every tool; `list_projects`, `list_templates`, `export_project_template`, `list_available_blocks`, `get_block_logs`, `get_project_overview`, `list_block_updates` and `list_pool_columns` no longer refuse one. Every shared argument advertises its default in the schema.

Every refusal carries a code from one closed list, first in its text: `[code] message`, then the hint. `Not connected to a server` and `Project … not found` are refusals now (`not-connected`, `project-not-found`), with a hint, and the log writes the code of a refused call. The tools that change a project compute what they changed or why they refused, and one function answers with it; `update_blocks` reads a refused pack by its message, not by the text of an error result.

Failures are no longer answered as normal values: a block whose model cannot be run says so in `readiness.modelError`; a failed check of the registries for updates is `updateCheck: "failed"` with `updateCheckError` in `list_block_updates`, and `update_blocks` with `all: "recommended"` refuses with `update-check-failed`; an updated block whose readiness cannot be read gives `readinessError`; a log that cannot be read is in `readErrors` of `get_block_logs`, not given as the log's text. An unexpected error while resolving a handle or reading a file's size is no longer taken for a stale handle or a missing file. In the middle layer, `poolColumnsById` gives `undefined` for an id with a layer of no known form and lets any other error through, instead of taking every error for an unknown id.

An error's cause is left out only when the message ends with it, not whenever the message contains it.
