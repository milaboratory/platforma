import type { PFrameHandle, PObjectId } from "@milaboratories/pl-model-common";
import { expect, test } from "vitest";
import { hasPFrameHandleForm } from "./handle_form";
import { stableKeyFromFullPTableDef } from "./ptable_shared";

test("a handle the driver makes has the handle form", () => {
  const handle = stableKeyFromFullPTableDef({
    pFrameHandle: "f".repeat(64) as PFrameHandle,
    tableSpec: [],
    dataQuery: { type: "column", column: "c1" as PObjectId },
  });
  expect(hasPFrameHandleForm(handle)).toBe(true);
});

test("other strings do not", () => {
  expect(hasPFrameHandleForm("A".repeat(64))).toBe(false);
  expect(hasPFrameHandleForm("f".repeat(63))).toBe(false);
  expect(hasPFrameHandleForm(`${"f".repeat(64)}0`)).toBe(false);
  expect(hasPFrameHandleForm("blob+local://download/x#sig")).toBe(false);
});
