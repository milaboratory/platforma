# @milaboratories/pl-client

## 3.29.1

### Patch Changes

- Updated dependencies [1b694d3]
- Updated dependencies [91c209e]
- Updated dependencies [5b20b58]
- Updated dependencies [6f19e97]
  - @milaboratories/pl-model-common@1.63.0

## 3.29.0

### Minor Changes

- 8235be7: `pl-cli admin snapshot create [--description <text>] [--watch]` starts a snapshot create on a Backend with `snapshotCreate:v1` and prints the snapshot ID. `pl-cli admin snapshot watch <snapshot-id>` prints the progress of a create until it ends, and exits with code 1 if it fails. `pl-client` gains `PlClient.createSnapshot` and `PlClient.watchSnapshotCreate`.

## 3.28.9

### Patch Changes

- Updated dependencies [6f45dc7]
  - @milaboratories/pl-model-common@1.62.0

## 3.28.8

### Patch Changes

- Updated dependencies [5a0d26a]
  - @milaboratories/pl-model-common@1.61.2

## 3.28.7

### Patch Changes

- @milaboratories/pl-model-common@1.61.1
- @milaboratories/ts-helpers@1.9.2

## 3.28.6

### Patch Changes

- 2fa2d1f: Add `TEST_TIMEOUT`, the base test budget from `PL_TEST_TIMEOUT`. A slow test sets a multiple of it, so one env var retunes the test budgets of one backend.

## 3.28.5

### Patch Changes

- Updated dependencies [bf22672]
  - @milaboratories/pl-model-common@1.61.0

## 3.28.4

### Patch Changes

- 6ed24dc: When the backend supports `templateInstall:v1`, it installs block workflows from a platform Blob: registry packs via `BlobImportExternal`, dev packs uploaded via `BlobUpload`. The client-side path stays as a deprecated fallback (also forced by MI_DISABLE_TEMPLATE_INSTALL).

## 3.28.3

### Patch Changes

- 337792c: A streamed transaction response cut off mid-way, by a cancel or a broken stream, now fails its reader instead of leaving it waiting for good, which hung a project close that landed while its tree was being read.
  - @milaboratories/pl-model-common@1.60.0
  - @milaboratories/pl-http@1.2.7
  - @milaboratories/ts-helpers@1.9.1

## 3.28.2

### Patch Changes

- Updated dependencies [6829a2c]
  - @milaboratories/pl-model-common@1.60.0

## 3.28.1

### Patch Changes

- Updated dependencies [0f8e73f]
  - @milaboratories/pl-model-common@1.59.0

## 3.28.0

### Minor Changes

- 2bcfded: pl-cli: add `login`, `logout` and `session list|select|remove`. `login` needs `--method <id>` (SSO with the same PKCE flow as the Desktop App, or a password/token method); `login --list-methods` shows the login methods of the Backend. Commands use the stored session of the Backend instance when no credentials are given; sessions are keyed by the instance ID from the ping answer. Without `--address`, commands use the default session (set by `login` and `session select`): its stored address, only if the Backend there has the same instance ID. `pl-cli login` and stored sessions need Backend v3.6.0 or newer; on older Backends give `--user/--password` per command. Library API: `createPlConnection` now uses stored sessions by default; give `sessionStore: null` for the old behaviour (explicit credentials only). pl-client: add `UnauthenticatedPlClient.refreshToken(token)` to renew a stored token without new credentials.

## 3.27.2

### Patch Changes

- Updated dependencies [a8e8cbd]
  - @milaboratories/pl-model-common@1.58.0

## 3.27.1

### Patch Changes

- Updated dependencies [067b04b]
  - @milaboratories/pl-model-common@1.57.0

## 3.27.0

### Minor Changes

