import { HmacSha256Signer } from "@milaboratories/ts-helpers";
import { expect, test } from "vitest";
import { isLocalBlobHandle, newLocalHandle } from "./download_local_handle";
import {
  isRemoteBlobHandle,
  parseRemoteHandle,
  remoteBlobHandleSize,
} from "./download_remote_handle";

const signer = new HmacSha256Signer("abc");

test("a local blob handle is told by its form, without a signer", () => {
  const handle = newLocalHandle("cache/blob-1", signer);
  expect(isLocalBlobHandle(handle)).toBe(true);
  expect(isRemoteBlobHandle(handle)).toBe(false);
  expect(isLocalBlobHandle("upload://upload/x")).toBe(false);
});

test("a remote blob handle gives its size without a signer, as the signed parse does", () => {
  const content = "PlBlob/1/42//1234";
  const handle = `blob+remote://download/${content}#${signer.sign(content)}`;
  expect(isRemoteBlobHandle(handle)).toBe(true);
  expect(isLocalBlobHandle(handle)).toBe(false);
  if (!isRemoteBlobHandle(handle)) return;
  expect(remoteBlobHandleSize(handle)).toBe(1234);
  expect(remoteBlobHandleSize(handle)).toBe(parseRemoteHandle(handle, signer).size);
  expect(isRemoteBlobHandle("blob+remote://download/x#sig")).toBe(false);
});
