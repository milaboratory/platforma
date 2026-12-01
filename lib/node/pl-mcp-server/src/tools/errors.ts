/**
 * Guards for the errors of the middle layer the tools answer in their own words. They go by the
 * error's name, as the middle layer's `isProjectInUseError` does, not by `instanceof`: the server
 * and the application can each load their own copy of the package that defines an error class.
 */

/** Whether `e` is a `ModelAPIVersionMismatchError` (pl-errors): a block on another block API. */
export function isModelApiVersionMismatchError(e: unknown): e is Error {
  return e instanceof Error && e.name === "ModelAPIVersionMismatchError";
}

/**
 * Whether `e` is a `BlockInitParamsRejectedError` (pl-errors): the block declined its
 * initialization params; `reason` says why, in the block's own words.
 */
export function isBlockInitParamsRejectedError(e: unknown): e is Error & { reason: string } {
  return (
    e instanceof Error &&
    e.name === "BlockInitParamsRejectedError" &&
    "reason" in e &&
    typeof e.reason === "string"
  );
}

/**
 * Whether `e` is a `BlockStorageChangedError` (pl-middle-layer): a conditional write found the
 * block's storage changed; `currentStorage` is what it found.
 */
export function isBlockStorageChangedError(e: unknown): e is Error & { currentStorage: unknown } {
  return e instanceof Error && e.name === "BlockStorageChangedError" && "currentStorage" in e;
}
