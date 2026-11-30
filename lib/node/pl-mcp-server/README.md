# Platforma MCP Server

MCP (Model Context Protocol) server that enables AI assistants to interact with the Platforma Desktop App. It exposes tools for project management, block control, UI interaction, screenshot capture, and data queries through the standardized MCP interface.

## Capabilities

| Tool group         | What it does                                                     |
| ------------------ | ---------------------------------------------------------------- |
| **Connection**     | Connect/disconnect to a running Platforma backend server         |
| **Projects**       | List, open, and manage projects                                  |
| **Blocks**         | Add blocks, read block state, configure inputs/arguments         |
| **UI interaction** | Click, type, scroll, and send keyboard events to the desktop app |
| **Screenshots**    | Capture window screenshots (full composited or per-WebContents)  |
| **Data query**     | Query PColumn data and result pool contents                      |
| **Logs**           | Retrieve application logs                                        |
| **Sandbox**        | Execute JavaScript in the app's renderer process                 |

## How It Works

The MCP server runs as a worker process inside the Platforma Desktop App (Electron). It communicates with the main process via IPC and exposes tools over the MCP protocol (stdio transport by default, HTTP also supported).

```
Claude Code  ──MCP──▶  pl-mcp-server (worker)  ──IPC──▶  Desktop App (main process)
                                                           ├── Main window
                                                           ├── Block view
                                                           └── Modals
```

## Connecting From Claude Code

1. **Start the Platforma Desktop App and enable MCP** — the MCP server feature marked as Alpha for now. To enable it open Settings, scroll down to the bottom, enable checkbox "Enable MCP Server". Then copy MCP Server URL.

