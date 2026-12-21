/**
 * Block Storage Facade - Contract between bundled blocks and middle layer.
 *
 * ============================================================================
 * VERSIONING
 * ============================================================================
 *
 * Blocks declare their model API version via the `requiresModelAPIVersion` feature flag
 * (see BlockCodeKnownFeatureFlags). This determines how the middle layer manages block state:
 *
 * - Version 1: Legacy BlockModel - state is {args, uiState}, managed directly by middle layer
 * - Version 2: BlockModelV3 - uses blockStorage with VM-based callbacks (this facade)
 *
 * This facade (BlockStorageFacade) is used by blocks with `requiresModelAPIVersion: 2`.
 * The version number matches the model API version for clarity.
 *
 * ============================================================================
 * BACKWARD COMPATIBILITY WARNING
 * ============================================================================
 *
 * This file documents the FACADE between the SDK (bundled into blocks) and the
 * middle layer. Once a block is published, its SDK version is frozen. The middle
 * layer must support ALL previously released callback signatures indefinitely.
 *
 * RULES:
 * 1. NEVER change the signature of existing callbacks
 * 2. NEVER remove existing callbacks
 * 3. New callbacks CAN be added (old blocks won't register them, middle layer
 *    should handle missing callbacks gracefully)
 * 4. Callback return types can be EXTENDED (add optional fields) but not changed
 * 5. Callback parameter types should remain compatible (middle layer may need
 *    to handle both old and new formats)
 *
 * The facade consists of callbacks registered via `tryRegisterCallback()` with
 * the `__pl_` prefix. These are registered by the SDK when a block loads and
 * called by the middle layer to perform operations.
 *
 * ============================================================================
 * WHAT CAN BE CHANGED FREELY
 * ============================================================================
 *
 * - Middle layer code (lib/node/pl-middle-layer)
 * - SDK internal implementation (as long as callback contracts are preserved)
 * - SDK exports used ONLY by middle layer (not by blocks themselves)
 * - New SDK features that don't affect existing callbacks
 *
 * @module block_storage_facade
 */

import type { MutateStoragePayload } from "./block_storage";
import type { ConfigRenderLambda } from "./bconfig";
import { createRenderLambda, tryRegisterCallback } from "./internal";
import type { ArgsIssue, StringifiedJson } from "@milaboratories/pl-model-common";

// =============================================================================
// Facade Version
// =============================================================================

/**
 * The current facade version. This value is used for `requiresModelAPIVersion`
 * feature flag in BlockModelV3.
 */
export const BLOCK_STORAGE_FACADE_VERSION = 2;

// =============================================================================
// Facade Callback Names
// =============================================================================

/**
 * All facade callback names as constants.
 * These are the source of truth - the interface is derived from these.
 *
 * IMPORTANT: When adding a new callback:
 * 1. Add the constant here
 * 2. Add the callback signature to FacadeCallbackTypes below
 * 3. The BlockStorageFacade type will automatically include it
 */
export const BlockStorageFacadeCallbacks = {
  StorageApplyUpdate: "__pl_storage_applyUpdate",
  StorageDebugView: "__pl_storage_debugView",
  StorageMigrate: "__pl_storage_migrate",
  ArgsDerive: "__pl_args_derive",
  PrerunArgsDerive: "__pl_prerunArgs_derive",
  StorageInitial: "__pl_storage_initial",
  InitializationParamsDerive: "__pl_initializationParams_derive",
  StorageInitialFromParams: "__pl_storage_initialFromParams",
  InitializationParamsValidate: "__pl_initializationParams_validate",
  StorageApplyParams: "__pl_storage_applyParams",
} as const;

/**
 * Callbacks a block registers only when its model declares what they run. A block's config lists
 * their handles only then, so whoever reads the config knows whether it may call them; the
 * defaults filled in for a config that lists no callbacks leave them out.
 */
const OptionalFacadeCallbacks = {
  StorageApplyParams: BlockStorageFacadeCallbacks.StorageApplyParams,
} as const;

