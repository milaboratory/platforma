# @milaboratories/pl-drivers

## 2.3.3

### Patch Changes

- Updated dependencies [2ac5e45]
  - @milaboratories/pl-tree@1.19.0

## 2.3.2

### Patch Changes

- Updated dependencies [1b694d3]
- Updated dependencies [91c209e]
- Updated dependencies [5b20b58]
- Updated dependencies [6f19e97]
  - @milaboratories/pl-model-common@1.63.0
  - @milaboratories/pl-client@3.29.1
  - @milaboratories/pl-tree@1.18.22

## 2.3.1

### Patch Changes

- Updated dependencies [8235be7]
  - @milaboratories/pl-client@3.29.0
  - @milaboratories/pl-tree@1.18.21

## 2.3.0

### Minor Changes

- 6f45dc7: - pl-model-common: `PFrameUnknownHandleError` and `isPFrameUnknownHandleError`, the PFrame driver's error for a handle it does not know, told apart by its `code`; `serializeError` / `deserializeError` carry an error's string `code` (`SerializedError.code`), so the error is still recognised after a process round trip; `columnIdQuery` and the per-layer builders (`filteredColumnQuery`, `overriddenColumnQuery`, `discoveredColumnQuery`, `rebrandQueryLeaf`) by which a column id stands for a query, with `LeafSpecOf`
  - pf-driver: unknown PFrame and PTable handles throw `PFrameUnknownHandleError` (same name and message as before); `hasPFrameHandleForm`
  - pl-drivers: `isLocalBlobHandle`, `isRemoteBlobHandle` and `remoteBlobHandleSize` exported (no signer needed)
  - pl-middle-layer: re-exports the blob handle predicates and `hasPFrameHandleForm`; `richColumnQuery` is `columnIdQuery` of pl-model-common
  - sdk/model: the column recipes' `getQuery` builds with the pl-model-common layer builders; the queries are unchanged
  - pl-mcp-server: tools working on a project use the middle layer of their call; unknown handles, blob handles and the handle form come from the packages that own them. A malformed `blob+remote://` handle given to `read_file` is now refused as `invalid-handle` ("Not a handle read_file reads.") instead of failing as a read; real handles are unaffected

### Patch Changes

- Updated dependencies [6f45dc7]
  - @milaboratories/pl-model-common@1.62.0
  - @milaboratories/pl-client@3.28.9
  - @milaboratories/pl-tree@1.18.20

## 2.2.5

### Patch Changes

- Updated dependencies [5a0d26a]
  - @milaboratories/pl-model-common@1.61.2
  - @milaboratories/pl-client@3.28.8
  - @milaboratories/pl-tree@1.18.19

## 2.2.4

### Patch Changes

- Updated dependencies [3232c73]
  - @milaboratories/computable@2.9.11
  - @milaboratories/helpers@1.15.0
  - @milaboratories/pl-tree@1.18.18
  - @milaboratories/pl-model-common@1.61.1
  - @milaboratories/ts-helpers@1.9.2
  - @milaboratories/pl-client@3.28.7

## 2.2.3

### Patch Changes

- Updated dependencies [2fa2d1f]
  - @milaboratories/pl-client@3.28.6
  - @milaboratories/pl-tree@1.18.17

## 2.2.2

### Patch Changes

- Updated dependencies [bf22672]
  - @milaboratories/pl-model-common@1.61.0
  - @milaboratories/pl-client@3.28.5
  - @milaboratories/pl-tree@1.18.16

## 2.2.1

### Patch Changes

- Updated dependencies [6ed24dc]
  - @milaboratories/pl-client@3.28.4
  - @milaboratories/pl-tree@1.18.15

## 2.2.0

### Minor Changes

- 1dc83a7: The params a block kind accepts, readable without the UI.

  Block tools:

  - `RegistryV2Reader.readKindFile(ref, fileName)` reads one file of a published kind version (`kinds/{org}/{name}/{version}/{fileName}`) for an exact `{name}@{version}`; `undefined` when the version has no such file. `kindFileUrl(ref, fileName)` is the URL of that file, without credentials.
  - `RegistryV2Reader.getBlockHomepage(id)`: the `url` a published block names in its meta.
  - `getKindOverview` no longer reports every failure as a missing kind: an absent overview is still `undefined` (and `resolveKind` still throws `KindResolutionError`), any other failure throws `RegistryReadError` with the cause's text. An absent overview is no longer retried.
  - The HTTP folder reader throws `FileNotFoundError` on 404; `isFileNotFound(e)` also recognises `ENOENT` of a local folder.
  - `KindContractFileName` (`contract.d.ts`): the file of a kind version that declares, for agents to read, the params its blocks accept. `KindDeclarationFileName` (`kind.d.ts`): the declaration versions published before it carry.
  - `resolveFacadeKind` also returns the kind's `distDir`.

  Drivers:

  - `parseUploadHandle` and `parseIndexHandle` are exported: the local file an upload handle names, the storage and path an index handle names.

  Middle layer:

  - Re-exports `parseUploadHandle` and `parseIndexHandle`.
  - Re-exports `KindContractFileName`.
  - `MiddleLayer.describeBlockPack(spec)` reads a block pack without adding it: the kind of its model and its kind's `contract.d.ts` with its URL, from the registry for `from-registry-v2` specs or from the block folder's kind package for `dev-v2` specs. A kind without `contract.d.ts` gives the URL of its `kind.d.ts`, when it has one, and the block's homepage from its meta.

  MCP server:

  - New read-only tool `get_block_contract`: for a block named as `add_block` names it, the kind's `contract.d.ts` whole, whose `kind` type argument is what `params` of `add_block` accepts, with short declarations of the SDK types kinds use (`PlRef`, column ids, `DatasetSelection`, …). The short declarations say which form each column or value id takes and which tool gives it; ids go into params as written. Over 16 KB it returns the file's size and URL instead of its text. A kind version published before kinds carried this declaration returns no declaration: a note says one comes with the next release of the block, with the URL of its published `kind.d.ts` and the block's homepage when it names one.
  - `add_block` and the server instructions point to `get_block_contract`.
  - New tool `export_project_template`: writes the project to `savePath`, a new file (an existing one is never overwritten), as the `template-v1` YAML the application's Export Project as Template… writes, unchanged, and lists page by page every import file handle its params hold (block, path in the params, and the local path or storage and path the handle names). All or nothing: when any block cannot be written, nothing is written and the refusal names every such block by id and label, with the reason.

### Patch Changes

- Updated dependencies [337792c]
  - @milaboratories/pl-client@3.28.3
  - @milaboratories/pl-model-common@1.60.0
  - @milaboratories/computable@2.9.10
  - @milaboratories/pl-tree@1.18.14
  - @milaboratories/ts-helpers@1.9.1
  - @milaboratories/helpers@1.14.7

## 2.1.4

### Patch Changes

- @milaboratories/pl-tree@1.18.13

## 2.1.3

### Patch Changes

- Updated dependencies [6829a2c]
  - @milaboratories/pl-model-common@1.60.0
  - @milaboratories/pl-client@3.28.2
  - @milaboratories/pl-tree@1.18.12

## 2.1.2

### Patch Changes

- Updated dependencies [0f8e73f]
  - @milaboratories/pl-model-common@1.59.0
  - @milaboratories/pl-client@3.28.1
  - @milaboratories/pl-tree@1.18.11

## 2.1.1

### Patch Changes

- Updated dependencies [2bcfded]
  - @milaboratories/pl-client@3.28.0
  - @milaboratories/pl-tree@1.18.10

## 2.1.0

### Minor Changes

- a8e8cbd: getLogHandle on a `StreamCollection/1` (the `fileStreams` entry of an exec with fallbacks) returns a composite log handle: every attempt's log in order, each failed attempt followed by a delimiter line built from its outcome (`--- attempt 0 (root) failed: SoftwareError, exit code 2 ---`), the last attempt live while it runs. `readText` and `lastLines` read it as one text, with offsets in the joined text. The handle keeps the `log+live://` / `log+ready://` prefixes, so `PlLogView` and `isLiveLog` work unchanged; `isCompositeLogHandle` tells it apart. A bare `StreamManager/2` gets the same handle as before. A stream whose file the run never wrote (the workflow SDK sets a JSON stand-in as its final content) reads as no log.

### Patch Changes

- Updated dependencies [a8e8cbd]
  - @milaboratories/pl-model-common@1.58.0
  - @milaboratories/pl-client@3.27.2
  - @milaboratories/pl-tree@1.18.9

## 2.0.10

### Patch Changes

- 1eb87ab: PlFileDialog: new `allowFolders` prop (off by default) lets a multi-file dialog import whole folders. On the "My Computer" tab they are dropped, the same way as files. Folders are walked recursively; hidden files, system entries (`__MACOSX`, `$RECYCLE.BIN`, `System Volume Information`, `lost+found`, `Thumbs.db`, `desktop.ini`, Office `~$` lock files) and files outside the allowed extensions are skipped, on both tabs. On the "Remote" tab in multi-file mode, folders can be selected like files (click, Cmd/Shift-click, Cmd+A); the folder name, its arrow or a double-click opens it. A selected folder is counted in the background, and the selection label shows the number of files, not folders; Import reuses the counts, waiting for unfinished ones with cancel. A selected folder that holds nothing to import, or cannot be read, is named and blocks Import until deselected. Without `allowFolders`, or in single-file mode (and so PlFileInput), folders are not imported on either tab, as before. PlFileDialog reports through callback props instead of emitted events; `v-model` and `@import:files` keep working unchanged. The ls driver now refuses to create an import handle for a folder instead of failing later during import.

## 2.0.9

### Patch Changes

- Updated dependencies [067b04b]
  - @milaboratories/pl-model-common@1.57.0
  - @milaboratories/pl-client@3.27.1
  - @milaboratories/pl-tree@1.18.8

## 2.0.8

### Patch Changes

- Updated dependencies [30071dc]
  - @milaboratories/pl-client@3.27.0
  - @milaboratories/pl-tree@1.18.7

## 2.0.7

### Patch Changes

- c1869c8: Update undici to 7.30.2, which fixes six security advisories in the cache and redirect interceptors and in Subresource Integrity checks. The `undici` dependency range is now `~7.30.2`.
- Updated dependencies [c1869c8]
  - @milaboratories/pl-client@3.26.1
  - @milaboratories/pl-tree@1.18.6

## 2.0.6

### Patch Changes

- Updated dependencies [8cc6580]
  - @milaboratories/pl-client@3.26.0
  - @milaboratories/pl-tree@1.18.5

## 2.0.5

### Patch Changes

- Updated dependencies [fda52f0]
  - @milaboratories/pl-client@3.25.0
  - @milaboratories/pl-tree@1.18.4

## 2.0.4

### Patch Changes

- Updated dependencies [41cdddf]
  - @milaboratories/pl-client@3.24.0
  - @milaboratories/pl-tree@1.18.3

## 2.0.3

### Patch Changes

