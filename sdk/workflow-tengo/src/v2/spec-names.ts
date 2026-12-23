/**
 * The names of a column spec's fields, between the two forms they have: a spec function gives and gets a column with
 * the fields `type`, `axes` and `parents`, and each axis with `parents`; the backend stores them as `valueType`,
 * `axesSpec` and `parentAxes`, and each axis's as `parentAxes`. Nothing else of a spec changes.
 *
 * `:v2.spec-function` runs these functions in a QuickJS sandbox of their own, on the JSON text of the specs, so no spec
 * passes through Tengo's JSON decoder, which turns every integer of 2^63 or more into the largest one it holds.
 */

/** A JSON value. */
export type Json = null | boolean | number | string | readonly Json[] | JsonObject;

/** A JSON object. */
export type JsonObject = { readonly [name: string]: Json };

/**
 * An announced item: the JSON text the backend stores its spec as, and a JSON text of the same spec that Tengo's decoder
 * reads without change, with each integer of 2^63 or more written with an exponent.
 */
export type StoredSpec = readonly [stored: string, forTengo: string];

/** A tree of announced items. */
export type StoredTree = { readonly [name: string]: StoredTree | StoredSpec };

/** The smallest integer magnitude a Tengo integer cannot hold: 2^63. */
const TENGO_INTEGER_LIMIT = 2 ** 63;

/** The kind of a column's spec, the only kind whose fields have two names. */
const COLUMN_KIND = "PColumn";

/** Each name the backend stores a column's field under, and the name a spec function gives it. */
const COLUMN_FIELDS: ReadonlyMap<string, string> = new Map([
  ["valueType", "type"],
  ["axesSpec", "axes"],
  ["parentAxes", "parents"],
]);

/** The same for an axis. */
const AXIS_FIELDS: ReadonlyMap<string, string> = new Map([["parentAxes", "parents"]]);

/**
 * The specs of the references a spec function's `refs` gave, in the form its `specs` gets them.
 * @param refs The references.
 * @param stored The spec of each reference, in the same order, as the JSON text the backend stores.
 */
export function resolved(
  refs: readonly Json[],
  stored: readonly string[],
): { readonly ref: Json; readonly spec: Json }[] {
  return refs.map((ref, index) => {
    const text = stored[index];
    if (text === undefined) throw new Error(`no spec was found for reference ${index + 1}`);
    const spec: Json = JSON.parse(text);
    return { ref, spec: fromStored(spec) };
  });
}

/**
 * What a spec function's `specs` gave, with each spec as the JSON text the backend stores it as, its fields under the
 * backend's names; the backend sorts the keys of what it stores, so equal specs give equal bytes. Throws for a tree
 * that is not a folder or a collection, which a checked announcement never is, and for a column or an axis that already
 * has a field under a backend name: it would come back under the other name, so the export would not be what the block
 * announced.
 * @param announcement What `specs` gave: a folder or a collection.
 */
export function stored(announcement: JsonObject): StoredTree {
  if (!isObject(announcement) || isSpec(announcement))
    throw new Error("the specs are not a folder or a collection");
  return storedNode(announcement, []);
}

/**
 * One folder or collection of {@link stored}.
 * @param node The folder or collection.
 * @param path The names from the root to it.
 */
function storedNode(node: JsonObject, path: readonly string[]): StoredTree {
  const values = Object.values(node);
  const specs = values.filter((value) => isObject(value) && isSpec(value)).length;
  if (specs > 0 && specs < values.length)
    throw new Error(
      `${path.length === 0 ? "the root" : path.join(".")} holds specs beside folders or collections`,
    );
  return Object.fromEntries(
    Object.entries(node).map(([name, value]) => {
      const at = [...path, name];
      if (!isObject(value)) throw new Error(`${at.join(".")} is neither a spec nor a folder`);
      if (!isSpec(value)) return [name, storedNode(value, at)];
      const spec = toStored(value, at);
      return [name, [JSON.stringify(spec), forTengo(spec)]];
    }),
  );
}

