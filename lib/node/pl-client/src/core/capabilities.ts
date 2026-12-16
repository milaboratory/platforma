/**
 * Backend capability tokens advertised by pl in
 * `MaintenanceAPI.Ping.Response.capabilities`.
 * Capabilities affect behaviour of inner ML mechanisms and allow
 * to detect incompatibilities between blocks and backend via
 * via `TemplateDataV3.requiredCapabilities`.
 *
 * Keep tokens in sync with the backend's advertised list. Format is
 * `<feature>:<version>`; bump the version when wire semantics change.
 *
 * Shared across:
 *   - `@milaboratories/pl-client`        — client-side capability checks
 *   - `@platforma-sdk/tengo-builder`     — populates `requiredCapabilities` at compile time
 *   - `@platforma-sdk/block-tools`       — copies it onto the published manifest
 *   - `@milaboratories/pl-middle-layer`  — checks it at install time
 */
export type BackendCapability =
  | "auth:v2"
  | "treeFilter:v2"
  // Delta tree reads: Tree, ResourceAPI.Get and ResourceKVAPI.List accept a
  // changed_since_token and answer with only what changed since it. Narrower in name
  // than in reach, since it gates all three.
  | "treeChangedSince:v1"
  // Same token, different wire contract: an unchanged resource is omitted and ends the walk.
  // v1 backends instead emit a body-less frame for it, which this client reads as a stop
  // marker, so delta tree sync is gated on v2.
  | "treeChangedSince:v2"
  | "wasm:v1"
  // wasm:v1 plus the WASI 0.2.12 CLI world (wasi:cli/exit exit-with-code) and the call deadline
  // during instantiation. Components built with Rust >= 1.100 need it. Backends that advertise
  // it also advertise wasm:v1.
  | "wasm:v2"
  // Advertised only where the deployment actually has scratch storage, not merely where the
  // build understands a 'scratchFreeSpace' request: a client that sees this stops arranging
  // its own temporary storage. Off unless pl was started with --has-scratch-space.
  | "scratchSpace:v1"
  // Project-sharing capability tokens.
  | "crossTreeRefs:v1" // cross-color field attach (accept a foreign-colored shared envelope)
  // All user roles can list users (recipient picker). A v2 backend advertises it only when
  // its configuration lets all roles list users.
  | "userListing:v1"
  // ListUsers controls access per client role: a role that cannot list users gets
  // PERMISSION_DENIED. GetSessionInfo.can_list_users tells if the caller's role can list users.
  | "userListing:v2"
  | "publicGrants:v1" // public (everyone) grants allowed for any role
  | "txListGrants:v1" // list grants inside a transaction (batched recipient reads)
  // Optional fields declared in resource schemas, created in the creating transaction before any
  // explicit input lock.
  | "optionalFieldsInSchemas:v1"
  // The instance statistics context: one per instance, readable by every user, its readings
  // written by the executor runner (CPU, RAM, GPU, jobs).
  | "instanceStats:v1"
  // TengoTemplateInstall: the backend materializes a block workflow from a pack stored in a Blob.
  | "templateInstall:v1"
  // SnapshotAPI: an admin starts a snapshot create and watches it.
  | "snapshotCreate:v1";

/**
 * Client capability tokens that this client implements. The backend lists the
 * tokens it requires in `MaintenanceAPI.Ping.Response.required_capabilities`;
 * a client that does not know one of them refuses to work with that backend
 * (see `ClientUpdateRequiredError`).
 *
 * These are client features, not backend features: never put a
 * `BackendCapability` here. Add a token when the client gets the feature the
 * backend will start to require, in a release before the backend that requires
 * it. Never remove a token.
 */
export function supportedClientCapabilities(): readonly string[] {
  return [];
}

/** Returns the tokens of `required` that this client does not implement, in their order. */
export function missingClientCapabilities(required: readonly string[] | undefined): string[] {
  const supported = supportedClientCapabilities();
  return (required ?? []).filter((capability) => !supported.includes(capability));
}

/** True iff `capabilities` advertises the requested token. */
export function hasCapability(
  capabilities: readonly string[] | undefined,
  capability: BackendCapability,
): boolean {
  return capabilities?.includes(capability) ?? false;
}