- af78d3a: Fix a memory leak on the gRPC wire: every transaction and request that got a long-lived `abortSignal` stayed in memory until that signal aborted. The project refresh loop and the tree synchronization pass such a signal since pl-client 3.21.1, so an idle middle layer grew by about 14 kB of heap plus the size of the response per transaction.

  - `PlClient` transactions listen to `ops.abortSignal` themselves and stop listening when the transaction ends. An abort still ends a running transaction at once.
  - `listUserResources`, `ClientLogs.lastLines`, `ClientLogs.readText`, `ClientProgress.getStatus`, and the download URL request detach from the caller's signal when the request ends.
  - The download URL request honors its abort signal on the REST wire too.
  - `LLPlClient.createTx` throws the abort reason when `ops.abortSignal` is already aborted.
  - **BREAKING:** pl-client now needs Node 24 at runtime, as its `engines` field already says: `withCallAbortSignal` uses `DisposableStack`. On Node 22 the wrapped requests throw `ReferenceError: DisposableStack is not defined`. A block whose CI runs Node 22 or older must move to Node 24 before it takes this version of `@platforma-sdk/test`.
  - **BREAKING:** `callAbortSignal` is removed: the signal it returned stayed in memory in the same way. Use the new `withCallAbortSignal`. pl-middle-layer re-exports pl-client, and `@platforma-sdk/test` re-exports pl-middle-layer as `ML`, so the same applies to both.

- Updated dependencies [af78d3a]
  - @milaboratories/pl-client@3.23.0
  - @milaboratories/pl-tree@1.18.2

## 2.0.2

### Patch Changes

- Updated dependencies [92cf16f]
  - @milaboratories/pl-model-common@1.56.0
  - @milaboratories/pl-client@3.22.2
  - @milaboratories/pl-tree@1.18.1

## 2.0.1

### Patch Changes

- Updated dependencies [9aea514]
  - @milaboratories/pl-model-common@1.55.2
  - @milaboratories/pl-client@3.22.1
  - @milaboratories/pl-tree@1.18.0

## 2.0.0

### Major Changes

- e40ccc1: Remove support for the Desktop App built-in backend. `@milaboratories/pl-deployments`, `@milaboratories/pl-config` and `@milaboratories/pl-healthcheck` are no longer published; `@milaboratories/pl-middle-layer` no longer re-exports `@milaboratories/pl-deployments`. The `localProjections` option is removed from the middle layer and driver kit options, `createDownloadClient` and `LsDriver.init` no longer take local projections, and `ClientDownload` no longer reads `storage://` URLs from the local disk: `LocalStorageProjection`, `parseLocalUrl`, `getFullPath`, `newLocalStorageIdsToRoot`, `WrongLocalFileUrl` and `UnknownStorageError` are gone. The LS driver always creates upload handles for local files and lists a data library with id `root` like any other. `pl-dev` keeps the default backend version in its own `pl-version`.

## 1.16.43

### Patch Changes

- b278e85: Build on windows, iter 1. Technical release
- Updated dependencies [efac5cc]
- Updated dependencies [b278e85]
  - @milaboratories/pl-client@3.22.0
  - @milaboratories/computable@2.9.10
  - @milaboratories/ts-helpers@1.9.1
  - @milaboratories/pl-model-common@1.55.1
  - @milaboratories/pl-tree@1.17.2
  - @milaboratories/helpers@1.14.7

## 1.16.42

### Patch Changes

- 5adb3c8: Close the middle layer and its projects without waiting for request deadlines when the backend stops answering. Before, `MiddleLayer.close()` and `closeProject()` waited for running requests up to their deadlines (60 s for a project write, 300 s for a tree read).

  - `SynchronizedTreeState.terminate()` cancels the running tree read and discovery request.
  - `Project` close cancels the running project refresh and its wait for the project lock.
  - The upload driver's `terminate()` cancels the running upload status requests.
  - `PlClient` transactions stop waiting for their lock when their `abortSignal` fires.
  - `listUserResources` and `listSharedResourcesByType` take an `abortSignal`.
  - The upload status request now applies its timeout on the REST wire protocol too.
  - A cancelled request no longer leaves unhandled promise rejections or an uncaught "cannot resolve rejected" error behind. `PlTransaction` reads return their tracked promise, and the gRPC interceptor drops headers that arrive after a call ended.
  - A transaction whose open fails with an abort or a deadline no longer logs a warning; the caller still gets the error.

- 0692c00: `MiddleLayer.close()` now stops the logs drivers, so they no longer poll the backend after a disconnect.

  - `LogsDriver` is async-disposable, so the driver kit stops it on close.
  - Disposing `LogsStreamDriver` cancels its running log requests and its polling loop. A cancelled request ends quietly.
  - `ClientLogs.lastLines` and `readText` honor `options.abort`, on gRPC and REST.
  - `LogsStreamDriver` takes a `LogsStreamClient`: any object with the `lastLines` and `readText` methods of `ClientLogs`.
  - pl-client exports `callAbortSignal`, which gives one call an abort signal of its own.

- Updated dependencies [5adb3c8]
- Updated dependencies [f08961f]
- Updated dependencies [0692c00]
  - @milaboratories/pl-client@3.21.1
  - @milaboratories/pl-tree@1.17.1

## 1.16.41

### Patch Changes

- Updated dependencies [f7d4c98]
  - @milaboratories/pl-client@3.21.0
  - @milaboratories/pl-tree@1.17.0

## 1.16.40

### Patch Changes

- Updated dependencies [9089e12]
  - @milaboratories/pl-client@3.20.0
  - @milaboratories/pl-tree@1.16.9

## 1.16.39

### Patch Changes

- Updated dependencies [9901322]
- Updated dependencies [8d28bcd]
  - @milaboratories/pl-model-common@1.55.0
  - @milaboratories/pl-client@3.19.4
  - @milaboratories/pl-tree@1.16.8

## 1.16.38

### Patch Changes

- Updated dependencies [9cff344]
  - @milaboratories/pl-model-common@1.54.2
  - @milaboratories/pl-client@3.19.3
  - @milaboratories/pl-tree@1.16.7

## 1.16.37

### Patch Changes

- 91af6ad: Update dependencies with security advisories: undici 7.30, @grpc/grpc-js 1.14.6, @modelcontextprotocol/sdk 1.32, AWS SDK 3.1157, tar 7.5, tar-fs 3.1, yaml 2.9, vue 3.5.44, vite 8.3, vitest 4.1.12.
- 4cc1e4e: Require Node 24 (`engines.node` `>=24`).
- 615bd8c: Replace `decompress` (path traversal advisories, no fixed release) with `yauzl` for zip archives and `tar` for the block boilerplate. Zip extraction now fails on entries and symlinks that lead outside the target folder, on entries written through a symlink, and on duplicate entries.
- Updated dependencies [91af6ad]
- Updated dependencies [4cc1e4e]
- Updated dependencies [615bd8c]
  - @milaboratories/computable@2.9.9
  - @milaboratories/pl-client@3.19.2
  - @milaboratories/pl-tree@1.16.6
  - @milaboratories/ts-helpers@1.9.0
  - @milaboratories/helpers@1.14.6
  - @milaboratories/pl-model-common@1.54.1

## 1.16.36

### Patch Changes

- 1472a5b: Trim the download, downloadToURL and frontend cache dirs to their size limits on startup, so files from earlier sessions no longer pile up.

## 1.16.35

### Patch Changes

- Updated dependencies [bb4e8d4]
  - @milaboratories/pl-model-common@1.54.0
  - @milaboratories/pl-client@3.19.1
  - @milaboratories/pl-tree@1.16.5

## 1.16.34

### Patch Changes

- Updated dependencies [7d9925e]
  - @milaboratories/pl-client@3.19.0
  - @milaboratories/pl-tree@1.16.4

## 1.16.33

### Patch Changes

- Updated dependencies [de59755]
  - @milaboratories/pl-model-common@1.53.0
  - @milaboratories/pl-client@3.18.2
  - @milaboratories/pl-tree@1.16.3

## 1.16.32

### Patch Changes

- Updated dependencies [41f0c56]
  - @milaboratories/pl-client@3.18.1
  - @milaboratories/pl-tree@1.16.2

## 1.16.31

### Patch Changes

- Updated dependencies [f4567dd]
  - @milaboratories/pl-client@3.18.0
  - @milaboratories/pl-model-common@1.52.0
  - @milaboratories/pl-tree@1.16.1

## 1.16.30

### Patch Changes

- Updated dependencies [c539b39]
- Updated dependencies [90073ff]
  - @milaboratories/pl-tree@1.16.0
  - @milaboratories/pl-client@3.17.7

## 1.16.29

### Patch Changes

- Updated dependencies [fd9f892]
  - @milaboratories/pl-client@3.17.6
  - @milaboratories/pl-tree@1.15.7

## 1.16.28

### Patch Changes

- Updated dependencies [9c97fb0]
  - @milaboratories/pl-client@3.17.5
  - @milaboratories/pl-tree@1.15.6

## 1.16.27

### Patch Changes

- Updated dependencies [7b19fcc]
  - @milaboratories/pl-client@3.17.4
  - @milaboratories/pl-tree@1.15.5

## 1.16.26

### Patch Changes

- Updated dependencies [cadf144]
  - @milaboratories/pl-model-common@1.51.0
  - @milaboratories/pl-client@3.17.3
  - @milaboratories/pl-tree@1.15.4

## 1.16.25

### Patch Changes

- Updated dependencies [3716dcb]
  - @milaboratories/pl-model-common@1.50.0
  - @milaboratories/pl-client@3.17.2
  - @milaboratories/pl-tree@1.15.3

## 1.16.24

### Patch Changes

- Updated dependencies [a8e1308]
  - @milaboratories/pl-client@3.17.1
  - @milaboratories/pl-tree@1.15.2
  - @milaboratories/pl-model-common@1.49.0
  - @milaboratories/computable@2.9.8
  - @milaboratories/ts-helpers@1.8.6
  - @milaboratories/helpers@1.14.5

## 1.16.23

### Patch Changes

- Updated dependencies [6cfda51]
- Updated dependencies [6310b85]
  - @milaboratories/pl-tree@1.15.1

## 1.16.22

### Patch Changes

- Updated dependencies [3e33e3c]
- Updated dependencies [4068d5c]
- Updated dependencies [13aff26]
- Updated dependencies [ddc7746]
- Updated dependencies [37707e3]
  - @milaboratories/pl-tree@1.15.0
  - @milaboratories/pl-client@3.17.0

## 1.16.21

### Patch Changes

- Updated dependencies [e8f26d6]
  - @milaboratories/pl-model-common@1.49.0
  - @milaboratories/pl-client@3.16.2
  - @milaboratories/pl-tree@1.14.4

## 1.16.20

### Patch Changes

- Updated dependencies [0aa8615]
  - @milaboratories/pl-client@3.16.1
  - @milaboratories/pl-tree@1.14.3

## 1.16.19

### Patch Changes

- Updated dependencies [5c588be]
  - @milaboratories/pl-client@3.16.0
  - @milaboratories/pl-tree@1.14.2

## 1.16.18

### Patch Changes

- Updated dependencies [fd0ae2c]
  - @milaboratories/pl-client@3.15.0
  - @milaboratories/pl-tree@1.14.1

## 1.16.17

### Patch Changes

- Updated dependencies [0634133]
- Updated dependencies [68f19fa]
  - @milaboratories/pl-tree@1.14.0

## 1.16.16

### Patch Changes

- Updated dependencies [80a9963]
  - @milaboratories/pl-model-common@1.48.0
  - @milaboratories/pl-client@3.14.7
  - @milaboratories/computable@2.9.8
  - @milaboratories/pl-tree@1.13.7
  - @milaboratories/ts-helpers@1.8.6
  - @milaboratories/helpers@1.14.5

## 1.16.15

### Patch Changes

