import { type BlockCodeFeatureFlags, checkBlockFlag } from "@milaboratories/pl-model-common";
import { BLOCK_STORAGE_FACADE_VERSION } from "@platforma-sdk/model";
import { isModelApiVersionMismatchError, refusal, type Refusal } from "./errors";

/**
 * The block API MCP creates and writes blocks on (BlockModelV3): the model API version a create
 * or an update requires of the block pack.
 */
export const SUPPORTED_BLOCK_API = BLOCK_STORAGE_FACADE_VERSION;

/** What a tool answers when the block it would create or write is on another block API. */
export const UNSUPPORTED_BLOCK_API_TEXT =
  "Blocks on block API 1 are not supported; nothing was changed.";

/** The refusal of a block on another block API. */
const UNSUPPORTED_BLOCK_API: Refusal = refusal("unsupported-block-api", UNSUPPORTED_BLOCK_API_TEXT);

/**
 * The guard of every create and write: the refusal for `e` when it is the middle layer's refusal
 * of a block on another block API (`ModelAPIVersionMismatchError`), `undefined` for any other
 * error.
 */
export function unsupportedBlockApi(e: unknown): Refusal | undefined {
  return isModelApiVersionMismatchError(e) ? UNSUPPORTED_BLOCK_API : undefined;
}

/**
 * The same guard asked before a write is planned, from the block's entry in the project overview:
 * the refusal when its feature flags put it on another block API, `undefined` when they put
 * it on {@link SUPPORTED_BLOCK_API}. A block whose pack is not loaded yet has no flags; it is not
 * refused here, and the middle layer's own check decides at the write.
 *
 * So a block on block API 1 is told it is not supported, rather than being refused for whatever
 * its storage, which looks nothing like BlockModelV3 data, fails first.
 */
export function blockApiGuard(block: {
  featureFlags: BlockCodeFeatureFlags | undefined;
}): Refusal | undefined {
  if (block.featureFlags === undefined) return undefined;
  return checkBlockFlag(block.featureFlags, "requiresModelAPIVersion", SUPPORTED_BLOCK_API)
    ? undefined
    : UNSUPPORTED_BLOCK_API;
}
