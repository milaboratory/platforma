---
"@milaboratories/pl-mcp-server": patch
---

A failed `transform` now reports the actual error (`SyntaxError: ...`, `ReferenceError: ...`, the thrown value) instead of `[object Object]`. A transform that does not parse gets a hint on writing several statements as one expression, and one stopped by the timeout says that it timed out and after how many milliseconds. An error with neither a name nor a message reads `Error`.