- Updated dependencies [a666e0d]
- Updated dependencies [b68715e]
- Updated dependencies [1a17259]
- Updated dependencies [5a9bb41]
- Updated dependencies [00a46f7]
- Updated dependencies [fa18a18]
  - @milaboratories/pl-client@3.14.6
  - @milaboratories/pl-tree@1.13.6

## 1.16.14

### Patch Changes

- 8f77fbc: Raise the HTTP/2 connection window to 16 MiB via `grpc-node.flow_control_window`, and bump `@grpc/grpc-js` to 1.14.4 where that option drives the connection-level window and not just the per-stream one. On a high-latency link a large project open was capped at window/RTT instead of link speed.
- Updated dependencies [8f77fbc]
  - @milaboratories/pl-client@3.14.5
  - @milaboratories/pl-tree@1.13.5

## 1.16.13

### Patch Changes

- Updated dependencies [0470476]
  - @milaboratories/pl-tree@1.13.4

## 1.16.12

### Patch Changes

- Updated dependencies [4ac0df5]
  - @milaboratories/pl-model-common@1.47.3
  - @milaboratories/pl-client@3.14.4
  - @milaboratories/pl-tree@1.13.3

## 1.16.11

### Patch Changes

- 27600c3: Escape including label columns for non primary columns
- Updated dependencies [27600c3]
  - @milaboratories/computable@2.9.8
  - @milaboratories/ts-helpers@1.8.6
  - @milaboratories/pl-client@3.14.3
  - @milaboratories/pl-model-common@1.47.2
  - @milaboratories/pl-tree@1.13.2
  - @milaboratories/helpers@1.14.5

## 1.16.10

### Patch Changes

- Updated dependencies [3314d0c]
  - @milaboratories/helpers@1.14.4
  - @milaboratories/pl-model-common@1.47.1
  - @milaboratories/ts-helpers@1.8.5
  - @milaboratories/pl-client@3.14.2
  - @milaboratories/computable@2.9.7
  - @milaboratories/pl-tree@1.13.1

## 1.16.9

### Patch Changes

- Updated dependencies [881d6ba]
  - @milaboratories/pl-model-common@1.47.0
  - @milaboratories/pl-tree@1.13.0
  - @milaboratories/pl-client@3.14.1

## 1.16.8

### Patch Changes

- Updated dependencies [dbe7fdb]
  - @milaboratories/pl-client@3.14.0
  - @milaboratories/pl-tree@1.12.19

## 1.16.7

### Patch Changes

- Updated dependencies [c07d2bb]
  - @milaboratories/helpers@1.14.3
  - @milaboratories/pl-model-common@1.46.4
  - @milaboratories/ts-helpers@1.8.4
  - @milaboratories/pl-client@3.13.2
  - @milaboratories/computable@2.9.6
  - @milaboratories/pl-tree@1.12.18

## 1.16.6

### Patch Changes

- Updated dependencies [effca5f]
  - @milaboratories/pl-client@3.13.1
  - @milaboratories/pl-tree@1.12.17

## 1.16.5

### Patch Changes

- Updated dependencies [ffa04e7]
  - @milaboratories/pl-client@3.13.0
  - @milaboratories/pl-tree@1.12.16

## 1.16.4

### Patch Changes

- Updated dependencies [3df748f]
  - @milaboratories/pl-client@3.12.1
  - @milaboratories/pl-tree@1.12.15
  - @milaboratories/pl-model-common@1.46.3

## 1.16.3

### Patch Changes

- 75e4e19: Republish `pl-drivers` carrying the `from-pack-v2` frontend unpack support
  (`DownloadUrlDriver.getLocalTgz` + the `local-tgz` spec handling).

  This change landed in the facade work but was omitted from the
  `frompack-pointer-shape` changeset, so `pl-drivers` never got a version bump and
  the registry still serves the pre-facade `1.16.1` tarball (no `getLocalTgz`). The
  published `pl-middle-layer` calls `getLocalTgz` and pins `pl-drivers` exactly, so a
  from-pack-v2 block's frontend cannot be unpacked against the published SDK. Bumping
  `pl-drivers` republishes the current source and cascades a re-pin into
  `pl-middle-layer` and its dependents.

## 1.16.2

### Patch Changes

- Updated dependencies [528f66d]
  - @milaboratories/pl-client@3.12.0
  - @milaboratories/pl-tree@1.12.14

## 1.16.1

### Patch Changes

- 2760ae1: Add `BlobDriverMetrics` and `DownloadDriver.getMetrics()`: uncached (sparse-cache-bypass) request volume, live in-flight download gauges, and presigned-URL cache efficiency (hits / misses / stale hits / fetch latency).
- Updated dependencies [2760ae1]
  - @milaboratories/pl-model-common@1.46.2
  - @milaboratories/pl-client@3.11.5
  - @milaboratories/pl-tree@1.12.13

## 1.16.0

### Minor Changes

- ae79571: Add `DownloadDriver.getContentDirect(handle, options?)` — same result as `getContent`, but it never reads from or writes to the ranges cache (a fresh read straight from storage that does not populate the cache). For local handles it is identical to `getContent`, since local content never uses the ranges cache.

  The PFrames data-source blob reader (`pl-middle-layer` pool driver) now uses `getContentDirect`, since PFrames manages its own caching and should not populate the ranges cache.

### Patch Changes

- b4098f0: Cache presigned download URLs by signed resource id, avoiding a `GetDownloadURL` round-trip per blob read. Each cache entry's TTL is derived from the expiry encoded in the URL (`X-Amz-*` for S3 / FS-remote, `X-Goog-*` for GCS), minus a 30s safety margin for clock skew; URLs without an encoded expiry (local `storage://`) get a bounded default TTL.

  If a cached URL is nonetheless rejected by storage with a 4xx (e.g. an expired signature when clock skew exceeds the safety margin), the entry is evicted and the download is retried once with a freshly fetched URL, instead of failing until the cache entry's TTL lapses.

## 1.15.6

### Patch Changes

- Updated dependencies [958289c]
  - @milaboratories/pl-model-common@1.46.1
  - @milaboratories/pl-client@3.11.4
  - @milaboratories/pl-tree@1.12.12

## 1.15.5

### Patch Changes

- Updated dependencies [8cbe874]
  - @milaboratories/ts-helpers@1.8.3
  - @milaboratories/computable@2.9.5
  - @milaboratories/pl-client@3.11.3
  - @milaboratories/pl-tree@1.12.11

## 1.15.4

### Patch Changes

- Updated dependencies [60b13d1]
  - @milaboratories/pl-model-common@1.46.0
  - @milaboratories/pl-client@3.11.2
  - @milaboratories/pl-tree@1.12.10

## 1.15.3

### Patch Changes

- Updated dependencies [b0c2b5f]
  - @milaboratories/pl-model-common@1.45.0
  - @milaboratories/pl-client@3.11.1
  - @milaboratories/pl-tree@1.12.9

## 1.15.2

### Patch Changes

- Updated dependencies [e61785b]
  - @milaboratories/pl-client@3.11.0
  - @milaboratories/pl-tree@1.12.8

## 1.15.1

### Patch Changes

- Updated dependencies [fbff717]
  - @milaboratories/pl-model-common@1.44.0
  - @milaboratories/pl-client@3.10.2
  - @milaboratories/pl-tree@1.12.7

## 1.15.0

### Minor Changes

- e4c4c21: support file link signing

## 1.14.16

### Patch Changes

- Updated dependencies [98092a6]
  - @milaboratories/pl-model-common@1.43.0
  - @milaboratories/pl-client@3.10.1
  - @milaboratories/pl-tree@1.12.6

## 1.14.15

### Patch Changes

- Updated dependencies [0a3af02]
  - @milaboratories/pl-client@3.10.0
  - @milaboratories/pl-tree@1.12.5

## 1.14.14

### Patch Changes

- Updated dependencies [0c317f5]
  - @milaboratories/pl-client@3.9.2
  - @milaboratories/pl-tree@1.12.4

## 1.14.13

### Patch Changes

- Updated dependencies [a0a909c]
  - @milaboratories/pl-client@3.9.1
  - @milaboratories/pl-tree@1.12.3

## 1.14.12

### Patch Changes

- Updated dependencies [0ce161f]
  - @milaboratories/pl-client@3.9.0
  - @milaboratories/pl-tree@1.12.2

## 1.14.11

### Patch Changes

- Updated dependencies [af6f1c0]
  - @milaboratories/pl-client@3.8.1
  - @milaboratories/pl-tree@1.12.1

## 1.14.10

### Patch Changes

- Updated dependencies [c097727]
  - @milaboratories/pl-client@3.8.0
  - @milaboratories/pl-tree@1.12.0

## 1.14.9

### Patch Changes

- Updated dependencies [030e8c2]
  - @milaboratories/pl-client@3.7.0
  - @milaboratories/pl-tree@1.11.2

## 1.14.8

### Patch Changes

- Updated dependencies [6066082]
  - @milaboratories/pl-client@3.6.0
  - @milaboratories/pl-model-common@1.42.0
  - @milaboratories/computable@2.9.4
  - @milaboratories/pl-tree@1.11.1
  - @milaboratories/ts-helpers@1.8.2
  - @milaboratories/helpers@1.14.2

## 1.14.7

### Patch Changes

- Updated dependencies [b1ea44e]
  - @milaboratories/pl-client@3.5.0
  - @milaboratories/pl-tree@1.11.0

## 1.14.6

### Patch Changes

- Updated dependencies [2b928af]
  - @milaboratories/pl-model-common@1.42.0
  - @milaboratories/pl-client@3.4.2
  - @milaboratories/pl-tree@1.10.6

## 1.14.5

### Patch Changes

- Updated dependencies [bcf1107]
  - @milaboratories/pl-client@3.4.1
  - @milaboratories/pl-tree@1.10.5

## 1.14.4

### Patch Changes

- Updated dependencies [e65c3b9]
  - @milaboratories/pl-client@3.4.0
  - @milaboratories/pl-tree@1.10.4

## 1.14.3

### Patch Changes

- Updated dependencies [641c845]
  - @milaboratories/pl-model-common@1.41.2
  - @milaboratories/pl-client@3.3.3
  - @milaboratories/pl-tree@1.10.3

## 1.14.2

### Patch Changes

- Updated dependencies [6bac267]
  - @milaboratories/helpers@1.14.2
  - @milaboratories/pl-model-common@1.41.1
  - @milaboratories/ts-helpers@1.8.2
  - @milaboratories/pl-client@3.3.2
  - @milaboratories/computable@2.9.4
  - @milaboratories/pl-tree@1.10.2

## 1.14.1

### Patch Changes

- Updated dependencies [cb9e0ba]
  - @milaboratories/pl-model-common@1.41.0
  - @milaboratories/pl-client@3.3.1
  - @milaboratories/pl-tree@1.10.1

## 1.14.0

### Minor Changes

- 72a9e61: Support signatures tracking and strict security mode of backend

### Patch Changes

- Updated dependencies [72a9e61]
  - @milaboratories/pl-client@3.3.0
  - @milaboratories/pl-model-common@1.40.0
  - @milaboratories/pl-tree@1.10.0
  - @milaboratories/computable@2.9.3
  - @milaboratories/ts-helpers@1.8.1
  - @milaboratories/helpers@1.14.1

## 1.13.1

### Patch Changes

- Updated dependencies [731ab44]
  - @milaboratories/pl-model-common@1.39.0
  - @milaboratories/pl-client@3.2.5
  - @milaboratories/pl-tree@1.9.23

## 1.13.0

