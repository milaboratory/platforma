---
"@milaboratories/pl-mcp-server": patch
---

MCP: fixes from the final review.

- Expressions (`transform`, `update`) run at most 10 s, whatever timeout is asked for. An expression whose value is `undefined` gives `null`; one that ends in a `//` comment works. The sandbox gets only the variables the expression names, and only the outputs it reads by name (`outputs.<key>`); when the values still do not fit, the error says to read less.
