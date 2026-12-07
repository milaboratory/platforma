import { isDeepStrictEqual } from "node:util";
import { isPlainObject } from "@milaboratories/helpers";

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * The path of `key` under `path`: `a.b` for a key that is an identifier, `a["b c"]` for any other.
 * The paths the merge and {@link differingPaths} name are in this form.
 */
export function childPath(path: string, key: string): string {
  if (IDENTIFIER.test(key)) return path === "" ? key : `${path}.${key}`;
  return `${path}[${JSON.stringify(key)}]`;
}

/**
 * `obj[key]` when `key` is a key of `obj` itself; `undefined` for a key it only inherits
 * (`toString`, `constructor`, `__proto__`).
 */
function ownValue(obj: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

/**
 * The paths where `after` differs from `before`, down to the leaves: objects key by key, arrays
 * index by index; `(root)` when the values differ as a whole.
 */
export function differingPaths(before: unknown, after: unknown): string[] {
  const paths: string[] = [];
  function walk(path: string, a: unknown, b: unknown): void {
    if (isDeepStrictEqual(a, b)) return;
    if (a !== undefined && b !== undefined) {
      if (Array.isArray(a) && Array.isArray(b)) {
        for (let i = 0; i < Math.max(a.length, b.length); i++)
          walk(`${path}[${i}]`, i < a.length ? a[i] : undefined, i < b.length ? b[i] : undefined);
        return;
      }
      if (isPlainObject(a) && isPlainObject(b)) {
        for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
          walk(childPath(path, key), ownValue(a, key), ownValue(b, key));
        return;
      }
    }
    paths.push(path === "" ? "(root)" : path);
  }
  walk("", before, after);
  return paths;
}

/** The outcome of {@link mergeThreeWay}. */
export type MergeOutcome = {
  /** The merged value; meaningless when there are conflicts. */
  merged: unknown;
  /** The paths where base, theirs and ours all differ, in the form of reported changes. */
  conflicts: string[];
};

/** A key, or an element, a version does not have. */
const ABSENT: unique symbol = Symbol("absent");
type Slot = unknown;

/**
 * Three-way merge of a block's data when new params are put onto it: `base` is the data the
 * block's model builds from the current params, `theirs` the data it builds from the new params,
 * `ours` the block's current data.
 *
 * Where `theirs` differs from `base`, the params changed that part, and `theirs` is taken;
 * elsewhere `ours` is kept, so view state and everything params do not drive stays. Objects merge
 * key by key. Arrays of objects that all carry a unique `id` (string or number) merge element by
 * element, matched by `id`: an element follows its id wherever the new params move it. The new
 * params own such an array's membership and order: an element they drop goes even when `ours`
 * changed it (its per-element state, e.g. the per-sample values of a metadata column, goes with
 * it), an element only `ours` has is kept after its neighbour. Other arrays and values merge as
 * whole values.
 *
 * A conflict is a path where all three differ and neither rule applies; the merge then reports
 * every such path and its `merged` is not to be written.
 */
export function mergeThreeWay(base: unknown, theirs: unknown, ours: unknown): MergeOutcome {
  const conflicts: string[] = [];
  const merged = mergeAt("", base, theirs, ours, conflicts);
  return { merged: merged === ABSENT ? undefined : merged, conflicts };
}

function same(a: Slot, b: Slot): boolean {
  if (a === ABSENT || b === ABSENT) return a === b;
  return isDeepStrictEqual(a, b);
}

function mergeAt(path: string, base: Slot, theirs: Slot, ours: Slot, conflicts: string[]): Slot {
  if (same(base, theirs)) return ours;
  if (same(base, ours) || same(theirs, ours)) return theirs;
  if (isPlainObject(base) && isPlainObject(theirs) && isPlainObject(ours))
    return mergeRecords(path, base, theirs, ours, conflicts);
  if (Array.isArray(base) && Array.isArray(theirs) && Array.isArray(ours)) {
    const keyed = [base, theirs, ours].map(byId);
    const [b, t, o] = keyed;
    if (b !== undefined && t !== undefined && o !== undefined)
      return mergeById(path, b, t, o, conflicts);
  }
  conflicts.push(path === "" ? "(root)" : path);
  return ours;
}

/** The value of `key` in `obj`, or {@link ABSENT}: a key holding `undefined` is no key in JSON. */
function slotOf(obj: Record<string, unknown>, key: string): Slot {
  const value = ownValue(obj, key);
  return value === undefined ? ABSENT : value;
}

function mergeRecords(
  path: string,
  base: Record<string, unknown>,
  theirs: Record<string, unknown>,
  ours: Record<string, unknown>,
  conflicts: string[],
): Record<string, unknown> {
  // Ours' key order, then the keys the new params add.
  const keys = [
    ...Object.keys(ours),
    ...Object.keys(theirs).filter((k) => !Object.hasOwn(ours, k)),
  ];
  const entries: [string, unknown][] = [];
  for (const key of keys) {
    const value = mergeAt(
      childPath(path, key),
      slotOf(base, key),
      slotOf(theirs, key),
      slotOf(ours, key),
      conflicts,
    );
    if (value !== ABSENT) entries.push([key, value]);
  }
  // `Object.fromEntries` defines own keys, so a key such as `__proto__` stays a key.
  return Object.fromEntries(entries);
}

/** An array of objects keyed by their `id`: ids in array order and the element of each. */
type Keyed = { order: string[]; ids: Map<string, unknown>; elements: Map<string, unknown> };

/**
 * `xs` keyed by the `id` of its elements, or `undefined` when an element is not an object, has no
 * string or numeric `id`, or shares its id with another. The key tells `1` from `"1"`.
 */
function byId(xs: unknown[]): Keyed | undefined {
  const keyed: Keyed = { order: [], ids: new Map(), elements: new Map() };
  for (const x of xs) {
    if (!isPlainObject(x)) return undefined;
    const id = ownValue(x, "id");
    if (typeof id !== "string" && typeof id !== "number") return undefined;
    const key = `${typeof id}:${id}`;
    if (keyed.elements.has(key)) return undefined;
    keyed.order.push(key);
    keyed.ids.set(key, id);
    keyed.elements.set(key, x);
  }
  return keyed;
}

function mergeById(
  path: string,
  base: Keyed,
  theirs: Keyed,
  ours: Keyed,
  conflicts: string[],
): unknown[] {
  const result = new Map<string, unknown>();
  for (const key of new Set([...theirs.order, ...ours.order])) {
    const inTheirs = theirs.elements.has(key);
    // Dropped by the new params: the element goes, whatever ours holds in it.
    if (!inTheirs && base.elements.has(key)) continue;
    const id = theirs.ids.get(key) ?? ours.ids.get(key);
    const value = mergeAt(
      `${path}[id=${JSON.stringify(id)}]`,
      base.elements.get(key) ?? ABSENT,
      inTheirs ? theirs.elements.get(key) : ABSENT,
      ours.elements.get(key) ?? ABSENT,
      conflicts,
    );
    if (value !== ABSENT) result.set(key, value);
  }

  // Theirs' order; an element only ours has goes after the element before it in ours.
  const order = theirs.order.filter((key) => result.has(key));
  ours.order.forEach((key, i) => {
    if (!result.has(key) || order.includes(key)) return;
    const before = ours.order
      .slice(0, i)
      .reverse()
      .find((k) => order.includes(k));
    order.splice(before === undefined ? 0 : order.indexOf(before) + 1, 0, key);
  });
  return order.map((key) => result.get(key));
}