### Minor Changes

- 6369956: Show table with partial data

### Patch Changes

- Updated dependencies [6369956]
  - @milaboratories/pl-model-common@1.38.0
  - @milaboratories/pl-client@3.2.4
  - @milaboratories/pl-tree@1.9.22

## 1.12.23

### Patch Changes

- Updated dependencies [a40505e]
  - @milaboratories/pl-model-common@1.37.0
  - @milaboratories/pl-client@3.2.3
  - @milaboratories/pl-tree@1.9.21

## 1.12.22

### Patch Changes

- Updated dependencies [f28bb32]
  - @milaboratories/computable@2.9.3
  - @milaboratories/pl-tree@1.9.20
  - @milaboratories/pl-model-common@1.36.2
  - @milaboratories/pl-client@3.2.2

## 1.12.21

### Patch Changes

- Updated dependencies [e5596f5]
  - @milaboratories/pl-model-common@1.36.1
  - @milaboratories/pl-client@3.2.1
  - @milaboratories/pl-tree@1.9.19

## 1.12.20

### Patch Changes

- Updated dependencies [58a28bc]
  - @milaboratories/pl-client@3.2.0
  - @milaboratories/pl-tree@1.9.18

## 1.12.19

### Patch Changes

- Updated dependencies [5420fea]
- Updated dependencies [5420fea]
- Updated dependencies [5420fea]
  - @milaboratories/pl-model-common@1.36.0
  - @milaboratories/pl-client@3.1.8
  - @milaboratories/pl-tree@1.9.17

## 1.12.18

### Patch Changes

- Updated dependencies [10eec21]
  - @milaboratories/pl-model-common@1.35.0
  - @milaboratories/pl-client@3.1.7
  - @milaboratories/pl-tree@1.9.16

## 1.12.17

### Patch Changes

- Updated dependencies [a2304be]
  - @milaboratories/pl-model-common@1.34.1
  - @milaboratories/pl-client@3.1.6
  - @milaboratories/pl-tree@1.9.15

## 1.12.16

### Patch Changes

- Updated dependencies [8eb112a]
- Updated dependencies [8eb112a]
  - @milaboratories/pl-model-common@1.34.0
  - @milaboratories/pl-client@3.1.5
  - @milaboratories/pl-tree@1.9.14

## 1.12.15

### Patch Changes

- Updated dependencies [1411dea]
  - @milaboratories/pl-model-common@1.33.0
  - @milaboratories/pl-client@3.1.4
  - @milaboratories/pl-tree@1.9.13

## 1.12.14

### Patch Changes

- Updated dependencies [49485fd]
  - @milaboratories/pl-model-common@1.32.1
  - @milaboratories/pl-client@3.1.3
  - @milaboratories/pl-tree@1.9.12

## 1.12.13

### Patch Changes

- Updated dependencies [436d4a9]
  - @milaboratories/pl-model-common@1.32.0
  - @milaboratories/pl-client@3.1.2
  - @milaboratories/pl-tree@1.9.11

## 1.12.12

### Patch Changes

- @milaboratories/pl-tree@1.9.10

## 1.12.11

### Patch Changes

- 646fee3: Fix flaky test teardown error in download_url driver test

## 1.12.10

### Patch Changes

- Updated dependencies [9c3b6c2]
  - @milaboratories/pl-model-common@1.31.2
  - @milaboratories/pl-client@3.1.1
  - @milaboratories/pl-tree@1.9.9

## 1.12.9

### Patch Changes

- Updated dependencies [96b0516]
  - @milaboratories/pl-client@3.1.0
  - @milaboratories/pl-tree@1.9.8

## 1.12.8

### Patch Changes

- Updated dependencies [de415f7]
  - @milaboratories/pl-client@3.0.0
  - @milaboratories/pl-tree@1.9.7

## 1.12.7

### Patch Changes

- Updated dependencies [6dc9e0d]
  - @milaboratories/helpers@1.14.1
  - @milaboratories/ts-helpers@1.8.1
  - @milaboratories/pl-model-common@1.31.1
  - @milaboratories/computable@2.9.2
  - @milaboratories/pl-client@2.18.5
  - @milaboratories/pl-tree@1.9.6

## 1.12.6

### Patch Changes

- Updated dependencies [5becf87]
  - @milaboratories/pl-model-common@1.31.0
  - @milaboratories/pl-client@2.18.4
  - @milaboratories/pl-tree@1.9.5

## 1.12.5

### Patch Changes

- Updated dependencies [74a2ffa]
  - @milaboratories/pl-model-common@1.30.0
  - @milaboratories/ts-helpers@1.8.0
  - @milaboratories/pl-client@2.18.3
  - @milaboratories/computable@2.9.1
  - @milaboratories/pl-tree@1.9.4

## 1.12.4

### Patch Changes

- e34a693: Treat S3 ExpiredToken as retryable error during multipart upload instead of permanently aborting

## 1.12.3

### Patch Changes

- Updated dependencies [cfee265]
  - @milaboratories/pl-model-common@1.29.0
  - @milaboratories/pl-client@2.18.2
  - @milaboratories/pl-tree@1.9.3

## 1.12.2

### Patch Changes

- Updated dependencies [e1d62fe]
  - @milaboratories/pl-model-common@1.28.0
  - @milaboratories/pl-client@2.18.1
  - @milaboratories/pl-tree@1.9.2

## 1.12.1

### Patch Changes

- Updated dependencies [6078a1d]
  - @milaboratories/computable@2.9.0
  - @milaboratories/pl-tree@1.9.1

## 1.12.0

### Minor Changes

- d59f5fe: New collection columns implementation

### Patch Changes

- Updated dependencies [d59f5fe]
  - @milaboratories/pl-client@2.18.0
  - @milaboratories/pl-model-common@1.27.0
  - @milaboratories/pl-tree@1.9.0
  - @milaboratories/helpers@1.14.0

## 1.11.66

### Patch Changes

- Updated dependencies [227002e]
  - @milaboratories/pl-model-common@1.26.1
  - @milaboratories/pl-client@2.17.12
  - @milaboratories/pl-tree@1.8.52

## 1.11.65

### Patch Changes

- Updated dependencies [b4036fb]
  - @milaboratories/pl-model-common@1.26.0
  - @milaboratories/pl-client@2.17.11
  - @milaboratories/pl-tree@1.8.51

## 1.11.64

### Patch Changes

- Updated dependencies [15959f8]
  - @milaboratories/pl-model-common@1.25.3
  - @milaboratories/pl-client@2.17.10
  - @milaboratories/pl-tree@1.8.50

## 1.11.63

### Patch Changes

- ab3d352: fix: treat gRPC UNIMPLEMENTED as non-recoverable in blob-to-URL download

## 1.11.62

### Patch Changes

- Updated dependencies [a93de45]
  - @milaboratories/helpers@1.13.7

## 1.11.61

### Patch Changes

- Updated dependencies [c19a02b]
  - @milaboratories/pl-client@2.17.9
  - @milaboratories/pl-tree@1.8.49

## 1.11.60

### Patch Changes

- 79156bc: fix dense axis
- Updated dependencies [79156bc]
  - @milaboratories/pl-model-common@1.25.2
  - @milaboratories/computable@2.8.6
  - @milaboratories/pl-client@2.17.8
  - @milaboratories/pl-tree@1.8.48
  - @milaboratories/ts-helpers@1.7.3
  - @milaboratories/helpers@1.13.6

## 1.11.59

### Patch Changes

- Updated dependencies [0da9f54]
  - @milaboratories/pl-tree@1.8.47

## 1.11.58

### Patch Changes

- Updated dependencies [c498d1b]
  - @milaboratories/pl-tree@1.8.46

## 1.11.57

### Patch Changes

- Updated dependencies [523a59f]
  - @milaboratories/pl-model-common@1.25.1
  - @milaboratories/pl-client@2.17.7
  - @milaboratories/pl-tree@1.8.45

## 1.11.56

### Patch Changes

- Updated dependencies [01d0b52]
  - @milaboratories/pl-model-common@1.25.0
  - @milaboratories/pl-client@2.17.6
  - @milaboratories/pl-tree@1.8.44

## 1.11.55

### Patch Changes

- Updated dependencies [cb28fde]
  - @milaboratories/pl-model-common@1.24.11
  - @milaboratories/helpers@1.13.5
  - @milaboratories/pl-client@2.17.5
  - @milaboratories/pl-tree@1.8.43

## 1.11.54

### Patch Changes

- Updated dependencies [866a323]
  - @milaboratories/pl-model-common@1.24.10
  - @milaboratories/pl-client@2.17.4
  - @milaboratories/pl-tree@1.8.42

## 1.11.53

### Patch Changes

- Updated dependencies [a3659cd]
  - @milaboratories/pl-model-common@1.24.9
  - @milaboratories/pl-client@2.17.3
  - @milaboratories/pl-tree@1.8.41

## 1.11.52

### Patch Changes

- Updated dependencies [4f04561]
  - @milaboratories/pl-model-common@1.24.8
  - @milaboratories/pl-client@2.17.2
  - @milaboratories/pl-tree@1.8.40

## 1.11.51

### Patch Changes

- Updated dependencies [0ae1854]
  - @milaboratories/pl-model-common@1.24.7
  - @milaboratories/helpers@1.13.4
  - @milaboratories/computable@2.8.5
  - @milaboratories/pl-client@2.17.1
  - @milaboratories/pl-tree@1.8.39
  - @milaboratories/ts-helpers@1.7.2

## 1.11.50

### Patch Changes

- Updated dependencies [f37108b]
  - @milaboratories/pl-client@2.17.0
  - @milaboratories/pl-tree@1.8.38

## 1.11.49

### Patch Changes

- Updated dependencies [2dc3b33]
  - @milaboratories/helpers@1.13.3
  - @milaboratories/pl-model-common@1.24.6
  - @milaboratories/computable@2.8.5
  - @milaboratories/pl-client@2.16.29
  - @milaboratories/pl-tree@1.8.37
  - @milaboratories/ts-helpers@1.7.2

## 1.11.48

### Patch Changes

- c620234: remove unused packages
- Updated dependencies [c620234]
  - @milaboratories/computable@2.8.5
  - @milaboratories/pl-client@2.16.29
  - @milaboratories/pl-tree@1.8.37
  - @milaboratories/pl-model-common@1.24.6
  - @milaboratories/ts-helpers@1.7.2
  - @milaboratories/helpers@1.13.2

## 1.11.47

### Patch Changes

- a6ea24f: silent ci tests
- Updated dependencies [a6ea24f]
  - @milaboratories/pl-model-common@1.24.5
  - @milaboratories/computable@2.8.4
  - @milaboratories/pl-client@2.16.28
  - @milaboratories/pl-tree@1.8.36
  - @milaboratories/ts-helpers@1.7.2
  - @milaboratories/helpers@1.13.2

## 1.11.46

### Patch Changes

- f89a883: full integration oxc
- Updated dependencies [f89a883]
  - @milaboratories/computable@2.8.3
  - @milaboratories/ts-helpers@1.7.1
  - @milaboratories/pl-client@2.16.27
  - @milaboratories/pl-model-common@1.24.4
  - @milaboratories/pl-tree@1.8.35
  - @milaboratories/helpers@1.13.1

## 1.11.45

### Patch Changes

- 5e95dca: Do not set empty HTTP header to checksum in part uploads

## 1.11.44

### Patch Changes

