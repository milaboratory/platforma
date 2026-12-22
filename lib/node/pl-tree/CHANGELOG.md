# @milaboratories/pl-tree

## 1.19.0

### Minor Changes

- 2ac5e45: The project list, and the folder listing built from it, report the statuses of each project's blocks: `ProjectListEntry.blocksStatuses` counts the blocks whose production results are still running and those that failed, by the rule the project overview uses. The list tree reaches one level further, to each block's production results and nothing under them, and only on a backend that polls trees by delta (`treeChangedSince:v2`), where a finished result leaves the poll. Elsewhere `blocksStatuses` is absent and the tree is unchanged. `MiddleLayer.projectListTracksBlocksStatuses` tells which. A running block does not make the list unstable, so a reader waiting for a stable list still gets one.

  `PlTreeNodeAccessor.getIsReadyOrError` takes `stableIfNotReady`: a reader that reports readiness itself reads a resource still being computed without making its computable unstable.

  Field reads take `stableIfNotResolved`: a field that exists but holds neither a value nor an error yet does not make the computable unstable. The project list reads a block's production results with it, since a run in progress leaves its context field unresolved.

## 1.18.22

### Patch Changes

- @milaboratories/pl-client@3.29.1
- @milaboratories/pl-errors@1.5.9

## 1.18.21

### Patch Changes

- Updated dependencies [8235be7]
  - @milaboratories/pl-client@3.29.0
  - @milaboratories/pl-errors@1.5.8

## 1.18.20

### Patch Changes

- @milaboratories/pl-client@3.28.9
- @milaboratories/pl-errors@1.5.7

## 1.18.19

### Patch Changes

- @milaboratories/pl-client@3.28.8
- @milaboratories/pl-errors@1.5.6

## 1.18.18

### Patch Changes

- Updated dependencies [3232c73]
  - @milaboratories/computable@2.9.11
  - @milaboratories/ts-helpers@1.9.2
  - @milaboratories/pl-client@3.28.7
  - @milaboratories/pl-errors@1.5.5

## 1.18.17

### Patch Changes

- Updated dependencies [2fa2d1f]
  - @milaboratories/pl-client@3.28.6
  - @milaboratories/pl-errors@1.5.4

## 1.18.16

### Patch Changes

- @milaboratories/pl-client@3.28.5
- @milaboratories/pl-errors@1.5.3

## 1.18.15

### Patch Changes

- Updated dependencies [6ed24dc]
  - @milaboratories/pl-client@3.28.4
  - @milaboratories/pl-errors@1.5.2

## 1.18.14

### Patch Changes

- Updated dependencies [337792c]
  - @milaboratories/pl-client@3.28.3
  - @milaboratories/computable@2.9.10
  - @milaboratories/pl-errors@1.5.1
  - @milaboratories/ts-helpers@1.9.1

## 1.18.13

### Patch Changes

- Updated dependencies [d71bf58]
  - @milaboratories/pl-errors@1.5.0

## 1.18.12

### Patch Changes

- @milaboratories/pl-client@3.28.2
- @milaboratories/pl-errors@1.4.73

## 1.18.11

### Patch Changes

- @milaboratories/pl-client@3.28.1
- @milaboratories/pl-errors@1.4.72

## 1.18.10

### Patch Changes

- Updated dependencies [2bcfded]
  - @milaboratories/pl-client@3.28.0
  - @milaboratories/pl-errors@1.4.71

## 1.18.9

### Patch Changes

- @milaboratories/pl-client@3.27.2
- @milaboratories/pl-errors@1.4.70

## 1.18.8

### Patch Changes

- @milaboratories/pl-client@3.27.1
- @milaboratories/pl-errors@1.4.69

## 1.18.7

### Patch Changes

- Updated dependencies [30071dc]
  - @milaboratories/pl-client@3.27.0
  - @milaboratories/pl-errors@1.4.68

## 1.18.6

### Patch Changes

- Updated dependencies [c1869c8]
  - @milaboratories/pl-client@3.26.1
  - @milaboratories/pl-errors@1.4.67

## 1.18.5

### Patch Changes

- Updated dependencies [8cc6580]
  - @milaboratories/pl-client@3.26.0
  - @milaboratories/pl-errors@1.4.66

## 1.18.4

### Patch Changes

- Updated dependencies [fda52f0]
  - @milaboratories/pl-client@3.25.0
  - @milaboratories/pl-errors@1.4.65

## 1.18.3

### Patch Changes

- Updated dependencies [41cdddf]
  - @milaboratories/pl-client@3.24.0
  - @milaboratories/pl-errors@1.4.64

## 1.18.2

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
  - @milaboratories/pl-errors@1.4.63

## 1.18.1

### Patch Changes

- @milaboratories/pl-client@3.22.2
- @milaboratories/pl-errors@1.4.62

## 1.18.0

### Minor Changes

- 9aea514: `Project.watchBlockStatus()` folds a block's action-context tree into a live `BlockStatusSummary`, with the run's jobs counted per state as the backend reports it, one computable per context so a report re-reads only its own context, and the project tree prunes the action-context fields. `PlTreeNodeAccessor` gains `listKeyValuesAsString(prefix)` and `listFields()`.

### Patch Changes

- Updated dependencies [9aea514]
  - @milaboratories/pl-client@3.22.1
  - @milaboratories/pl-errors@1.4.61

## 1.17.2

### Patch Changes

- b278e85: Build on windows, iter 1. Technical release
- Updated dependencies [efac5cc]
- Updated dependencies [b278e85]
  - @milaboratories/pl-client@3.22.0
  - @milaboratories/computable@2.9.10
  - @milaboratories/ts-helpers@1.9.1
  - @milaboratories/pl-errors@1.4.60

## 1.17.1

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

- Updated dependencies [5adb3c8]
- Updated dependencies [f08961f]
- Updated dependencies [0692c00]
  - @milaboratories/pl-client@3.21.1
  - @milaboratories/pl-errors@1.4.59

## 1.17.0

### Minor Changes

- f7d4c98: Expose the canonical id of a resource as `BasicResourceData.canonicalId`, and pin with a regression test that a committed pure resource reports a non-empty one.

### Patch Changes

- Updated dependencies [f7d4c98]
  - @milaboratories/pl-client@3.21.0
  - @milaboratories/pl-errors@1.4.58

## 1.16.9

### Patch Changes

- Updated dependencies [9089e12]
  - @milaboratories/pl-client@3.20.0
  - @milaboratories/pl-errors@1.4.57

## 1.16.8

### Patch Changes

- @milaboratories/pl-client@3.19.4
- @milaboratories/pl-errors@1.4.56

## 1.16.7

### Patch Changes

- @milaboratories/pl-client@3.19.3
- @milaboratories/pl-errors@1.4.55

## 1.16.6

### Patch Changes

- 4cc1e4e: Require Node 24 (`engines.node` `>=24`).
- Updated dependencies [91af6ad]
- Updated dependencies [4cc1e4e]
- Updated dependencies [615bd8c]
  - @milaboratories/computable@2.9.9
  - @milaboratories/pl-client@3.19.2
  - @milaboratories/ts-helpers@1.9.0
  - @milaboratories/pl-errors@1.4.54

