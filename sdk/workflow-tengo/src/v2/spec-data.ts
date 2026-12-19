/**
 * The data a spec function's `data` gives, made into what a run exports, by the block ABI's rules on announced data
 * (platforma2's `AnnouncedItem`, `ColumnValues` and `JsonColumnData`): each item the data names, at its path in the
 * announcement that `specs` gave, a column's rows as the text of one `JsonColumnData` and a `Json` item's data as its
 * JSON text.
 *
 * `:v2.spec-function` runs it in the sandbox of the SDK's own helpers, on the JSON text of both trees, so no value
 * passes through Tengo's JSON decoder. {@link prepareData} checks all the data and keeps each item until it is
 * exported; {@link dataText} then makes the text of one item per call, so neither an answer nor the sandbox holds
 * all the texts at once.
 */
import type { Json, JsonObject } from "./spec-names";

/** An item's data as the run exports it: a column's `JsonColumnData` or a `Json` item's value, and the item's id. */
export type ExportedData = readonly [kind: "column" | "json", id: string];

/** An item whose data is checked and not yet exported. */
type Kept = {
  /** The item's spec. */
  readonly spec: JsonObject;
  /** Its data, as `data` gave it. */
  readonly value: Json;
  /** Whose data it is, for messages. */
  readonly where: string;
};

/** The data of a tree of announced items, at the same paths; an item with no data, and a folder with none, is left out. */
export type DataTree = { readonly [name: string]: DataTree | ExportedData };

/** A column's data as the backend holds it in one `PColumnData/Json` resource. */
type JsonColumnData = {
  /** The number of the column's axes. */
  readonly keyLength: number;
  /** For each key, the text `JSON.stringify` makes of its parts, the row's value. */
  readonly data: { readonly [key: string]: string | number | null };
};

/**
 * The most data one item may hold, both as announced, the text `JSON.stringify` makes of it, and as the resource the
 * run exports: 3 MiB, as UTF-8 bytes.
 */
const LIMIT_BYTES = 3 * 1024 * 1024;
/** The largest magnitude of a `Long` that JavaScript holds exactly, 2^53 - 1. */
const LONG_LIMIT = Number.MAX_SAFE_INTEGER;
/** The largest magnitude of a finite binary32 value, the range of a `Float`. */
const FLOAT_LIMIT = 3.4028234663852886e38;
/** A `Long` written as a string: its decimal digits, `-` before a negative one, no leading zeros. */
const LONG_DIGITS = /^(?:0|-?[1-9][0-9]*)$/;
/** The column types announced data may have. */
const COLUMN_TYPES: ReadonlySet<string> = new Set(["Int", "Long", "Float", "Double", "String"]);
/** The axis types a key part may have. */
const AXIS_TYPES: ReadonlySet<string> = new Set(["Int", "Long", "String"]);

/** The items whose text {@link dataText} has not given yet, by id. */
const kept = new Map<string, Kept>();

/**
 * The data `data` gave, joined with the announcement `specs` gave and checked, as a tree of what the run exports; each
 * item is kept for {@link dataText}. Throws, which fails the render, when the data does not fit the announcement,
 * breaks the block ABI's rules on announced data, or holds an item over 3 MiB as announced or as exported.
 * @param announcement What `specs` gave, each spec with the fields the spec function gives (`type`, `axes`).
 * @param data What `data` gave: `{}` when the spec function gives no data.
 */
export function prepareData(announcement: JsonObject, data: Json): DataTree {
  kept.clear();
  if (!isObject(data)) throw new Error("the data is not an object of folders and collections");
  return node(announcement, data, []);
}

/**
 * The text of one item's exported data, made again from the item {@link prepareData} kept, which is then let go: each
 * item is given once.
 * @param id The id the tree holds for the item.
 */
export function dataText(id: string): string {
  const item = kept.get(id);
  if (item === undefined) throw new Error(`no data is kept under ${id}`);
  kept.delete(id);
  return exportedText(item.spec, item.value, item.where);
}

/**
 * The data under one folder or collection of the announcement.
 * @param announcement The folder or collection.
 * @param data The data at the same path; undefined when the data leaves it out.
 * @param path The names from the root to it.
 */
