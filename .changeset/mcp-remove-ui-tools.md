---
"@milaboratories/pl-mcp-server": major
---

MCP: the server no longer drives the application window. UI control for agents moves to an external integration: Playwright attached to the running Desktop over the Chrome DevTools Protocol.

- Removed tools: `capture_screenshot`, `click`, `type_text`, `press_key`, `scroll` and `execute_js`. A call to one of them is answered with a protocol error (-32602), as for any tool the server does not have.
- Removed callbacks of `PlMcpServerCallbacks`: `captureScreenshot`, `sendInputEvent` and `executeJavaScript`. A callbacks object literal that still names them no longer type-checks; at runtime they are ignored.
- `select_block` stays unchanged: it shows a block to the user through the application's own navigation.
- The server instructions and the README no longer mention the removed tools. The call log removes the names and string literals of the code only in `transform` arguments; `code` was the argument of `execute_js`.
