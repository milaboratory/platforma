# @milaboratories/pl-mcp-server

## 54.0.0

### Major Changes

- f2c3ab5: Shared project handles: a project stays loaded as long as anyone holds it, and nobody's close takes it from another holder.

  Middle layer:

  - `MiddleLayer.acquireProject(id, holder)` returns a `ProjectHandle` (`project`, `signal`, `ended`, `release()`, `[Symbol.asyncDispose]`). Concurrent acquires share one load; the project is destroyed when the last handle is released; an acquire during a destroy waits for it and loads the project anew. `projectHolders(id)` lists the labels of the live holds. A holder is a `ProjectHolder`, a branded label made once with `asProjectHolder`, e.g. `asProjectHolder("desktop")`; `projectHolders`, `ProjectHandle.holder`, `ProjectInUseError.holders` and the `refuseIfHeldBy` predicate carry the same type.
  - `deleteProject`, `deleteFolder`, a delete seen by the project's maintenance loop, and `close()` take the project from every holder: the handles end with `signal.reason` `deleted` or `closed`, and a deleted project is not snapshotted. `close()` resolves after the projects of loads in flight are destroyed too. An acquire whose load is cut short by such a delete rejects with `Project <id> not found in the project list.`
  - `deleteProject(id, { refuseIfHeldBy })` refuses the delete with a `ProjectInUseError` (`projectId`, `holders`; `isProjectInUseError` recognises it) when the predicate is `true` for any holder. Holds taken while the delete runs end with it. Without the option holds do not prevent a delete.
  - `openProject` and `closeProject` (deprecated) are one `legacy` hold: a second `openProject` is a no-op instead of throwing `already opened`, `closeProject` destroys the project only when nobody else holds it, and closing a project it does not hold does nothing. `getOpenedProject` and `isProjectOpened` answer for a loaded project whoever holds it.
  - A project write whose transaction committed resolves even when the project is destroyed before the write's refresh of the project tree, instead of failing with `tree synchronization is terminated`.

  MCP server:

  - `open_project` and `close_project` are removed. Every tool that takes a `projectId` loads the project when needed and holds it while it runs, and for `projectIdleReleaseMs` (new option, default 3 minutes) after the last call on it.
  - `list_projects` no longer returns `opened`.
  - `delete_project` is refused while another agent (another MCP server included) or the application holds the project. The server's own hold ends with the delete; no snapshot of the deleted project is written.
  - `query_table` and `list_columns` take the `projectId` the handle came from, hold that project like any other call, and restart its idle time. Only the driver's unknown-handle error reports a handle as not valid; other driver errors are reported as they are.
  - A call running when the server stops or gets another middle layer gives its hold back when it ends instead of keeping it.
  - Requires `@milaboratories/pl-middle-layer` 2.9.0 or newer. The `onProjectOpened` and `onProjectClosed` callbacks are removed: no tool opens or closes a project.

  Model: the doc of `ProjectListEntry.opened` says what it now means: the project is loaded in the middle layer, whoever holds it.

### Patch Changes

- Updated dependencies [f2c3ab5]
  - @milaboratories/pl-middle-layer@2.10.0
  - @platforma-sdk/model@1.96.4

## 53.1.0

### Minor Changes

- 7a593fe: MCP server: a log of what it does. With the new `PlMcpServerOptions.logger` (a `MiLogger`) the server writes one `mcp-call` line per tool call (call id, tool, project and block ids, size of the arguments and of the content of the result, duration, outcome, calls in flight, commit conflicts of the backend client during the call), a second line with the error (stacks and causes included) for a call that threw or returned an error, a warning for a call over 5 s and for a wait that ran out of time, errors that happen outside tool handlers, and its start and stop. The call line holds of the arguments only their size, their top-level names and the project and block ids; the error of a failed call is written as it is. The secret of the URL and the values of secret arguments (`password` and the like) are replaced with `<secret>` in every line. Without a logger the server writes nothing, as before.

### Patch Changes

- 7c18f1c: A failed `transform` now reports the actual error (`SyntaxError: ...`, `ReferenceError: ...`, the thrown value) instead of `[object Object]`. A transform that does not parse gets a hint on writing several statements as one expression, and one stopped by the timeout says that it timed out and after how many milliseconds. An error with neither a name nor a message reads `Error`.