## 1.16.5

### Patch Changes

- @milaboratories/pl-client@3.19.1
- @milaboratories/pl-errors@1.4.53

## 1.16.4

### Patch Changes

- Updated dependencies [7d9925e]
  - @milaboratories/pl-client@3.19.0
  - @milaboratories/pl-errors@1.4.52

## 1.16.3

### Patch Changes

- @milaboratories/pl-client@3.18.2
- @milaboratories/pl-errors@1.4.51

## 1.16.2

### Patch Changes

- 41f0c56: A signature refused inside a transaction is now recognized whether the backend answers it with PERMISSION_DENIED or, as older backends do, UNAUTHENTICATED:

  - `isPermissionDenied` matches the status of a failed transaction (`PlError`), as `isUnauthenticated` already did.
  - A tree of shared roots re-discovers its roots and retries when a poll is refused with either code, for example after a re-login, when every signature from the earlier session stops verifying.
  - A queued streaming request that a failed transaction closes now fails with the transaction's error instead of an internal placeholder, so a reader can classify why it failed. The tree's re-discovery depended on this and did not always run.

- Updated dependencies [41f0c56]
  - @milaboratories/pl-client@3.18.1
  - @milaboratories/pl-errors@1.4.50

## 1.16.1

### Patch Changes

- Updated dependencies [f4567dd]
  - @milaboratories/pl-client@3.18.0
  - @milaboratories/pl-errors@1.4.49

## 1.16.0

### Minor Changes

- 90073ff: pl-tree defect fixes: readers are notified when a resource becomes final, when a lock changes,
  when a required field appears and when a Dynamic or MTW field comes back under another type;
  any error while applying an update invalidates the mirror and raises `TreeStateUpdateError`, so
  the synchronization loop rebuilds it, and consecutive rebuilds back off from 100 ms to 5 s; a
  deleted root leaves the tree (new `rootsNeverFinal` option to existence-check roots the
  predicate calls final too); a dynamic field removal re-evaluates finality; `listDynamicFields`
  excludes Service fields (visible to blocks); the backend `final` flag follows updates; common
  traversal options reach `getField`; data getters and `getKeyValueAsJson` enforce the usage
  guard. Also: an unresolved or absent field of a final resource reads as stable; invalidation
  re-runs readers waiting for a resource the tree does not hold; `terminate()` rejects pending
  `refreshState()` calls; the streaming loader passes the backend `final` flag through as sent,
  whether or not the traversal stopped at the resource.

  pl-client: for a non-errored StreamManager whose field list lacks `stream` or `downloadable`, or
  has `stream` still empty, the finality predicate returns false and does not throw.

### Patch Changes

- c539b39: Delta resolution rounds start with a shallow walk: round n of a poll uses
  `unconditionalDepth = min(2^(n-1), 32)` (1, 2, 4, 8, 16, 32, 32, …), so a poll does not re-send
  up to 32 levels of subtree the mirror already holds under deduplicated outputs.
- Updated dependencies [90073ff]
  - @milaboratories/pl-client@3.17.7
  - @milaboratories/pl-errors@1.4.48

## 1.15.7

### Patch Changes

- fd9f892: Comment and test skip-message wording for the `treeChangedSince:v2` gate. No behaviour change.
- Updated dependencies [fd9f892]
  - @milaboratories/pl-client@3.17.6
  - @milaboratories/pl-errors@1.4.47

## 1.15.6

### Patch Changes

- 9c97fb0: Gate delta tree sync on `treeChangedSince:v2`. v1 backends emit body-less unchanged frames the client misreads as stop markers, flooding the log; until a backend advertises v2 the tree falls back to backend-streaming.
- Updated dependencies [9c97fb0]
  - @milaboratories/pl-client@3.17.5
  - @milaboratories/pl-errors@1.4.46

## 1.15.5

### Patch Changes

- Updated dependencies [7b19fcc]
  - @milaboratories/pl-client@3.17.4
  - @milaboratories/pl-errors@1.4.45

## 1.15.4

### Patch Changes

- @milaboratories/pl-client@3.17.3
- @milaboratories/pl-errors@1.4.44

## 1.15.3

### Patch Changes

- @milaboratories/pl-client@3.17.2
- @milaboratories/pl-errors@1.4.43

## 1.15.2

### Patch Changes

- Updated dependencies [a8e1308]
  - @milaboratories/pl-client@3.17.1
  - @milaboratories/pl-errors@1.4.42
  - @milaboratories/computable@2.9.8
  - @milaboratories/ts-helpers@1.8.6

## 1.15.1

### Patch Changes

- 6cfda51: Make `PlTreeState.updateFromResourceData` 11% faster on a steady tree-sync poll and 23% faster on a first load, mainly by walking stored fields and kv entries in lockstep with the incoming ones instead of hashing every freshly decoded name.
- 6310b85: Fix a `RangeError: Maximum call stack size exceeded` in `loadTreeStateViaResourceTree` when a stop-marker follow-up round returns a very large number of resources, which left the synchronized tree permanently failing on every poll.

## 1.15.0

### Minor Changes

- 3e33e3c: Add the `backend-delta` tree loading algorithm: it hands the backend the change token its
  transaction was opened at and takes only the resources that changed since, resolving
  references a delta pointed at but did not carry. Requires the `treeChangedSince:v1` backend
  capability. `TreeLoadingRequest` gains the required members `roots` and `knownResources`, and
  an optional `changedSinceToken`.
- 4068d5c: `auto` now resolves to `backend-delta` whenever the backend advertises
  `treeChangedSince:v1`, falling back to `backend-streaming` and then `client-bfs`. This
  changes which algorithm an existing caller gets, without any change on their side.
  `MI_TREE_TRAVERSAL` accepts `backend-delta` too.

### Patch Changes

- 37707e3: Resolve the tree loading algorithm once, when a synchronized tree is created, instead of on
  every poll. `resolveTreeLoadingAlgorithm` holds the `auto` rule and the fallbacks for a
  preference the backend cannot serve; the tree logs the algorithm it will run and keeps it for
  its life.
- Updated dependencies [13aff26]
- Updated dependencies [ddc7746]
  - @milaboratories/pl-client@3.17.0
  - @milaboratories/pl-errors@1.4.41

## 1.14.4

### Patch Changes

- @milaboratories/pl-client@3.16.2
- @milaboratories/pl-errors@1.4.40

## 1.14.3

### Patch Changes

- Updated dependencies [0aa8615]
  - @milaboratories/pl-client@3.16.1
  - @milaboratories/pl-errors@1.4.39

## 1.14.2

### Patch Changes

- Updated dependencies [5c588be]
  - @milaboratories/pl-client@3.16.0
  - @milaboratories/pl-errors@1.4.38

## 1.14.1

### Patch Changes

- Updated dependencies [fd0ae2c]
  - @milaboratories/pl-client@3.15.0
  - @milaboratories/pl-errors@1.4.37

