import { type BlockCodeFeatureFlags, checkBlockFlag } from "@milaboratories/pl-model-common";
import { BLOCK_STORAGE_FACADE_VERSION } from "@platforma-sdk/model";
import { isModelApiVersionMismatchError } from "./errors";
import { errorResult } from "./types";

/**
 * The block API MCP creates and writes blocks on (BlockModelV3): the model API version a create
 * or an update requires of the block pack.
 */
export const SUPPORTED_BLOCK_API = BLOCK_STORAGE_FACADE_VERSION;

/** What a tool answers when the block it would create or write is on another block API. */
export const UNSUPPORTED_BLOCK_API_TEXT =
  "Blocks on block API 1 are not supported; nothing was changed.";

/**
 * The guard of every create and write: the error result for `e` when it is the middle layer's
 * refusal of a block on another block API (`ModelAPIVersionMismatchError`), `undefined` for any
 * other error.
 */
export function unsupportedBlockApiResult(e: unknown) {
  return isModelApiVersionMismatchError(e) ? errorResult(UNSUPPORTED_BLOCK_API_TEXT) : undefined;
}

/**
 * The same guard asked before a write is planned, from the block's entry in the project overview:
 * the error result when its feature flags put it on another block API, `undefined` when they put
 * it on {@link SUPPORTED_BLOCK_API}. A block whose pack is not loaded yet has no flags; it is not
 * refused here, and the middle layer's own check decides at the write.
 *
 * So a block on block API 1 is told it is not supported, rather than being refused for whatever
 * its storage, which looks nothing like BlockModelV3 data, fails first.
 */
export function blockApiGuardResult(block: { featureFlags: BlockCodeFeatureFlags | undefined }) {
  if (block.featureFlags === undefined) return undefined;
  return isOnSupportedBlockApi(block.featureFlags)
    ? undefined
    : errorResult(UNSUPPORTED_BLOCK_API_TEXT);
}

/** Whether a block pack with these feature flags is on {@link SUPPORTED_BLOCK_API}. */
export function isOnSupportedBlockApi(featureFlags: BlockCodeFeatureFlags): boolean {
  return checkBlockFlag(featureFlags, "requiresModelAPIVersion", SUPPORTED_BLOCK_API);
}
