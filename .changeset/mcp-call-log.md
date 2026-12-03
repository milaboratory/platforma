---
"@milaboratories/pl-mcp-server": minor
---

MCP server: a log of what it does. With the new `PlMcpServerOptions.logger` (a `MiLogger`) the server writes one `mcp-call` line per tool call (call id, tool, project and block ids, size of the arguments and of the content of the result, duration, outcome, calls in flight, commit conflicts of the backend client during the call), a second line with the error (stacks and causes included) for a call that threw or returned an error, a warning for a call over 5 s and for a wait that ran out of time, errors that happen outside tool handlers, and its start and stop. The call line holds of the arguments only their size, their top-level names and the project and block ids; the error of a failed call is written as it is. The secret of the URL and the values of secret arguments (`password` and the like) are replaced with `<secret>` in every line. Without a logger the server writes nothing, as before.
