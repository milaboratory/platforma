# Platforma MCP Server

MCP (Model Context Protocol) server that enables AI assistants to interact with the Platforma Desktop App. It exposes tools for project management, block control and data queries through the standardized MCP interface. It does not drive the application window: no screenshots, clicks, typing or JavaScript in the renderer. `select_block` only shows a block to the user.

## Capabilities

| Tool group     | What it does                                             |
| -------------- | -------------------------------------------------------- |
| **Connection** | Connect/disconnect to a running Platforma backend server |
| **Projects**   | List, open, and manage projects                          |
| **Blocks**     | Add blocks, read block state, configure inputs/arguments |
| **Data query** | Query PColumn data and result pool contents              |
| **Logs**       | Retrieve application logs                                |

## How It Works

The MCP server runs in the worker process of the Platforma Desktop App (Electron), next to the middle layer, and serves MCP over Streamable HTTP on `127.0.0.1` at a secret path (protocol revision 2026-07-28; 2025-era clients are served statelessly). Projects are reached through the middle layer, shared with the app's tabs; for what the app owns (connections, block listing, the app log, showing a block) the server calls callbacks the app provides.

```
Claude Code  ──MCP over HTTP──▶  pl-mcp-server (worker)  ──▶  middle layer  ──▶  Platforma backend
                                          │
                                          └──callbacks──▶  Desktop App: connections, block listing, app log, select_block
```

## Connecting From Claude Code

1. **Start the Platforma Desktop App and enable MCP** — the MCP server feature marked as Alpha for now. To enable it open Settings, scroll down to the bottom, enable checkbox "Enable MCP Server". Then copy MCP Server URL.

