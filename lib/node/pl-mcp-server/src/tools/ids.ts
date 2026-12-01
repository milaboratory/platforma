import {
  asProjectId,
  type Branded,
  type PFrameHandle,
  type PTableHandle,
} from "@milaboratories/pl-model-common";
import { z } from "zod";

/** A block's id within its project, as the middle layer gives it (`Project.addBlock`, overview). */
export type BlockId = Branded<string, "BlockId">;

/** Brands a string already known to be a block id, such as one handed back by an agent. */
export function asBlockId(id: string): BlockId {
  return id as BlockId;
}

/** Brands a string handed back by an agent as a PFrame handle; the driver says whether it is one. */
export function asPFrameHandle(handle: string): PFrameHandle {
  return handle as PFrameHandle;
}

/** Brands a string handed back by an agent as a PTable handle; the driver says whether it is one. */
export function asPTableHandle(handle: string): PTableHandle {
  return handle as PTableHandle;
}

/**
 * A project id argument of a tool. The agent sends a string; the tool receives a `ProjectId`.
 * Each tool adds its own description.
 */
export const projectIdInput = z.string().transform(asProjectId);

/** A block id argument of a tool. The agent sends a string; the tool receives a {@link BlockId}. */
export const blockIdInput = z.string().transform(asBlockId);

/** A PFrame handle argument of a tool, as get_block_outputs gave it. */
export const pFrameHandleInput = z.string().transform(asPFrameHandle);

/** A PTable handle argument of a tool, as get_block_outputs gave it. */
export const pTableHandleInput = z.string().transform(asPTableHandle);
