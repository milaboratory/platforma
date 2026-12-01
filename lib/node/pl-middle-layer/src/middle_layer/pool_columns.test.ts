import { createGlobalPObjectId, createLocalPObjectId } from "@milaboratories/pl-model-common";
import { describe, expect, test } from "vitest";
import { poolRefOf } from "./pool_columns";

describe("poolRefOf", () => {
  test("the ref a result-pool column id stands for", () => {
    expect(poolRefOf(createGlobalPObjectId("block-1", "numbers"))).toEqual({
      __isRef: true,
      blockId: "block-1",
      name: "numbers",
    });
  });

  test("no ref for the id of a column of a block's own outputs", () => {
    expect(poolRefOf(createLocalPObjectId(["main"], "numbers"))).toBeUndefined();
  });
});