- 30071dc: Add `LicensePayload` type and `decodeLicenseToken` helper, describing the decoded body of a Platforma license token next to the Maintenance API `license()` call that returns it. The type includes the optional `le` claim (the license's own expiration, independent of the short-lived token TTL `e`). Includes a test that fetches the license from a live backend and asserts the required payload fields are always present.

## 3.26.1

### Patch Changes

- c1869c8: Update undici to 7.30.2, which fixes six security advisories in the cache and redirect interceptors and in Subresource Integrity checks. The `undici` dependency range is now `~7.30.2`.
- Updated dependencies [c1869c8]
  - @milaboratories/pl-http@1.2.7

## 3.26.0

### Minor Changes

- 8cc6580: Support user listing that the server controls per client role (`userListing:v2`).

  - pl-client: `PlClient.canListUsers` tells if the authenticated user can list users. On a `userListing:v2` backend it reads `GetSessionInfo.can_list_users`; on a `userListing:v1` backend it is true. `GetSessionInfo` responses carry `canListUsers`.
  - pl-client: the protocol definitions are synced with the backend. `MaintenanceAPI_Ping_Response.requiredCapabilities` is renamed to `requiredClientCapabilities`, as in the backend proto.
  - pl-middle-layer: `MiddleLayer.userListingAvailable` selects the recipient picker or paste-a-login UI.
  - pl-cli: `admin user-list` tells clearly when the server does not let the user list users.

## 3.25.0

### Minor Changes

- fda52f0: Refuse a backend that requires client capabilities this client does not implement. The backend
  lists them in `MaintenanceAPI.Ping.Response.required_capabilities`; `LLPlClient.build()` checks the
  list right after the first Ping and throws `ClientUpdateRequiredError` before any other request.
  The client implements no client capabilities yet (`supportedClientCapabilities()`).

## 3.24.0

### Minor Changes

- 41cdddf: Add the `pl-cli maintenance controller` command group. `list` prints the registered controllers with their IDs and resources fixup levels. `rerun-fixups --controller-name <type> | --controller-id <id>` sets the resources fixup level of the selected controllers to 0, so each of them applies its one-time resources fixups again on the next backend start. Use it after a rollback to a backend version without resources fixups. `pl-client` gets `listRegisteredControllers`, and `PlTransaction` gets `setControllerKValue` and `getControllerKValueIfExists` for the controller key-value store (controller or admin credentials).

## 3.23.0

### Minor Changes

- af78d3a: Fix a memory leak on the gRPC wire: every transaction and request that got a long-lived `abortSignal` stayed in memory until that signal aborted. The project refresh loop and the tree synchronization pass such a signal since pl-client 3.21.1, so an idle middle layer grew by about 14 kB of heap plus the size of the response per transaction.

  - `PlClient` transactions listen to `ops.abortSignal` themselves and stop listening when the transaction ends. An abort still ends a running transaction at once.
  - `listUserResources`, `ClientLogs.lastLines`, `ClientLogs.readText`, `ClientProgress.getStatus`, and the download URL request detach from the caller's signal when the request ends.
  - The download URL request honors its abort signal on the REST wire too.
  - `LLPlClient.createTx` throws the abort reason when `ops.abortSignal` is already aborted.
  - **BREAKING:** pl-client now needs Node 24 at runtime, as its `engines` field already says: `withCallAbortSignal` uses `DisposableStack`. On Node 22 the wrapped requests throw `ReferenceError: DisposableStack is not defined`. A block whose CI runs Node 22 or older must move to Node 24 before it takes this version of `@platforma-sdk/test`.
  - **BREAKING:** `callAbortSignal` is removed: the signal it returned stayed in memory in the same way. Use the new `withCallAbortSignal`. pl-middle-layer re-exports pl-client, and `@platforma-sdk/test` re-exports pl-middle-layer as `ML`, so the same applies to both.

## 3.22.2

### Patch Changes

- Updated dependencies [92cf16f]
  - @milaboratories/pl-model-common@1.56.0

## 3.22.1

### Patch Changes

- 9aea514: `Project.watchBlockStatus()` folds a block's action-context tree into a live `BlockStatusSummary`, with the run's jobs counted per state as the backend reports it, one computable per context so a report re-reads only its own context, and the project tree prunes the action-context fields. `PlTreeNodeAccessor` gains `listKeyValuesAsString(prefix)` and `listFields()`.
- Updated dependencies [9aea514]
  - @milaboratories/pl-model-common@1.55.2

## 3.22.0

### Minor Changes

- efac5cc: `MiddleLayer.instanceStats` reads the backend's instance statistics context (allocated CPU, RAM, GPUs and GPU memory out of capacity, running and queued jobs) every 10s, only when the backend advertises `instanceStats:v1`. `PlClient.listSharedResourcesByType` lists the resources of a type shared with the user.

### Patch Changes

- b278e85: Build on windows, iter 1. Technical release
- Updated dependencies [b278e85]
  - @milaboratories/ts-helpers@1.9.1
  - @milaboratories/pl-model-common@1.55.1
  - @milaboratories/pl-http@1.2.6

## 3.21.1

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

- f08961f: Recover from a connection loss:

  - Use a local gRPC subchannel pool per client. A client created after a connection loss no longer inherits the reconnect backoff of the old client's subchannel, so it connects as soon as the server is reachable.
  - Cap the gRPC reconnect backoff at 10 s (default 120 s), so a long-lived client reconnects soon after the server is back.
  - Return the connection status from "Disconnected" to "OK" when a gRPC call completes with OK or a REST request succeeds again. The status listener now reports each change between "OK" and "Disconnected".
  - Check an UNAUTHENTICATED reply also while the status is "Disconnected", so `onAuthError` fires for a session that expired during an outage. "Unauthenticated" stays final for the client.

- 0692c00: `MiddleLayer.close()` now stops the logs drivers, so they no longer poll the backend after a disconnect.

  - `LogsDriver` is async-disposable, so the driver kit stops it on close.
  - Disposing `LogsStreamDriver` cancels its running log requests and its polling loop. A cancelled request ends quietly.
  - `ClientLogs.lastLines` and `readText` honor `options.abort`, on gRPC and REST.
  - `LogsStreamDriver` takes a `LogsStreamClient`: any object with the `lastLines` and `readText` methods of `ClientLogs`.
  - pl-client exports `callAbortSignal`, which gives one call an abort signal of its own.

## 3.21.0

### Minor Changes

- f7d4c98: Expose the canonical id of a resource as `BasicResourceData.canonicalId`, and pin with a regression test that a committed pure resource reports a non-empty one.

## 3.20.0

### Minor Changes

- 9089e12: Create the action context of a heavy block render. The middle layer creates an `ActionContext` resource with `name`, `block-pack`, `block-id` and a new random `run-id` in the transaction that creates the render, points the render's optional `actionContext` service field to it, and keeps it in the `prodActionContext`/`stagingActionContext` block fields, because the render is garbage collected once its outputs resolve. It does this only when the backend advertises `optionalFieldsInSchemas:v1`, so older backends are not affected. `PlTransaction.hasCapability` tells which capabilities the backend of a transaction advertises.

## 3.19.4

### Patch Changes

- Updated dependencies [9901322]
- Updated dependencies [8d28bcd]
  - @milaboratories/pl-model-common@1.55.0

## 3.19.3

### Patch Changes

- Updated dependencies [9cff344]
  - @milaboratories/pl-model-common@1.54.2

## 3.19.2

### Patch Changes

- 91af6ad: Update dependencies with security advisories: undici 7.30, @grpc/grpc-js 1.14.6, @modelcontextprotocol/sdk 1.32, AWS SDK 3.1157, tar 7.5, tar-fs 3.1, yaml 2.9, vue 3.5.44, vite 8.3, vitest 4.1.12.
- 4cc1e4e: Require Node 24 (`engines.node` `>=24`).
- Updated dependencies [91af6ad]
- Updated dependencies [4cc1e4e]
- Updated dependencies [615bd8c]
  - @milaboratories/pl-http@1.2.5
  - @milaboratories/ts-helpers@1.9.0
  - @milaboratories/pl-model-common@1.54.1

## 3.19.1

### Patch Changes

- Updated dependencies [bb4e8d4]
  - @milaboratories/pl-model-common@1.54.0

## 3.19.0

### Minor Changes

- 7d9925e: pl-client: add `PlTransaction.listResourcesByType` (admin and controller roles only).

  pl-cli: add the `maintenance` command group to repair server state after storage loss:

  - `maintenance list-resources --type <name:version> [--limit <n>] [--after <resource-id>] [--load-fields] [--load-kv]` lists resources of one type as JSON lines, in ascending order of resource ID.
  - `maintenance set-resource-error <resource-id...>` puts an error on one or more resources in a single transaction. Resources that already have an error are skipped. With `--skip-missing`, resources that do not exist are skipped too.

## 3.18.2

### Patch Changes

- Updated dependencies [de59755]
  - @milaboratories/pl-model-common@1.53.0

## 3.18.1

### Patch Changes

- 41f0c56: A signature refused inside a transaction is now recognized whether the backend answers it with PERMISSION_DENIED or, as older backends do, UNAUTHENTICATED:

  - `isPermissionDenied` matches the status of a failed transaction (`PlError`), as `isUnauthenticated` already did.
  - A tree of shared roots re-discovers its roots and retries when a poll is refused with either code, for example after a re-login, when every signature from the earlier session stops verifying.
  - A queued streaming request that a failed transaction closes now fails with the transaction's error instead of an internal placeholder, so a reader can classify why it failed. The tree's re-discovery depended on this and did not always run.

## 3.18.0

### Minor Changes

- f4567dd: Finality is one table built in layers (`FinalityTable`): `StrictFinality` (the base: nothing
  observable changes after final, except the writes its entries name), `CacheFinality` (adds the
  types whose only later writes are KV; used by the transaction resource cache) and `TreeFinality`
  (adds `Blob` and `StreamManager` under the reader assumptions stated at their entries; the
  default `PlClient.finalPredicate`). A layer only adds to its parent.
  `DefaultFinalResourceDataPredicate` is deprecated and delegates to `TreeFinality`.
  Finality rules: `BResolveSingle`, `BResolveChoice` and `BlobCopy/*` are final once ready (or a
  duplicate, or errored) with outputs locked and every supplied field settled; `LSProvider` is
  never final; `Frontend/FromLocalTgz`, `json/bool`, `json/null` and `json/errorTrace` are always
  final. The project tree's stop rules are generated from `TreeFinality`, each entry declaring how
  it translates. `ResourceTypePrefix.BlobCopy` identifies blob-copy resource types.

### Patch Changes

- Updated dependencies [f4567dd]
  - @milaboratories/pl-model-common@1.52.0

## 3.17.7

### Patch Changes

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

## 3.17.6

### Patch Changes

- fd9f892: Comment and test skip-message wording for the `treeChangedSince:v2` gate. No behaviour change.

## 3.17.5

### Patch Changes

- 9c97fb0: Gate delta tree sync on `treeChangedSince:v2`. v1 backends emit body-less unchanged frames the client misreads as stop markers, flooding the log; until a backend advertises v2 the tree falls back to backend-streaming.

## 3.17.4

### Patch Changes

- 7b19fcc: Open the signed transaction on the session that minted the root signature. The two active
  timeout tests sent a signature from one session on a client of another, which the backend
  rejects with "signature authentication failed: session ID mismatch".

## 3.17.3

### Patch Changes

- Updated dependencies [cadf144]
  - @milaboratories/pl-model-common@1.51.0

## 3.17.2

### Patch Changes

- Updated dependencies [3716dcb]
  - @milaboratories/pl-model-common@1.50.0

## 3.17.1

### Patch Changes

- a8e1308: Keep the request timeout the test address states.

  `plAddressToTestConfig` overwrote `defaultRequestTimeout` with the 500ms local budget, so `?request-timeout=3000` on `PL_ADDRESS` had no effect. Against the Kubernetes deploy a call that needs more than 500ms hit the deadline and retried until the case ran out of time. The test budget now applies only to an address that states no timeout of its own.

  - @milaboratories/pl-model-common@1.49.0
  - @milaboratories/pl-http@1.2.4
  - @milaboratories/ts-helpers@1.8.6

## 3.17.0

### Minor Changes

- 13aff26: Sync the plapi protocol with the delta tree contract and add the `treeChangedSince:v1`
  capability token. `Tree.Request` gains `unconditional_depth`, `traverse_stop_rules` is
  deprecated in favour of `changed_since_token`, and the retired `resource_unchanged` frame
  flag is gone.
- ddc7746: Carry the delta tree change token through `PlTransaction`. `getNextSinceToken()` returns the
  token the transaction was opened at, and `resourceTree()` accepts `changedSinceToken` plus
  `unconditionalDepth` to poll with it and to read back what a delta referenced but did not
  send. `traverseStopRules` is deprecated, and does not apply under a token.

## 3.16.2

### Patch Changes

- Updated dependencies [e8f26d6]
  - @milaboratories/pl-model-common@1.49.0

## 3.16.1

### Patch Changes

- 0aa8615: Recognise the `scratchSpace:v1` backend capability, advertised only where the deployment
  actually has scratch storage.

## 3.16.0

### Minor Changes

- 5c588be: Added `loginMethods()`, which returns every login method the backend advertises — of every kind, SSO and basic alike — each keeping its own id, description and kind. `beginSSOLogin`, `loginSSO` and `login` now accept an optional method id to route the login to a specific advertised method; omitting it keeps today's first-match behavior. `ssoConfig()` and `supportedAuthSchemes` are deprecated in favor of `loginMethods()` but remain available with their existing shape.

## 3.15.0

### Minor Changes

- fd0ae2c: pl-cli: add `admin delete-user`, so a duplicate user account can be removed.

  Multi-provider auth can leave one person with two accounts — an identity that could not be matched by email across a cutover, or a duplicate minted before the backend started refusing two records for one identity. The spare account was not inert: it appeared in the sharing user picker, and the projects in its root kept taking part in deduplication. Nothing removed one.

  `admin delete-user <user>` now does, backed by the new `AuthAPI.DeleteUser` RPC. When the account still owns projects it requires an explicit decision rather than picking a default, since both defaults are wrong to assume:

  - `--move-projects-to <user>` re-attaches every project to another user's root and then deletes the account. It is a move, not a copy: the same project resources are re-homed, so nothing is duplicated and nothing needs re-verifying. A name the target already uses is suffixed rather than overwritten, and the target's project list is created if they never had one.
  - `--delete-projects` deletes the projects along with the account.

  Both prompt with the affected project list first; `--force` skips that for scripted runs. Deleting an account removes its record, its identity-index entries (login, email and any alternative of either), its grants and its root resource, and frees those values — the person's next sign-in lands on a clean account instead of reviving the deleted one. Requires admin/controller credentials, and refuses to target the account those credentials authenticate as.

  `pl-client` gains `PlClient.deleteUser(login)` (gRPC-only, like `listUsers`). `pl-middle-layer` now exports `ProjectsResourceType`, which a caller writing into another user's root needs.

## 3.14.7

### Patch Changes

- Updated dependencies [80a9963]
  - @milaboratories/pl-model-common@1.48.0
  - @milaboratories/pl-http@1.2.4
  - @milaboratories/ts-helpers@1.8.6

## 3.14.6

### Patch Changes

- a666e0d: Derive the unary gRPC deadline from the observed round-trip time instead of a fixed 5s, and give login/refresh their own 120s deadline. On a high-latency link the fixed 5s aborted connect and login outright; the derived deadline is floored by the configured value, so fast links are unaffected.
- 1a17259: Retry the connect-path ping and `getUserRoot` on transient transport failures (unreachable peer, elapsed deadline), bounded to 4 attempts. A single blip during DNS or load-balancer warm-up previously failed the whole connect. Real server answers such as auth and permission errors are never retried.
- 00a46f7: Cap a single transaction-retry backoff delay at 5s (`retryMaxDelay`, overridable via the `retry-max-delay` url param). The exponential sequence previously grew unbounded across all 21 attempts, so a conflicting transaction could sleep ~66s in one step and several minutes in total.
- fa18a18: Scale the tree-sync poll interval to the client's measured RTT instead of polling at a fixed interval regardless of link latency. Also exposes `PlClient.rttEstimateMs`. The configured interval remains the lower bound, so fast links are unaffected, and the derived floor is capped at 30s.

## 3.14.5

### Patch Changes

- 8f77fbc: Raise the HTTP/2 connection window to 16 MiB via `grpc-node.flow_control_window`, and bump `@grpc/grpc-js` to 1.14.4 where that option drives the connection-level window and not just the per-stream one. On a high-latency link a large project open was capped at window/RTT instead of link speed.

## 3.14.4

### Patch Changes

- Updated dependencies [4ac0df5]
  - @milaboratories/pl-model-common@1.47.3

## 3.14.3

### Patch Changes

- 27600c3: Escape including label columns for non primary columns
- Updated dependencies [27600c3]
  - @milaboratories/ts-helpers@1.8.6
  - @milaboratories/pl-model-common@1.47.2
  - @milaboratories/pl-http@1.2.4

## 3.14.2

### Patch Changes

- @milaboratories/pl-model-common@1.47.1
- @milaboratories/ts-helpers@1.8.5

## 3.14.1

### Patch Changes

- Updated dependencies [881d6ba]
  - @milaboratories/pl-model-common@1.47.0

## 3.14.0

### Minor Changes

- dbe7fdb: Add `pl-cli admin user-list`: lists all known users' logins from a live server (admin-authenticated), CSV by default (`--format text|json` also supported). Adds `PlClient.listUsers()`.

## 3.13.2

### Patch Changes

- @milaboratories/pl-model-common@1.46.4
- @milaboratories/ts-helpers@1.8.4

## 3.13.1

### Patch Changes

- effca5f: Fix connecting to old backends that lack the sharing RPCs (MILAB-2668).

  pl-tree: shared-type-seed discovery in `SynchronizedTreeState` now treats an unimplemented `ListUserResources` route as "no shared resources" instead of letting the error propagate. On old backends the throw escaped `MiddleLayer.init` and failed the whole connection; discovery-backed features stay capability-gated in the UI, so an empty set is the correct degradation.

  pl-client: `isUnimplementedError` now also recognizes the "no route found" gRPC routing error (which carries no `UNIMPLEMENTED` code), so callers can detect a missing RPC on old backends.

## 3.13.0

### Minor Changes

- ffa04e7: Admin impersonation and direct cross-root project copy for MILAB-6484.

  pl-client: add an `asUser` client config option (and `as-user` URL param) so an admin can open another user's root instead of their own; the backend authorizes impersonation by role and falls back to the caller's own root for regular users. Add `withWriteTxOnRoot` to run a write transaction (and its default color) against an arbitrary root.

  pl-middle-layer: add `duplicateProjectToUser` to copy a project into another user's root, minted in the target's color; disable sharing while impersonating (`sharingSupported` / `canShareWithEveryone` are false when `asUser` is set) and expose an `impersonating` getter. Expose `currentUserCanImpersonate` (admin/controller only, mirroring the backend `CanImpersonate` gate) so the impersonation UI is offered to admins only, never to regular users.

## 3.12.1

### Patch Changes

- 3df748f: Project sharing (Copy & Share). The middle layer can share a copy of a project with named recipients or with everybody on the server, and recipients accept/reject pending shares into their own project list (cross-color attach). Re-sharing a project supersedes the donor's prior share of that same project: an everyone-share replaces the previous everyone-share, and a targeted share pulls each named recipient out of any earlier share of that project, deleting it if no recipients remain.

  - `pl-middle-layer`: sharing model + mutators and the `MiddleLayer` API — `shareProjects`, `acceptShare`, `rejectShare`, `revokeShare`, reactive `pendingShares` / `outgoingShares`; branded `ShareId`; 14-day outbox cleanup for targeted shares; the donor's own login and own pending shares are filtered out of the relevant views.
  - `pl-client`: `PlTransaction.revokeAccess` (revoke a single recipient's grant), `UserResources.listUsers`, and `listGrants`; regenerated gRPC bindings.
  - `pl-tree`: multi-root `SynchronizedTreeState` with `{kind:'shared'}` shared-resource discovery seeds, used for pending-share discovery. Discovery trees self-heal when a discovered grant is revoked/expired instead of failing the whole poll.
  - `pl-model-common`: register `SharingOutbox` / `SharingState` / `SharedEnvelope` resource type names.

  Revoking a share no longer disconnects the client: a per-resource signature failure (revoked grant) is distinguished from a dead session at the transport layer, so it no longer triggers a session reset. `revokeShare` is idempotent.

- Updated dependencies [3df748f]
  - @milaboratories/pl-model-common@1.46.3

## 3.12.0

### Minor Changes

- 528f66d: add settings for Google SSO

## 3.11.5

### Patch Changes

- Updated dependencies [2760ae1]
  - @milaboratories/pl-model-common@1.46.2

## 3.11.4

### Patch Changes

- Updated dependencies [958289c]
  - @milaboratories/pl-model-common@1.46.1

## 3.11.3

### Patch Changes

- Updated dependencies [8cbe874]
  - @milaboratories/ts-helpers@1.8.3

## 3.11.2

### Patch Changes

- Updated dependencies [60b13d1]
  - @milaboratories/pl-model-common@1.46.0

## 3.11.1

### Patch Changes

- Updated dependencies [b0c2b5f]
  - @milaboratories/pl-model-common@1.45.0

## 3.11.0

### Minor Changes

- e61785b: Add SSO login surface to `UnauthenticatedPlClient`: `ssoConfig()` projects the first advertised `SSOAuthMethod` from `authMethodsSync`, `beginSSOLogin()` requests a one-time PKCE nonce, and `loginSSO({ tokenResponse })` exchanges the IdP `/token` response for a Platforma JWT. New exported types: `SSOAuthMethod`, `SSOLoginAttempt`, `SSOFlowType`. Mirrors the spec in `text/work/projects/sso-and-access-control/parameterization.md`.

## 3.10.2

### Patch Changes

- Updated dependencies [fbff717]
  - @milaboratories/pl-model-common@1.44.0

## 3.10.1

### Patch Changes

- Updated dependencies [98092a6]
  - @milaboratories/pl-model-common@1.43.0

## 3.10.0

### Minor Changes

- 0a3af02: MILAB-6145: tengo-builder learns a `wasm` artefact type; declare WASM runtime requirement on packed blocks.

  - `pl-tengo` detects `assets.importWasm("@pkg:id")` in tengo sources (regex-based, like the other `import*` calls) and resolves the bytes from each dependency's `package.json` `exports[*].wasm` condition. Subpath `.` maps to id `main`; `./foo` maps to id `foo`.
  - `@platforma-sdk/workflow-tengo`'s `assets` lib gains `importWasm(name)`, a thin wrapper over the new `plapi.loadWasm` host builtin. Returns the component's WIT-interface map directly — block authors index by canonical WIT interface name and JSON-marshal arguments / results at the call site. No SDK-side wrapper per consumer; the consuming file mentions the package id directly (same pattern as `importSoftware` / `importAsset`).
  - `BlockPackMeta` gains `requiredCapabilities?: string[]` — Desktop matches it
    against the backend's `serverInfo.capabilities` at install time. Forward-
    compatible with old Desktops (Zod's `z.object` strips unknown keys).
  - `pl-client`'s `MaintenanceAPI.Ping.Response` exposes the new `capabilities` field added in pl backend (proto field 9).
  - `pl-middle-layer` exposes a `serverCapabilities` getter alongside the existing `serverPlatform`.
  - `pl-tengo` enforces two build-time size guards that mirror backend ingest caps: each `.wasm` file must be ≤ 2 MiB raw (the backend stores it as a value resource, capped at 3 MiB after base64+JSON marshal), and each gzipped template pack must be ≤ ~3.4 MiB (backend `TemplatePackSizeLimit` is 3.5 MiB). Failures point at the offending artefact and, for over-large packs, list each WASM in the tree by size — so block authors see the cause at build time instead of getting an opaque "resource too large" error at publish or render.
  - `pl-client`'s `TestHelpers.getTestClient` JWT cache now keys on the live backend `instanceId` in addition to address / user / password / expiration. Prevents a stale JWT issued by a previous backend run (rotated `instanceId`) being handed to the first authenticated call after a restart — the test fixture re-logs in instead of surfacing `failed to authenticate request using any of available methods`.

## 3.9.2

### Patch Changes

- 0c317f5: Support backends before security layer implementation.

  Before the update, pl client required resource signatures to be not empty in any conversion
  from string to SignedResourceId.

  This is impossible to meet when connected to older backend (i.e. 1.45.3) that have no code
  of our modern security layer.

## 3.9.1

### Patch Changes

- a0a909c: Fix stale-JWT flake in test helper. `TestHelpers.getTestClient` cached the
  backend's JWT for 24h keyed on address/user/password, but ignored
  `MaintenanceAPI.Ping.Response.instanceId`. A backend restart that rotated
  `instanceId` invalidated every previously-issued JWT (the validator
  rejects tokens whose `iss` claim doesn't match the live instance) while
  leaving the cache file's other validity checks satisfied. Concurrent test
  files loaded the dead JWT and failed the first authenticated call with
  `failed to authenticate request using any of available methods` before
  `onAuthError` cleared the cache for the next attempt. The cache now
  captures `instanceId` at issue time and compares it against the live
  ping response on load.

## 3.9.0

### Minor Changes

- 0ce161f: `exec.builder().addFile(name, ref, opts)` and `exec.builder().writeFile(name, data, opts)` (and the plural `addFiles` / `writeFiles`) now accept a `{ writable: true }` option that lands the file as `0o600` in the workdir.

  By default the workdir fill rule stays read-only (`0o400`), so the backend hardlinks the entry from the content-addressable archive cache — fast, inode-shared with the archive, immutable. Passing `writable: true` flips the rule to `0o600`, which forces the backend to copy the file to a fresh inode in the workdir, leaving the archive entry untouched. Use it only when the tool legitimately mutates an input in place (rare — usually a sign the tool violates input immutability).

  The option propagates one layer down: `workdir.builder().addFile` / `writeFile` (plus plural forms) gained the same `{ writable }` option.

  Workflows that don't pass `writable` keep the previous behavior and the same exec CID — the new field is only added to the settings resource when at least one file was marked writable.

  The option is only effective against a backend that honors per-file workdir fill perms (pl PR #1830, post-3.5.0). `pl-client` exposes a `supportsWritableWorkdirFiles` getter on both `LLPlClient` and `PlClient` — true iff `serverInfo.coreVersion` is strictly after `3.5.0` (e.g. `3.5.0-224-g0ca182` or `3.5.1`). Older backends silently ignore the `writable` flag and land every file at the canonical archive perm.

## 3.8.1

### Patch Changes

- af6f1c0: project with errors could not open

## 3.8.0

### Minor Changes

- c097727: Support auth:v2 authentication flow

## 3.7.0

### Minor Changes

- 030e8c2: MILAB-6145: tengo-builder learns a `wasm` artefact type; declare WASM runtime requirement on packed blocks.

  - `pl-tengo` detects `assets.importWasm("@pkg:id")` in tengo sources (regex-based, like the other `import*` calls) and resolves the bytes from each dependency's `package.json` `exports[*].wasm` condition. Subpath `.` maps to id `main`; `./foo` maps to id `foo`.
  - `@platforma-sdk/workflow-tengo` ships a new opt-in lib `:pframes-rs` that wraps `assets.importWasm("@milaboratories/pframes-rs-wasip2:main")`. Blocks that import `:pframes-rs` automatically pull the 1.7 MB pframes-rs wasm into their templates' packs; blocks that don't stay lean.
  - `BlockPackMeta` gains `requiredCapabilities?: string[]` — Desktop matches it
    against the backend's `serverInfo.capabilities` at install time. Forward-
    compatible with old Desktops (Zod's `z.object` strips unknown keys).
  - `pl-client`'s `MaintenanceAPI.Ping.Response` exposes the new `capabilities` field added in pl backend (proto field 9).
  - `pl-middle-layer` exposes a `serverCapabilities` getter alongside the existing `serverPlatform`.
  - `pl-tengo` enforces two build-time size guards that mirror backend ingest caps: each `.wasm` file must be ≤ 2 MiB raw (the backend stores it as a value resource, capped at 3 MiB after base64+JSON marshal), and each gzipped template pack must be ≤ ~3.4 MiB (backend `TemplatePackSizeLimit` is 3.5 MiB). Failures point at the offending artefact and, for over-large packs, list each WASM in the tree by size — so block authors see the cause at build time instead of getting an opaque "resource too large" error at publish or render.

## 3.6.0

### Minor Changes

- 6066082: Replace custom `as (Signed)?ResourceId` regex check with an oxlint-native rule. Bumps `oxlint` to `1.63.0` and adds `oxlint-plugin-eslint` to ship the ESLint `no-restricted-syntax` rule. The shared `oxlint-node.json` config bans `as SignedResourceId` casts via an AST selector. The pl-client `types.ts` — the canonical place to construct `SignedResourceId` values — opts out with a single file-wide `/* oxlint-disable */` directive, so no per-call suppressions are needed. Pl-client now exports `asSignedResourceId(str)` which validates the `<globalId>|<signatureHex>` format and returns a branded `SignedResourceId`; callers outside `types.ts` must use it instead of casting.

### Patch Changes

- @milaboratories/pl-model-common@1.42.0
- @milaboratories/pl-http@1.2.4
- @milaboratories/ts-helpers@1.8.2

## 3.5.0

### Minor Changes

- b1ea44e: optimize resource tree updates

## 3.4.2

### Patch Changes

- Updated dependencies [2b928af]
  - @milaboratories/pl-model-common@1.42.0

## 3.4.1

### Patch Changes

- bcf1107: Compatibility with backend 3.0.2 and some prev versions

## 3.4.0

### Minor Changes

- e65c3b9: Support fresh contract of user root creation

## 3.3.3

### Patch Changes

- Updated dependencies [641c845]
  - @milaboratories/pl-model-common@1.41.2

## 3.3.2

### Patch Changes

- @milaboratories/pl-model-common@1.41.1
- @milaboratories/ts-helpers@1.8.2

## 3.3.1

### Patch Changes

- Updated dependencies [cb9e0ba]
  - @milaboratories/pl-model-common@1.41.0

## 3.3.0

### Minor Changes

- 72a9e61: Support signatures tracking and strict security mode of backend

### Patch Changes

- Updated dependencies [72a9e61]
  - @milaboratories/pl-model-common@1.40.0
  - @milaboratories/pl-http@1.2.4
  - @milaboratories/ts-helpers@1.8.1

## 3.2.5

### Patch Changes

- Updated dependencies [731ab44]
  - @milaboratories/pl-model-common@1.39.0

## 3.2.4

### Patch Changes

- Updated dependencies [6369956]
  - @milaboratories/pl-model-common@1.38.0

## 3.2.3

### Patch Changes

- Updated dependencies [a40505e]
  - @milaboratories/pl-model-common@1.37.0

## 3.2.2

### Patch Changes

- @milaboratories/pl-model-common@1.36.2

## 3.2.1

### Patch Changes

- Updated dependencies [e5596f5]
  - @milaboratories/pl-model-common@1.36.1

## 3.2.0

### Minor Changes

- 58a28bc: Expose getUserRoot method to obtain actual user root from modern backends

## 3.1.8

### Patch Changes

- Updated dependencies [5420fea]
- Updated dependencies [5420fea]
- Updated dependencies [5420fea]
  - @milaboratories/pl-model-common@1.36.0

## 3.1.7

### Patch Changes

- Updated dependencies [10eec21]
  - @milaboratories/pl-model-common@1.35.0

## 3.1.6

### Patch Changes

- Updated dependencies [a2304be]
  - @milaboratories/pl-model-common@1.34.1

## 3.1.5

### Patch Changes

- Updated dependencies [8eb112a]
- Updated dependencies [8eb112a]
  - @milaboratories/pl-model-common@1.34.0

## 3.1.4

### Patch Changes

- Updated dependencies [1411dea]
  - @milaboratories/pl-model-common@1.33.0

## 3.1.3

### Patch Changes

- Updated dependencies [49485fd]
  - @milaboratories/pl-model-common@1.32.1

## 3.1.2

### Patch Changes

- Updated dependencies [436d4a9]
  - @milaboratories/pl-model-common@1.32.0

## 3.1.1

### Patch Changes

- Updated dependencies [9c3b6c2]
  - @milaboratories/pl-model-common@1.31.2

## 3.1.0

### Minor Changes

- 96b0516: Support ListUserResources API method for getting user's root

## 3.0.0

### Major Changes

- de415f7: Sync pl proto API: resource signing, access control, locks, auth, field renames.

  **Breaking changes:**

  Proto field renames:

  - `Resource.id` → `Resource.resource_id`
  - `ResourceAPI.Remove.Request.id` → `ResourceAPI.Remove.Request.resource_id`
  - `FieldAPI.SetError.Request.err_resource_id` → `FieldAPI.SetError.Request.error_resource_id`

  Proto field removals:

  - `MaintenanceAPI.Ping.Response.server_info` removed (field 3)

  Proto deprecations:

  - `CacheAPI.DeleteExpiredRecords` replaced with `Util.Deprecated` placeholder

  Lease endpoint URL changes:

  - `/v1/locks/lease` → `/v1/locks/lease/create`
  - `PUT /v1/locks/lease` → `POST /v1/locks/lease/update`
  - `DELETE /v1/locks/lease` → `POST /v1/locks/lease/release`

  **New proto fields — resource signing:**

  Core messages:

  - `Resource.resource_signature` (bytes) — opaque signature for resource ID
  - `Field.value_signature` (bytes) — signature for field value resource, inheriting parent color
  - `Field.error_signature` (bytes) — signature for error resource, inheriting parent color
  - `FieldRef.resource_signature` (bytes) — signature for the referenced resource

  Transaction operations:

  - `TxAPI.SetDefaultColor` — set default color for resource creation via `color_proof`

  Resource creation — `color_proof` added to:

  - `CreateStruct.Request`, `CreateEphemeral.Request`, `CreateValue.Request`, `CreateSingleton.Request`

  Resource creation — `resource_signature` added to responses:

  - `CreateStruct`, `CreateEphemeral`, `CreateValue`, `CreateSingleton`, `CreateRoot`, `GetValueID`

  Resource access — `resource_signature` added to requests:

  - `Remove`, `Get`, `LockInputs`, `LockOutputs`, `Exists`, `SetError` (+ `error_resource_signature`), `Tree`, `TreeSize`, `Name.Set`

  Resource access — `resource_signature` added to responses:

  - `Name.Get`

  Field operations — `resource_signature` added to:

  - `FieldAPI.List.Request`, `FieldAPI.SetError.Request` (`error_resource_signature`)

  KV operations — `resource_signature` added to all `ResourceKVAPI.*.Request`:

  - `Set`, `Get`, `GetIfExists`, `Delete`, `SetFlag`, `GetFlag`, `List`

  Lease operations — `resource_signature` added to:

  - `Lease.Create.Request`, `Lease.Update.Request`, `Lease.Release.Request`

  **New API — access control:**

  RPCs:

  - `GrantAccess` — grant resource access to another user
  - `RevokeGrant` — revoke previously granted access
  - `ListGrants` — server-side streaming, list grants for a resource
  - `ListUserResources` — server-side streaming, user root + shared resources with pagination

  Messages:

  - `AuthAPI.Grant` — grant record (user, resource_id, permissions, granted_by, granted_at)
  - `AuthAPI.Grant.Permissions` — access bitmask (writable)
  - `AuthAPI.ListUserResources.UserRoot` — signed user root
  - `AuthAPI.ListUserResources.SharedResource` — signed shared resource with type and permissions

  **New API — auth:**

  - `AuthAPI.GetJWTToken.Role` enum — `ROLE_UNSPECIFIED`, `USER`, `CONTROLLER`, `WORKFLOW`
  - `AuthAPI.GetJWTToken.Request.requested_role` — request JWT with specific role
  - `AuthAPI.GetJWTToken.Response.session_id` — 128-bit session ID

  **New API — locks:**

  - `LocksAPI.LockFieldValues` — optimistic locking on resolved field values

  **New API — schema:**

  - `ResourceSchema.AccessFlags` — per-type access restrictions for non-controller roles (create_resource, read_fields, write_fields, read_kv, write_kv, per-field-type overrides via read_by_field_type/write_by_field_type maps)
  - `ResourceSchema.free_inputs` / `free_outputs` — skip automatic locking on creation

  **New API — notifications:**

  - `Notification.Events.resource_recovered` — new event type

  **New utility:**

  - `Util.Deprecated` — empty message for deprecated oneOf slots

## 2.18.5

### Patch Changes

- Updated dependencies [6dc9e0d]
  - @milaboratories/ts-helpers@1.8.1
  - @milaboratories/pl-model-common@1.31.1

## 2.18.4

### Patch Changes

- Updated dependencies [5becf87]
  - @milaboratories/pl-model-common@1.31.0

## 2.18.3

### Patch Changes

- Updated dependencies [74a2ffa]
  - @milaboratories/pl-model-common@1.30.0
  - @milaboratories/ts-helpers@1.8.0

## 2.18.2

### Patch Changes

- Updated dependencies [cfee265]
  - @milaboratories/pl-model-common@1.29.0

## 2.18.1

### Patch Changes

- Updated dependencies [e1d62fe]
  - @milaboratories/pl-model-common@1.28.0

## 2.18.0

### Minor Changes

- d59f5fe: New collection columns implementation

### Patch Changes

- Updated dependencies [d59f5fe]
  - @milaboratories/pl-model-common@1.27.0

## 2.17.12

### Patch Changes

- Updated dependencies [227002e]
  - @milaboratories/pl-model-common@1.26.1

## 2.17.11

### Patch Changes

- Updated dependencies [b4036fb]
  - @milaboratories/pl-model-common@1.26.0

## 2.17.10

### Patch Changes

- Updated dependencies [15959f8]
  - @milaboratories/pl-model-common@1.25.3

## 2.17.9

### Patch Changes

- c19a02b: Fixes for problems Claude discovered

## 2.17.8

### Patch Changes

- 79156bc: fix dense axis
- Updated dependencies [79156bc]
  - @milaboratories/pl-model-common@1.25.2
  - @milaboratories/pl-http@1.2.4
  - @milaboratories/ts-helpers@1.7.3

## 2.17.7

### Patch Changes

- Updated dependencies [523a59f]
  - @milaboratories/pl-model-common@1.25.1

## 2.17.6

### Patch Changes

- Updated dependencies [01d0b52]
  - @milaboratories/pl-model-common@1.25.0

## 2.17.5

### Patch Changes

- Updated dependencies [cb28fde]
  - @milaboratories/pl-model-common@1.24.11

## 2.17.4

### Patch Changes

- Updated dependencies [866a323]
  - @milaboratories/pl-model-common@1.24.10

## 2.17.3

### Patch Changes

- Updated dependencies [a3659cd]
  - @milaboratories/pl-model-common@1.24.9

## 2.17.2

### Patch Changes

- Updated dependencies [4f04561]
  - @milaboratories/pl-model-common@1.24.8

## 2.17.1

### Patch Changes

- Updated dependencies [0ae1854]
  - @milaboratories/pl-model-common@1.24.7
  - @milaboratories/pl-http@1.2.3
  - @milaboratories/ts-helpers@1.7.2

## 2.17.0

### Minor Changes

- f37108b: Fix onAuthError callback firing on network disconnections, not just authentication errors

## 2.16.29

### Patch Changes

- c620234: remove unused packages
- Updated dependencies [c620234]
  - @milaboratories/pl-http@1.2.3
  - @milaboratories/pl-model-common@1.24.6
  - @milaboratories/ts-helpers@1.7.2

## 2.16.28

### Patch Changes

- a6ea24f: silent ci tests
- Updated dependencies [a6ea24f]
  - @milaboratories/pl-model-common@1.24.5
  - @milaboratories/pl-http@1.2.2
  - @milaboratories/ts-helpers@1.7.2

## 2.16.27

### Patch Changes

- f89a883: full integration oxc
- Updated dependencies [f89a883]
  - @milaboratories/ts-helpers@1.7.1
  - @milaboratories/pl-model-common@1.24.4
  - @milaboratories/pl-http@1.2.1

## 2.16.26

### Patch Changes

- Updated dependencies [0099ff7]
  - @milaboratories/pl-model-common@1.24.3

## 2.16.25

### Patch Changes

- Updated dependencies [4713838]
  - @milaboratories/pl-model-common@1.24.2

## 2.16.24

### Patch Changes

- Updated dependencies [f819dfd]
  - @milaboratories/pl-model-common@1.24.1

## 2.16.23

### Patch Changes

- Updated dependencies [a267fe8]
  - @milaboratories/ts-helpers@1.7.0

## 2.16.22

### Patch Changes

- 0044f7f: Test Stability Improvement

## 2.16.21

### Patch Changes

- Updated dependencies [1694d1a]
  - @milaboratories/ts-helpers@1.6.0
  - @milaboratories/pl-model-common@1.24.0

## 2.16.20

### Patch Changes

- Updated dependencies [fc75a16]
  - @milaboratories/pl-model-common@1.23.0

## 2.16.19

### Patch Changes

- Updated dependencies [88f33fa]
  - @milaboratories/pl-model-common@1.22.0

## 2.16.18

### Patch Changes

- edbbd2e: turn off rest wire protocol autodetection

## 2.16.17

### Patch Changes

- 2762d16: Unauth client now accepts options with logger

## 2.16.16

### Patch Changes

- 2dc3476: Make wire protocol automatic detection to be more stable in slow networks

## 2.16.15

### Patch Changes

- 4fceb9d: More informative errors for empty data in ll_client

## 2.16.14

### Patch Changes

- 6b35c32: gRPC/REST automatic detection

## 2.16.13

### Patch Changes

- Updated dependencies [5deb79a]
  - @milaboratories/pl-model-common@1.21.10

## 2.16.12

### Patch Changes

- ebc6664: WebSocket Bidirectional Stream Implementation

## 2.16.11

### Patch Changes

- ba792d4: Disable gRPC DNS TXT record lookups for service config discovery.

  gRPC's DNS resolver queries TXT records at `_grpc_config.<hostname>` to fetch service configuration. This behavior can trigger unexpected network traffic that may concern users monitoring their network activity. Added `grpc.service_config_disable_resolution` option to disable this while maintaining all other gRPC functionality.

## 2.16.10

### Patch Changes

- Updated dependencies [bf6fe49]
  - @milaboratories/pl-model-common@1.21.9

## 2.16.9

### Patch Changes

- Updated dependencies [2c07d5a]
  - @milaboratories/pl-model-common@1.21.8

## 2.16.8

### Patch Changes

- Updated dependencies [d088e83]
  - @milaboratories/pl-model-common@1.21.7

## 2.16.7

### Patch Changes

- Updated dependencies [17e5fe7]
  - @milaboratories/pl-model-common@1.21.6

## 2.16.6

### Patch Changes

- Updated dependencies [8996bed]
  - @milaboratories/ts-helpers@1.5.4

## 2.16.5

### Patch Changes

- Updated dependencies [6af87a6]
  - @milaboratories/ts-helpers@1.5.3

## 2.16.4

### Patch Changes

- c3ce3ce: Fix a race condition in a flaky test when disconnected from the network

## 2.16.3

### Patch Changes

- Updated dependencies [55b218b]
  - @milaboratories/ts-helpers@1.5.2
  - @milaboratories/pl-model-common@1.21.5

## 2.16.2

### Patch Changes

- 99be920: [ml] Get rid of all unhandled errors/rejections in transactions

## 2.16.1

### Patch Changes

- Updated dependencies [38da155]
  - @milaboratories/pl-model-common@1.21.4

## 2.16.0

### Minor Changes

- 7af7faf: Fix bug where pl-client would remove 80/443 ports from the URL

## 2.15.1

### Patch Changes

- Updated dependencies [bb07805]
  - @milaboratories/pl-model-common@1.21.3

## 2.15.0

### Minor Changes

- d5a8713: Extend grpcProxy to accept auth

### Patch Changes

- Updated dependencies [d5a8713]
  - @milaboratories/pl-model-common@1.21.2

## 2.14.0

### Minor Changes

- a9517a8: Add HTTP(S) proxy support in built-in mode

### Patch Changes

- Updated dependencies [a9517a8]
  - @milaboratories/pl-http@1.2.0

## 2.13.3

### Patch Changes

- Updated dependencies [25c0fed]
  - @milaboratories/ts-helpers@1.5.1

## 2.13.2

### Patch Changes

- Updated dependencies [b979236]
  - @milaboratories/pl-http@1.1.8

## 2.13.1

### Patch Changes

- ee46338: [blocks/mixcr-clonotyping] after running the latest version of MiXCR errors during adding new blocks

## 2.13.0

### Minor Changes

- 916de57: node version bump

### Patch Changes

- Updated dependencies [916de57]
  - @milaboratories/ts-helpers@1.5.0

## 2.12.2

### Patch Changes

- 349375b: Ptabler - saveFrameDirect for exporting data as Parquet PFrame

## 2.12.1

### Patch Changes

- 0432c59: Server platforma info for backend and blocks

## 2.12.0

### Minor Changes

- fc0eb68: Default jitter settings for transactions have been increased.

## 2.11.13

### Patch Changes

- 3d9638e: PFramesDriver run HTTP parquet server
- Updated dependencies [3d9638e]
  - @milaboratories/ts-helpers@1.4.7

## 2.11.12

### Patch Changes

- Updated dependencies [10a5439]
  - @milaboratories/ts-helpers@1.4.6

## 2.11.11

### Patch Changes

- d1ad23e: Update pl-client protobuf

## 2.11.10

### Patch Changes

- b14b2fb: update dist builder
- Updated dependencies [b14b2fb]
  - @milaboratories/pl-http@1.1.7
  - @milaboratories/ts-helpers@1.4.5

## 2.11.9

### Patch Changes

- 3f93434: Packages configuration normalization
- Updated dependencies [3f93434]
  - @milaboratories/ts-helpers@1.4.4
  - @milaboratories/pl-http@1.1.6

## 2.11.8

### Patch Changes

- d1b00dc: Export DefaultRetryOptions
- ca79a4e: Fix eslint errors

## 2.11.7

### Patch Changes

- 4306ff2: Network libraries upgrade: Undici, gRPC ann S3 libraries upgraded to the latest versions
- Updated dependencies [4306ff2]
  - @milaboratories/pl-http@1.1.5

## 2.11.6

### Patch Changes

- Updated dependencies [ff4a709]
  - @milaboratories/ts-helpers@1.4.3

## 2.11.5

### Patch Changes

- Updated dependencies [188ee1e]
  - @milaboratories/ts-helpers@1.4.2

## 2.11.4

### Patch Changes

- 54e22c2: update protofiles twice

## 2.11.3

### Patch Changes

- 4666cae: pl-client and pl-drivers: update proto

## 2.11.2

### Patch Changes

- 37800c5: Public tools packages
- Updated dependencies [37800c5]
  - @milaboratories/ts-helpers@1.4.1
  - @milaboratories/pl-http@1.1.4

## 2.11.1

### Patch Changes

- 3d34876: Fix for closed channel error. All gRPC clients are now used via GrpcClientProvider to refresh underlying transport.

## 2.11.0

### Minor Changes

- babb3eb: - state refresh signal now interupts delay in main loop of synchronized tree
  - added information about final states about resources of the following types: json-gz/object, Null, StreamWorkdir/\*
  - adding transaction time to pl-client stats

### Patch Changes

- c243d64: - network-related dependency upgrade
- Updated dependencies [c243d64]
- Updated dependencies [c7894c2]
  - @milaboratories/pl-http@1.1.3
  - @milaboratories/ts-helpers@1.4.0

## 2.10.2

### Patch Changes

- 49cf7ee: Standard Error serialization/deserialization
- Updated dependencies [49cf7ee]
  - @milaboratories/ts-helpers@1.3.3

## 2.10.1

### Patch Changes

- Updated dependencies [f191f2a]
  - @milaboratories/ts-helpers@1.3.2

## 2.10.0

### Minor Changes

- f7dedbe: - setResourceError method from the backend API exposed
  - createError helper method

## 2.9.3

### Patch Changes

- 2d5ee55: Add names to pl-client errors

## 2.9.2

### Patch Changes

- Updated dependencies [0f511ff]
  - @milaboratories/ts-helpers@1.3.1

## 2.9.1

### Patch Changes

- Updated dependencies [ce87da7]
  - @milaboratories/ts-helpers@1.3.0

## 2.9.0

### Minor Changes

- 01a558e: - deepFreeze of cached resource states
  - isResourceId helper function

### Patch Changes

- Updated dependencies [01a558e]
  - @milaboratories/ts-helpers@1.2.0

## 2.8.2

### Patch Changes

- Updated dependencies [5240867]
  - @milaboratories/ts-helpers@1.1.7

## 2.8.1

### Patch Changes

- Updated dependencies [56d021e]
  - @milaboratories/ts-helpers@1.1.6

## 2.8.0

### Minor Changes

- e65a1a6: Enable gRPC compression

## 2.7.14

### Patch Changes

- 9e9a70f: Configure eslint to all "node" packages
- Updated dependencies [9e9a70f]
  - @milaboratories/ts-helpers@1.1.5
  - @milaboratories/pl-http@1.1.2

## 2.7.13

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
  - @milaboratories/pl-http@1.1.1
  - @milaboratories/ts-helpers@1.1.4

## 2.7.12

### Patch Changes

- 3944280: - gRPC transport library upgrade
  - gRPC code updated and regenerated

## 2.7.11

### Patch Changes

- Updated dependencies [3bf8838]
  - @milaboratories/pl-http@1.1.0

## 2.7.10

### Patch Changes

- Updated dependencies [e6ad278]
  - @milaboratories/pl-http@1.0.7

## 2.7.9

### Patch Changes

- 2c75b72: RNull type constant

## 2.7.8

### Patch Changes

- 1628eec: increase tx timeout: it'll fix `addBlock` via SSH

## 2.7.7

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
  - @milaboratories/pl-http@1.0.6

## 2.7.6

### Patch Changes

- d1f4acf: Network lib upgrade
- Updated dependencies [d1f4acf]
  - @milaboratories/pl-http@1.0.5

## 2.7.5

### Patch Changes

- Updated dependencies [a77b40a]
  - @milaboratories/ts-helpers@1.1.4

## 2.7.4

### Patch Changes

- Updated dependencies [8e92e78]
  - @milaboratories/pl-http@1.0.4

## 2.7.3

### Patch Changes

- 32c7f91: Fixes http-proxy bug in pl-client
- Updated dependencies [02860e7]
  - @milaboratories/pl-http@1.0.3

## 2.7.2

### Patch Changes

- a9b0749: Transaction stats

## 2.7.1

### Patch Changes

- Updated dependencies [8903a30]
  - @milaboratories/pl-http@1.0.2

## 2.7.0

### Minor Changes

- dac7e27: undici and grpc libraries upgrade

### Patch Changes

- 81a1ad7: HTTP2 enabled in HTTP client
- Updated dependencies [93a363a]
- Updated dependencies [dac7e27]
  - @milaboratories/pl-http@1.0.1
  - @milaboratories/ts-helpers@1.1.3

## 2.6.3

### Patch Changes

- Updated dependencies [3dd3a5c]
  - @milaboratories/ts-helpers@1.1.2

## 2.6.2

### Patch Changes

- 80d74a1: Default write tx timeout increased form 20 to 30 seconds

## 2.6.1

### Patch Changes

- b207f86: - client cache size increased to 128 Mb

## 2.6.0

### Minor Changes

- 5113fe4: Separate timeouts for RO and RW transactions. Default timeouts RO = 300s; RW = 20s.

## 2.5.10

### Patch Changes

- 0382abe: Undici & AWS SDK upgrades.

## 2.5.9

### Patch Changes

- 83b50e0: DEFAULT_REQUEST_TIMEOUT changed form 2 seconds to 5 seconds

## 2.5.8

### Patch Changes

- 0573960: "binary" resource added to final predicate, and will be cached from now on

## 2.5.7

### Patch Changes

- Updated dependencies [75b1646]
  - @milaboratories/ts-helpers@1.1.1

## 2.5.6

### Patch Changes

- 50f7459: Dep upgrade, vitest in particular

## 2.5.5

### Patch Changes

- 1d5f1e2: increased default header timeout for http
- 1d5f1e2: dep upgrade

## 2.5.4

### Patch Changes

- 28429fa: Fix a couple of floating promises issues in pl-client

## 2.5.3

### Patch Changes

- 66383b6: Additional resource types support in default "final predicate"

## 2.5.2

### Patch Changes

- 11d30ad: Common final predicate function for pl-client and pl-tree

## 2.5.1

### Patch Changes

- Updated dependencies [9e6e912]
  - @milaboratories/ts-helpers@1.1.0

## 2.5.0

### Minor Changes

- dd26f39: resource data caching layer

## 2.4.21

### Patch Changes

- a5562e9: Added KeepAlive time

## 2.4.20

### Patch Changes

- 36736de: destroy http dispatcher in close method and await termination

## 2.4.19

### Patch Changes

- Updated dependencies [7a04201]
  - @milaboratories/ts-helpers@1.0.30

## 2.4.18

### Patch Changes

- Updated dependencies [1e10161]
  - @milaboratories/ts-helpers@1.0.29

## 2.4.17

### Patch Changes

- Updated dependencies [e65f21d]
  - @milaboratories/ts-helpers@1.0.28

## 2.4.16

### Patch Changes

- 1d1ff16: increased stability of http requests

## 2.4.15

### Patch Changes

- Updated dependencies [fa6d0f2]
  - @milaboratories/ts-helpers@1.0.27

## 2.4.14

### Patch Changes

- Updated dependencies [fcbc2df]
  - @milaboratories/ts-helpers@1.0.26

## 2.4.13

### Patch Changes

- da1e029: add isolatedModules true to the root tsonfig
- Updated dependencies [da1e029]
  - @milaboratories/ts-helpers@1.0.25

## 2.4.12

### Patch Changes

- 0f3f25f: fallback "types", "main" and "module" in package.json
- Updated dependencies [0f3f25f]
  - @milaboratories/ts-helpers@1.0.24

## 2.4.11

### Patch Changes

- 244e3dc: Migration to vite-based build & downgrading lib packages to commonjs package.json type
- Updated dependencies [244e3dc]
  - @milaboratories/ts-helpers@1.0.23
