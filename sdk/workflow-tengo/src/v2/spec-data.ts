/**
 * The data a spec function's `data` gives, made into what a run exports, by the block ABI's rules on announced data
 * (platforma2's `AnnouncedItem`, `ColumnValues` and `JsonColumnData`): each item the data names, at its path in the
 * announcement that `specs` gave, a column's rows as the text of one `JsonColumnData` and a `Json` item's data as its
 * JSON text.
 *
 * `:v2.spec-function` runs it in a QuickJS sandbox of its own, on the JSON text of both trees, so no value passes
 * through Tengo's JSON decoder.
 */
import type { Json, JsonObject } from "./spec-names";

/** An item's data as the run exports it: a column's `JsonColumnData` or a `Json` item's value, as JSON text. */
export type ExportedData = readonly [kind: "column" | "json", text: string];

/** The data of a tree of announced items, at the same paths; an item with no data, and a folder with none, is left out. */
export type DataTree = { readonly [name: string]: DataTree | ExportedData };

/** A column's data as the backend holds it in one `PColumnData/Json` resource. */
type JsonColumnData = {
  /** The number of the column's axes. */
  readonly keyLength: number;
  /** For each key, the text `JSON.stringify` makes of its parts, the row's value. */
  readonly data: { readonly [key: string]: string | number | null };
};

/** The most data one exported resource may hold: the backend's 3 MiB, as UTF-8 bytes. */
const RESOURCE_LIMIT_BYTES = 3 * 1024 * 1024;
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

/**
 * The data `data` gave, joined with the announcement `specs` gave, as the run exports it. Throws, which fails the
 * render, when the data does not fit the announcement or breaks the block ABI's rules on announced data, and when one
 * item's exported data takes more than the backend's 3 MiB.
 * @param announcement What `specs` gave, each spec with the fields the spec function gives (`type`, `axes`).
 * @param data What `data` gave: `{}` when the spec function gives no data.
 */
export function exported(announcement: JsonObject, data: JsonObject): DataTree {
  return node(announcement, data, []);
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
 * One item's data as the run exports it.
 * @param spec The item's spec.
 * @param value Its data.
 * @param path The names from the root to it.
 */
function item(spec: JsonObject, value: Json, path: readonly string[]): ExportedData {
  const where = `the data of ${path.join(".")}`;
  const kind = spec["kind"];
  let exportedData: ExportedData;
  if (kind === "PColumn") exportedData = ["column", JSON.stringify(columnData(spec, value, where))];
  else if (kind === "Json") exportedData = ["json", JSON.stringify(value)];
  else throw new Error(`${where}: an item of kind ${shown(kind)} carries no announced data`);
  const bytes = utf8Length(exportedData[1]);
  if (bytes > RESOURCE_LIMIT_BYTES)
    throw new Error(
      `${where} takes ${bytes} bytes, over the backend's limit of ${RESOURCE_LIMIT_BYTES}`,
    );
  return exportedData;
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
  if (!Array.isArray(axes)) throw new Error(`${where}: the column's axes are not a list`);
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
    setOwn(data, text, cell(row["value"], type, where));
  }
  return { keyLength: axisTypes.length, data };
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
