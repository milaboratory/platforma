import type { PluginHandle, PluginName } from "@platforma-sdk/model";
import { isBlockStorage, normalizeBlockStorage } from "@platforma-sdk/model";
import { importsOf, type ImportsSummary } from "./imports";
import { estimateTokens, summarizeOutputs, type OutputSummary } from "./tokens";
import {
  bytesLength,
  isBytesStub,
  isRecord,
  jsonChars,
  outlineValue,
  type ValueOutline,
} from "./value-outline";
import { asPluginHandle, asPluginName } from "./ids";

export { outlineValue };

/** Above this many estimated tokens block data (or plugin data) is outlined, not returned. */
export const DATA_TOKEN_LIMIT = 6000;

/** The most changed paths a write reports. */
export const MAX_CHANGES = 50;

/** The most characters of a value a reported change carries; a larger one is given by its size. */
const CHANGE_VALUE_CHARS = 200;

/**
 * The version of a block's or a plugin's data model, as stored: a string; a number in storage
 * written by early SDK releases, shown as it is (the SDK's `normalizeBlockStorage` replaces it
 * with its legacy marker, which says less).
 */
export type DataVersion = string | number | undefined;

/** The stored `__dataVersion` of `entry`. */
function dataVersionOf(entry: unknown): DataVersion {
  if (!isRecord(entry)) return undefined;
  const version = entry.__dataVersion;
  return typeof version === "string" || typeof version === "number" ? version : undefined;
}

/** The data of one plugin of a block. */
export type PluginStorage = {
  /** The plugin type (its globally unique name). */
  name: PluginName;
  dataVersion: DataVersion;
  data: unknown;
};

/** What a block keeps in its storage, read without running its model. */
export type StorageView = {
  dataVersion: DataVersion;
  data: unknown;
  /** Plugin handle → its data; plugins the block registers, nothing else. */
  plugins: Record<PluginHandle, PluginStorage>;
};

/**
 * Reads a block's raw storage (`blockStorage` of the block state) through the SDK's
 * `normalizeBlockStorage`: the data, and the data of every plugin the block registers. Storage in
 * another format (a block that has not written any yet) is read as the data itself, as the SDK
 * does, with no version. Data versions are read as stored ({@link DataVersion}).
 */
export function readStorageView(rawStorage: unknown): StorageView {
  if (!isBlockStorage(rawStorage)) return { dataVersion: undefined, data: rawStorage, plugins: {} };
  const storage = normalizeBlockStorage(rawStorage);
  const stored = new Map<string, unknown>(Object.entries(storage.__plugins ?? {}));
  // `Object.fromEntries` defines own keys, so a handle such as `__proto__` stays a key.
  const plugins: Record<PluginHandle, PluginStorage> = Object.fromEntries(
    Object.entries(storage.__pluginRegistry ?? {}).map(([handle, name]) => {
      const entry = stored.get(handle);
      const plugin: PluginStorage = {
        name: asPluginName(String(name)),
        dataVersion: dataVersionOf(entry),
        data: isRecord(entry) ? entry.__data : undefined,
      };
      return [asPluginHandle(handle), plugin];
    }),
  );
  return { dataVersion: dataVersionOf(rawStorage), data: storage.__data, plugins };
}

/**
 * `obj[key]` when `key` is a key of `obj` itself; `undefined` for a key it only inherits
 * (`toString`, `constructor`, `__proto__`), so a name an agent gives never finds one of those.
 */