## 1.14.0

### Minor Changes

- 0634133: Snapshot codec for persisting a tree mirror to disk, plus capture and restore. Bodies are stored against global ids with signatures in a side table, so a snapshot survives the signatures it was taken with.
- 68f19fa: Persist project tree mirrors to disk and restore them on open, so reopening a project transfers what changed rather than the whole tree. On by default, with a kill switch in `treeSnapshotOps`.

## 1.13.7

### Patch Changes

- @milaboratories/pl-client@3.14.7
- @milaboratories/computable@2.9.8
- @milaboratories/pl-errors@1.4.36
- @milaboratories/ts-helpers@1.8.6

## 1.13.6

### Patch Changes

- b68715e: Pace shared-seed root discovery by wall clock rather than by a count of refresh iterations, so share-discovery latency no longer drifts with the refresh cadence.
- 5a9bb41: Back off the tree-sync poll interval when a cycle reports no changes, up to a 5s ceiling, instead of re-polling an idle tree at full rate. Any change, or an observer asking for fresh state, resets it immediately.
- fa18a18: Scale the tree-sync poll interval to the client's measured RTT instead of polling at a fixed interval regardless of link latency. Also exposes `PlClient.rttEstimateMs`. The configured interval remains the lower bound, so fast links are unaffected, and the derived floor is capped at 30s.
- Updated dependencies [a666e0d]
- Updated dependencies [1a17259]
- Updated dependencies [00a46f7]
- Updated dependencies [fa18a18]
  - @milaboratories/pl-client@3.14.6
  - @milaboratories/pl-errors@1.4.35

## 1.13.5

### Patch Changes

- Updated dependencies [8f77fbc]
  - @milaboratories/pl-client@3.14.5
  - @milaboratories/pl-errors@1.4.34

## 1.13.4

### Patch Changes

- 0470476: Instrument tree-sync stats (MI_LOG_TREE_STAT) for full introspection: cross-cycle duplication (new/changed/unchanged resources, wasted downlink bytes, stable-metadata re-streams), per-path detail (streaming rounds/frames/stop-markers, BFS requests and not-found), and a breakdown of what changed each cycle (fields, kv, ready, locks, finalization). The resourceTree stop-marker follow-up now loops until every stop-marker seed is resolved (deduping fetched ids), so deep trees fully load instead of leaving referenced resources as orphans. KV additions, modifications, and deletions now mark the resource changed, so they bump dataVersion, re-evaluate finality, and are counted correctly.

## 1.13.3

### Patch Changes

- @milaboratories/pl-client@3.14.4
- @milaboratories/pl-errors@1.4.33

## 1.13.2

### Patch Changes

- 27600c3: Escape including label columns for non primary columns
- Updated dependencies [27600c3]
  - @milaboratories/computable@2.9.8
  - @milaboratories/ts-helpers@1.8.6
  - @milaboratories/pl-client@3.14.3
  - @milaboratories/pl-errors@1.4.32

## 1.13.1

### Patch Changes

- @milaboratories/ts-helpers@1.8.5
- @milaboratories/pl-client@3.14.2
- @milaboratories/computable@2.9.7
- @milaboratories/pl-errors@1.4.31

## 1.13.0

### Minor Changes

- 881d6ba: ColumnLazy / ColumnsCollection API that bring new way to work with columns in model part

### Patch Changes

- @milaboratories/pl-client@3.14.1
- @milaboratories/pl-errors@1.4.30

## 1.12.19

### Patch Changes

- Updated dependencies [dbe7fdb]
  - @milaboratories/pl-client@3.14.0
  - @milaboratories/pl-errors@1.4.29

## 1.12.18

### Patch Changes

- @milaboratories/ts-helpers@1.8.4
- @milaboratories/pl-client@3.13.2
- @milaboratories/computable@2.9.6
- @milaboratories/pl-errors@1.4.28

## 1.12.17

### Patch Changes

- effca5f: Fix connecting to old backends that lack the sharing RPCs (MILAB-2668).

  pl-tree: shared-type-seed discovery in `SynchronizedTreeState` now treats an unimplemented `ListUserResources` route as "no shared resources" instead of letting the error propagate. On old backends the throw escaped `MiddleLayer.init` and failed the whole connection; discovery-backed features stay capability-gated in the UI, so an empty set is the correct degradation.

  pl-client: `isUnimplementedError` now also recognizes the "no route found" gRPC routing error (which carries no `UNIMPLEMENTED` code), so callers can detect a missing RPC on old backends.

- Updated dependencies [effca5f]
  - @milaboratories/pl-client@3.13.1
  - @milaboratories/pl-errors@1.4.27

## 1.12.16

### Patch Changes

- Updated dependencies [ffa04e7]
  - @milaboratories/pl-client@3.13.0
  - @milaboratories/pl-errors@1.4.26

## 1.12.15

### Patch Changes