- Updated dependencies [0099ff7]
  - @milaboratories/pl-model-common@1.24.3
  - @milaboratories/pl-client@2.16.26
  - @milaboratories/pl-tree@1.8.34

## 1.11.43

### Patch Changes

- Updated dependencies [4713838]
  - @milaboratories/pl-model-common@1.24.2
  - @milaboratories/pl-client@2.16.25
  - @milaboratories/pl-tree@1.8.33

## 1.11.42

### Patch Changes

- Updated dependencies [f819dfd]
  - @milaboratories/pl-model-common@1.24.1
  - @milaboratories/pl-client@2.16.24
  - @milaboratories/pl-tree@1.8.32

## 1.11.41

### Patch Changes

- f7fc2ae: Graceful Termination in tests

## 1.11.40

### Patch Changes

- Updated dependencies [a267fe8]
  - @milaboratories/ts-helpers@1.7.0
  - @milaboratories/computable@2.8.2
  - @milaboratories/pl-client@2.16.23
  - @milaboratories/pl-tree@1.8.31

## 1.11.39

### Patch Changes

- Updated dependencies [0044f7f]
  - @milaboratories/pl-client@2.16.22
  - @milaboratories/pl-tree@1.8.30

## 1.11.38

### Patch Changes

- Updated dependencies [1694d1a]
  - @milaboratories/ts-helpers@1.6.0
  - @milaboratories/pl-model-common@1.24.0
  - @milaboratories/computable@2.8.1
  - @milaboratories/pl-client@2.16.21
  - @milaboratories/pl-tree@1.8.29

## 1.11.37

### Patch Changes

- Updated dependencies [fc75a16]
- Updated dependencies [fc75a16]
- Updated dependencies [fc75a16]
  - @milaboratories/computable@2.8.0
  - @milaboratories/pl-model-common@1.23.0
  - @milaboratories/helpers@1.13.0
  - @milaboratories/pl-tree@1.8.28
  - @milaboratories/pl-client@2.16.20

## 1.11.36

### Patch Changes

- Updated dependencies [88f33fa]
  - @milaboratories/pl-model-common@1.22.0
  - @milaboratories/pl-client@2.16.19
  - @milaboratories/pl-tree@1.8.27

## 1.11.35

### Patch Changes

- Updated dependencies [edbbd2e]
  - @milaboratories/pl-client@2.16.18
  - @milaboratories/pl-tree@1.8.26

## 1.11.34

### Patch Changes

- Updated dependencies [2762d16]
  - @milaboratories/pl-client@2.16.17
  - @milaboratories/pl-tree@1.8.25

## 1.11.33

### Patch Changes

- Updated dependencies [2dc3476]
  - @milaboratories/pl-client@2.16.16
  - @milaboratories/pl-tree@1.8.24

## 1.11.32

### Patch Changes

- 35d3bdd: Updated logging messages to clearly indicate 'terminal error' and include the specific error code when an upload or status update is aborted due to such an error.

## 1.11.31

### Patch Changes

- Updated dependencies [4fceb9d]
  - @milaboratories/pl-client@2.16.15
  - @milaboratories/pl-tree@1.8.23

## 1.11.30

### Patch Changes

- Updated dependencies [bf86c9c]
  - @milaboratories/computable@2.7.5
  - @milaboratories/pl-tree@1.8.22

## 1.11.29

### Patch Changes

- f62e11c: Proper sparse cache disposal
- Updated dependencies [f62e11c]
  - @milaboratories/helpers@1.12.1

## 1.11.28

### Patch Changes

- Updated dependencies [6b35c32]
  - @milaboratories/pl-client@2.16.14
  - @milaboratories/pl-tree@1.8.21

## 1.11.27

### Patch Changes

- c02c206: Fix infinite retry loop in download URL driver that caused test timeouts

  The `recoverableErrorPredicate` always returned `true`, causing `URLAborted` and `DownloadNetworkError400` errors to be infinitely retried. Since `task.ts` only calls `change.markChanged()` for these specific errors before returning, `awaitChange()` would hang forever on any terminal error.

  Now terminal errors (`URLAborted`, `DownloadNetworkError400`) are not retried, while transient errors (network issues, 5xx) still are.

## 1.11.26

### Patch Changes

- Updated dependencies [5deb79a]
  - @milaboratories/pl-model-common@1.21.10
  - @milaboratories/pl-client@2.16.13
  - @milaboratories/pl-tree@1.8.20

## 1.11.25

### Patch Changes

- Updated dependencies [ebc6664]
  - @milaboratories/pl-client@2.16.12
  - @milaboratories/pl-tree@1.8.19

## 1.11.24

### Patch Changes

- Updated dependencies [ba792d4]
  - @milaboratories/pl-client@2.16.11
  - @milaboratories/pl-tree@1.8.18

## 1.11.23

### Patch Changes

- Updated dependencies [bf6fe49]
  - @milaboratories/pl-model-common@1.21.9
  - @milaboratories/pl-client@2.16.10
  - @milaboratories/pl-tree@1.8.17

## 1.11.22

### Patch Changes

- 91b17b2: Fix sparse cache

## 1.11.21

### Patch Changes

- Updated dependencies [2c07d5a]
  - @milaboratories/pl-model-common@1.21.8
  - @milaboratories/pl-client@2.16.9
  - @milaboratories/pl-tree@1.8.16

## 1.11.20

### Patch Changes

- 816fe2b: Mute sentry error

## 1.11.19

### Patch Changes

- Updated dependencies [d088e83]
  - @milaboratories/pl-model-common@1.21.7
  - @milaboratories/pl-client@2.16.8
  - @milaboratories/pl-tree@1.8.15

## 1.11.18

### Patch Changes

- Updated dependencies [17e5fe7]
  - @milaboratories/pl-model-common@1.21.6
  - @milaboratories/pl-client@2.16.7
  - @milaboratories/pl-tree@1.8.14

## 1.11.17

### Patch Changes

- Updated dependencies [8996bed]
  - @milaboratories/ts-helpers@1.5.4
  - @milaboratories/computable@2.7.4
  - @milaboratories/pl-client@2.16.6
  - @milaboratories/pl-tree@1.8.13

## 1.11.16

### Patch Changes

- Updated dependencies [6af87a6]
  - @milaboratories/ts-helpers@1.5.3
  - @milaboratories/computable@2.7.3
  - @milaboratories/pl-client@2.16.5
  - @milaboratories/pl-tree@1.8.12

## 1.11.15

### Patch Changes

- Updated dependencies [c3ce3ce]
  - @milaboratories/pl-client@2.16.4
  - @milaboratories/pl-tree@1.8.11

## 1.11.14

### Patch Changes

- Updated dependencies [55b218b]
  - @milaboratories/ts-helpers@1.5.2
  - @milaboratories/pl-model-common@1.21.5
  - @milaboratories/computable@2.7.2
  - @milaboratories/pl-client@2.16.3
  - @milaboratories/pl-tree@1.8.10

## 1.11.13

### Patch Changes

- Updated dependencies [99be920]
  - @milaboratories/pl-client@2.16.2
  - @milaboratories/pl-tree@1.8.9

## 1.11.12

### Patch Changes

- Updated dependencies [38da155]
  - @milaboratories/pl-model-common@1.21.4
  - @milaboratories/pl-client@2.16.1
  - @milaboratories/pl-tree@1.8.8

## 1.11.11

### Patch Changes

- Updated dependencies [7af7faf]
  - @milaboratories/pl-client@2.16.0
  - @milaboratories/pl-tree@1.8.7

## 1.11.10

### Patch Changes

- Updated dependencies [bb07805]
  - @milaboratories/pl-model-common@1.21.3
  - @milaboratories/pl-client@2.15.1
  - @milaboratories/pl-tree@1.8.6

## 1.11.9

### Patch Changes

- Updated dependencies [18203d0]
  - @milaboratories/helpers@1.12.0

## 1.11.8

### Patch Changes

- Updated dependencies [d5a8713]
- Updated dependencies [d5a8713]
  - @milaboratories/pl-model-common@1.21.2
  - @milaboratories/pl-client@2.15.0
  - @milaboratories/pl-tree@1.8.5

## 1.11.7

### Patch Changes

- e8adc3b: Fix Unmatched condition error, disappeared blocks
- Updated dependencies [e8adc3b]
  - @milaboratories/pl-model-common@1.21.1

## 1.11.6

### Patch Changes

- Updated dependencies [ef22c49]
- Updated dependencies [5ecb368]
  - @milaboratories/pl-model-common@1.21.0
  - @milaboratories/helpers@1.11.0

## 1.11.5

### Patch Changes

- Updated dependencies [261a742]
- Updated dependencies [a9517a8]
- Updated dependencies [a9517a8]
- Updated dependencies [d5cbbd8]
  - @milaboratories/helpers@1.10.0
  - @milaboratories/pl-client@2.14.0
  - @milaboratories/pl-tree@1.8.4

## 1.11.4

### Patch Changes

- Updated dependencies [5d4774c]
  - @milaboratories/pl-model-common@1.20.1

## 1.11.3

### Patch Changes

- Updated dependencies [25c0fed]
  - @milaboratories/ts-helpers@1.5.1
  - @milaboratories/computable@2.7.1
  - @milaboratories/pl-client@2.13.3
  - @milaboratories/pl-tree@1.8.3

## 1.11.2

### Patch Changes

- b979236: Undici tunning
  - @milaboratories/pl-client@2.13.2
  - @milaboratories/pl-tree@1.8.2

## 1.11.1

### Patch Changes

- Updated dependencies [ee46338]
  - @milaboratories/pl-client@2.13.1
  - @milaboratories/pl-tree@1.8.1

## 1.11.0

### Minor Changes

- 916de57: node version bump

### Patch Changes

- Updated dependencies [916de57]
  - @milaboratories/computable@2.7.0
  - @milaboratories/ts-helpers@1.5.0
  - @milaboratories/pl-client@2.13.0
  - @milaboratories/pl-model-common@1.20.0
  - @milaboratories/pl-tree@1.8.0
  - @milaboratories/helpers@1.9.0

## 1.10.18

### Patch Changes

- 5cc2e06: Blob download time logging
- Updated dependencies [5cc2e06]
  - @milaboratories/helpers@1.8.1

## 1.10.17

### Patch Changes

- a3b0a3e: Fix BlobDriver clipping stream to 0 length

## 1.10.16

### Patch Changes

- 349375b: Add retry on off by one error
- Updated dependencies [349375b]
  - @milaboratories/pl-client@2.12.2
  - @milaboratories/pl-tree@1.7.13

## 1.10.15

### Patch Changes

- Updated dependencies [0432c59]
  - @milaboratories/pl-client@2.12.1
  - @milaboratories/pl-tree@1.7.12

## 1.10.14

### Patch Changes

- Updated dependencies [662eee0]
  - @milaboratories/pl-model-common@1.19.19

## 1.10.13

### Patch Changes

- 49160c4: Revert BlobDriver interface
- Updated dependencies [49160c4]
  - @milaboratories/pl-model-common@1.19.18

## 1.10.12

### Patch Changes

- Updated dependencies [fc0eb68]
- Updated dependencies [fc0eb68]
  - @milaboratories/pl-client@2.12.0
  - @milaboratories/helpers@1.8.0
  - @milaboratories/pl-tree@1.7.11

## 1.10.11

### Patch Changes

- Updated dependencies [6bc20d1]
  - @milaboratories/pl-model-common@1.19.17

## 1.10.10

### Patch Changes