## 53.0.0

### Minor Changes

- d71bf58: MCP: create a block from initialization params.

  - `add_block` takes `params` (the initialization params of the block's kind), `blockIds` (ids used inside the params mapped to block ids of the project) and `before`, and accepts a block kind reference as `spec`. It adds only blocks on the current block API; a refused block creates nothing. The record-typed arguments `params` and `blockIds` carry `propertyNames: {"type":"string"}` in their advertised schema.
  - New tool `get_block_params` returns a block's configuration as its kind's initialization params.
  - `Project.addBlock` takes `AddBlockOps` (`init`, `requireModelAPIVersion`); new `Project.getBlockInitializationParams`. Both take block ids as `BlockId` (pl-model-common): `init.blockIds` maps to `BlockId` values.
  - New error `BlockInitParamsRejectedError`.

### Patch Changes

- Updated dependencies [d71bf58]
  - @milaboratories/pl-middle-layer@2.9.0

## 52.1.0

### Minor Changes

- 027e706: MCP: the server is built on the v2 MCP SDK and speaks protocol revision 2026-07-28. Clients of the 2025 revisions keep working.

  - Every request is answered on its own: there are no sessions and no `Mcp-Session-Id` header, for clients of any revision. A session id a client kept from an earlier run of the application is ignored instead of being refused. `GET` and `DELETE` on the endpoint answer 405.
  - All writes made through one server instance carry one author id, whichever client made them, with a `localVersion` that grows across them. Before, each session had its own id and counter.
  - The advertised tool input schemas are JSON Schema 2020-12 instead of draft-07, no longer carry `additionalProperties: false`, and integer arguments state the safe-integer range. Tools no longer carry `execution.taskSupport`. The server says its tool list does not change (`tools.listChanged: false`).
  - A call to a tool the server does not have is answered with a protocol error (-32602) instead of an error result.
  - The record-typed argument `set_block_data.data` carries `propertyNames: {"type":"string"}` in its advertised schema.
  - The text of an input validation error differs. It is still an error result of the tool: `Input validation error: Invalid arguments for tool open_project: projectId: Invalid input: expected string, received number`, where it was `MCP error -32602: Input validation error: Invalid arguments for tool open_project: Expected string, received number at projectId`.
  - The answer to a tool call is an event stream with a keep-alive comment every 15 seconds, for clients of any revision, so a call that takes minutes does not time out on the client.
  - A call still being answered when `stop()` is called ends for its client with a reset connection instead of an empty stream. `stop()` does not wait for such calls, as before.
  - The callbacks take the project id as `ProjectId` (pl-model-common) instead of `string`: `onProjectCreated`, `onProjectOpened`, `onProjectClosed`, `onProjectDeleted`, `selectBlock` and the `target` of `executeJavaScript`. Their block id is `BlockId` (pl-model-common), also exported from this package. A callback written for `string` still fits.

- 263fc3f: MCP: every tool declares a title and all four behaviour hints (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`); the server sends instructions with the order of work and reports the package version instead of `0.1.0`. Short tool descriptions are rewritten to say what the tool is for.

### Patch Changes

- @milaboratories/pl-middle-layer@2.8.10
- @platforma-sdk/model@1.96.1

## 52.0.0

### Patch Changes

- Updated dependencies [0f8e73f]
  - @platforma-sdk/model@1.95.0
  - @milaboratories/pl-middle-layer@2.8.9

## 51.0.0

### Patch Changes

- Updated dependencies [a8e8cbd]
  - @platforma-sdk/model@1.94.0
  - @milaboratories/pl-middle-layer@2.8.6

## 50.0.0

### Patch Changes

- Updated dependencies [de76be5]
- Updated dependencies [067b04b]
  - @platforma-sdk/model@1.92.0
  - @milaboratories/pl-middle-layer@2.8.4

## 49.0.0

### Patch Changes

- Updated dependencies [976564c]
  - @platforma-sdk/model@1.91.0
  - @milaboratories/pl-middle-layer@2.8.3

## 48.0.0

### Patch Changes

- Updated dependencies [26adc15]
  - @milaboratories/pl-middle-layer@2.8.0
  - @platforma-sdk/model@1.90.20

## 47.0.1

### Patch Changes

- 07a5ecd: Take the quickjs-emscripten fork from npm.platforma.bio as `@milaboratories-poc/quickjs-emscripten`, replacing the GitHub release URL that pnpm 12 refuses as a subdependency. Consumers map the `@milaboratories-poc` scope to https://npm.platforma.bio/ in their `.npmrc`.
- Updated dependencies [07a5ecd]
  - @milaboratories/pl-middle-layer@2.7.9

## 47.0.0

### Patch Changes

- Updated dependencies [8cc6580]
  - @milaboratories/pl-middle-layer@2.7.0

## 46.0.0

### Patch Changes

- Updated dependencies [af78d3a]
  - @milaboratories/pl-middle-layer@2.6.0

## 45.0.0

### Patch Changes

- Updated dependencies [92cf16f]
  - @milaboratories/pl-middle-layer@2.5.0
  - @platforma-sdk/model@1.90.0

## 44.0.0

### Patch Changes

- Updated dependencies [470744c]
  - @platforma-sdk/model@1.89.0
  - @milaboratories/pl-middle-layer@2.4.2

## 43.0.0

### Patch Changes

- Updated dependencies [1bea6a2]
  - @milaboratories/pl-middle-layer@2.4.0
  - @platforma-sdk/model@1.88.15

## 42.0.0

### Patch Changes

- Updated dependencies [9aea514]
  - @milaboratories/pl-middle-layer@2.3.0
  - @platforma-sdk/model@1.88.14

## 41.0.0

### Patch Changes

- Updated dependencies [82dd041]
  - @milaboratories/pl-middle-layer@2.2.0
  - @platforma-sdk/model@1.88.13

## 40.0.0

### Patch Changes

- Updated dependencies [d3a7b19]
  - @milaboratories/pl-middle-layer@2.1.0
  - @platforma-sdk/model@1.88.10

## 39.0.0

### Patch Changes

- Updated dependencies [e40ccc1]
  - @milaboratories/pl-middle-layer@2.0.0

## 38.0.0

### Patch Changes

- b278e85: Build on windows, iter 1. Technical release
- Updated dependencies [efac5cc]
- Updated dependencies [b278e85]
  - @milaboratories/pl-middle-layer@1.77.0
  - @platforma-sdk/model@1.88.8

## 37.0.0

### Minor Changes

- f7a9989: Read the block action context tree. `Project.getBlockActionContext(blockId, mode)` returns the action context of a block render with its baggage, transitions, readings and child renders, read in one transaction. The MCP server exposes it as the `get_block_action_context` tool, cut to `maxDepth` levels and the latest `maxTransitions` per node, with `contextId` to read a subtree.

### Patch Changes

- Updated dependencies [f7a9989]
- Updated dependencies [9089e12]
  - @milaboratories/pl-middle-layer@1.76.0

## 36.0.0

### Patch Changes

- Updated dependencies [9901322]
- Updated dependencies [8d28bcd]
  - @platforma-sdk/model@1.88.0
  - @milaboratories/pl-middle-layer@1.75.0

## 35.0.0

### Patch Changes

- Updated dependencies [e813654]
  - @platforma-sdk/model@1.87.0
  - @milaboratories/pl-middle-layer@1.74.18

## 34.0.1

### Patch Changes

- 91af6ad: Update dependencies with security advisories: undici 7.30, @grpc/grpc-js 1.14.6, @modelcontextprotocol/sdk 1.32, AWS SDK 3.1157, tar 7.5, tar-fs 3.1, yaml 2.9, vue 3.5.44, vite 8.3, vitest 4.1.12.
- 4cc1e4e: Require Node 24 (`engines.node` `>=24`).
- Updated dependencies [91af6ad]
- Updated dependencies [4cc1e4e]
- Updated dependencies [79f8dbc]
- Updated dependencies [615bd8c]
  - @milaboratories/pl-middle-layer@1.74.12
  - @platforma-sdk/model@1.86.3

## 34.0.0

### Patch Changes

- Updated dependencies [bb4e8d4]
  - @platforma-sdk/model@1.86.0
  - @milaboratories/pl-middle-layer@1.74.9

## 33.0.0

### Patch Changes

- Updated dependencies [2a781e0]
  - @platforma-sdk/model@1.85.0
  - @milaboratories/pl-middle-layer@1.74.4

## 32.0.0

### Patch Changes

- Updated dependencies [de59755]
  - @milaboratories/pl-middle-layer@1.74.0
  - @platforma-sdk/model@1.84.17

## 31.0.0

### Patch Changes

- Updated dependencies [61aefa1]
  - @milaboratories/pl-middle-layer@1.73.0
  - @platforma-sdk/model@1.84.3

## 30.0.0

### Patch Changes

- Updated dependencies [cadf144]
- Updated dependencies [cadf144]
- Updated dependencies [cadf144]
  - @milaboratories/pl-middle-layer@1.72.0
  - @platforma-sdk/model@1.84.1

## 29.0.0

### Patch Changes

- Updated dependencies [3716dcb]
  - @platforma-sdk/model@1.84.0
  - @milaboratories/pl-middle-layer@1.71.16

## 28.0.0

### Patch Changes

- Updated dependencies [9a6d54d]
  - @milaboratories/pl-middle-layer@1.71.0

## 27.0.0

### Patch Changes

- Updated dependencies [d8b9666]
  - @milaboratories/pl-middle-layer@1.70.0

## 26.0.0

### Patch Changes

- Updated dependencies [4ea0a55]
  - @milaboratories/pl-middle-layer@1.69.0

## 25.0.0

### Patch Changes

- Updated dependencies [68f19fa]
  - @milaboratories/pl-middle-layer@1.68.0

## 24.0.0

### Patch Changes

- Updated dependencies [be89730]
  - @platforma-sdk/model@1.83.0
  - @milaboratories/pl-middle-layer@1.67.5

## 23.0.0

### Patch Changes

- Updated dependencies [80a9963]
  - @milaboratories/pl-middle-layer@1.67.0
  - @platforma-sdk/model@1.82.0

## 22.0.0

### Patch Changes

- Updated dependencies [62c1418]
  - @platforma-sdk/model@1.81.0
  - @milaboratories/pl-middle-layer@1.66.16

## 21.0.2

### Patch Changes

- 497ad12: Bump `quickjs-emscripten` to 0.32.0. quickjs (wasm) is the largest worker CPU cost, and 0.32.0 upgrades the underlying bellard/quickjs and reworks host function binding onto `HostRef`.
- Updated dependencies [497ad12]
  - @milaboratories/pl-middle-layer@1.66.13

## 21.0.1

### Patch Changes

- 27600c3: Escape including label columns for non primary columns
- Updated dependencies [27600c3]
  - @milaboratories/pl-middle-layer@1.66.7
  - @platforma-sdk/model@1.80.8

## 21.0.0

### Patch Changes

- Updated dependencies [881d6ba]
  - @milaboratories/pl-middle-layer@1.66.0
  - @platforma-sdk/model@1.80.0

## 20.0.0

### Patch Changes

- Updated dependencies [ffa04e7]
  - @milaboratories/pl-middle-layer@1.65.0

## 19.0.0

### Patch Changes

- Updated dependencies [d4622fa]
  - @platforma-sdk/model@1.79.0
  - @milaboratories/pl-middle-layer@1.64.18

## 18.0.0

### Patch Changes

- Updated dependencies [cddf5a8]
  - @platforma-sdk/model@1.78.0
  - @milaboratories/pl-middle-layer@1.64.2

## 17.0.0

### Patch Changes

- Updated dependencies [e4c4c21]
  - @milaboratories/pl-middle-layer@1.64.0

## 16.0.0

### Patch Changes

- Updated dependencies [98092a6]
  - @milaboratories/pl-middle-layer@1.63.0
  - @platforma-sdk/model@1.77.18

## 15.0.0

### Patch Changes

- Updated dependencies [0a3af02]
  - @milaboratories/pl-middle-layer@1.62.0
  - @platforma-sdk/model@1.77.17

## 14.0.0

### Patch Changes

- Updated dependencies [030e8c2]
  - @milaboratories/pl-middle-layer@1.61.0
  - @platforma-sdk/model@1.77.4

## 13.0.0

### Patch Changes

- Updated dependencies [f302c2f]
- Updated dependencies [f302c2f]
- Updated dependencies [f302c2f]
  - @platforma-sdk/model@1.77.0
  - @milaboratories/pl-middle-layer@1.60.2

## 12.0.0

### Patch Changes

- Updated dependencies [b1ea44e]
  - @milaboratories/pl-middle-layer@1.60.0

## 11.0.0

### Patch Changes

- Updated dependencies [cb9e0ba]
  - @platforma-sdk/model@1.75.0
  - @milaboratories/pl-middle-layer@1.59.1

## 10.0.0

### Minor Changes

- 72a9e61: Support signatures tracking and strict security mode of backend

### Patch Changes

- Updated dependencies [72a9e61]
  - @milaboratories/pl-middle-layer@1.59.0
  - @platforma-sdk/model@1.74.0

## 9.0.0

### Patch Changes

- Updated dependencies [2df0aff]
  - @platforma-sdk/model@1.73.0
  - @milaboratories/pl-middle-layer@1.58.1

## 8.0.0

### Patch Changes

- Updated dependencies [731ab44]
  - @platforma-sdk/model@1.72.0
  - @milaboratories/pl-middle-layer@1.58.0

## 7.0.0

### Minor Changes

- 6369956: Show table with partial data

### Patch Changes

- Updated dependencies [6369956]
  - @milaboratories/pl-middle-layer@1.57.0
  - @platforma-sdk/model@1.71.0

## 6.0.0

### Patch Changes

- Updated dependencies [a40505e]
  - @platforma-sdk/model@1.70.0
  - @milaboratories/pl-middle-layer@1.56.2

## 5.0.0

### Minor Changes

- d8f985a: Correct show label columns and simplify join for big projects

### Patch Changes

- Updated dependencies [d8f985a]
  - @milaboratories/pl-middle-layer@1.56.0
  - @platforma-sdk/model@1.69.0

## 4.0.0

### Patch Changes

- Updated dependencies [5420fea]
- Updated dependencies [5420fea]
  - @platforma-sdk/model@1.68.0
  - @milaboratories/pl-middle-layer@1.55.22

## 3.0.0

### Patch Changes

- Updated dependencies [10eec21]
  - @platforma-sdk/model@1.67.0
  - @milaboratories/pl-middle-layer@1.55.21

## 2.1.1

### Patch Changes

- 9942557: Publish the `ModelAPIVersionMismatchError` class from `pl-errors`, which was added in #1563 but missed in that PR's changeset. `pl-mcp-server@2.1.0` imports the class (`src/tools/block-state.ts`), so downstream bundling against `pl-errors@1.2.8` (the version pinned by the current release) fails with `MISSING_EXPORT`. Bumping `pl-errors` publishes the class; the `pl-mcp-server` patch bump re-resolves its `workspace:*` dep so the next release pins the fixed `pl-errors`.
  - @milaboratories/pl-middle-layer@1.55.14

## 2.1.0

### Minor Changes

- d6de877: Add optional `projectId` and `blockId` to the `execute_js` MCP tool. When both are provided, the JS runs inside the cached block webview, where `window.platforma` is accessible. Errors with "has no loaded webview" if the block isn't loaded — callers should `select_block` first. Behavior without those args is unchanged.

## 2.0.1

### Patch Changes

- 38cae5b: MCP set_block_data: fallback support legacy v1 model blocks

## 2.0.0

### Patch Changes

- Updated dependencies [92ef20f]
  - @platforma-sdk/model@1.65.0
  - @milaboratories/pl-middle-layer@1.55.9

## 1.0.0

### Patch Changes

- Updated dependencies [559d124]
  - @platforma-sdk/model@1.64.0
  - @milaboratories/pl-middle-layer@1.55.8

## 0.2.0

### Minor Changes

- 9b62f34: MCP server for Platforma Desktop