/**
 * Creates a map of lambda handles from a callbacks constant object.
 * Keys are the callback string values (e.g., '__pl_storage_applyUpdate').
 */
function createFacadeHandles<T extends Record<string, string>>(
  callbacks: T,
): { [K in T[keyof T]]: ConfigRenderLambda } {
  return Object.fromEntries(
    Object.values(callbacks).map((handle) => [handle, createRenderLambda({ handle })]),
  ) as { [K in T[keyof T]]: ConfigRenderLambda };
}

const { StorageApplyParams: _optional, ...requiredFacadeCallbacks } = BlockStorageFacadeCallbacks;

/**
 * Lambda handles of the facade callbacks every block registers.
 * Used by the middle layer to invoke callbacks via executeSingleLambda().
 */
export const BlockStorageFacadeHandles = createFacadeHandles(requiredFacadeCallbacks);

/**
 * Lambda handles of the facade callbacks a block registers only when its model declares what
 * they run (see {@link BlockStorageFacadeCallbacks.StorageApplyParams}).
 */
export const BlockStorageFacadeOptionalHandles = createFacadeHandles(OptionalFacadeCallbacks);

// =============================================================================
// Facade Interface (source of truth for callback signatures)
// =============================================================================

/**
 * The complete facade interface between bundled blocks (SDK) and middle layer.
 *
 * This interface defines ALL callbacks that a block registers. The middle layer
 * calls these callbacks to perform storage operations.
 *
 * ALL types are inlined to simplify versioning - when a callback changes,
 * the entire signature is visible in one place.
 *
 * BACKWARD COMPATIBILITY:
 * - This interface can only be EXTENDED, never shrunk
 * - Existing callback signatures MUST NOT change
 * - Middle layer should use Partial<BlockStorageFacade> when dealing with
 *   blocks of unknown version (older blocks may not have all callbacks)
 *
 * Each callback is documented with:
 * - Purpose and when it's called
 * - Parameter descriptions
 * - Return value description
 */
export interface BlockStorageFacade {
  /**
   * Apply state update to storage.
   * Called when UI updates block state (setState) or plugin data.
   * @param currentStorageJson - Current storage as JSON string
   * @param payload - Update payload with operation type and value
   * @returns Updated storage as JSON string
   */
  [BlockStorageFacadeCallbacks.StorageApplyUpdate]: (
    currentStorageJson: StringifiedJson,
    payload: MutateStoragePayload,
  ) => StringifiedJson;

  /**
   * Get debug view of storage.
   * Called by developer tools to inspect storage state.
   * @param storageJson - Storage as JSON string (or undefined for new blocks)
   * @returns JSON string containing StorageDebugView
   */
  [BlockStorageFacadeCallbacks.StorageDebugView]: (
    storageJson: StringifiedJson | undefined,
  ) => StringifiedJson;

  /**
   * Run storage migration.
   * Called when block loads to migrate data to latest version.
   * @param currentStorageJson - Current storage as JSON string (or undefined for new blocks)
   * @returns Migration result - either error or success with new storage
   */
  [BlockStorageFacadeCallbacks.StorageMigrate]: (
    currentStorageJson: StringifiedJson | undefined,
  ) =>
    | { error: string }
    | {
        error?: undefined;
        newStorageJson: StringifiedJson;
        info: string;
      };

  /**
   * Derive args from storage.
   * Called to get block configuration args from storage, and whether the block may run them.
   *
   * A middle layer that predates args issues reads only `error` and `value`, and each variant
   * means the same to it as before: `value` is runnable args, `error` is no args. A block built
   * with an SDK that predates args issues returns `{ error }` or `{ value }` with no `issues`.
   *
   * @param storageJson - Storage as JSON string
   * @returns One of:
   *   - `{ error }`: `args()` threw, so there are no args;
   *   - `{ error, args, issues }`: args were built, but the block's `argsIssues()` found errors in
   *     them, so the block must not run; `error` joins the error messages, `issues` lists every
   *     issue;
   *   - `{ value, issues }`: args the block may run; `issues` holds the warnings.
   */
  [BlockStorageFacadeCallbacks.ArgsDerive]: (
    storageJson: StringifiedJson,
  ) =>
    | { error: string }
    | { error: string; args: unknown; issues: ArgsIssue[] }
    | { error?: undefined; value: unknown; issues: ArgsIssue[] };