- 3d9638e: PFramesDriver run HTTP parquet server
- Updated dependencies [3d9638e]
  - @milaboratories/computable@2.6.8
  - @milaboratories/ts-helpers@1.4.7
  - @milaboratories/pl-client@2.11.13
  - @milaboratories/pl-model-common@1.19.16
  - @milaboratories/pl-tree@1.7.10

## 1.10.9

### Patch Changes

- @milaboratories/pl-model-common@1.19.15
- @milaboratories/computable@2.6.7
- @milaboratories/pl-tree@1.7.9

## 1.10.8

### Patch Changes

- Updated dependencies [b2e7c82]
  - @milaboratories/helpers@1.7.0

## 1.10.7

### Patch Changes

- Updated dependencies [2a21be5]
  - @milaboratories/pl-model-common@1.19.14

## 1.10.6

### Patch Changes

- Updated dependencies [10a5439]
  - @milaboratories/ts-helpers@1.4.6
  - @milaboratories/computable@2.6.6
  - @milaboratories/pl-client@2.11.12
  - @milaboratories/pl-tree@1.7.8

## 1.10.5

### Patch Changes

- 7cba53f: package doesn't build with npm

## 1.10.4

### Patch Changes

- 61d381c: Switch from deprecated RunCommand/\*:1 to :2

## 1.10.3

### Patch Changes

- 770cb8d: use js impl crc32

## 1.10.2

### Patch Changes

- c792469: Set type to module
- Updated dependencies [c792469]
  - @milaboratories/pl-model-common@1.19.13
  - @milaboratories/helpers@1.6.22

## 1.10.1

### Patch Changes

- b14b2fb: update dist builder
- 922f14b: Add support range options for getLocalFileContent
- Updated dependencies [b14b2fb]
  - @milaboratories/pl-model-common@1.19.11
  - @milaboratories/computable@2.6.5
  - @milaboratories/pl-client@2.11.10
  - @milaboratories/pl-tree@1.7.7
  - @milaboratories/ts-helpers@1.4.5
  - @milaboratories/helpers@1.6.21

## 1.10.0

### Minor Changes

- 521f7be: send checksum to upload if backend is allowed

## 1.9.1

### Patch Changes

- 3f93434: Packages configuration normalization
- Updated dependencies [3f93434]
  - @milaboratories/computable@2.6.4
  - @milaboratories/ts-helpers@1.4.4
  - @milaboratories/pl-client@2.11.9
  - @milaboratories/pl-model-common@1.19.8
  - @milaboratories/pl-tree@1.7.6
  - @milaboratories/helpers@1.6.20

## 1.9.0

### Minor Changes

- 4306ff2: Fix file corruption issue in upload client by preventing connection reuse
  - **CRITICAL**: Add `reset: true` to prevent connection reuse and fix data corruption where HTTP/1.1 protocol lines were being included in uploaded file content with backend's built-in S3 implementation
  - Validate existing Content-Length header values match expected chunk size
  - Add assertion to verify read chunk size matches expected content length

### Patch Changes

- 4306ff2: Network libraries upgrade: Undici, gRPC ann S3 libraries upgraded to the latest versions
- Updated dependencies [4306ff2]
  - @milaboratories/pl-client@2.11.7

## 1.8.3

### Patch Changes

- Updated dependencies [b8105fb]
  - @milaboratories/pl-model-common@1.19.4

## 1.8.2

### Patch Changes

- Updated dependencies [6d6c4ba]
  - @milaboratories/pl-model-common@1.19.3

## 1.8.1

### Patch Changes

- Updated dependencies [017a888]
  - @milaboratories/pl-model-common@1.19.2

## 1.8.0

### Minor Changes

- ff4a709: **BREAKING**: Refactor download methods to lambda-based pattern for better resource management
  - `RemoteFileDownloader.download()` → `withContent<T>()`
  - `ClientDownload.downloadBlob()` → `withBlobContent<T>()`
  - `ClientDownload.readLocalFile()` → `withLocalFileContent<T>()`
  - Replace `fromBytes`/`toBytes` params with unified `RangeBytes` interface
  - Automatic stream cleanup on all error paths including handler errors
  - Centralized error handling prevents resource leaks

### Patch Changes

- Updated dependencies [ff4a709]
  - @milaboratories/ts-helpers@1.4.3
  - @milaboratories/computable@2.6.3
  - @milaboratories/pl-client@2.11.6
  - @milaboratories/pl-tree@1.7.5

## 1.7.1

### Patch Changes

- Updated dependencies [636088d]
- Updated dependencies [636088d]
  - @milaboratories/pl-model-common@1.19.1

## 1.7.0

### Minor Changes

- 98b0ded: drivers: frontend: replace path with url with custom protocol and signature

### Patch Changes

- 98b0ded: pl-drivers: refactoring: move url driver to a separate dir
- Updated dependencies [98b0ded]
  - @milaboratories/pl-model-common@1.19.0

## 1.6.13

### Patch Changes

- Updated dependencies [3271446]
  - @milaboratories/pl-model-common@1.18.0

## 1.6.12

### Patch Changes

- Updated dependencies [188ee1e]
  - @milaboratories/ts-helpers@1.4.2
  - @milaboratories/computable@2.6.2
  - @milaboratories/pl-client@2.11.5
  - @milaboratories/pl-tree@1.7.4

## 1.6.11

### Patch Changes

- Updated dependencies [07b833e]
  - @milaboratories/computable@2.6.1
  - @milaboratories/pl-tree@1.7.3

## 1.6.10

### Patch Changes

- Updated dependencies [c29b40f]
  - @milaboratories/helpers@1.6.19
  - @milaboratories/pl-model-common@1.17.0
  - @milaboratories/computable@2.6.0
  - @milaboratories/pl-client@2.11.4
  - @milaboratories/pl-tree@1.7.2
  - @milaboratories/ts-helpers@1.4.1

## 1.6.9

### Patch Changes

- Updated dependencies [e7c0edb]
  - @milaboratories/pl-model-common@1.17.0

## 1.6.8

### Patch Changes

- Updated dependencies [9bb26ff]
  - @milaboratories/pl-model-common@1.16.5

## 1.6.7

### Patch Changes

- Updated dependencies [5e69d64]
  - @milaboratories/helpers@1.6.18

## 1.6.6

### Patch Changes

- Updated dependencies [c12345a]
  - @milaboratories/pl-model-common@1.16.4

## 1.6.5

### Patch Changes

- 54e22c2: update protofiles twice
- Updated dependencies [54e22c2]
  - @milaboratories/pl-client@2.11.4
  - @milaboratories/pl-tree@1.7.2

## 1.6.4

### Patch Changes

- 4666cae: pl-client and pl-drivers: update proto
- Updated dependencies [4666cae]
  - @milaboratories/pl-client@2.11.3
  - @milaboratories/pl-tree@1.7.1

## 1.6.3

### Patch Changes

- Updated dependencies [7be8a2b]
  - @milaboratories/pl-model-common@1.16.3

## 1.6.2

### Patch Changes

- Updated dependencies [dfb0086]
  - @milaboratories/pl-model-common@1.16.2

## 1.6.1

### Patch Changes

- Updated dependencies [d525c60]
  - @milaboratories/pl-model-common@1.16.1

## 1.6.0

### Minor Changes

- 3b46d33: - Reporting of change marker in computables provided by this module

### Patch Changes

- Updated dependencies [3b46d33]
- Updated dependencies [3b46d33]
- Updated dependencies [3b46d33]
  - @milaboratories/pl-tree@1.7.0
  - @milaboratories/pl-model-common@1.16.0
  - @milaboratories/computable@2.6.0

## 1.5.79

### Patch Changes

- Updated dependencies [bd788f9]
  - @milaboratories/pl-model-common@1.15.9

## 1.5.78

### Patch Changes

- d60b0fe: Chore: fix linter errors
- Updated dependencies [d60b0fe]
  - @milaboratories/pl-tree@1.6.12

## 1.5.77

### Patch Changes

- Updated dependencies [e210414]
  - @milaboratories/helpers@1.6.17

## 1.5.76

### Patch Changes

- Updated dependencies [8236387]
- Updated dependencies [8236387]
  - @milaboratories/pl-model-common@1.15.8
  - @milaboratories/helpers@1.6.16

## 1.5.75

### Patch Changes

- 37800c5: Public tools packages
- Updated dependencies [37800c5]
  - @milaboratories/computable@2.5.1
  - @milaboratories/ts-helpers@1.4.1
  - @milaboratories/pl-client@2.11.2
  - @milaboratories/pl-model-common@1.15.7
  - @milaboratories/pl-tree@1.6.11
  - @milaboratories/helpers@1.6.15

## 1.5.74

### Patch Changes

- Updated dependencies [6ffe944]
- Updated dependencies [6ffe944]
  - @milaboratories/pl-model-common@1.15.6

## 1.5.73

### Patch Changes

- df1a454: Blob driver - fix error on deleting not downloaded file

## 1.5.72

### Patch Changes

- 295e939: Abort canceled blob downloads

## 1.5.71

### Patch Changes

- 3d34876: Fix for closed channel error. All gRPC clients are now used via GrpcClientProvider to refresh underlying transport.
- Updated dependencies [3d34876]
  - @milaboratories/pl-client@2.11.1
  - @milaboratories/pl-tree@1.6.10

## 1.5.70

### Patch Changes

- Updated dependencies [e9d02ae]
  - @milaboratories/helpers@1.6.14

## 1.5.69

### Patch Changes

- Updated dependencies [45badc9]
  - @milaboratories/helpers@1.6.13

## 1.5.68

### Patch Changes

- c243d64: - network-related dependency upgrade
- Updated dependencies [c243d64]
- Updated dependencies [babb3eb]
- Updated dependencies [c7894c2]
- Updated dependencies [babb3eb]
  - @milaboratories/pl-client@2.11.0
  - @milaboratories/computable@2.5.0
  - @milaboratories/ts-helpers@1.4.0
  - @milaboratories/pl-tree@1.6.9

## 1.5.67

### Patch Changes

- 49cf7ee: Standard Error serialization/deserialization
- Updated dependencies [49cf7ee]
  - @milaboratories/computable@2.4.12
  - @milaboratories/ts-helpers@1.3.3
  - @milaboratories/pl-client@2.10.2
  - @milaboratories/pl-model-common@1.15.5
  - @milaboratories/pl-tree@1.6.8

## 1.5.66

### Patch Changes

- Updated dependencies [61aa680]
  - @milaboratories/pl-model-common@1.15.4

## 1.5.65

### Patch Changes

- f191f2a: drivers: download: add sparse cache for ranges
- Updated dependencies [f191f2a]
  - @milaboratories/ts-helpers@1.3.2
  - @milaboratories/pl-model-common@1.15.3
  - @milaboratories/computable@2.4.11
  - @milaboratories/pl-client@2.10.1
  - @milaboratories/pl-tree@1.6.7

## 1.5.64

### Patch Changes

- Updated dependencies [f7dedbe]
  - @milaboratories/pl-client@2.10.0
  - @milaboratories/pl-tree@1.6.6

## 1.5.63

### Patch Changes

- Updated dependencies [2d5ee55]
  - @milaboratories/pl-client@2.9.3
  - @milaboratories/pl-tree@1.6.5

## 1.5.62

### Patch Changes

- Updated dependencies [73b9f26]
  - @milaboratories/computable@2.4.10
  - @milaboratories/pl-tree@1.6.4

## 1.5.61

