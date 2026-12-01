/**
 * Short declarations of the SDK types kinds use in their params. A kind's `kind.d.ts` imports
 * them from `@platforma-sdk/*` and `@milaboratories/*`, which an agent cannot open; this is what
 * stands for each.
 */
const SDK_TYPES: Record<string, string> = {
  PlRef:
    "/** Reference to an output of another block of this project. Copy it from a tool result. */\n" +
    "type PlRef = { __isRef: true; blockId: string; name: string; requireEnrichments?: true };",
  PlId: "/** Id made by Platforma: 24 base32 characters. */\ntype PlId = string;",
  ImportFileHandle:
    "/** Handle of a file to import into a block. Copy it from a tool result. */\n" +
    "type ImportFileHandle = `upload://upload/${string}` | `index://index/${string}`;",
  PObjectId: "/** Id of a column. Copy it from a tool result. */\ntype PObjectId = string;",
  GlobalPObjectId:
    "/** Id of a column. Copy it from a tool result. */\ntype GlobalPObjectId = string;",
  SUniversalPColumnId:
    "/** Id of a column. Copy it from a tool result. */\ntype SUniversalPColumnId = string;",
  ColumnUniversalId:
    "/** Id of a column. Copy it from a tool result. */\ntype ColumnUniversalId = string;",
  ColumnValueId:
    "/** One picked value of one column, as JSON text. Copy it from a tool result. */\n" +
    "type ColumnValueId = string;",
  AxisId:
    "/** Identity of an axis of a column. */\n" +
    'type AxisId = { readonly type: "Int" | "Long" | "String"; readonly name: string; ' +
    "readonly domain?: Record<string, string>; readonly contextDomain?: Record<string, string> };",
  PTableColumnId:
    "/** A column of a table: one of its axes or one of its columns. */\n" +
    'type PTableColumnId = { type: "axis"; id: AxisId } | { type: "column"; id: ColumnUniversalId };',
  PColumnSpec:
    "/** Spec of a column, as tool results show it. */\ntype PColumnSpec = Record<string, unknown>;",
  DatasetSelection:
    "/** A picked dataset: its column, an optional filter, and enrichments attached to it. */\n" +
    'type DatasetSelection = { readonly __isDatasetSelection: "v1"; readonly primary: ' +
    '{ readonly __isPrimaryRef: "v1"; readonly column: PlRef; readonly filter?: PlRef }; ' +
    "readonly enrichments?: readonly unknown[] };",
  CanonicalizedJson:
    "/** JSON text of a value of type T, in canonical form. */\n" +
    "type CanonicalizedJson<T = unknown> = string;",
};

/** SDK types the short declaration of a type refers to. */
const SDK_TYPE_USES: Record<string, string[]> = {
  PTableColumnId: ["AxisId", "ColumnUniversalId"],
  DatasetSelection: ["PlRef"],
};

/** `import { A, type B, C as D } from "@platforma-sdk/…"` (or `@milaboratories/…`), one line. */
const SDK_IMPORT =
  /^import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["'](?:@platforma-sdk|@milaboratories)\/[^"']+["'];?\s*$/gm;

/**
 * The short declarations of the SDK types `declaration` imports, by name. Names are read from
 * its one-line `import { … } from "@platforma-sdk/…"` statements; a name with no short
 * declaration here is left out, and SDK types a short declaration refers to are added.
 */
export function sdkTypesOf(declaration: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [, names] of declaration.matchAll(SDK_IMPORT)) {
    for (const specifier of names.split(",")) {
      const name = specifier
        .trim()
        .replace(/^type\s+/, "")
        .split(/\s+as\s+/)[0];
      add(name);
    }
  }
  return result;

  function add(name: string): void {
    if (!Object.hasOwn(SDK_TYPES, name) || Object.hasOwn(result, name)) return;
    result[name] = SDK_TYPES[name];
    for (const used of Object.hasOwn(SDK_TYPE_USES, name) ? SDK_TYPE_USES[name] : []) add(used);
  }
}