  /**
   * Derive prerunArgs from storage.
   * Called to get prerun args; falls back to args callback if not registered.
   *
   * A block with its own prerunArgs is staged with them unless its `prerunArgsIssues()` finds errors
   * in them. A block without its own prerunArgs is staged with its args unless its `argsIssues()`
   * finds errors in them.
   *
   * A middle layer that predates args issues reads only `error` and `value`: `value` is args to
   * stage, `error` skips staging. A block built with an SDK that predates args issues returns
   * `{ error }` or `{ value }` with no `issues`.
   *
   * @param storageJson - Storage as JSON string
   * @returns One of:
   *   - `{ error }`: the lambda building the prerun args threw;
   *   - `{ error, issues }`: prerun args were built, but errors were found in them, so the block
   *     is not staged; `error` joins the error messages, `issues` lists every issue;
   *   - `{ value, issues }`: args to stage, `undefined` to skip staging; `issues` holds the
   *     warnings.
   */
  [BlockStorageFacadeCallbacks.PrerunArgsDerive]: (
    storageJson: StringifiedJson,
  ) =>
    | { error: string }
    | { error: string; issues: ArgsIssue[] }
    | { error?: undefined; value: unknown; issues: ArgsIssue[] };

  /**
   * Get initial storage JSON for new blocks.
   * Called when creating a new block to get complete initial storage.
   * @returns Initial storage as JSON string
   */
  [BlockStorageFacadeCallbacks.StorageInitial]: () => StringifiedJson;

  /**
   * Derive this block's template entry params from storage.
   * Called when exporting the project as a template.
   *
   * Every V3 block declares `.templateParams()` — the model does not build without
   * it — so every export produces params. A block whose state carries nothing worth
   * restoring returns `{}`, which is written out and used as-is by init.
   *
   * The returned params are written out exactly as they come back, references included: the
   * template engine carrying them recognizes nothing in there, and the block that receives
   * them on the way back in is what repoints them. The caller supplies everything else in the
   * entry — `id`, `kind` — so the lambda cannot set them.
   *
   * @param storageJson - Storage as JSON string
   * @returns Either an error, or the params to write
   */
  [BlockStorageFacadeCallbacks.InitializationParamsDerive]: (
    storageJson: StringifiedJson,
  ) => { error: string } | { error?: undefined; value: unknown };

