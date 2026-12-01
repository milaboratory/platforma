---
"@milaboratories/pl-mcp-server": patch
---

MCP: fixes from the final review.

- Expressions (`transform`, `update`) run at most 10 s, whatever timeout is asked for. An expression whose value is `undefined` gives `null`; one that ends in a `//` comment works. The sandbox gets only the variables the expression names, and only the outputs it reads by name (`outputs.<key>`); when the values still do not fit, the error says to read less.
- Uploads keep their project loaded wherever they started: the pre-run of a block that never ran counts too. Only uploads in progress or not started count (not failed ones, not files of a data library), and a project whose uploads make no progress for 5 idle times in a row (15 minutes by default) is let go, with a log line saying so.
- `await_block_done` with `waitForImports` waits for the uploads of a block that has not run; its progress notifications grow across the run and the uploads. `get_file_handles` says uploads start when the block uses the file, in its pre-run or its run.
