import { isDeepStrictEqual } from "node:util";
import { isPlainObject } from "@milaboratories/helpers";

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * The path of `key` under `path` (`""` for the value as a whole): `a.b` for a key that is an
 * identifier, `a["b c"]` for any other. With {@link elementPath} and {@link namedPath} it makes
 * every path the params write and the block data tools name.
 */
export function childPath(path: string, key: string): string {
  if (IDENTIFIER.test(key)) return path === "" ? key : `${path}.${key}`;
  return `${path}[${JSON.stringify(key)}]`;
}

/** The path of element `index` of the array at `path`: `a[2]`. */
export function elementPath(path: string, index: number): string {
  return `${path}[${index}]`;
}

/** `path` as a message names it: `(root)` for the value as a whole, whose path is `""`. */
export function namedPath(path: string): string {
  return path === "" ? "(root)" : path;
}

/**
 * `obj[key]` when `key` is a key of `obj` itself; `undefined` for a key it only inherits
 * (`toString`, `constructor`, `__proto__`), so a name from outside never finds one of those.
 */
export function ownValue(obj: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

/**
 * Calls `visit` for each path where `after` differs from `before`, down to the leaves: objects key
 * by key, arrays index by index, in the form of {@link childPath} and {@link elementPath}, named
 * by {@link namedPath}. At a path only one of them has, the other is `undefined`.
 */
export function forEachDifference(
  before: unknown,
  after: unknown,
  visit: (path: string, before: unknown, after: unknown) => void,
): void {
  function walk(path: string, a: unknown, b: unknown): void {
    if (isDeepStrictEqual(a, b)) return;
    if (a !== undefined && b !== undefined) {
      if (Array.isArray(a) && Array.isArray(b)) {
        for (let i = 0; i < Math.max(a.length, b.length); i++)
          walk(
            elementPath(path, i),
            i < a.length ? a[i] : undefined,
            i < b.length ? b[i] : undefined,
          );
        return;
      }
      if (isPlainObject(a) && isPlainObject(b)) {
        for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
          walk(childPath(path, key), ownValue(a, key), ownValue(b, key));
        return;
      }
    }
    visit(namedPath(path), a, b);
  }
  walk("", before, after);
}