  /**
   * Get initial storage JSON for a block created from params.
   * Called when applying a template, once per entry that carries `params`.
   *
   * The mirror image of {@link BlockStorageFacadeCallbacks.InitializationParamsDerive}:
   * that one turns storage into params, this one turns params into storage. Every
   * applied entry comes through here, including one whose file omitted `params` —
   * an omitted key is read as `{}` and checked like any other value, so no entry
   * reaches a block without passing its kind's contract.
   * {@link BlockStorageFacadeCallbacks.StorageInitial} stays the UI-creation path,
   * where there are genuinely no params.
   *
   * Separate from `StorageInitial` rather than an optional argument to it,
   * deliberately: a block bundled with an older SDK does not register this
   * callback at all, so the caller sees it missing and can say so. Widening
   * `StorageInitial` would instead have that block silently ignore the params and
   * produce a default-initialized block that looks successfully applied.
   *
   * The params arrive as ordinary live params — references are `PlRef`s, already
   * pointing at the ids the target project just assigned. Resolution happens in
   * the engine, before this call, so a block's init factory never handles a
   * template-local reference.
   *
   * Errors are returned, not thrown: a factory rejecting params it cannot use is
   * an expected outcome for a hand-written template file, and every entry's
   * problem is reported together.
   *
   * **Also where the entry's references are pointed at this project.** Params reach here
   * exactly as the file held them: nothing between the block that exported them and this call
   * marks a reference, reads one, or rewrites one, because recognizing one means knowing the
   * reference system and this bundle is where that knowledge lives. `blockIdsJson` maps each
   * template-local entry id to the block id it was given, holding the entries created so far —
   * so an id it does not name is left alone, and a reference to an entry created later names
   * nothing rather than naming the wrong block.
   *
   * Relocating and initializing are one call rather than two because every call
   * re-instantiates the runtime and re-evaluates the whole model bundle: splitting them would
   * parse the block twice per entry to produce an intermediate only the second half reads.
   *
   * @param paramsJson - The entry's params as JSON string, as the file held them
   * @param blockIdsJson - template-local entry id → assigned block id, as a JSON object
   * @returns Either an error, or the initial storage as JSON string
   */
  [BlockStorageFacadeCallbacks.StorageInitialFromParams]: (
    paramsJson: StringifiedJson,
    blockIdsJson: StringifiedJson,
  ) => { error: string } | { error?: undefined; storageJson: StringifiedJson };

  /**
   * Check params against this block's kind, creating nothing.
   *
   * Called once per entry before a template is applied, so params a kind rejects are
   * reported against the entry that carries them while there is still no project — the
   * same reason references and ids are checked before construction starts. Applying
   * without this call is safe but worse: `StorageInitialFromParams` runs the same check
   * and refuses, by which point earlier entries have already been created.
   *
   * A pass carries nothing back but its own absence of error: every kind declares a
   * parser, so a pass means the params were checked against the contract, not merely
   * that they were valid JSON.
   *
   * Reference ids inside the params may be placeholders at this point: the check runs
   * before blocks exist, so what is verified is the shape of the params, not what they
   * point at.
   *
   * @param paramsJson The entry's params as JSON string
   * @returns Why the params were rejected, or nothing
   */
  [BlockStorageFacadeCallbacks.InitializationParamsValidate]: (
    paramsJson: StringifiedJson,
  ) => { error: string } | { error?: undefined };

  /**
   * Put params onto the block's live data with the block's own `applyParams`.
   *
   * Registered, and listed in the block's config, only when the block declares `applyParams`
   * (`BlockModelV3.applyParams`); a block without it, or bundled with an older SDK, has no such
   * callback, and the caller builds data from params with
   * {@link BlockStorageFacadeCallbacks.StorageInitialFromParams} instead.
   *
   * The params get what the from-params path gives them: the readable reference spelling is
   * expanded and the kind's parser checks them; its output is what `applyParams` gets. They are
   * live params, so nothing is relocated: references name blocks of this project.
   *
   * The data must be at the data model's current version, the one `applyParams` is written
   * against; data waiting for a migration is refused. Plugin data and everything else in the
   * storage stay as they are. Nothing is written: the caller decides what to do with the result.
   *
   * @param storageJson - Current storage as JSON string
   * @param paramsJson - The new params as JSON string, whole
   * @returns Either an error, or the storage with the params applied as JSON string
   */
  [BlockStorageFacadeCallbacks.StorageApplyParams]?: (
    storageJson: StringifiedJson,
    paramsJson: StringifiedJson,
  ) => { error: string } | { error?: undefined; storageJson: StringifiedJson };
}

/**
 * Register all facade callbacks at once. The types ensure every required callback is provided;
 * an optional one left undefined is not registered.
 */
export function registerFacadeCallbacks(callbacks: BlockStorageFacade): void {
  for (const key of Object.values(BlockStorageFacadeCallbacks)) {
    const callback = callbacks[key];
    if (callback !== undefined) tryRegisterCallback(key, callback as (...args: any[]) => any);
  }
}