### Patch Changes

- Updated dependencies [0f511ff]
  - @milaboratories/ts-helpers@1.3.1
  - @milaboratories/computable@2.4.9
  - @milaboratories/pl-client@2.9.2
  - @milaboratories/pl-tree@1.6.3

## 1.5.60

### Patch Changes

- Updated dependencies [1cbbd66]
  - @milaboratories/pl-model-common@1.15.2

## 1.5.59

### Patch Changes

- Updated dependencies [ce87da7]
  - @milaboratories/ts-helpers@1.3.0
  - @milaboratories/computable@2.4.8
  - @milaboratories/pl-client@2.9.1
  - @milaboratories/pl-tree@1.6.2

## 1.5.58

### Patch Changes

- 7878cb5: drivers: download: add range
- Updated dependencies [89fd5d3]
- Updated dependencies [7878cb5]
  - @milaboratories/pl-model-common@1.15.1

## 1.5.57

### Patch Changes

- Updated dependencies [b0b80af]
  - @milaboratories/pl-model-common@1.15.0

## 1.5.56

### Patch Changes

- Updated dependencies [94468e0]
  - @milaboratories/pl-model-common@1.14.1

## 1.5.55

### Patch Changes

- 6ab1be8: updated check network

## 1.5.54

### Patch Changes

- b8c7847: extract download_blob to a separate folder; jest -> vitest

## 1.5.53

### Patch Changes

- b82d4de: check network: storages check; drivers: download: range query initial

## 1.5.52

### Patch Changes

- @milaboratories/pl-tree@1.6.1

## 1.5.51

### Patch Changes

- 5277219: Deeper network check with templates for downloading and uploading files and running binaries and Python.

## 1.5.50

### Patch Changes

- Updated dependencies [01a558e]
- Updated dependencies [01a558e]
- Updated dependencies [01a558e]
- Updated dependencies [01a558e]
  - @milaboratories/pl-client@2.9.0
  - @milaboratories/pl-model-common@1.14.0
  - @milaboratories/ts-helpers@1.2.0
  - @milaboratories/pl-tree@1.6.0
  - @milaboratories/computable@2.4.7

## 1.5.49

### Patch Changes

- Updated dependencies [5240867]
  - @milaboratories/ts-helpers@1.1.7
  - @milaboratories/computable@2.4.6
  - @milaboratories/pl-client@2.8.2
  - @milaboratories/pl-tree@1.5.8

## 1.5.48

### Patch Changes

- @milaboratories/pl-model-common@1.13.8
- @milaboratories/computable@2.4.5
- @milaboratories/pl-tree@1.5.7

## 1.5.47

### Patch Changes

- Updated dependencies [56d021e]
  - @milaboratories/ts-helpers@1.1.6
  - @milaboratories/computable@2.4.4
  - @milaboratories/pl-client@2.8.1
  - @milaboratories/pl-tree@1.5.6

## 1.5.46

### Patch Changes

- Updated dependencies [f9bc9a8]
  - @milaboratories/pl-model-common@1.13.7

## 1.5.45

### Patch Changes

- Updated dependencies [621e15a]
  - @milaboratories/pl-model-common@1.13.6

## 1.5.44

### Patch Changes

- @milaboratories/pl-tree@1.5.5

## 1.5.43

### Patch Changes

- Updated dependencies [21233c2]
  - @milaboratories/pl-model-common@1.13.5

## 1.5.42

### Patch Changes

- Updated dependencies [e65a1a6]
  - @milaboratories/pl-client@2.8.0
  - @milaboratories/pl-tree@1.5.4

## 1.5.41

### Patch Changes

- Updated dependencies [43e1c65]
  - @milaboratories/pl-model-common@1.13.4

## 1.5.40

### Patch Changes

- Updated dependencies [6e3329e]
  - @milaboratories/computable@2.4.3
  - @milaboratories/pl-model-common@1.13.3
  - @milaboratories/pl-tree@1.5.3

## 1.5.39

### Patch Changes

- Updated dependencies [962c620]
  - @milaboratories/pl-model-common@1.13.2

## 1.5.38

### Patch Changes

- Updated dependencies [2fc07ba]
  - @milaboratories/pl-model-common@1.13.1

## 1.5.37

### Patch Changes

- Updated dependencies [7c52bb5]
  - @milaboratories/pl-model-common@1.13.0

## 1.5.36

### Patch Changes

- Updated dependencies [88cebeb]
  - @milaboratories/pl-model-common@1.12.0

## 1.5.35

### Patch Changes

- Updated dependencies [9e9a70f]
  - @milaboratories/computable@2.4.2
  - @milaboratories/ts-helpers@1.1.5
  - @milaboratories/pl-client@2.7.14
  - @milaboratories/pl-model-common@1.11.4
  - @milaboratories/pl-tree@1.5.2

## 1.5.34

### Patch Changes

- Updated dependencies [4812a12]
  - @milaboratories/pl-model-common@1.11.3

## 1.5.33

### Patch Changes

- Updated dependencies [5f0fb1d]
  - @milaboratories/pl-model-common@1.11.2

## 1.5.32

### Patch Changes

- a505bdb: Upgrade network and tool dependencies:
  - undici: ~7.4.0 → ~7.5.0
  - @grpc/grpc-js: ~1.12.6 → ~1.13.1
  - @protobuf-ts/plugin: 2.9.5 → 2.9.6
  - @aws-sdk/client-s3: 3.758.0 → 3.775.0
  - lru-cache: ^11.0.2 → ^11.1.0
  - yaml: ^2.6.1 → ^2.7.0
  - remeda: ^2.21.1 → ^2.21.2
  - vite-plugin-dts: ^4.4.0 → ^4.5.3
  - eslint: ^9.22.0 → ^9.23.0
  - @vitejs/plugin-vue: ^5.2.1 → ^5.2.3
- Updated dependencies [a505bdb]
  - @milaboratories/pl-client@2.7.13
  - @milaboratories/pl-model-common@1.11.1
  - @milaboratories/pl-tree@1.5.1
  - @milaboratories/computable@2.4.1
  - @milaboratories/ts-helpers@1.1.4

## 1.5.31

### Patch Changes

- Updated dependencies [dc4f10a]
  - @milaboratories/pl-tree@1.5.0

## 1.5.30

### Patch Changes

- Updated dependencies [7d2be5d]
  - @milaboratories/pl-tree@1.4.34

## 1.5.29

### Patch Changes

- Updated dependencies [b084260]
  - @milaboratories/pl-model-common@1.11.1

## 1.5.28

### Patch Changes

- Updated dependencies [2a0fb91]
- Updated dependencies [d6a49b2]
  - @milaboratories/pl-tree@1.4.33
  - @milaboratories/computable@2.4.1

## 1.5.27

### Patch Changes

- Updated dependencies [1016b99]
  - @milaboratories/pl-model-common@1.11.0

## 1.5.26

### Patch Changes

- Updated dependencies [fdd58fd]
  - @milaboratories/computable@2.4.0
  - @milaboratories/pl-tree@1.4.32

## 1.5.25

### Patch Changes

- Updated dependencies [3944280]
  - @milaboratories/pl-client@2.7.12
  - @milaboratories/pl-tree@1.4.31

## 1.5.24

### Patch Changes

- @milaboratories/pl-client@2.7.11
- @milaboratories/pl-tree@1.4.30

## 1.5.23

### Patch Changes

- @milaboratories/pl-client@2.7.10
- @milaboratories/pl-tree@1.4.29

## 1.5.22

### Patch Changes

- Updated dependencies [2c75b72]
  - @milaboratories/pl-client@2.7.9
  - @milaboratories/pl-tree@1.4.28

## 1.5.21

### Patch Changes

- Updated dependencies [1628eec]
  - @milaboratories/pl-client@2.7.8
  - @milaboratories/pl-tree@1.4.27

## 1.5.20

### Patch Changes

- e06efcd: Pin and standardize dependency versions for network and utility libraries to ensure consistent builds and prevent unexpected behavior from minor version changes. Changes include:

  - Pin `@protobuf-ts/*` packages to version 2.9.4 using YAML anchors
  - Pin AWS SDK packages to version 3.750.0
  - Change `undici` from `^7.2.3` to `~7.2.3` (only patch updates)
  - Change `@grpc/grpc-js` from `^1.12.6` to `~1.12.6` (only patch updates)
  - Change `cacheable-lookup` from `^6.1.0` to `~6.1.0` (only patch updates)
  - Change `canonicalize` from `^2.0.0` to `~2.0.0` (only patch updates)
  - Pin `quickjs-emscripten` to exact version 0.31.0

- Updated dependencies [e06efcd]
  - @milaboratories/pl-client@2.7.7
  - @milaboratories/pl-tree@1.4.26

## 1.5.19

### Patch Changes

- Updated dependencies [d1f4acf]
  - @milaboratories/pl-client@2.7.6
  - @milaboratories/pl-tree@1.4.25

## 1.5.18

### Patch Changes

- 819c13c: getComputableContent method for DownloadDriver
- Updated dependencies [819c13c]
  - @milaboratories/pl-model-common@1.10.6

## 1.5.17

### Patch Changes

- a77b40a: add `any` everywhere, ssh: persistent connection; upload: dynamic part chooser
- Updated dependencies [a77b40a]
  - @milaboratories/ts-helpers@1.1.4
  - @milaboratories/computable@2.3.5
  - @milaboratories/pl-client@2.7.5
  - @milaboratories/pl-tree@1.4.24

## 1.5.16

### Patch Changes

- 19c273b: SDK Eslint config

## 1.5.15

### Patch Changes

- 6a50f96: keepalive, more logs

## 1.5.14

### Patch Changes

- @milaboratories/pl-client@2.7.4
- @milaboratories/pl-tree@1.4.23

## 1.5.13

### Patch Changes

- 388c9d2: add getProgressLogWithInfo to log driver
- Updated dependencies [388c9d2]
  - @milaboratories/pl-model-common@1.10.5

## 1.5.12

### Patch Changes

- 3c474bd: drivers: fix unzipping nested dirs in blob_to_url driver

## 1.5.11

### Patch Changes

- ce558f9: add blob to url driver that decompress the folder and returns url to the blob
- b41709a: new driver: blob to url that unarchive things
- Updated dependencies [ce558f9]
- Updated dependencies [b41709a]
  - @milaboratories/pl-model-common@1.10.4

## 1.5.10

### Patch Changes

- Updated dependencies [32c7f91]
  - @milaboratories/pl-client@2.7.3
  - @milaboratories/pl-tree@1.4.22

## 1.5.9

### Patch Changes

- Updated dependencies [a9b0749]
  - @milaboratories/pl-client@2.7.2
  - @milaboratories/pl-tree@1.4.21

## 1.5.8

### Patch Changes

- Updated dependencies [32966e6]
  - @milaboratories/pl-model-common@1.10.3

## 1.5.7

### Patch Changes

- ddb29cf: upload: done progress if a blob already existed

## 1.5.6

### Patch Changes

- Updated dependencies [079f50e]
  - @milaboratories/pl-model-common@1.10.2

## 1.5.5

### Patch Changes

- 95d7801: drivers: download: fix JSON.strinfigy in logs; don't call S3 just because of size; enable tests

## 1.5.4

### Patch Changes

- 8903a30: Dependency upgrade
- Updated dependencies [8903a30]
  - @milaboratories/pl-model-common@1.10.1
  - @milaboratories/pl-client@2.7.1
  - @milaboratories/pl-tree@1.4.20

