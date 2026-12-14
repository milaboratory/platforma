/**
 * Short declarations of the SDK types kinds use in their params. A kind's `contract.d.ts` imports
 * them from `@platforma-sdk/*` and `@milaboratories/*`, which an agent cannot open; this is what
 * stands for each. `get_block_contract` returns all of them.
 */
export const SDK_TYPES: Record<string, string> = {
  PlRef:
    "/** Object form of a leaf GlobalPObjectId; copy `ref` from a block's option outputs " +
    "(get_block_outputs) or from list_pool_columns. */\n" +
    "type PlRef = { __isRef: true; blockId: string; name: string; requireEnrichments?: true };",
  PlId: "/** Id made by Platforma: 24 base32 characters. */\ntype PlId = string;",
  ImportFileHandle:
    "/** Handle of a file to import into a block. Copy it from a tool result. */\n" +
    "type ImportFileHandle = `upload://upload/${string}` | `index://index/${string}`;",
  PObjectId:
    "/** A leaf column id only: a block's own column (local) or another block's " +
    "(GlobalPObjectId); never a filtered, discovered or overridden id. */\n" +
    "type PObjectId = string;",
  GlobalPObjectId:
    "/** Canonical JSON of a PlRef without requireEnrichments: the `columnId` list_columns " +
    "and get_block_outputs give a column of another block, and list_pool_columns one with a " +
    "`ref`. */\n" +
    "type GlobalPObjectId = string;",
  SUniversalPColumnId: "/** Same as ColumnUniversalId. */\ntype SUniversalPColumnId = string;",
  ColumnUniversalId:
    "/** Any form of column id, leaf or not. Block workflows resolve leaf ids only today: " +
    "for a block field copy the id the block offers in its option outputs, or a leaf " +
    "`columnId` or `ref`. */\n" +
    "type ColumnUniversalId = string;",
  ColumnValueId:
    "/** One value of one column; copy from `valueIds` of get_column_values (of a pool " +
    "column too); never build it. */\n" +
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
    "/** A picked dataset: its column, an optional filter, and enrichments attached to it. " +
    "An enrichment is a column the block's dataset option offers with the dataset: copy each " +
    "from `enrichments` of that option in the block's option outputs (get_block_outputs); " +
    "never build one. */\n" +
    'type DatasetSelection = { readonly __isDatasetSelection: "v1"; readonly primary: ' +
    '{ readonly __isPrimaryRef: "v1"; readonly column: PlRef; readonly filter?: PlRef }; ' +
    "readonly enrichments?: readonly { readonly id: ColumnUniversalId; readonly label: string }[] };",
  CanonicalizedJson:
    "/** JSON text of a value of type T, in canonical form. */\n" +
    "type CanonicalizedJson<T = unknown> = string;",
};
