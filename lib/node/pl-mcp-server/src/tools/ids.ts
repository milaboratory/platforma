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
import { errorMessage } from "./errors";

/**
 * A column id an agent handed back, as a `ColumnUniversalId`, or `undefined` when it is not one.
 * A string may come escaped once or more (an id copied out of JSON): the escaping is peeled. The
 * key is checked to be one of the five forms and serialized canonically at its top level; ids
 * nested in it stay as written. A PlRef, as an object or as JSON, becomes its `GlobalPObjectId`,
 * without `requireEnrichments`.
 */
export function columnIdFromAgent(raw: unknown): ColumnUniversalId | undefined {
  const key = typeof raw === "string" ? peelJsonLayers(raw)?.value : raw;
  if (isPlRef(key)) return createGlobalPObjectId(key.blockId, key.name) as ColumnUniversalId;
  return isColumnUniversalKey(key) ? stringifyColumnId(key) : undefined;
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
 * The tool receives it as {@link columnIdFromAgent} gives it; anything else is refused with a message.
 */
export const columnIdInput = z.union([z.string(), plRefObject]).transform((raw, ctx) => {
  const id = columnIdFromAgent(raw);
  if (id !== undefined) return id;
  ctx.addIssue({
    code: "custom",
    message: "not a column id: copy `columnId` whole from the tool that listed the column",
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

/** A regular expression the pattern of a selector must compile to. */
export function regexText(what: string) {
  return z.string().superRefine((value, ctx) => {
    try {
      new RegExp(value);
    } catch (err) {
      ctx.addIssue({
        code: "custom",
        message: `${what} is not a valid regular expression: ${errorMessage(err)}`,
      });
    }
  });
}
