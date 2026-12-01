---
"@milaboratories/pl-mcp-server": minor
---

MCP: the server is built on the v2 MCP SDK and speaks protocol revision 2026-07-28. Clients of the 2025 revisions keep working.

- Every request is answered on its own: there are no sessions and no `Mcp-Session-Id` header, for clients of any revision. A session id a client kept from an earlier run of the application is ignored instead of being refused. `GET` and `DELETE` on the endpoint answer 405.
- All writes made through one server instance carry one author id, whichever client made them, with a `localVersion` that grows across them. Before, each session had its own id and counter.
- The advertised tool input schemas are JSON Schema 2020-12 instead of draft-07, no longer carry `additionalProperties: false`, and integer arguments state the safe-integer range. Tools no longer carry `execution.taskSupport`. The server says its tool list does not change (`tools.listChanged: false`).
- A call to a tool the server does not have is answered with a protocol error (-32602) instead of an error result.
- The record-typed argument `set_block_data.data` carries `propertyNames: {"type":"string"}` in its advertised schema.
- The text of an input validation error differs. It is still an error result of the tool: `Input validation error: Invalid arguments for tool get_project_overview: projectId: Invalid input: expected string, received number`, where it was `MCP error -32602: Input validation error: Invalid arguments for tool get_project_overview: Expected string, received number at projectId`.
- The answer to a tool call is an event stream with a keep-alive comment every 15 seconds, for clients of any revision, so a call that takes minutes does not time out on the client.
- A call still being answered when `stop()` is called ends for its client with a reset connection instead of an empty stream. `stop()` does not wait for such calls, as before.
- The callbacks take the project id as `ProjectId` (pl-model-common) instead of `string`: `onProjectCreated`, `onProjectOpened`, `onProjectClosed`, `onProjectDeleted`, `selectBlock` and the `target` of `executeJavaScript`. Their block id is `BlockId` (pl-model-common), also exported from this package. A callback written for `string` still fits.