- 3df748f: Project sharing (Copy & Share). The middle layer can share a copy of a project with named recipients or with everybody on the server, and recipients accept/reject pending shares into their own project list (cross-color attach). Re-sharing a project supersedes the donor's prior share of that same project: an everyone-share replaces the previous everyone-share, and a targeted share pulls each named recipient out of any earlier share of that project, deleting it if no recipients remain.

  - `pl-middle-layer`: sharing model + mutators and the `MiddleLayer` API — `shareProjects`, `acceptShare`, `rejectShare`, `revokeShare`, reactive `pendingShares` / `outgoingShares`; branded `ShareId`; 14-day outbox cleanup for targeted shares; the donor's own login and own pending shares are filtered out of the relevant views.
  - `pl-client`: `PlTransaction.revokeAccess` (revoke a single recipient's grant), `UserResources.listUsers`, and `listGrants`; regenerated gRPC bindings.
  - `pl-tree`: multi-root `SynchronizedTreeState` with `{kind:'shared'}` shared-resource discovery seeds, used for pending-share discovery. Discovery trees self-heal when a discovered grant is revoked/expired instead of failing the whole poll.
  - `pl-model-common`: register `SharingOutbox` / `SharingState` / `SharedEnvelope` resource type names.

  Revoking a share no longer disconnects the client: a per-resource signature failure (revoked grant) is distinguished from a dead session at the transport layer, so it no longer triggers a session reset. `revokeShare` is idempotent.

- Updated dependencies [3df748f]
  - @milaboratories/pl-client@3.12.1
  - @milaboratories/pl-errors@1.4.25

## 1.12.14

### Patch Changes

- Updated dependencies [528f66d]
  - @milaboratories/pl-client@3.12.0
  - @milaboratories/pl-errors@1.4.24

## 1.12.13

### Patch Changes

- @milaboratories/pl-client@3.11.5
- @milaboratories/pl-errors@1.4.23

## 1.12.12

### Patch Changes

- @milaboratories/pl-client@3.11.4
- @milaboratories/pl-errors@1.4.22

## 1.12.11

### Patch Changes

- Updated dependencies [8cbe874]
  - @milaboratories/ts-helpers@1.8.3
  - @milaboratories/computable@2.9.5
  - @milaboratories/pl-client@3.11.3
  - @milaboratories/pl-errors@1.4.21

## 1.12.10

### Patch Changes

- @milaboratories/pl-client@3.11.2
- @milaboratories/pl-errors@1.4.20

## 1.12.9

### Patch Changes

- @milaboratories/pl-client@3.11.1
- @milaboratories/pl-errors@1.4.19

## 1.12.8

### Patch Changes

- Updated dependencies [e61785b]
  - @milaboratories/pl-client@3.11.0
  - @milaboratories/pl-errors@1.4.18

## 1.12.7

### Patch Changes

- @milaboratories/pl-client@3.10.2
- @milaboratories/pl-errors@1.4.17

## 1.12.6

### Patch Changes

- @milaboratories/pl-client@3.10.1
- @milaboratories/pl-errors@1.4.16

## 1.12.5

### Patch Changes

- Updated dependencies [0a3af02]
  - @milaboratories/pl-client@3.10.0
  - @milaboratories/pl-errors@1.4.15

## 1.12.4

### Patch Changes

- Updated dependencies [0c317f5]
  - @milaboratories/pl-client@3.9.2
  - @milaboratories/pl-errors@1.4.14

## 1.12.3

### Patch Changes

- Updated dependencies [a0a909c]
  - @milaboratories/pl-client@3.9.1
  - @milaboratories/pl-errors@1.4.13

## 1.12.2

### Patch Changes

- Updated dependencies [0ce161f]
  - @milaboratories/pl-client@3.9.0
  - @milaboratories/pl-errors@1.4.12

## 1.12.1

### Patch Changes

- af6f1c0: project with errors could not open
- Updated dependencies [af6f1c0]
  - @milaboratories/pl-client@3.8.1
  - @milaboratories/pl-errors@1.4.11

## 1.12.0

### Minor Changes

- c097727: Support auth:v2 authentication flow

### Patch Changes

- Updated dependencies [c097727]
  - @milaboratories/pl-client@3.8.0
  - @milaboratories/pl-errors@1.4.10

## 1.11.2

### Patch Changes

- Updated dependencies [030e8c2]
  - @milaboratories/pl-client@3.7.0
  - @milaboratories/pl-errors@1.4.9

## 1.11.1

### Patch Changes

- Updated dependencies [6066082]
  - @milaboratories/pl-client@3.6.0
  - @milaboratories/computable@2.9.4
  - @milaboratories/pl-errors@1.4.8
  - @milaboratories/ts-helpers@1.8.2

## 1.11.0

### Minor Changes

- b1ea44e: optimize resource tree updates

### Patch Changes

- Updated dependencies [b1ea44e]
  - @milaboratories/pl-client@3.5.0
  - @milaboratories/pl-errors@1.4.7

## 1.10.6

### Patch Changes

- @milaboratories/pl-client@3.4.2
- @milaboratories/pl-errors@1.4.6

## 1.10.5

### Patch Changes

- Updated dependencies [bcf1107]
  - @milaboratories/pl-client@3.4.1
  - @milaboratories/pl-errors@1.4.5

## 1.10.4

### Patch Changes

- Updated dependencies [e65c3b9]
  - @milaboratories/pl-client@3.4.0
  - @milaboratories/pl-errors@1.4.4

## 1.10.3

### Patch Changes

- @milaboratories/pl-client@3.3.3
- @milaboratories/pl-errors@1.4.3

## 1.10.2

### Patch Changes

- @milaboratories/ts-helpers@1.8.2
- @milaboratories/pl-client@3.3.2
- @milaboratories/computable@2.9.4
- @milaboratories/pl-errors@1.4.2

## 1.10.1

### Patch Changes

- @milaboratories/pl-client@3.3.1
- @milaboratories/pl-errors@1.4.1

## 1.10.0

### Minor Changes

- 72a9e61: Support signatures tracking and strict security mode of backend

### Patch Changes

- Updated dependencies [72a9e61]
  - @milaboratories/pl-client@3.3.0
  - @milaboratories/pl-errors@1.4.0
  - @milaboratories/computable@2.9.3
  - @milaboratories/ts-helpers@1.8.1

## 1.9.23

### Patch Changes

- @milaboratories/pl-client@3.2.5
- @milaboratories/pl-errors@1.3.13

## 1.9.22

### Patch Changes

- @milaboratories/pl-client@3.2.4
- @milaboratories/pl-errors@1.3.12

## 1.9.21

### Patch Changes

- @milaboratories/pl-client@3.2.3
- @milaboratories/pl-errors@1.3.11

## 1.9.20

### Patch Changes

- f28bb32: mark node libs with type: module annotation in package.json
- Updated dependencies [f28bb32]
  - @milaboratories/computable@2.9.3
  - @milaboratories/pl-errors@1.3.10
  - @milaboratories/pl-client@3.2.2

## 1.9.19

### Patch Changes

- @milaboratories/pl-client@3.2.1
- @milaboratories/pl-errors@1.3.9

## 1.9.18

### Patch Changes

- Updated dependencies [58a28bc]
  - @milaboratories/pl-client@3.2.0
  - @milaboratories/pl-errors@1.3.8

## 1.9.17

### Patch Changes

- @milaboratories/pl-client@3.1.8
- @milaboratories/pl-errors@1.3.7

## 1.9.16

### Patch Changes

- @milaboratories/pl-client@3.1.7
- @milaboratories/pl-errors@1.3.6

## 1.9.15

### Patch Changes

- @milaboratories/pl-client@3.1.6
- @milaboratories/pl-errors@1.3.5

## 1.9.14

### Patch Changes

- @milaboratories/pl-client@3.1.5
- @milaboratories/pl-errors@1.3.4

## 1.9.13

### Patch Changes

- @milaboratories/pl-client@3.1.4
- @milaboratories/pl-errors@1.3.3

## 1.9.12

### Patch Changes

- @milaboratories/pl-client@3.1.3
- @milaboratories/pl-errors@1.3.2

## 1.9.11

### Patch Changes

- @milaboratories/pl-client@3.1.2
- @milaboratories/pl-errors@1.3.1

## 1.9.10

### Patch Changes

- Updated dependencies [9942557]
  - @milaboratories/pl-errors@1.3.0

## 1.9.9

### Patch Changes

- @milaboratories/pl-client@3.1.1
- @milaboratories/pl-errors@1.2.8

## 1.9.8

### Patch Changes

- Updated dependencies [96b0516]
  - @milaboratories/pl-client@3.1.0
  - @milaboratories/pl-errors@1.2.7

## 1.9.7

### Patch Changes

- Updated dependencies [de415f7]
  - @milaboratories/pl-client@3.0.0
  - @milaboratories/pl-errors@1.2.6

## 1.9.6

### Patch Changes

- Updated dependencies [6dc9e0d]
  - @milaboratories/ts-helpers@1.8.1
  - @milaboratories/computable@2.9.2
  - @milaboratories/pl-client@2.18.5
  - @milaboratories/pl-errors@1.2.5

## 1.9.5

### Patch Changes

- @milaboratories/pl-client@2.18.4
- @milaboratories/pl-errors@1.2.4

## 1.9.4

### Patch Changes

- Updated dependencies [74a2ffa]
  - @milaboratories/ts-helpers@1.8.0
  - @milaboratories/pl-client@2.18.3
  - @milaboratories/computable@2.9.1
  - @milaboratories/pl-errors@1.2.3

## 1.9.3

### Patch Changes

- @milaboratories/pl-client@2.18.2
- @milaboratories/pl-errors@1.2.2

## 1.9.2

### Patch Changes

- @milaboratories/pl-client@2.18.1
- @milaboratories/pl-errors@1.2.1

## 1.9.1

### Patch Changes

- Updated dependencies [6078a1d]
  - @milaboratories/computable@2.9.0

## 1.9.0

### Minor Changes

- d59f5fe: New collection columns implementation

### Patch Changes

- Updated dependencies [d59f5fe]
  - @milaboratories/pl-client@2.18.0
  - @milaboratories/pl-errors@1.2.0

## 1.8.52

### Patch Changes

- @milaboratories/pl-client@2.17.12
- @milaboratories/pl-errors@1.1.74

## 1.8.51

### Patch Changes

- @milaboratories/pl-client@2.17.11
- @milaboratories/pl-errors@1.1.73

## 1.8.50

### Patch Changes

- @milaboratories/pl-client@2.17.10
- @milaboratories/pl-errors@1.1.72

## 1.8.49

### Patch Changes

- c19a02b: Fixes for problems Claude discovered
- Updated dependencies [c19a02b]
  - @milaboratories/pl-client@2.17.9
  - @milaboratories/pl-errors@1.1.71

## 1.8.48

### Patch Changes

- 79156bc: fix dense axis
- Updated dependencies [79156bc]
  - @milaboratories/computable@2.8.6
  - @milaboratories/pl-client@2.17.8
  - @milaboratories/pl-errors@1.1.70
  - @milaboratories/ts-helpers@1.7.3

## 1.8.47

### Patch Changes

- 0da9f54: Revert to using deque instead of array

## 1.8.46

### Patch Changes

- c498d1b: Fix OOM crash when opening large projects by limiting concurrent gRPC fetches during tree loading. Warn on resources with excessive field count.

## 1.8.45

### Patch Changes

- @milaboratories/pl-client@2.17.7
- @milaboratories/pl-errors@1.1.69

## 1.8.44

### Patch Changes

- @milaboratories/pl-client@2.17.6
- @milaboratories/pl-errors@1.1.68

## 1.8.43

### Patch Changes

- @milaboratories/pl-client@2.17.5
- @milaboratories/pl-errors@1.1.67

## 1.8.42

### Patch Changes

- @milaboratories/pl-client@2.17.4
- @milaboratories/pl-errors@1.1.66

## 1.8.41

### Patch Changes

- @milaboratories/pl-client@2.17.3
- @milaboratories/pl-errors@1.1.65

## 1.8.40

### Patch Changes

- @milaboratories/pl-client@2.17.2
- @milaboratories/pl-errors@1.1.64

## 1.8.39

### Patch Changes

- @milaboratories/computable@2.8.5
- @milaboratories/pl-client@2.17.1
- @milaboratories/pl-errors@1.1.63
- @milaboratories/ts-helpers@1.7.2

## 1.8.38

### Patch Changes

- Updated dependencies [f37108b]
  - @milaboratories/pl-client@2.17.0
  - @milaboratories/pl-errors@1.1.62

## 1.8.37

### Patch Changes

- c620234: remove unused packages
- Updated dependencies [c620234]
  - @milaboratories/computable@2.8.5
  - @milaboratories/pl-client@2.16.29
  - @milaboratories/pl-errors@1.1.61
  - @milaboratories/ts-helpers@1.7.2

## 1.8.36

### Patch Changes

- a6ea24f: silent ci tests
- Updated dependencies [a6ea24f]
  - @milaboratories/pl-error-like@1.12.7
  - @milaboratories/computable@2.8.4
  - @milaboratories/pl-client@2.16.28
  - @milaboratories/pl-errors@1.1.60
  - @milaboratories/ts-helpers@1.7.2

## 1.8.35

### Patch Changes

- f89a883: full integration oxc
- Updated dependencies [f89a883]
  - @milaboratories/pl-error-like@1.12.6
  - @milaboratories/computable@2.8.3
  - @milaboratories/ts-helpers@1.7.1
  - @milaboratories/pl-client@2.16.27
  - @milaboratories/pl-errors@1.1.59

## 1.8.34

### Patch Changes

- @milaboratories/pl-client@2.16.26
- @milaboratories/pl-errors@1.1.58

## 1.8.33

### Patch Changes

- @milaboratories/pl-client@2.16.25
- @milaboratories/pl-errors@1.1.57

## 1.8.32

### Patch Changes

- @milaboratories/pl-client@2.16.24
- @milaboratories/pl-errors@1.1.56

## 1.8.31

### Patch Changes

- Updated dependencies [a267fe8]
  - @milaboratories/ts-helpers@1.7.0
  - @milaboratories/computable@2.8.2
  - @milaboratories/pl-client@2.16.23
  - @milaboratories/pl-errors@1.1.55

## 1.8.30

### Patch Changes

- Updated dependencies [0044f7f]
  - @milaboratories/pl-client@2.16.22
  - @milaboratories/pl-errors@1.1.54

## 1.8.29

### Patch Changes

- Updated dependencies [1694d1a]
  - @milaboratories/ts-helpers@1.6.0
  - @milaboratories/computable@2.8.1
  - @milaboratories/pl-client@2.16.21
  - @milaboratories/pl-errors@1.1.53

## 1.8.28

### Patch Changes

- Updated dependencies [fc75a16]
  - @milaboratories/computable@2.8.0
  - @milaboratories/pl-client@2.16.20
  - @milaboratories/pl-errors@1.1.52

## 1.8.27

### Patch Changes

- @milaboratories/pl-client@2.16.19
- @milaboratories/pl-errors@1.1.51

## 1.8.26

### Patch Changes

- Updated dependencies [edbbd2e]
  - @milaboratories/pl-client@2.16.18
  - @milaboratories/pl-errors@1.1.50

## 1.8.25

### Patch Changes

- Updated dependencies [2762d16]
  - @milaboratories/pl-client@2.16.17
  - @milaboratories/pl-errors@1.1.49

## 1.8.24

### Patch Changes

- Updated dependencies [2dc3476]
  - @milaboratories/pl-client@2.16.16
  - @milaboratories/pl-errors@1.1.48

## 1.8.23

### Patch Changes

- Updated dependencies [4fceb9d]
  - @milaboratories/pl-client@2.16.15
  - @milaboratories/pl-errors@1.1.47

## 1.8.22

### Patch Changes

- Updated dependencies [bf86c9c]
  - @milaboratories/computable@2.7.5

## 1.8.21

### Patch Changes

- Updated dependencies [6b35c32]
  - @milaboratories/pl-client@2.16.14
  - @milaboratories/pl-errors@1.1.46

## 1.8.20

### Patch Changes

- @milaboratories/pl-client@2.16.13
- @milaboratories/pl-errors@1.1.45

## 1.8.19

### Patch Changes

- Updated dependencies [ebc6664]
  - @milaboratories/pl-client@2.16.12
  - @milaboratories/pl-errors@1.1.44

## 1.8.18

### Patch Changes

- Updated dependencies [ba792d4]
  - @milaboratories/pl-client@2.16.11
  - @milaboratories/pl-errors@1.1.43

## 1.8.17

### Patch Changes

- @milaboratories/pl-client@2.16.10
- @milaboratories/pl-errors@1.1.42

## 1.8.16

### Patch Changes

- @milaboratories/pl-client@2.16.9
- @milaboratories/pl-errors@1.1.41

## 1.8.15

### Patch Changes

- @milaboratories/pl-client@2.16.8
- @milaboratories/pl-errors@1.1.40

## 1.8.14

### Patch Changes

- @milaboratories/pl-client@2.16.7
- @milaboratories/pl-errors@1.1.39

## 1.8.13

### Patch Changes

- Updated dependencies [8996bed]
  - @milaboratories/ts-helpers@1.5.4
  - @milaboratories/computable@2.7.4
  - @milaboratories/pl-client@2.16.6
  - @milaboratories/pl-errors@1.1.38

## 1.8.12

### Patch Changes

- Updated dependencies [6af87a6]
  - @milaboratories/ts-helpers@1.5.3
  - @milaboratories/computable@2.7.3
  - @milaboratories/pl-client@2.16.5
  - @milaboratories/pl-errors@1.1.37

## 1.8.11

### Patch Changes

- Updated dependencies [c3ce3ce]
  - @milaboratories/pl-client@2.16.4
  - @milaboratories/pl-errors@1.1.36

## 1.8.10

### Patch Changes

- Updated dependencies [55b218b]
  - @milaboratories/ts-helpers@1.5.2
  - @milaboratories/computable@2.7.2
  - @milaboratories/pl-client@2.16.3
  - @milaboratories/pl-errors@1.1.35

## 1.8.9

### Patch Changes

- Updated dependencies [99be920]
  - @milaboratories/pl-client@2.16.2
  - @milaboratories/pl-errors@1.1.34

## 1.8.8

### Patch Changes

- @milaboratories/pl-client@2.16.1
- @milaboratories/pl-errors@1.1.33

## 1.8.7

### Patch Changes

- Updated dependencies [7af7faf]
  - @milaboratories/pl-client@2.16.0
  - @milaboratories/pl-errors@1.1.32

## 1.8.6

### Patch Changes

- @milaboratories/pl-client@2.15.1
- @milaboratories/pl-errors@1.1.31

## 1.8.5

### Patch Changes

- Updated dependencies [d5a8713]
  - @milaboratories/pl-client@2.15.0
  - @milaboratories/pl-errors@1.1.30

## 1.8.4

### Patch Changes

- Updated dependencies [a9517a8]
  - @milaboratories/pl-client@2.14.0
  - @milaboratories/pl-errors@1.1.29

## 1.8.3

### Patch Changes

- Updated dependencies [25c0fed]
  - @milaboratories/ts-helpers@1.5.1
  - @milaboratories/computable@2.7.1
  - @milaboratories/pl-client@2.13.3
  - @milaboratories/pl-errors@1.1.28

## 1.8.2

### Patch Changes

- @milaboratories/pl-client@2.13.2
- @milaboratories/pl-errors@1.1.27

## 1.8.1

### Patch Changes

- Updated dependencies [ee46338]
  - @milaboratories/pl-client@2.13.1
  - @milaboratories/pl-errors@1.1.26

## 1.8.0

### Minor Changes

- 916de57: node version bump

### Patch Changes

- Updated dependencies [916de57]
  - @milaboratories/computable@2.7.0
  - @milaboratories/ts-helpers@1.5.0
  - @milaboratories/pl-client@2.13.0
  - @milaboratories/pl-errors@1.1.25

## 1.7.13

### Patch Changes

- Updated dependencies [349375b]
  - @milaboratories/pl-client@2.12.2
  - @milaboratories/pl-errors@1.1.24

## 1.7.12

### Patch Changes

- Updated dependencies [0432c59]
  - @milaboratories/pl-client@2.12.1
  - @milaboratories/pl-errors@1.1.23

## 1.7.11

### Patch Changes

- Updated dependencies [fc0eb68]
  - @milaboratories/pl-client@2.12.0
  - @milaboratories/pl-errors@1.1.22

## 1.7.10

### Patch Changes

- Updated dependencies [3d9638e]
  - @milaboratories/computable@2.6.8
  - @milaboratories/ts-helpers@1.4.7
  - @milaboratories/pl-client@2.11.13
  - @milaboratories/pl-errors@1.1.21

## 1.7.9

### Patch Changes

- Updated dependencies [0ff2a1b]
  - @milaboratories/pl-error-like@1.12.5
  - @milaboratories/pl-errors@1.1.20
  - @milaboratories/computable@2.6.7

## 1.7.8

### Patch Changes

- Updated dependencies [10a5439]
  - @milaboratories/ts-helpers@1.4.6
  - @milaboratories/computable@2.6.6
  - @milaboratories/pl-client@2.11.12
  - @milaboratories/pl-errors@1.1.19

## 1.7.7

### Patch Changes

- b14b2fb: update dist builder
- Updated dependencies [b14b2fb]
  - @milaboratories/pl-error-like@1.12.4
  - @milaboratories/computable@2.6.5
  - @milaboratories/pl-client@2.11.10
  - @milaboratories/pl-errors@1.1.17
  - @milaboratories/ts-helpers@1.4.5

## 1.7.6

### Patch Changes

- 3f93434: Packages configuration normalization
- Updated dependencies [3f93434]
  - @milaboratories/pl-error-like@1.12.3
  - @milaboratories/computable@2.6.4
  - @milaboratories/ts-helpers@1.4.4
  - @milaboratories/pl-client@2.11.9
  - @milaboratories/pl-errors@1.1.16

## 1.7.5

### Patch Changes

- Updated dependencies [ff4a709]
  - @milaboratories/ts-helpers@1.4.3
  - @milaboratories/computable@2.6.3
  - @milaboratories/pl-client@2.11.6
  - @milaboratories/pl-errors@1.1.13

## 1.7.4

### Patch Changes

- Updated dependencies [188ee1e]
  - @milaboratories/ts-helpers@1.4.2
  - @milaboratories/computable@2.6.2
  - @milaboratories/pl-client@2.11.5
  - @milaboratories/pl-errors@1.1.12

## 1.7.3

### Patch Changes

- Updated dependencies [07b833e]
  - @milaboratories/computable@2.6.1

## 1.7.2

### Patch Changes

- Updated dependencies [54e22c2]
  - @milaboratories/pl-client@2.11.4
  - @milaboratories/pl-errors@1.1.11

## 1.7.1

### Patch Changes

- Updated dependencies [4666cae]
  - @milaboratories/pl-client@2.11.3
  - @milaboratories/pl-errors@1.1.10

## 1.7.0

### Minor Changes

- 3b46d33: - Reporting of change marker in computables provided by this module
  - Per key reporting of KV changes

### Patch Changes

- Updated dependencies [3b46d33]
  - @milaboratories/computable@2.6.0

## 1.6.12

### Patch Changes

- d60b0fe: Chore: fix linter errors

## 1.6.11

### Patch Changes

- 37800c5: Public tools packages
- Updated dependencies [37800c5]
  - @milaboratories/pl-error-like@1.12.2
  - @milaboratories/computable@2.5.1
  - @milaboratories/ts-helpers@1.4.1
  - @milaboratories/pl-client@2.11.2
  - @milaboratories/pl-errors@1.1.9

## 1.6.10

### Patch Changes

- Updated dependencies [3d34876]
  - @milaboratories/pl-client@2.11.1
  - @milaboratories/pl-errors@1.1.8

## 1.6.9

### Patch Changes

- Updated dependencies [c243d64]
- Updated dependencies [babb3eb]
- Updated dependencies [c7894c2]
- Updated dependencies [babb3eb]
  - @milaboratories/pl-client@2.11.0
  - @milaboratories/computable@2.5.0
  - @milaboratories/ts-helpers@1.4.0
  - @milaboratories/pl-errors@1.1.7

## 1.6.8

### Patch Changes

- Updated dependencies [49cf7ee]
  - @milaboratories/computable@2.4.12
  - @milaboratories/ts-helpers@1.3.3
  - @milaboratories/pl-client@2.10.2
  - @milaboratories/pl-errors@1.1.6

## 1.6.7

### Patch Changes

- Updated dependencies [f191f2a]
  - @milaboratories/ts-helpers@1.3.2
  - @milaboratories/computable@2.4.11
  - @milaboratories/pl-client@2.10.1
  - @milaboratories/pl-errors@1.1.5

## 1.6.6

### Patch Changes

- Updated dependencies [f7dedbe]
  - @milaboratories/pl-client@2.10.0
  - @milaboratories/pl-errors@1.1.4

## 1.6.5

### Patch Changes

- Updated dependencies [2d5ee55]
  - @milaboratories/pl-client@2.9.3
  - @milaboratories/pl-errors@1.1.3

## 1.6.4

### Patch Changes

- Updated dependencies [73b9f26]
  - @milaboratories/computable@2.4.10

## 1.6.3

### Patch Changes

- Updated dependencies [0f511ff]
  - @milaboratories/ts-helpers@1.3.1
  - @milaboratories/computable@2.4.9
  - @milaboratories/pl-client@2.9.2
  - @milaboratories/pl-errors@1.1.2

## 1.6.2

### Patch Changes

- Updated dependencies [ce87da7]
  - @milaboratories/ts-helpers@1.3.0
  - @milaboratories/computable@2.4.8
  - @milaboratories/pl-client@2.9.1
  - @milaboratories/pl-errors@1.1.1

## 1.6.1

### Patch Changes

- Updated dependencies [3cfc320]
  - @milaboratories/pl-errors@1.1.0

## 1.6.0

### Minor Changes

- 01a558e: getDataAsJson and getKeyValueAsJson now uses cachedDeserialize for json deserialization, effectively creating caching for deserialized values

### Patch Changes

- Updated dependencies [01a558e]
- Updated dependencies [01a558e]
  - @milaboratories/pl-client@2.9.0
  - @milaboratories/ts-helpers@1.2.0
  - @milaboratories/pl-errors@1.0.9
  - @milaboratories/computable@2.4.7

## 1.5.8

### Patch Changes

- Updated dependencies [5240867]
  - @milaboratories/ts-helpers@1.1.7
  - @milaboratories/computable@2.4.6
  - @milaboratories/pl-client@2.8.2
  - @milaboratories/pl-errors@1.0.8

## 1.5.7

### Patch Changes

- Updated dependencies [141aebc]
  - @milaboratories/pl-error-like@1.12.1
  - @milaboratories/computable@2.4.5
  - @milaboratories/pl-errors@1.0.7

## 1.5.6

### Patch Changes

- Updated dependencies [56d021e]
  - @milaboratories/ts-helpers@1.1.6
  - @milaboratories/computable@2.4.4
  - @milaboratories/pl-client@2.8.1
  - @milaboratories/pl-errors@1.0.7

## 1.5.5

### Patch Changes

- Updated dependencies [ba0f7d4]
  - @milaboratories/pl-errors@1.0.6

## 1.5.4

### Patch Changes

- Updated dependencies [e65a1a6]
  - @milaboratories/pl-client@2.8.0
  - @milaboratories/pl-errors@1.0.5

## 1.5.3

### Patch Changes

- Updated dependencies [ff0f92c]
- Updated dependencies [6e3329e]
  - @milaboratories/pl-error-like@1.12.0
  - @milaboratories/computable@2.4.3
  - @milaboratories/pl-errors@1.0.4

## 1.5.2

### Patch Changes

- 9e9a70f: Configure eslint to all "node" packages
- Updated dependencies [9e9a70f]
  - @milaboratories/computable@2.4.2
  - @milaboratories/ts-helpers@1.1.5
  - @milaboratories/pl-client@2.7.14
  - @milaboratories/pl-errors@1.0.3

## 1.5.1

### Patch Changes

- Updated dependencies [a505bdb]
  - @milaboratories/pl-client@2.7.13
  - @milaboratories/pl-errors@1.0.2
  - @milaboratories/computable@2.4.1
  - @milaboratories/ts-helpers@1.1.4

## 1.5.0

### Minor Changes

- dc4f10a: Tools to create and analyze tree data dump

## 1.4.34

### Patch Changes

- 7d2be5d: Set huge timeout for inital project loading

## 1.4.33

### Patch Changes

- 2a0fb91: parse errors so they could be distinguished
- Updated dependencies [d6a49b2]
  - @milaboratories/computable@2.4.1
  - @milaboratories/pl-errors@1.0.1

## 1.4.32

### Patch Changes

- Updated dependencies [fdd58fd]
  - @milaboratories/computable@2.4.0

## 1.4.31

### Patch Changes

- Updated dependencies [3944280]
  - @milaboratories/pl-client@2.7.12

## 1.4.30

### Patch Changes

- @milaboratories/pl-client@2.7.11

## 1.4.29

### Patch Changes

- @milaboratories/pl-client@2.7.10

## 1.4.28

### Patch Changes

- Updated dependencies [2c75b72]
  - @milaboratories/pl-client@2.7.9

## 1.4.27

### Patch Changes

- Updated dependencies [1628eec]
  - @milaboratories/pl-client@2.7.8

## 1.4.26

### Patch Changes

- Updated dependencies [e06efcd]
  - @milaboratories/pl-client@2.7.7

## 1.4.25

### Patch Changes

- Updated dependencies [d1f4acf]
  - @milaboratories/pl-client@2.7.6

## 1.4.24

### Patch Changes

- Updated dependencies [a77b40a]
  - @milaboratories/ts-helpers@1.1.4
  - @milaboratories/computable@2.3.5
  - @milaboratories/pl-client@2.7.5

## 1.4.23

### Patch Changes

- @milaboratories/pl-client@2.7.4

## 1.4.22

### Patch Changes

- Updated dependencies [32c7f91]
  - @milaboratories/pl-client@2.7.3

## 1.4.21

### Patch Changes

- Updated dependencies [a9b0749]
  - @milaboratories/pl-client@2.7.2

## 1.4.20

### Patch Changes

- @milaboratories/pl-client@2.7.1

## 1.4.19

### Patch Changes

- Updated dependencies [81a1ad7]
- Updated dependencies [dac7e27]
- Updated dependencies [dac7e27]
  - @milaboratories/pl-client@2.7.0
  - @milaboratories/ts-helpers@1.1.3
  - @milaboratories/computable@2.3.4

## 1.4.18

### Patch Changes

- Updated dependencies [3dd3a5c]
  - @milaboratories/ts-helpers@1.1.2
  - @milaboratories/computable@2.3.3
  - @milaboratories/pl-client@2.6.3

## 1.4.17

### Patch Changes

- Updated dependencies [80d74a1]
  - @milaboratories/pl-client@2.6.2

## 1.4.16

### Patch Changes

- Updated dependencies [c1ea333]
  - @milaboratories/computable@2.3.2

## 1.4.15

### Patch Changes

- Updated dependencies [b207f86]
  - @milaboratories/pl-client@2.6.1

## 1.4.14

### Patch Changes

- 5113fe4: Now reports tree statistics even if initial loading failed.
- Updated dependencies [5113fe4]
  - @milaboratories/pl-client@2.6.0

## 1.4.13

### Patch Changes

- Updated dependencies [e70d0db]
  - @milaboratories/computable@2.3.1

## 1.4.12

### Patch Changes

- Updated dependencies [b04a78a]
  - @milaboratories/computable@2.3.0

## 1.4.11

### Patch Changes

- Updated dependencies [0382abe]
  - @milaboratories/pl-client@2.5.10

## 1.4.10

### Patch Changes

- Updated dependencies [83b50e0]
  - @milaboratories/pl-client@2.5.9

## 1.4.9

### Patch Changes

- Updated dependencies [0573960]
  - @milaboratories/pl-client@2.5.8

## 1.4.8

### Patch Changes

- Updated dependencies [75b1646]
  - @milaboratories/ts-helpers@1.1.1
  - @milaboratories/computable@2.2.1
  - @milaboratories/pl-client@2.5.7

## 1.4.7

### Patch Changes

- Updated dependencies [50f7459]
  - @milaboratories/pl-client@2.5.6

## 1.4.6

### Patch Changes

- Updated dependencies [1d5f1e2]
- Updated dependencies [1d5f1e2]
  - @milaboratories/pl-client@2.5.5

## 1.4.5

### Patch Changes

- Updated dependencies [28429fa]
  - @milaboratories/pl-client@2.5.4

## 1.4.4

### Patch Changes

- Updated dependencies [66383b6]
- Updated dependencies [66383b6]
  - @milaboratories/computable@2.2.0
  - @milaboratories/pl-client@2.5.3

## 1.4.3

### Patch Changes

- 11d30ad: Common final predicate function for pl-client and pl-tree
- Updated dependencies [11d30ad]
  - @milaboratories/pl-client@2.5.2

## 1.4.2

### Patch Changes

- Updated dependencies [9e6e912]
  - @milaboratories/ts-helpers@1.1.0
  - @milaboratories/computable@2.1.13
  - @milaboratories/pl-client@2.5.1

## 1.4.1

### Patch Changes

- Updated dependencies [dd26f39]
  - @milaboratories/pl-client@2.5.0

## 1.4.0

### Minor Changes

- a5562e9: Multiple fixes and enhancements for tree pruning and final resource detection lambdas, additional synced tree stats

### Patch Changes

- Updated dependencies [a5562e9]
  - @milaboratories/pl-client@2.4.21

## 1.3.19

### Patch Changes

- Updated dependencies [36736de]
  - @milaboratories/pl-client@2.4.20

## 1.3.18

### Patch Changes

- 7a04201: tree stats aggregation and logging
- Updated dependencies [7a04201]
- Updated dependencies [89cf026]
  - @milaboratories/ts-helpers@1.0.30
  - @milaboratories/computable@2.1.12
  - @milaboratories/pl-client@2.4.19

## 1.3.17

### Patch Changes

- Updated dependencies [1e10161]
- Updated dependencies [d5ef69e]
  - @milaboratories/ts-helpers@1.0.29
  - @milaboratories/computable@2.1.11
  - @milaboratories/pl-client@2.4.18

## 1.3.16

### Patch Changes

- Updated dependencies [bfd40b4]
  - @milaboratories/computable@2.1.10

## 1.3.15

### Patch Changes

- Updated dependencies [86c8d0f]
  - @milaboratories/computable@2.1.9

## 1.3.14

### Patch Changes

- Updated dependencies [e65f21d]
- Updated dependencies [e65f21d]
  - @milaboratories/ts-helpers@1.0.28
  - @milaboratories/computable@2.1.8
  - @milaboratories/pl-client@2.4.17

## 1.3.13

### Patch Changes

- Updated dependencies [1d1ff16]
  - @milaboratories/pl-client@2.4.16

## 1.3.12

### Patch Changes

- fa6d0f2: V2 Registry API
- Updated dependencies [fa6d0f2]
  - @milaboratories/ts-helpers@1.0.27
  - @milaboratories/computable@2.1.7
  - @milaboratories/pl-client@2.4.15

## 1.3.11

### Patch Changes

- fcbc2df: fixes for proper bundling and require/import compatibility
- Updated dependencies [fcbc2df]
  - @milaboratories/ts-helpers@1.0.26
  - @milaboratories/computable@2.1.6
  - @milaboratories/pl-client@2.4.14

## 1.3.10

### Patch Changes

- da1e029: add isolatedModules true to the root tsonfig
- Updated dependencies [da1e029]
  - @milaboratories/computable@2.1.5
  - @milaboratories/pl-client@2.4.13
  - @milaboratories/ts-helpers@1.0.25

## 1.3.9

### Patch Changes

- 1a71473: test fix

## 1.3.8

### Patch Changes

- 0f3f25f: fallback "types", "main" and "module" in package.json
- Updated dependencies [0f3f25f]
  - @milaboratories/computable@2.1.4
  - @milaboratories/ts-helpers@1.0.24
  - @milaboratories/pl-client@2.4.12

## 1.3.7

### Patch Changes

- 244e3dc: Migration to vite-based build & downgrading lib packages to commonjs package.json type
- Updated dependencies [244e3dc]
  - @milaboratories/computable@2.1.3
  - @milaboratories/ts-helpers@1.0.23
  - @milaboratories/pl-client@2.4.11
