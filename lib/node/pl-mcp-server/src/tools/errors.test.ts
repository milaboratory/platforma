import {
  BlockInitParamsRejectedError,
  ModelAPIVersionMismatchError,
} from "@milaboratories/pl-errors";
import { BlockStorageChangedError } from "@milaboratories/pl-middle-layer";
import { asBlockId } from "@milaboratories/pl-model-common";
import { describe, expect, test } from "vitest";
import {
  isBlockInitParamsRejectedError,
  isBlockStorageChangedError,
  isModelApiVersionMismatchError,
} from "./errors";

/** An error made by another copy of the package: same name and fields, another class. */
function copied(name: string, fields: Record<string, unknown> = {}): Error {
  const e = new Error("from another copy");
  e.name = name;
  return Object.assign(e, fields);
}

describe("error guards", () => {
  test("know the errors by name, whichever copy of the package made them", () => {
    expect(isModelApiVersionMismatchError(new ModelAPIVersionMismatchError("b", 2, 1))).toBe(true);
    expect(isModelApiVersionMismatchError(copied("ModelAPIVersionMismatchError"))).toBe(true);

    const rejected = new BlockInitParamsRejectedError("bad");
    expect(isBlockInitParamsRejectedError(rejected)).toBe(true);
    expect(
      isBlockInitParamsRejectedError(copied("BlockInitParamsRejectedError", { reason: "x" })),
    ).toBe(true);

    expect(isBlockStorageChangedError(new BlockStorageChangedError(asBlockId("b"), { a: 1 }))).toBe(
      true,
    );
    expect(
      isBlockStorageChangedError(copied("BlockStorageChangedError", { currentStorage: 1 })),
    ).toBe(true);
  });

  test("take nothing else for them", () => {
    expect(isModelApiVersionMismatchError(new Error("x"))).toBe(false);
    expect(isModelApiVersionMismatchError({ name: "ModelAPIVersionMismatchError" })).toBe(false);
    // Without its reason the error cannot be answered in the block's words.
    expect(isBlockInitParamsRejectedError(copied("BlockInitParamsRejectedError"))).toBe(false);
    expect(isBlockStorageChangedError(copied("BlockStorageChangedError"))).toBe(false);
  });
});
