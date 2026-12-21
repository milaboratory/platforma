/** Handle of remote blob. This handle is issued as soon as the data becomes
 * available on the remote server. */

import type { Signer } from "@milaboratories/ts-helpers";
import type { OnDemandBlobResourceSnapshot } from "../types";
import type { RemoteBlobHandle } from "@milaboratories/pl-model-common";
import {
  createSignedResourceId,
  parseSignedResourceId,
  signatureToBase64Url,
  base64UrlToSignature,
} from "@milaboratories/pl-client";
import { ResourceInfo } from "@milaboratories/pl-tree";
import { getSize } from "../types";

// https://regex101.com/r/Q4YdTa/5
// resourceSig segment is base64url-encoded signature (may be empty)
const remoteHandleRegex =
  /^blob\+remote:\/\/download\/(?<content>(?<resourceType>.+)\/(?<resourceVersion>.+?)\/(?<resourceId>\d+?)\/(?<resourceSig>[A-Za-z0-9_-]*)\/(?<size>\d+?))#(?<signature>.*)$/;

export function newRemoteHandle(
  rInfo: OnDemandBlobResourceSnapshot,
  signer: Signer,
): RemoteBlobHandle {
  const { globalId, signature: resourceSig } = parseSignedResourceId(rInfo.id);
  const sigSegment = signatureToBase64Url(resourceSig);
  let content = `${rInfo.type.name}/${rInfo.type.version}/${globalId}/${sigSegment}/${getSize(rInfo)}`;

  return `blob+remote://download/${content}#${signer.sign(content)}` as RemoteBlobHandle;
}

export function isRemoteBlobHandle(handle: string): handle is RemoteBlobHandle {
  return Boolean(handle.match(remoteHandleRegex));
}

/**
 * The size in bytes of the blob a remote handle stands for, as the handle carries it. Needs no
 * signer: the signature is not checked, so a size read here is not proof the handle is genuine.
 */
export function remoteBlobHandleSize(handle: RemoteBlobHandle): number {
  const parsed = handle.match(remoteHandleRegex);
  if (parsed === null) throw new Error(`Remote handle is malformed: ${handle}`);
  return Number(parsed.groups!.size);
}

export function parseRemoteHandle(
  handle: RemoteBlobHandle,
  signer: Signer,
): {
  info: ResourceInfo;
  size: number;
} {
  const parsed = handle.match(remoteHandleRegex);
  if (parsed === null) {
    throw new Error(`Remote handle is malformed: ${handle}, matches: ${parsed}`);
  }

  const { content, resourceType, resourceVersion, resourceId, resourceSig, size, signature } =
    parsed.groups!;

  signer.verify(content, signature, `Signature verification failed for ${handle}`);

  const sig = resourceSig ? base64UrlToSignature(resourceSig) : undefined;

  return {
    info: {
      id: createSignedResourceId(BigInt(resourceId), sig),
      type: { name: resourceType, version: resourceVersion },
    },
    size: Number(size),
  };
}
