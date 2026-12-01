/**
 * Shapes of values the tools return: binary data replaced by its size, and outlines that stand for
 * values too large to return. Has no dependencies, so both the shared result path and the block
 * view use it.
 */

/** What binary data is replaced with in a tool result. */
export type BytesStub = { bytes: number };

/**
 * The smallest index-keyed object (`{"0": 137, "1": 80, …}`, what `JSON.stringify` makes of a
 * `Uint8Array`) taken for bytes. Below it an object of small integers keyed by indexes can be data.
 */
const MIN_INDEX_KEYED_BYTES = 16;

function isByte(v: unknown): boolean {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 255;
}

/** `{type: "Buffer", data: [bytes]}`, what `JSON.stringify` makes of a Node `Buffer`. */
function isBufferJson(v: Record<string, unknown>): v is { type: "Buffer"; data: number[] } {
  const keys = Object.keys(v);
  return keys.length === 2 && v.type === "Buffer" && Array.isArray(v.data) && v.data.every(isByte);
}

/** The length of an object keyed `"0"`…`"n-1"` with byte values, or `undefined` for any other. */
function indexKeyedBytesLength(v: Record<string, unknown>): number | undefined {
  const keys = Object.keys(v);
  if (keys.length < MIN_INDEX_KEYED_BYTES) return undefined;
  for (let i = 0; i < keys.length; i++) {
    if (keys[i] !== String(i) || !isByte(v[keys[i]])) return undefined;
  }
  return keys.length;
}

/** Whether `v` is an object other than an array, read as a record of its keys. */
export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Whether `v` has a `toJSON` of its own kind (a `Date`), which `JSON.stringify` calls. */
function hasToJson(v: object): boolean {
  return "toJSON" in v && typeof v.toJSON === "function";
}

/**
 * The size in bytes of `v` when it is binary data as {@link stripBytes} recognizes it: a typed array
 * or Buffer, an `ArrayBuffer`, a Buffer's `{type: "Buffer", data: [...]}` or a typed array's
 * `{"0": …, "1": …}` of at least 16 bytes. `undefined` for any other value.
 */
export function bytesLength(v: unknown): number | undefined {
  if (v === null || typeof v !== "object") return undefined;
  if (ArrayBuffer.isView(v)) return v.byteLength;
  if (v instanceof ArrayBuffer) return v.byteLength;
  if (!isRecord(v) || hasToJson(v)) return undefined;
  if (isBufferJson(v)) return v.data.length;
  return indexKeyedBytesLength(v);
}

/** Whether `v` has exactly the shape binary data is shown as: `{bytes: <number>}`. */
export function isBytesStub(v: unknown): v is BytesStub {
  if (!isRecord(v)) return false;
  const keys = Object.keys(v);
  return keys.length === 1 && keys[0] === "bytes" && typeof v.bytes === "number";
}

/**
 * Returns `value` with every piece of binary data replaced by `{bytes: N}`: typed arrays and
 * Buffers, `ArrayBuffer`s, and the JSON forms such data takes after it went through JSON (a Buffer's
 * `{type: "Buffer", data: [...]}`, a typed array's `{"0": …, "1": …}` of at least 16 bytes). Plain
 * arrays of numbers are left alone: nothing tells them from data. Parts that hold no binary data
 * are returned as they are, not copied.
 */
export function stripBytes(value: unknown): unknown {
  const inProgress = new Set<object>();

  function walk(v: unknown): unknown {
    if (v === null || typeof v !== "object") return v;
    const bytes = bytesLength(v);
    if (bytes !== undefined) return { bytes } satisfies BytesStub;
    if (hasToJson(v)) return v;
    // A cycle cannot be serialized anyway; leave it for JSON.stringify to report.
    if (inProgress.has(v)) return v;
    inProgress.add(v);
    try {
      if (Array.isArray(v)) {
        let out: unknown[] | undefined;
        for (let i = 0; i < v.length; i++) {
          const next = walk(v[i]);
          if (next !== v[i]) {
            out ??= v.slice();
            out[i] = next;
          }
        }
        return out ?? v;
      }
      if (!isRecord(v)) return v;
      let changed = false;
      const entries = Object.entries(v).map(([key, item]) => {
        const next = walk(item);
        if (next !== item) changed = true;
        return [key, next] as const;
      });
      // `Object.fromEntries` defines own keys: a key such as `__proto__` stays a key of the copy.
      return changed ? Object.fromEntries(entries) : v;
    } finally {
      inProgress.delete(v);
    }
  }

  return walk(value);
}

/** The JSON length of `value`; 0 for what JSON has no text for. */
export function jsonChars(value: unknown): number {
  try {
    return JSON.stringify(value)?.length ?? 0;
  } catch {
    return 0;
  }
}

/**
 * An outline of a value: its type and JSON size and, for objects and arrays, what they hold, down
 * to a depth. It stands for a value too large to return.
 */
export type ValueOutline =
  | { type: "null" | "boolean" | "number" | "string"; chars: number }
  | {
      type: "object";
      chars: number;
      keys: number;
      /** The outlines of the first keys, while the depth and the node budget last. */
      fields?: Record<string, ValueOutline>;
      /** How many keys `fields` leaves out. */
      moreKeys?: number;
    }
  | {
      type: "array";
      chars: number;
      length: number;
      /** The outline of the first element, while the depth and the node budget last. */
      first?: ValueOutline;
    };

/** Limits of {@link outlineValue}. */
export type OutlineOptions = {
  /** How many levels below the root get outlined (default 3). */
  maxDepth?: number;
  /** How many keys of one object get outlined (default 40). */
  maxKeys?: number;
  /** How many outlines in total (default 400); the outline stays bounded whatever the value. */
  maxNodes?: number;
};

/**
 * Outlines `value`: for each object its keys with their types and JSON sizes, for each array its
 * length and the outline of its first element. Bounded in depth, keys per object and nodes in all.
 */
export function outlineValue(value: unknown, options: OutlineOptions = {}): ValueOutline {
  const maxDepth = options.maxDepth ?? 3;
  const maxKeys = options.maxKeys ?? 40;
  let budget = options.maxNodes ?? 400;

  function walk(v: unknown, depth: number): ValueOutline {
    budget--;
    const chars = jsonChars(v);
    if (v === null || v === undefined) return { type: "null", chars };
    if (typeof v === "boolean") return { type: "boolean", chars };
    if (typeof v === "number" || typeof v === "bigint") return { type: "number", chars };
    if (typeof v === "string") return { type: "string", chars };
    if (Array.isArray(v)) {
      const outline: ValueOutline = { type: "array", chars, length: v.length };
      if (v.length > 0 && depth < maxDepth && budget > 0) outline.first = walk(v[0], depth + 1);
      return outline;
    }
    if (isRecord(v)) {
      const entries = Object.entries(v);
      const outline: ValueOutline = { type: "object", chars, keys: entries.length };
      if (entries.length > 0 && depth < maxDepth && budget > 0) {
        const fields: [string, ValueOutline][] = [];
        for (const [key, item] of entries) {
          if (fields.length >= maxKeys || budget <= 0) break;
          fields.push([key, walk(item, depth + 1)]);
        }
        const shown = fields.length;
        // `Object.fromEntries` defines own keys: a key such as `__proto__` stays a key of the outline.
        outline.fields = Object.fromEntries(fields);
        if (shown < entries.length) outline.moreKeys = entries.length - shown;
      }
      return outline;
    }
    // Functions and symbols: JSON drops them.
    return { type: "null", chars };
  }

  return walk(value, 0);
}