/**
 * A spec the backend stores, as a spec function gets it. A field stored under both names keeps the backend's value, as
 * platforma2's engine reads it for a block's model, so both get the same spec.
 * @param spec The stored spec.
 */
function fromStored(spec: Json): Json {
  if (!isObject(spec) || spec["kind"] !== COLUMN_KIND) return spec;
  const named = renamed(spec, COLUMN_FIELDS);
  const axes = named["axes"];
  return Array.isArray(axes) ? { ...named, axes: axes.map(axisFromStored) } : named;
}

/** An axis of a stored column, as a spec function gets it; an axis that is not an object stays as it is. */
function axisFromStored(axis: Json): Json {
  return isObject(axis) ? renamed(axis, AXIS_FIELDS) : axis;
}

/**
 * A spec a spec function gave, as the backend stores it.
 * @param spec The spec.
 * @param path The names from the root of the announcement to it, for messages.
 */
function toStored(spec: JsonObject, path: readonly string[]): JsonObject {
  if (spec["kind"] !== COLUMN_KIND) return spec;
  refuseStoredNames(spec, COLUMN_FIELDS, path);
  const axes = spec["axes"];
  const named = renamed(spec, reversed(COLUMN_FIELDS));
  if (!Array.isArray(axes)) return named;
  return {
    ...named,
    axesSpec: axes.map((axis: Json, index): Json => {
      if (!isObject(axis)) return axis;
      refuseStoredNames(axis, AXIS_FIELDS, [...path, `axis ${index + 1}`]);
      return renamed(axis, reversed(AXIS_FIELDS));
    }),
  };
}

/** Throws when a record has a field under a name the backend stores it under. */
function refuseStoredNames(
  record: JsonObject,
  fields: ReadonlyMap<string, string>,
  path: readonly string[],
): void {
  for (const [storedName, name] of fields)
    if (Object.hasOwn(record, storedName))
      throw new Error(
        `${path.join(".")}: a spec function gives this field as ${name}, not ${storedName}`,
      );
}

/**
 * A record with each field under its other name, in its place; a field already there under that name goes.
 * @param record The record.
 * @param names Each name of a field and its other name.
 */
function renamed(record: JsonObject, names: ReadonlyMap<string, string>): JsonObject {
  const replaced = new Set(
    [...names].filter(([old]) => Object.hasOwn(record, old)).map(([, name]) => name),
  );
  return Object.fromEntries(
    Object.entries(record)
      .filter(([key]) => names.has(key) || !replaced.has(key))
      .map(([key, value]) => [names.get(key) ?? key, value]),
  );
}

/** A map of names in the other direction. */
function reversed(names: ReadonlyMap<string, string>): ReadonlyMap<string, string> {
  return new Map([...names].map(([from, to]) => [to, from]));
}

/**
 * A JSON value as text Tengo's decoder reads without change: an integer of 2^63 or more in magnitude is written with an
 * exponent, which Tengo reads as the same double, instead of digits it would turn into the largest integer it holds.
 * @param value The value.
 */
function forTengo(value: Json): string {
  if (typeof value === "number")
    return Number.isInteger(value) && Math.abs(value) >= TENGO_INTEGER_LIMIT
      ? value.toExponential()
      : JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(forTengo).join(",")}]`;
  if (!isObject(value)) return JSON.stringify(value);
  return `{${Object.entries(value)
    .map(([key, child]) => `${JSON.stringify(key)}:${forTengo(child)}`)
    .join(",")}}`;
}

/** Whether a JSON value is an object. */
function isObject(value: Json): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether a node of an announcement is a spec: a spec has a string `kind` and a string `name`, a folder never has. */
function isSpec(node: JsonObject): boolean {
  return typeof node["kind"] === "string" && typeof node["name"] === "string";
}
