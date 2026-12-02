import {
  asBlockId,
  asProjectId,
  createColumnDiscoveredId,
  createColumnFilteredId,
  createColumnOverriddenId,
  createGlobalPObjectId,
  createLocalPObjectId,
  isPlRef,
  peelJsonLayers,
  type AxisFilterByIdx,
  type AxisQualification,
  type ColumnUniversalId,
  type PFrameHandle,
  type PObjectId,
  type PTableHandle,
  type SpecOverrides,
} from "@milaboratories/pl-model-common";
import type { PluginHandle, PluginName } from "@platforma-sdk/model";
import { z } from "zod";

/**
 * A column id an agent handed back, as a canonical `ColumnUniversalId`, or `undefined` when it
 * is not one.
 *
 * A string may come escaped once or more (an id copied out of JSON): the escaping is peeled. Any
 * of the five key forms (local, global, filtered, discovered, overridden) is checked and rebuilt
 * with the SDK's factories, every id nested in it too (the source of a filtered or overridden id;
 * the column, each linker of the path and each key of `queriesQualifications` of a discovered
 * one), so other spacing or key order at any depth finds the same column. A PlRef, as an object
 * or as JSON, becomes its `GlobalPObjectId`, without `requireEnrichments`. Anchored ids, column
 * value ids, a key that carries only its marker, one that carries the markers of two forms, and
 * anything with such an id nested in it are not column ids.
 *
 * Nor is a nesting the SDK never builds, which the factories would otherwise rebuild into an id
 * no block or table made: a filtered id over a filtered one (filters merge into one), an
 * overridden id over an overridden one (overrides merge into one), and a filtered id over an
 * overridden one (an override wraps a filter, not the reverse). A discovered id may wrap an
 * overridden one: discovery keeps a column whose spec the engine reports differently as an
 * override of it, its hit and its linkers alike.
 */
export function parseColumnId(raw: unknown): ColumnUniversalId | undefined {
  return parseColumnIdWithForm(raw)?.id;
}

/** The form of a parsed key: which marker it carries, local and global ids being leaves. */
type KeyForm = "leaf" | "filtered" | "overridden" | "discovered";

/** A parsed column id and its form, so the id wrapping it can check the nesting. */
type ParsedColumnId = { id: ColumnUniversalId; form: KeyForm };

/** {@link parseColumnId} that also says the form of the id. */
function parseColumnIdWithForm(raw: unknown): ParsedColumnId | undefined {
  return parseColumnKey(typeof raw === "string" ? peelJsonLayers(raw)?.value : raw);
}

/** The field that marks each key form; a key carries exactly one of them. */
const KEY_MARKERS = ["resolvePath", "__isRef", "__isFiltered", "__isDiscovered", "__isOverridden"];

/** {@link parseColumnId} over a parsed key. */
function parseColumnKey(key: unknown): ParsedColumnId | undefined {
  if (!isRecord(key)) return undefined;
  if (KEY_MARKERS.filter((marker) => key[marker] !== undefined).length !== 1) return undefined;

  if (isPlRef(key))
    return isString(key.blockId) && isString(key.name)
      ? { id: createGlobalPObjectId(key.blockId, key.name), form: "leaf" }
      : undefined;

  if (key.resolvePath !== undefined) {
    const { resolvePath, name } = key;
    return isStringArray(resolvePath) && isString(name)
      ? { id: createLocalPObjectId(resolvePath, name), form: "leaf" }
      : undefined;
  }

  if (key.__isFiltered === true) {
    const source = parseNestedColumnId(key.source);
    const { axisFilters } = key;
    if (source === undefined || !Array.isArray(axisFilters) || !axisFilters.every(isAxisFilter))
      return undefined;
    // Filters merge into one filtered id, and an override wraps a filter, never the reverse.
    if (source.form === "filtered" || source.form === "overridden") return undefined;
    return { id: createColumnFilteredId({ source: source.id, axisFilters }), form: "filtered" };
  }

  if (key.__isOverridden === true) {
    const source = parseNestedColumnId(key.source);
    const { specOverrides } = key;
    if (source === undefined || !isSpecOverrides(specOverrides)) return undefined;
    // Overrides merge into one overridden id: the factory would merge these, making another id.
    if (source.form === "overridden") return undefined;
    return {
      id: createColumnOverriddenId({ source: source.id, specOverrides }),
      form: "overridden",
    };
  }

  if (key.__isDiscovered === true) {
    const id = parseDiscoveredKey(key);
    return id === undefined ? undefined : { id, form: "discovered" };
  }

  return undefined;
}