export function ownValue(obj: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

/** The plugin `handle` of a block's storage; `undefined` when the block registers no such plugin. */
export function pluginOf(storage: StorageView, handle: PluginHandle): PluginStorage | undefined {
  return Object.hasOwn(storage.plugins, handle) ? storage.plugins[handle] : undefined;
}

/** A data value as a block view gives it: the value itself, or its outline when it is large. */
export type BoundedData = { data: unknown } | { dataOutline: ValueOutline; dataHint: string };

/** `data` when it is under {@link DATA_TOKEN_LIMIT} estimated tokens, its outline otherwise. */
export function boundData(data: unknown, hint: string): BoundedData {
  const tokens = estimateTokens(data);
  if (typeof tokens === "number" && tokens <= DATA_TOKEN_LIMIT) return { data };
  return {
    dataOutline: outlineValue(data),
    dataHint: `The data is about ${typeof tokens === "number" ? tokens : tokens.replace(/ .*/, "")} tokens, over the ${DATA_TOKEN_LIMIT}-token limit. ${hint}`,
  };
}

/** One block as every block tool shows it. */
export type BlockView = {
  dataVersion: DataVersion;
  plugins?: Record<string, { name: string; dataVersion: DataVersion } & BoundedData>;
  outputs: OutputSummary[];
  /** The files the block imports, when its outputs carry import progress. */
  imports?: ImportsSummary;
} & BoundedData;

/**
 * The shared block view: data (or its outline), plugin data, the output summary and, when the
 * outputs carry import progress, the imports summary. Built from stored fields; nothing is run.
 *
 * @param state the block state: its raw storage and outputs
 */
export function blockView(state: { blockStorage: unknown; outputs?: unknown }): BlockView {
  const rawOutputs = isRecord(state.outputs) ? state.outputs : undefined;
  const outputs = summarizeOutputs(rawOutputs);
  const imports = importsOf(rawOutputs);
  const storage = readStorageView(state.blockStorage);
  const view: BlockView = {
    dataVersion: storage.dataVersion,
    ...boundData(storage.data, "Use get_block_state with `transform`, e.g. `data.someKey`."),
    outputs,
    ...(imports !== undefined ? { imports } : {}),
  };
  const plugins = Object.entries(storage.plugins);
  if (plugins.length > 0)
    view.plugins = Object.fromEntries(
      plugins.map(([handle, p]) => {
        return [
          handle,
          {
            name: p.name,
            dataVersion: p.dataVersion,
            ...boundData(
              p.data,
              `Use get_block_state with \`transform\`, e.g. \`plugins["${handle}"]\`.`,
            ),
          },
        ];
      }),
    );
  return view;
}

/** Whether `a` and `b` are the same JSON value. Key order of objects does not matter. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, i) => deepEqual(item, b[i]));
  }
  if (isRecord(a)) {
    if (!isRecord(b) || Array.isArray(b)) return false;
    // A key holding `undefined` is no key in JSON.
    const aKeys = Object.keys(a).filter((k) => a[k] !== undefined);
    const bKeys = Object.keys(b).filter((k) => b[k] !== undefined);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((k) => Object.hasOwn(b, k) && deepEqual(a[k], b[k]));
  }
  return false;
}

/** The top-level keys of `before` that `after` does not have. Both are read as JSON objects. */
export function missingTopLevelKeys(before: unknown, after: unknown): string[] {
  if (!isRecord(before)) return [];
  const kept = isRecord(after) ? after : {};
  return Object.keys(before).filter(
    (k) => before[k] !== undefined && ownValue(kept, k) === undefined,
  );
}

/** One changed path of a write. */
export type ValueChange = {
  /**
   * `a.b[2].c`; keys that are not identifiers in brackets: `a["key with space"]`; `(root)` for the
   * value as a whole.
   */
  path: string;
  op: "add" | "remove" | "replace";
  /** The old value, when it is small; otherwise its size as `{chars: N}`. */
  from?: unknown;
  /** The new value, when it is small; otherwise its size as `{chars: N}`. */
  to?: unknown;
};

/** The changes between two values, at most `limit` of them. */
export type ValueDiff = {
  changes: ValueChange[];
  /** How many more changed paths there are past `changes`. */
  moreChanges?: number;
};

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** The path of `key` under `path`, in the form of {@link ValueChange.path}. */
export function childPath(path: string, key: string): string {
  if (IDENTIFIER.test(key)) return path === "" ? key : `${path}.${key}`;
  return `${path}[${JSON.stringify(key)}]`;
}

function small(value: unknown): unknown {
  const chars = jsonChars(value);
  return chars <= CHANGE_VALUE_CHARS ? value : { chars };
}

/**
 * The paths where `after` differs from `before`, down to the leaves: objects key by key, arrays
 * index by index. Reports at most `limit` paths and counts the rest.
 */
export function diffValues(before: unknown, after: unknown, limit = MAX_CHANGES): ValueDiff {
  const changes: ValueChange[] = [];
  let more = 0;
  const push = (change: ValueChange) => {
    if (changes.length < limit) changes.push({ ...change, path: change.path || "(root)" });
    else more++;
  };

  function walk(path: string, a: unknown, b: unknown): void {
    if (deepEqual(a, b)) return;
    if (a === undefined) return push({ path, op: "add", to: small(b) });
    if (b === undefined) return push({ path, op: "remove", from: small(a) });
    if (Array.isArray(a) && Array.isArray(b)) {
      for (let i = 0; i < Math.max(a.length, b.length); i++)
        walk(`${path}[${i}]`, i < a.length ? a[i] : undefined, i < b.length ? b[i] : undefined);
      return;
    }
    if (isRecord(a) && isRecord(b)) {
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const key of keys) walk(childPath(path, key), ownValue(a, key), ownValue(b, key));
      return;
    }
    push({ path, op: "replace", from: small(a), to: small(b) });
  }

  walk("", before, after);
  return more > 0 ? { changes, moreChanges: more } : { changes };
}

/** Paths of binary data in a stored value that a new value replaces with a `{bytes: N}` stub. */
export type StubsWrittenBack = { paths: string[]; morePaths: number };

/** Whether `value` holds binary data (see {@link bytesLength}) anywhere. */
export function holdsBytes(value: unknown): boolean {
  if (bytesLength(value) !== undefined) return true;
  if (Array.isArray(value)) return value.some(holdsBytes);
  if (isRecord(value)) return Object.values(value).some(holdsBytes);
  return false;
}

/**
 * The paths where `next` holds an object of exactly the shape tool results show binary data as,
 * `{bytes: N}`, and `stored` does not hold that same object at that same path: when `stored`
 * holds binary data anywhere, such a stub most likely stands for it, read through a tool and
 * written back (to the same path, or moved: an array shifted by an item, a key renamed), and the
 * write would replace the data with its size. Nothing is found when `stored` holds no binary
 * data: a `{bytes: N}` there is data of its own. At most `limit` paths are named, the rest counted.
 */
export function bytesStubsWrittenBack(stored: unknown, next: unknown, limit = 5): StubsWrittenBack {
  const paths: string[] = [];
  let more = 0;
  if (!holdsBytes(stored)) return { paths, morePaths: 0 };

  function walk(path: string, a: unknown, b: unknown): void {
    if (isBytesStub(b)) {
      if (!deepEqual(a, b)) {
        if (paths.length < limit) paths.push(path || "(root)");
        else more++;
      }
      return;
    }
    if (Array.isArray(b)) {
      b.forEach((item, i) => walk(`${path}[${i}]`, Array.isArray(a) ? a[i] : undefined, item));
      return;
    }
    if (isRecord(b))
      for (const [key, item] of Object.entries(b))
        walk(childPath(path, key), isRecord(a) ? ownValue(a, key) : undefined, item);
  }

  walk("", stored, next);
  return { paths, morePaths: more };
}
