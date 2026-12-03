/**
 * Shapes of values the tools return: binary data replaced by its size, and outlines that stand for
 * values too large to return. Has no dependencies, so both the shared result path and the block
 * view use it.
 */

/** What binary data is replaced with in a tool result. */
export type BytesStub = { bytes: number };

/** Whether `v` is an object other than an array, read as a record of its keys. */
export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Whether `v` has a `toJSON` of its own kind (a `Date`), which `JSON.stringify` calls. */
function hasToJson(v: object): boolean {
  return "toJSON" in v && typeof v.toJSON === "function";
}

/**
 * Returns `value` with every piece of live binary data replaced by `{bytes: N}`: typed arrays,
 * Buffers and `ArrayBuffer`s. What such data became after it went through JSON is plain data and
 * stays. Parts that hold no binary data are returned as they are, not copied.
 */
export function stripBytes(value: unknown): unknown {
  const inProgress = new Set<object>();

  function walk(v: unknown): unknown {
    if (v === null || typeof v !== "object") return v;
    if (ArrayBuffer.isView(v)) return { bytes: v.byteLength } satisfies BytesStub;
    if (v instanceof ArrayBuffer) return { bytes: v.byteLength } satisfies BytesStub;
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