function node(announcement: JsonObject, data: Json | undefined, path: readonly string[]): DataTree {
  if (data === undefined) return {};
  const where = path.length === 0 ? "the data" : `the data at ${path.join(".")}`;
  if (!isObject(data)) throw new Error(`${where} is not an object`);
  for (const name of Object.keys(data))
    if (!Object.hasOwn(announcement, name))
      throw new Error(`${where} names ${name}, which the specs do not have there`);
  const tree: { [name: string]: DataTree | ExportedData } = {};
  for (const [name, child] of Object.entries(announcement)) {
    if (!isObject(child)) continue;
    const at = [...path, name];
    const given = Object.hasOwn(data, name) ? data[name] : undefined;
    if (isSpec(child)) {
      if (given !== undefined) setOwn(tree, name, item(child, given, at));
      continue;
    }
    const below = node(child, given, at);
    if (Object.keys(below).length > 0) setOwn(tree, name, below);
  }
  return tree;
}

/**
 * One item's data as the run exports it, checked, and the item kept under the id the answer holds. Its text is made
 * here only to be measured and is let go; {@link dataText} makes it again, so the sandbox holds one text at a time.
 * @param spec The item's spec.
 * @param value Its data.
 * @param path The names from the root to it.
 */
function item(spec: JsonObject, value: Json, path: readonly string[]): ExportedData {
  const where = `the data of ${path.join(".")}`;
  const kind = spec["kind"];
  if (kind !== "PColumn" && kind !== "Json")
    throw new Error(`${where}: an item of kind ${shown(kind)} carries no announced data`);
  const announcedBytes = utf8Length(JSON.stringify(value));
  if (announcedBytes > LIMIT_BYTES)
    throw new Error(
      `${where} takes ${announcedBytes} bytes as announced, over the limit of ${LIMIT_BYTES}`,
    );
  const bytes = utf8Length(exportedText(spec, value, where));
  if (bytes > LIMIT_BYTES)
    throw new Error(
      `${where} takes ${bytes} bytes as exported, over the backend's limit of ${LIMIT_BYTES}`,
    );
  const id = String(kept.size);
  kept.set(id, { spec, value, where });
  return [kind === "PColumn" ? "column" : "json", id];
}

/**
 * The text of an item's data as the run exports it: a column's `JsonColumnData`, a `Json` item's value.
 * @param spec The item's spec, of kind `PColumn` or `Json`.
 * @param value Its data.
 * @param where Whose data it is, for messages.
 */
function exportedText(spec: JsonObject, value: Json, where: string): string {
  return JSON.stringify(spec["kind"] === "PColumn" ? columnData(spec, value, where) : value);
}

/**
 * A column's rows as its `JsonColumnData`: each key as the text of its parts, a `Long` as a JSON integer.
 * @param spec The column's spec.
 * @param value The rows.
 * @param where Whose data it is, for messages.
 */
function columnData(spec: JsonObject, value: Json, where: string): JsonColumnData {
  const type = spec["type"];
  if (typeof type !== "string" || !COLUMN_TYPES.has(type))
    throw new Error(`${where}: announced data is not for a column of type ${shown(type)}`);
  const axes = spec["axes"];
  if (!Array.isArray(axes) || !areAxes(axes))
    throw new Error(`${where}: the column's axes are not a list of axes as spec identity reads it`);
  const axisTypes = axes.map((axis: Json): string => {
    const axisType = isObject(axis) ? axis["type"] : undefined;
    if (typeof axisType !== "string" || !AXIS_TYPES.has(axisType))
      throw new Error(`${where}: announced data is not for an axis of type ${shown(axisType)}`);
    return axisType;
  });
  if (!Array.isArray(value)) throw new Error(`${where}: a column's data is not a list of rows`);
  const data: { [key: string]: string | number | null } = {};
  for (const row of value) {
    if (
      !isObject(row) ||
      Object.keys(row).length !== 2 ||
      !Object.hasOwn(row, "key") ||
      !Object.hasOwn(row, "value")
    )
      throw new Error(`${where}: a row is not exactly a key and a value`);
    const key = row["key"];
    if (!Array.isArray(key) || key.length !== axisTypes.length)
      throw new Error(`${where}: the key ${shown(key)} does not have one part for each axis`);
    const parts = key.map((part: Json, index) => keyPart(part, axisTypes[index] ?? "", where));
    const text = JSON.stringify(parts);
    if (Object.hasOwn(data, text))
      throw new Error(`${where}: the key ${shown(key)} is given twice`);
    // the text of a list starts with "[", so it is never a name such as `__proto__`
    data[text] = cell(row["value"], type, where);
  }
  return { keyLength: axisTypes.length, data };
}

/**
 * Whether a column's `axes` are a list of axes as the block ABI's spec identity reads it: each an object with a string
 * `name` and `type`, a `domain` and a `contextDomain` that are absent or maps of strings, and `parents` absent or a list
 * naming earlier axes, each once; no two axes the same.
 * @param axes The axes.
 */