## 1.5.3

### Patch Changes

- Updated dependencies [4d9885b]
  - @milaboratories/pl-model-common@1.10.0

## 1.5.2

### Patch Changes

- Updated dependencies [6efea3d]
  - @milaboratories/pl-model-common@1.9.0

## 1.5.1

### Patch Changes

- Updated dependencies [02feb1a]
  - @milaboratories/pl-model-common@1.8.1

## 1.5.0

### Minor Changes

- dac7e27: undici and grpc libraries upgrade

### Patch Changes

- Updated dependencies [81a1ad7]
- Updated dependencies [dac7e27]
- Updated dependencies [dac7e27]
  - @milaboratories/pl-client@2.7.0
  - @milaboratories/ts-helpers@1.1.3
  - @milaboratories/pl-tree@1.4.19
  - @milaboratories/computable@2.3.4

## 1.4.0

### Minor Changes

- f5b996c: huge refactoring, several bugs fixed, see https://www.notion.so/mixcr/drivers-Upload-stability-issue-multiple-issues-in-this-ticket-1423a83ff4af8099a6c1e3b46f2c269e?pvs=4

### Patch Changes

- 3dd3a5c: add test blocks
- Updated dependencies [3dd3a5c]
  - @milaboratories/ts-helpers@1.1.2
  - @milaboratories/computable@2.3.3
  - @milaboratories/pl-client@2.6.3
  - @milaboratories/pl-tree@1.4.18

## 1.3.26

### Patch Changes

- Updated dependencies [80d74a1]
  - @milaboratories/pl-client@2.6.2
  - @milaboratories/pl-tree@1.4.17

## 1.3.25

### Patch Changes

- Updated dependencies [dfad2d0]
  - @milaboratories/pl-model-common@1.8.0

## 1.3.24

### Patch Changes

- Updated dependencies [a5100ac]
  - @milaboratories/pl-model-common@1.7.0

## 1.3.23

### Patch Changes

- Updated dependencies [c1ea333]
  - @milaboratories/computable@2.3.2
  - @milaboratories/pl-tree@1.4.16

## 1.3.22

### Patch Changes

- Updated dependencies [e0f0eed]
  - @milaboratories/pl-model-common@1.6.4

## 1.3.21

### Patch Changes

- Updated dependencies [6f56890]
  - @milaboratories/pl-model-common@1.6.3

## 1.3.20

### Patch Changes

- Updated dependencies [b207f86]
  - @milaboratories/pl-client@2.6.1
  - @milaboratories/pl-tree@1.4.15

## 1.3.19

### Patch Changes

- Updated dependencies [5113fe4]
- Updated dependencies [5113fe4]
  - @milaboratories/pl-client@2.6.0
  - @milaboratories/pl-tree@1.4.14

## 1.3.18

### Patch Changes

- Updated dependencies [e70d0db]
  - @milaboratories/computable@2.3.1
  - @milaboratories/pl-tree@1.4.13

## 1.3.17

### Patch Changes

- b04a78a: Minor stability marker fixes, upload stability problem isolated.
- Updated dependencies [b04a78a]
- Updated dependencies [b04a78a]
  - @milaboratories/computable@2.3.0
  - @milaboratories/pl-model-common@1.6.2
  - @milaboratories/pl-tree@1.4.12

## 1.3.16

### Patch Changes

- 0382abe: Undici & AWS SDK upgrades.
- Updated dependencies [0382abe]
  - @milaboratories/pl-client@2.5.10
  - @milaboratories/pl-tree@1.4.11

## 1.3.15

### Patch Changes

- Updated dependencies [a5af4f2]
  - @milaboratories/pl-model-common@1.6.1

## 1.3.14

### Patch Changes

- Updated dependencies [05751fa]
  - @milaboratories/pl-model-common@1.6.0

## 1.3.13

### Patch Changes

- Updated dependencies [83b50e0]
  - @milaboratories/pl-client@2.5.9
  - @milaboratories/pl-tree@1.4.10

## 1.3.12

### Patch Changes

- 5a4d01b: drivers, upload: return an immutable object to API, bump pl with fixing getStatus error

## 1.3.11

### Patch Changes

- Updated dependencies [0573960]
  - @milaboratories/pl-client@2.5.8
  - @milaboratories/pl-tree@1.4.9

## 1.3.10

### Patch Changes

- Updated dependencies [75b1646]
  - @milaboratories/ts-helpers@1.1.1
  - @milaboratories/computable@2.2.1
  - @milaboratories/pl-client@2.5.7
  - @milaboratories/pl-tree@1.4.8

## 1.3.9

### Patch Changes

- Updated dependencies [50f7459]
  - @milaboratories/pl-client@2.5.6
  - @milaboratories/pl-tree@1.4.7

## 1.3.8

### Patch Changes

- 58fa87c: fix no progress in mixcr clonotyping logs

## 1.3.7

### Patch Changes

- Updated dependencies [612a9be]
  - @milaboratories/pl-model-common@1.5.2

## 1.3.6

### Patch Changes

- 8e0ef1f: ls: if wmic is not found, fall back to just drive C
- Updated dependencies [8e9424a]
  - @milaboratories/pl-model-common@1.5.1

## 1.3.5

### Patch Changes

- Updated dependencies [1d5f1e2]
- Updated dependencies [1d5f1e2]
  - @milaboratories/pl-client@2.5.5
  - @milaboratories/pl-tree@1.4.6

## 1.3.4

### Patch Changes

- 9dae9aa: migration to new LS SDK model
- Updated dependencies [9dae9aa]
  - @milaboratories/pl-model-common@1.5.0

## 1.3.3

### Patch Changes

- 4598cac: drivers: ls: more storages for Windows

## 1.3.2

### Patch Changes

- Updated dependencies [28429fa]
  - @milaboratories/pl-client@2.5.4
  - @milaboratories/pl-tree@1.4.5

## 1.3.1

### Patch Changes

- 1e57f5b: decode urls for downloading (it was broken on Windows)

## 1.3.0

### Minor Changes

- 352e182: refactoring of ls controller and driver options

### Patch Changes

- Updated dependencies [66383b6]
- Updated dependencies [66383b6]
- Updated dependencies [66383b6]
  - @milaboratories/computable@2.2.0
  - @milaboratories/pl-client@2.5.3
  - @milaboratories/pl-model-common@1.4.0
  - @milaboratories/pl-tree@1.4.4

## 1.2.35

### Patch Changes

- Updated dependencies [eb079e9]
  - @milaboratories/pl-model-common@1.3.15

## 1.2.34

### Patch Changes

- Updated dependencies [11d30ad]
  - @milaboratories/pl-client@2.5.2
  - @milaboratories/pl-tree@1.4.3

## 1.2.33

### Patch Changes

- Updated dependencies [9e6e912]
  - @milaboratories/ts-helpers@1.1.0
  - @milaboratories/computable@2.1.13
  - @milaboratories/pl-client@2.5.1
  - @milaboratories/pl-tree@1.4.2

## 1.2.32

### Patch Changes

- Updated dependencies [dd26f39]
  - @milaboratories/pl-client@2.5.0
  - @milaboratories/pl-tree@1.4.1

## 1.2.31

### Patch Changes

- Updated dependencies [a5562e9]
- Updated dependencies [a5562e9]
  - @milaboratories/pl-tree@1.4.0
  - @milaboratories/pl-client@2.4.21

## 1.2.30

### Patch Changes

- Updated dependencies [13013ee]
- Updated dependencies [36736de]
  - @milaboratories/pl-model-common@1.3.14
  - @milaboratories/pl-client@2.4.20
  - @milaboratories/pl-tree@1.3.19

## 1.2.29

### Patch Changes

- Updated dependencies [7a04201]
- Updated dependencies [89cf026]
- Updated dependencies [7a04201]
  - @milaboratories/ts-helpers@1.0.30
  - @milaboratories/computable@2.1.12
  - @milaboratories/pl-tree@1.3.18
  - @milaboratories/pl-client@2.4.19

## 1.2.28

### Patch Changes

- 1e10161: new pl-local package that launches platforma
- Updated dependencies [1e10161]
- Updated dependencies [d5ef69e]
  - @milaboratories/ts-helpers@1.0.29
  - @milaboratories/computable@2.1.11
  - @milaboratories/pl-client@2.4.18
  - @milaboratories/pl-tree@1.3.17

## 1.2.27

### Patch Changes

- Updated dependencies [bfd40b4]
  - @milaboratories/computable@2.1.10
  - @milaboratories/pl-tree@1.3.16

## 1.2.26

### Patch Changes

- Updated dependencies [86c8d0f]
  - @milaboratories/computable@2.1.9
  - @milaboratories/pl-tree@1.3.15

## 1.2.25

### Patch Changes

- Updated dependencies [e65f21d]
- Updated dependencies [e65f21d]
  - @milaboratories/ts-helpers@1.0.28
  - @milaboratories/computable@2.1.8
  - @milaboratories/pl-client@2.4.17
  - @milaboratories/pl-tree@1.3.14

## 1.2.24

### Patch Changes

- 4bb85dc: read bodies in case of errors, body.destroy is too scary

## 1.2.23

### Patch Changes

- 60dc4db: undici: close all bodies, because they can hold resources
- 864a686: clear lastError from API when the loading is done
- Updated dependencies [1d1ff16]
  - @milaboratories/pl-client@2.4.16
  - @milaboratories/pl-tree@1.3.13

## 1.2.22

### Patch Changes

- Updated dependencies [fa6d0f2]
  - @milaboratories/ts-helpers@1.0.27
  - @milaboratories/pl-tree@1.3.12
  - @milaboratories/computable@2.1.7
  - @milaboratories/pl-client@2.4.15

## 1.2.21

### Patch Changes

- Updated dependencies [fcbc2df]
  - @milaboratories/ts-helpers@1.0.26
  - @milaboratories/pl-tree@1.3.11
  - @milaboratories/computable@2.1.6
  - @milaboratories/pl-client@2.4.14

## 1.2.20

### Patch Changes

- Updated dependencies [6d4cf3e]
  - @milaboratories/pl-model-common@1.3.13

## 1.2.19

### Patch Changes

- da1e029: add isolatedModules true to the root tsonfig
- Updated dependencies [da1e029]
  - @milaboratories/pl-model-common@1.3.12
  - @milaboratories/computable@2.1.5
  - @milaboratories/pl-client@2.4.13
  - @milaboratories/pl-tree@1.3.10
  - @milaboratories/ts-helpers@1.0.25

## 1.2.18

### Patch Changes

- Updated dependencies [1a71473]
  - @milaboratories/pl-tree@1.3.9

## 1.2.17

### Patch Changes

- 0f3f25f: fallback "types", "main" and "module" in package.json
- Updated dependencies [0f3f25f]
  - @milaboratories/computable@2.1.4
  - @milaboratories/ts-helpers@1.0.24
  - @milaboratories/pl-client@2.4.12
  - @milaboratories/pl-model-common@1.3.11
  - @milaboratories/pl-tree@1.3.8

## 1.2.16

### Patch Changes

- 244e3dc: Migration to vite-based build & downgrading lib packages to commonjs package.json type
- Updated dependencies [244e3dc]
  - @milaboratories/computable@2.1.3
  - @milaboratories/ts-helpers@1.0.23
  - @milaboratories/pl-client@2.4.11
  - @milaboratories/pl-model-common@1.3.10
  - @milaboratories/pl-tree@1.3.7
