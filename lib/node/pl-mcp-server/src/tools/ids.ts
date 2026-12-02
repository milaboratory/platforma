import {
  asBlockId,
  asProjectId,
  createGlobalPObjectId,
  isColumnUniversalKey,
  isPlRef,
  peelJsonLayers,
  stringifyColumnId,
  type ColumnUniversalId,
  type PFrameHandle,
  type PTableHandle,
} from "@milaboratories/pl-model-common";
import type { PluginHandle, PluginName } from "@platforma-sdk/model";
import { z } from "zod";

/**
 * A column id an agent handed back, as a canonical `ColumnUniversalId`, or `undefined` when it
 * is not one.
 *
 * A string may come escaped once or more (an id copied out of JSON): the escaping is peeled. Any
 * of the five key forms (local, global, filtered, discovered, overridden) is re-serialised
 * canonically, so other spacing or key order finds the same column. A PlRef, as an object or as
 * JSON, becomes its `GlobalPObjectId`, without `requireEnrichments`. Anchored ids, column value
 * ids and anything else are not column ids.
 */
export function parseColumnId(raw: unknown): ColumnUniversalId | undefined {
  const key = typeof raw === "string" ? peelJsonLayers(raw)?.value : raw;
  if (isPlRef(key)) return createGlobalPObjectId(key.blockId, key.name);
  if (isColumnUniversalKey(key)) return stringifyColumnId(key);
  return undefined;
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

/** A block id argument of a tool. The agent sends a string; the tool receives a `BlockId`. */
export const blockIdInput = z.string().transform(asBlockId);

/** A plugin handle argument of a tool. */
export const pluginHandleInput = z.string().transform(asPluginHandle);

/** A PFrame handle argument of a tool, as get_block_outputs gave it. */
export const pFrameHandleInput = z.string().transform(asPFrameHandle);

/** A PlRef object: the object form of a block output's `GlobalPObjectId`. */
export const plRefObject = z.object({
  __isRef: z.literal(true),
  blockId: z.string(),
  name: z.string(),
  requireEnrichments: z.literal(true).optional(),
});

/**
 * A column id argument of a tool: any `ColumnUniversalId`, escaped or not, or a PlRef object.
 * The tool receives the canonical id; anything else is refused with a message.
 */
export const columnIdInput = z.union([z.string(), plRefObject]).transform((raw, ctx) => {
  const id = parseColumnId(raw);
  if (id !== undefined) return id;
  ctx.addIssue({
    code: "custom",
    message: "not a column id: copy `columnId` whole from list_columns",
  });
  return z.NEVER;
});

/**
 * The column id argument of a column of a block's PFrame, as list_columns gave it. A frame built
 * by an older block API can list ids that are not `ColumnUniversalId`s, so the string stays as
 * written and the tool finds it in the frame's listing; a PlRef object becomes its
 * `GlobalPObjectId`.
 */
export const frameColumnIdInput = z
  .union([z.string(), plRefObject])
  .transform((raw): string =>
    typeof raw === "string" ? raw : createGlobalPObjectId(raw.blockId, raw.name),
  );

/** A PTable handle argument of a tool, as get_block_outputs gave it. */
export const pTableHandleInput = z.string().transform(asPTableHandle);
