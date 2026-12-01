import {
  asProjectId,
  type Branded,
  type PFrameHandle,
  type PObjectId,
  type PTableHandle,
} from "@milaboratories/pl-model-common";
import type { PluginHandle, PluginName } from "@platforma-sdk/model";
import { z } from "zod";

/** A block's id within its project, as the middle layer gives it (`Project.addBlock`, overview). */
export type BlockId = Branded<string, "BlockId">;

/** Brands a string already known to be a block id, such as one handed back by an agent. */
export function asBlockId(id: string): BlockId {
  return id as BlockId;
}

/** Brands a column id (a `PObjectId`) handed back by an agent, as list_columns gave it. */
export function asPObjectId(id: string): PObjectId {
  return id as PObjectId;
}

/** Brands a plugin handle: a key of a block's plugins, as get_block_state lists them. */
export function asPluginHandle(handle: string): PluginHandle {
  return handle as PluginHandle;
}

/** Brands a plugin name (a plugin type) read from a block's plugin registry. */
export function asPluginName(name: string): PluginName {
  return name as PluginName;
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

/** A plugin handle argument of a tool. */
export const pluginHandleInput = z.string().transform(asPluginHandle);

/** A PFrame handle argument of a tool, as get_block_outputs gave it. */
export const pFrameHandleInput = z.string().transform(asPFrameHandle);

/** A column id argument of a tool, as list_columns gave it. */
export const columnIdInput = z.string().transform(asPObjectId);

/** A PTable handle argument of a tool, as get_block_outputs gave it. */
export const pTableHandleInput = z.string().transform(asPTableHandle);