2. **Add the MCP server to Claude Code** with `claude mcp add --transport http pl <MCP Server URL>`, or in `.mcp.json` at the project root (keep the URL's token out of version control):

   ```json
   {
     "mcpServers": {
       "pl": {
         "type": "http",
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

## Log

Give the server a logger (`PlMcpServerOptions.logger`, the `MiLogger` of the middle layer) and it writes what it does; without one it writes nothing. Every entry is one string that starts with its kind and continues with `key=value` fields; a value that is not a plain token is written as a JSON string.

| Kind                  | Level       | When                                                                   |
| --------------------- | ----------- | ---------------------------------------------------------------------- |
| `mcp-call`            | info        | A tool call ended. One line per call that reached its handler.         |
| `mcp-call-failed`     | error, warn | The call failed; follows its `mcp-call` line. warn when refused.       |
| `mcp-call-refused`    | warn        | The arguments of a call did not fit the tool's schema; no handler ran. |
| `mcp-call-timeout`    | warn        | A wait (`await_block_done`) answered that it ran out of time.          |
| `mcp-call-slow`       | warn        | The call took over 5 s. Not written for a call that waits by design.   |
| `mcp-sdk-error`       | error       | The MCP handler refused a request or failed outside a tool handler.    |
| `mcp-request-failed`  | error       | An HTTP request failed outside the MCP handler (answered 500).         |
| `mcp-server-start`    | info        | The server listens. The secret in the URL is replaced with `<secret>`. |
| `mcp-server-stop`     | info        | The server stopped; `calls` is how many tool calls it served.          |
| `mcp-project-release` | info        | The server gave back the hold it kept on a project between calls.      |

```
mcp-call call=mcp-1a2b3c4d#57 tool=set_block_data project=NG:0x35B1EB block=0b6d2a3e-5f0c-4c1d-9e7a-2f4b8c6d1e90 argsBytes=111 ms=107 outcome=ok resultBytes=52 inflight=0 txConflictsDuring=0
```

- `call`: the id of the server instance (also the author id of the writes it makes) and the number of the call. The other lines about the same call carry the same id.
- `project`, `block`: the `projectId` and `blockId` arguments, when the call has them.
- `argsBytes`: the size of the arguments as JSON, in bytes.
- `resultBytes`: the size of the content of the result: the UTF-8 bytes of its texts plus the length of its base64 data (binary resources). The JSON around the content is not counted. 0 when the handler threw.
- `outcome`: `ok`, `refused` (the handler ran and refused the call: it threw a `ToolError`, or returned a refusal, `refusalResult`), `error` (the handler returned `isError: true` without a refusal) or `thrown` (the handler threw anything else). A `refused` call is not an `mcp-call-refused` line: that one is written when the arguments did not fit the schema and no handler ran.
- `inflight`: other calls that were being served when this one started.
- `txConflictsDuring`: commit conflicts of the backend client between the start and the end of the call. The client counts them for all its work, so calls in flight at the same time report the same conflicts. Absent without a backend.

`mcp-project-release` carries `id` (the server instance), `project` and `reason`: `idle` (no call on the project for `projectIdleReleaseMs`), `release-all` (the server stopped or was given another middle layer) or `dropped` (the hold was kept on a middle layer the server no longer uses). A hold the middle layer ends itself, because the project was deleted or the middle layer closed, writes no line.

A call waits by design when its tool says so (the `waits` trait of `defineTool`): `await_block_done`, `update_blocks`, `list_block_updates` and `create_table` always; `set_block_data` and `set_block_params` unless `wait: false`; `add_block` with `wait: true`.

`mcp-call-failed` is written at warn for a `refused` call and at error for an `error` or `thrown` one. It adds `code` (the refusal's code, for a `refused` call), `argKeys` (the names of the top-level arguments) and `error` (the first line of the error, with the messages of its causes, cut to 300 characters); the lines after the first hold the whole error as it is. For a refusal, thrown or returned alike, they are its message and its hint (`Hint: …`), without a stack: the refusal is expected. For a thrown error they are its whole message, with the messages of its causes and the root cause, then what Node writes of it (`util.inspect`: the stack, other properties and every error of the `cause` chain with its stack, six levels deep); the message is left out when that text already holds it. For an error result that is no refusal they are its text. A failed `transform` is a refusal (`expression-failed`) the tool returns: like every returned refusal, its message and hint in the log are those of the answer, cut at the result limit.

The log is written like the rest of the application's log: the line of a call holds of its arguments only the `projectId` and `blockId`, their size and their top-level names, but the text of an error is not cut, and it can quote argument values, paths and block data. Secrets are kept out of every line and replaced with `<secret>`: the secret of the URL, and the values of the secret arguments, found by name (`password`, `token`, `secret`, `apiKey`). They are replaced before anything is cut, so no part of one is left. A call refused because its arguments do not fit the schema writes one `mcp-call-refused` line: `id` (the server instance), `tool`, `project` and `block` when they are strings, `argKeys` and `error`, what did not fit as the agent is told; it has no call number and is not counted in `calls`. A call of an unknown tool writes no line.

## Adding a Tool

Every tool is made with `defineTool` (`src/tools/define.ts`): its name, title, description, the four behaviour `hints`, its `input` schema (`noInput` for none), its `traits` (`waits`: whether a call waits by design, so the log does not report it as slow) and its handler. A module returns its tools from a `*Tools(ctx)` function, and `server.ts` lists them all. The registration puts the log and one error boundary around every call: whatever a handler throws ends the call with an error result, the message with its causes, cut to the result limit, with the hint of a `ToolError`. A tool that needs a callback of the application takes it with `requireCallback`, which ends the call with the same "not available in this host" error for every tool.

A tool refuses a call with a code from the closed union `RefusalCode` (`src/tools/errors.ts`), a message and an optional hint: it throws a `ToolError`, or returns `refusalResult` (`src/tools/results.ts`), given a `Refusal` or its code, message and hint. The result carries the refusal twice. Its `structuredContent` is the refusal, `{ code, message, hint? }`: tests, the server's log and clients that read fields go by it. The SDK sends it although no tool declares an output schema: it checks a result against the schema only for a tool that has one, and never an `isError` result. Its text leads with the code, `[code] message`, then `Hint: …`: the model reads the `content` text of a result, and many clients do not show `structuredContent` to it at all. Most codes say what in the request cannot be done; `read-failed`, `table-build-failed` and `block-pack-unreadable` say only that an operation failed, for whatever reason a driver, the engine or the block pack reader gave (the cause is in the message), and may be no fault of the request. A crash is not a refusal: it has neither.

A tool that changes the blocks of a project (adds, writes, updates, removes, runs, stops or reorders them) computes a `ChangeOutcome` (`refusedChange`, or `changed` with the fields of what it changed) and answers through `changeResult` (`src/tools/change.ts`). The tools that change a project as a whole (`create_project`, `delete_project`, `create_project_from_template`, `export_project_template`) keep their own answers.

The arguments tools share are built by one fragment each: `pagingArgs` / `limitArg` with `pageWindow` / `page` (`src/tools/paging.ts`), `transformArgs` / `expressionTimeoutArg` (`src/tools/sandbox.ts`), `timeoutArg` / `waitTimeout` and `writeWaitArgs` / `writeWait` (`src/tools/settle.ts`). Each fragment advertises its default in the schema. A paging `limit` that is an integer above the maximum is taken as the maximum; a `limit` below the minimum (1, or 0 for `query_table`), a negative `offset`, or either one not an integer is refused by the schema. An expression timeout above its maximum is taken as the maximum; one below 1 ms, or not an integer, is refused. A wait `timeout` out of its bounds is taken as the nearest bound.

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
