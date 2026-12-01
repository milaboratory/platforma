import { ModelAPIVersionMismatchError } from "@milaboratories/pl-errors";
import { BLOCK_STORAGE_FACADE_VERSION } from "@platforma-sdk/model";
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
  return e instanceof ModelAPIVersionMismatchError
    ? errorResult(UNSUPPORTED_BLOCK_API_TEXT)
    : undefined;
}