2. **Add the MCP server to Claude Code** by creating or editing `.claude/settings.json` (don't forget to change the MCP URL):

   ```json
   {
     "mcpServers": {
       "pl": {
         "type": "sse",
         "url": "http://127.0.0.1:4200/<!!CHANGE ME!!>/mcp"
       }
     }
   }
   ```

3. **Verify the connection** — run `/mcp` in Claude Code to see the `pl` server status. All tools will be available as `mcp__pl__*`.

4. **Connect to the backend** — use `list_connections` to see already saved connections. You could easily reuse them. Or call `connect_to_server` directly with URL, username and password to create new connection.

5. **Pick a project** — use `list_projects` or `create_project`. Every tool that works on a project takes its `projectId`.

## Connecting From Claude Desktop App (Chat)

Claude Desktop App uses stdio transport, so it cannot connect to the HTTP MCP endpoint directly. Use `mcp-remote` to bridge the two.

1. **Enable MCP in the Platforma Desktop App** — same as step 1 above (Settings -> "Enable MCP Server"). Copy the MCP Server URL.

2. **Edit Claude Desktop config** — open `~/Library/Application Support/Claude/claude_desktop_config.json` and add the `mcpServers` entry:

   ```json
   {
     "mcpServers": {
       "platforma": {
         "command": "npx",
         "args": ["-y", "mcp-remote", "http://127.0.0.1:4200/<your-session-id>/mcp"]
       }
     }
   }
   ```

   Replace the URL with the actual MCP Server URL from the Platforma Desktop App settings.

3. **Restart Claude Desktop App** — the Platforma tools will appear in your chat sessions. Follow the same workflow: `list_connections` -> `connect_to_server` -> `list_projects`.

## Skill

There is a `mcp-desktop-testing` skill for Claude in ecosystem overlay. Should be found and used automatically if overlay enabled.

## Coordinate System

The desktop app uses Electron with potentially multiple WebContents layers. Screenshots are captured in **device pixels** (2x on Retina displays), while input events use **CSS pixels**.

To click on an element visible in a screenshot: divide the screenshot pixel coordinates by the device pixel ratio (typically 2 on macOS Retina).

## Log

Give the server a logger (`PlMcpServerOptions.logger`, the `MiLogger` of the middle layer) and it writes what it does; without one it writes nothing. Every entry is one string that starts with its kind and continues with `key=value` fields; a value that is not a plain token is written as a JSON string.

| Kind                  | Level | When                                                                   |
| --------------------- | ----- | ---------------------------------------------------------------------- |
| `mcp-call`            | info  | A tool call ended. One line per call that reached its handler.         |
| `mcp-call-failed`     | error | The call threw or returned an error; follows its `mcp-call` line.      |
| `mcp-call-timeout`    | warn  | A wait (`await_block_done`) answered that it ran out of time.          |
| `mcp-call-slow`       | warn  | The call took over 5 s. Not written for `await_block_done`.            |
| `mcp-sdk-error`       | error | The MCP handler refused a request or failed outside a tool handler.    |
| `mcp-request-failed`  | error | An HTTP request failed outside the MCP handler (answered 500).         |
| `mcp-server-start`    | info  | The server listens. The secret in the URL is replaced with `<secret>`. |
| `mcp-server-stop`     | info  | The server stopped; `calls` is how many tool calls it served.          |
| `mcp-project-release` | info  | The server gave back the hold it kept on a project between calls.      |

```
mcp-call call=mcp-1a2b3c4d#57 tool=set_block_data project=NG:0x35B1EB block=0b6d2a3e-5f0c-4c1d-9e7a-2f4b8c6d1e90 argsBytes=111 ms=107 outcome=ok resultBytes=52 inflight=0 txConflictsDuring=0
```

- `call`: the id of the server instance (also the author id of the writes it makes) and the number of the call. The other lines about the same call carry the same id.
- `project`, `block`: the `projectId` and `blockId` arguments, when the call has them.
- `argsBytes`: the size of the arguments as JSON, in bytes.
- `resultBytes`: the size of the content of the result: the UTF-8 bytes of its texts plus the length of its base64 data (images, binary resources). The JSON around the content is not counted. 0 when the handler threw.
- `outcome`: `ok`, `error` (the handler returned `isError: true`) or `thrown`.
- `inflight`: other calls that were being served when this one started.
- `txConflictsDuring`: commit conflicts of the backend client between the start and the end of the call. The client counts them for all its work, so calls in flight at the same time report the same conflicts. Absent without a backend.

`mcp-project-release` carries `id` (the server instance), `project` and `reason`: `idle` (no call on the project for `projectIdleReleaseMs`), `release-all` (the server stopped or was given another middle layer) or `dropped` (the hold was kept on a middle layer the server no longer uses). A hold the middle layer ends itself, because the project was deleted or the middle layer closed, writes no line.

`mcp-call-failed` adds `argKeys` (the names of the top-level arguments) and `error` (the first line of the error); the lines after the first hold the whole error: for a thrown one its stack and the stack of every `cause`, for an error result its text. The error of a failed `transform` is the exception: the line holds only `Transform failed: ` and the class of the error (`TypeError`, `ReferenceError`, `SyntaxError`, … , `Thrown value`, `timeout`), since the rest can quote the block data the expression ran on. The agent still gets the whole error in the result.

Argument values are never written: arguments carry passwords, block data, paths and code. A line holds of the arguments only the `projectId` and `blockId`, their size and their top-level names. Error texts quote what they were given, so every argument value is removed from them before they are written, and replaced with `<arg>`:

- every string in the arguments at any depth, values and the keys of nested objects, 3 characters or longer, removed wherever it occurs in the message, the stacks and the causes;
- for `transform` and `code` (of `execute_js`), also every name and string literal in the code, but the words of JavaScript (`null`, `function`, …);
- the longest values first, so a value that contains another is replaced whole, and before the text is cut to the length of a line, so no part of a value is left.

`projectId` and `blockId` are not removed, in their fields or in a text: they are ids, and the log needs them. Stacks are kept, with values removed. The secret of the URL is replaced with `<secret>` the same way, before anything is cut. A call refused before its handler (arguments that do not fit the schema, an unknown tool) writes no line.

## Development

```bash
# Build
pnpm --filter @milaboratories/pl-mcp-server build

# Run tests
pnpm --filter @milaboratories/pl-mcp-server test

# Pack for desktop app
pnpm --filter @milaboratories/pl-mcp-server do-pack

# Then reinstall in desktop app
cd ../../platforma-desktop-app && pnpm install
```

After changes, rebuild the desktop app's worker package and restart the app to pick up the new server code.
