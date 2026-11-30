---
"@milaboratories/pl-mcp-server": minor
---

MCP server: a log of what it does. With the new `PlMcpServerOptions.logger` (a `MiLogger`) the server writes one `mcp-call` line per tool call (call id, tool, project and block ids, sizes of the arguments and the result, duration, outcome, calls in flight, commit conflicts of the backend client during the call), a second line with the whole error for a call that threw or returned an error, a warning for a call over 5 s and for a wait that ran out of time, errors that happen outside tool handlers, and its start and stop. Argument values and the secret of the URL are never written. Without a logger the server writes nothing, as before.