/** The discovered form of {@link parseColumnKey}: the only one with more than one nested id. */
function parseDiscoveredKey(key: Record<string, unknown>): ColumnUniversalId | undefined {
  const column = parseNestedColumnId(key.column)?.id;
  if (column === undefined) return undefined;

  let path: { type: "linker"; column: ColumnUniversalId }[] | undefined;
  if (key.path !== undefined) {
    if (!Array.isArray(key.path)) return undefined;
    path = [];
    for (const item of key.path) {
      if (!isRecord(item) || item.type !== "linker") return undefined;
      const linker = parseNestedColumnId(item.column)?.id;
      if (linker === undefined) return undefined;
      path.push({ type: "linker", column: linker });
    }
  }

  let columnQualifications: AxisQualification[] | undefined;
  if (key.columnQualifications !== undefined) {
    if (!isQualifications(key.columnQualifications)) return undefined;
    columnQualifications = key.columnQualifications;
  }

  let queriesQualifications: Record<PObjectId, AxisQualification[]> | undefined;
  if (key.queriesQualifications !== undefined) {
    if (!isRecord(key.queriesQualifications)) return undefined;
    queriesQualifications = {};
    for (const [written, qualifications] of Object.entries(key.queriesQualifications)) {
      const queryId = parseNestedColumnId(written)?.id;
      // Two spellings of one id would give one key two lists.
      if (queryId === undefined || !isQualifications(qualifications)) return undefined;
      if (queryId in queriesQualifications) return undefined;
      // The SDK types the key as a leaf; the id is canonical whichever form it takes.
      queriesQualifications[queryId as PObjectId] = qualifications;
    }
  }

  return createColumnDiscoveredId({ column, path, columnQualifications, queriesQualifications });
}

/** An id nested in another: a string, which must itself be a column id. */
function parseNestedColumnId(raw: unknown): ParsedColumnId | undefined {
  return isString(raw) ? parseColumnIdWithForm(raw) : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every(isString);
}

/** An optional field that, when present, passes `check`. */
function isAbsentOr(value: unknown, check: (value: unknown) => boolean): boolean {
  return value === undefined || check(value);
}

/** One `[axis index, value]` of a filtered id. */
function isAxisFilter(value: unknown): value is AxisFilterByIdx {
  if (!Array.isArray(value) || value.length !== 2) return false;
  const [index, filterValue] = value;
  return (
    Number.isInteger(index) &&
    index >= 0 &&
    (isString(filterValue) || typeof filterValue === "number")
  );
}

/** The qualifications of a discovered id: an axis selector and its context domain each. */
function isQualifications(value: unknown): value is AxisQualification[] {
  return Array.isArray(value) && value.every(isQualification);
}

function isQualification(value: unknown): value is AxisQualification {
  return isRecord(value) && isAxisSelector(value.axis) && isStringRecord(value.contextDomain);
}

function isAxisSelector(value: unknown): boolean {
  return (
    isRecord(value) &&
    isString(value.name) &&
    isAbsentOr(value.type, isString) &&
    isAbsentOr(value.domain, isStringRecord) &&
    isAbsentOr(value.contextDomain, isStringRecord) &&
    isAbsentOr(value.parentAxes, (p) => Array.isArray(p) && p.every(isAxisSelector))
  );
}

/** The spec overrides of an overridden id; an axis patch is checked to be an object. */
function isSpecOverrides(value: unknown): value is SpecOverrides {
  return (
    isRecord(value) &&
    isAbsentOr(value.domain, isStringRecord) &&
    isAbsentOr(value.contextDomain, isStringRecord) &&
    isAbsentOr(value.annotations, isStringRecord) &&
    isAbsentOr(
      value.axesSpec,
      (patches) =>
        isRecord(patches) &&
        Object.entries(patches).every(([index, patch]) => /^\d+$/.test(index) && isRecord(patch)),
    )
  );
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