function areAxes(axes: readonly Json[]): boolean {
  const identities: string[] = [];
  for (const [index, axis] of axes.entries()) {
    if (!isObject(axis)) return false;
    const { name, type } = axis;
    const domain = entriesOf(axis["domain"]);
    const context = entriesOf(axis["contextDomain"]);
    if (typeof name !== "string" || typeof type !== "string") return false;
    if (domain === undefined || context === undefined) return false;
    const parents = axis["parents"] === undefined ? [] : axis["parents"];
    if (!Array.isArray(parents)) return false;
    const parentIndexes: number[] = [];
    for (const parent of parents) {
      if (typeof parent !== "number" || !Number.isInteger(parent) || parent < 0 || parent >= index)
        return false;
      if (parentIndexes.includes(parent)) return false;
      parentIndexes.push(parent);
    }
    // The earlier axes are all different, so an axis's parents are told apart by their places in the list, which
    // keeps the text short however deep the parents go.
    const identity = JSON.stringify([
      name,
      type,
      domain,
      context,
      parentIndexes.sort((a, b) => a - b),
    ]);
    if (identities.includes(identity)) return false;
    identities.push(identity);
  }
  return true;
}

/** The entries of a map of strings, sorted by key; none for an absent map; undefined for a value of another shape. */
function entriesOf(value: Json | undefined): readonly [string, string][] | undefined {
  if (value === undefined) return [];
  if (!isObject(value)) return undefined;
  const entries: [string, string][] = [];
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== "string") return undefined;
    entries.push([key, entry]);
  }
  return entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * A key part as `JsonColumnData` writes it: a string, or an integer for an `Int` or a `Long` axis.
 * @param part The part, as the data gives it.
 * @param type Its axis's type.
 * @param where Whose data it is, for messages.
 */
function keyPart(part: Json, type: string, where: string): string | number {
  if (type === "String" && typeof part === "string") return part;
  if (type === "Int" && isInt(part)) return part;
  if (type === "Long") {
    const long = asLong(part);
    if (long !== undefined) return long;
  }
  throw new Error(`${where}: the key part ${shown(part)} is not a ${type}`);
}

/**
 * A row's value as `JsonColumnData` writes it, `null` for none: a `Long` as a JSON integer, anything else as given.
 * @param value The value, as the data gives it.
 * @param type The column's type.
 * @param where Whose data it is, for messages.
 */
function cell(value: Json | undefined, type: string, where: string): string | number | null {
  if (value === null) return null;
  if (type === "String" && typeof value === "string") return value;
  if (type === "Int" && isInt(value)) return value;
  if (type === "Long") {
    const long = asLong(value);
    if (long !== undefined) return long;
  }
  if (
    type === "Float" &&
    typeof value === "number" &&
    Number.isFinite(value) &&
    Math.abs(value) <= FLOAT_LIMIT
  )
    return value;
  if (type === "Double" && typeof value === "number" && Number.isFinite(value)) return value;
  throw new Error(`${where}: the value ${shown(value ?? null)} is not a ${type}`);
}

/** Whether a value is an integer in the signed 32-bit range. */
function isInt(value: Json | undefined): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= -2_147_483_648 &&
    value <= 2_147_483_647
  );
}

/**
 * A `Long` as a number, from an integer or the string of its decimal digits, within 2^53 - 1 in magnitude; undefined
 * for anything else.
 */
function asLong(value: Json | undefined): number | undefined {
  if (typeof value === "number") return Number.isSafeInteger(value) ? value : undefined;
  if (typeof value !== "string" || !LONG_DIGITS.test(value)) return undefined;
  const long = Number(value);
  return Math.abs(long) <= LONG_LIMIT ? long : undefined;
}

/** A value as a message shows it: its JSON text, cut to 60 characters. */
function shown(value: Json | undefined): string {
  const text = JSON.stringify(value) ?? "undefined";
  return text.length <= 60 ? text : `${text.slice(0, 57)}...`;
}

/** The number of bytes a string takes in UTF-8, counted by hand: the sandbox has no `TextEncoder`. */
function utf8Length(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/** Puts a value under a key as an own property, so a key such as `__proto__` stays a key. */
function setOwn<Value>(target: { [key: string]: Value }, key: string, value: Value): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

/** Whether a JSON value is an object. */
function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether a node of an announcement is a spec: a spec has a string `kind` and a string `name`, a folder never has. */
function isSpec(node: JsonObject): boolean {
  return typeof node["kind"] === "string" && typeof node["name"] === "string";
}
