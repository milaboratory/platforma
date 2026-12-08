import {
  createColumnFilteredId,
  createGlobalPObjectId,
  createLocalPObjectId,
  PFrameDriverError,
  type PColumnIdAndSpec,
  type PColumnSpec,
  type PObjectId,
  type PTableColumnSpec,
  type PTableVector,
  type TableRange,
  type UniqueValuesRequest,
} from "@milaboratories/pl-model-common";
import { asPFrameHandle, asPTableHandle } from "../tools/ids";
import type { DataQueryDriver } from "../tools/data-query/driver";

/** The JSON of a tool result, or its error text prefixed with `ERROR: `. */
export function out(result: { content: { text: string }[]; isError?: boolean }): any {
  const text = result.content[0].text;
  return result.isError ? `ERROR: ${text}` : JSON.parse(text);
}

export const FRAME = asPFrameHandle("f".repeat(64));
export const TABLE = asPTableHandle("a".repeat(64));

export function column(
  id: PObjectId,
  name: string,
  valueType: PColumnSpec["valueType"],
  annotations: Record<string, string> = {},
): PColumnIdAndSpec {
  return {
    columnId: id,
    spec: {
      kind: "PColumn",
      name,
      valueType,
      annotations,
      axesSpec: [
        { name: "sampleId", type: "String", annotations: { "pl7.app/label": "Sample" } },
        { name: "chain", type: "String" },
      ],
    },
  };
}

export const C1 = createGlobalPObjectId("block1", "sequence");
export const C2 = createLocalPObjectId(["frame"], "readCount");
export const C3 = createGlobalPObjectId("block1", "geneHit");
/** A frame column id of an older block API: not a ColumnUniversalId. */
export const LEGACY = `{"axisFilters":[[0,"s1"]],"id":${JSON.stringify(C1)}}` as PObjectId;
/** A frame lists every column id, rich ones too, as a `PObjectId`. */
export const listedId = (id: string) => id as PObjectId;
/** Rich frame column ids, over a global leaf and over a local one. */
export const FILTERED = listedId(createColumnFilteredId({ source: C3, axisFilters: [[1, "IGH"]] }));
export const LOCAL_FILTERED = listedId(
  createColumnFilteredId({ source: C2, axisFilters: [[1, "IGH"]] }),
);
export const extra = (i: number) => createLocalPObjectId(["extra"], `x${i}`);

export const COLUMNS: PColumnIdAndSpec[] = [
  column(C1, "pl7.app/vdj/sequence", "String", { "pl7.app/label": "CDR3 aa" }),
  column(C2, "pl7.app/vdj/readCount", "Long", { "pl7.app/label": "Reads" }),
  column(C3, "pl7.app/vdj/geneHit", "String", {
    "pl7.app/label": "V gene",
    "pl7.app/isAnchor": "true",
  }),
  column(LEGACY, "pl7.app/vdj/sequence", "Long", { "pl7.app/label": "CDR3 aa, sample s1" }),
  ...Array.from({ length: 150 }, (_, i) => column(extra(i), `extra${i}`, "Double")),
];

/** A string vector; `null` items are NA. */
export function strings(values: (string | null)[]): PTableVector {
  const isNA = new Uint8Array(Math.ceil(values.length / 8));
  values.forEach((v, i) => {
    if (v === null) isNA[Math.floor(i / 8)] |= 1 << (7 - (i % 8));
  });
  return { type: "String", data: values.map((v) => v ?? ""), isNA };
}

export const TABLE_SPEC: PTableColumnSpec[] = [
  { type: "axis", id: { name: "row", type: "Int" }, spec: { name: "row", type: "Int" } },
  {
    type: "column",
    id: C1,
    spec: COLUMNS[0].spec,
  },
];

/** A fake PFrame driver over {@link COLUMNS} and a table of `rows` rows. */
export function fakeDriver(
  options: { rows?: number; failGetData?: boolean; hangShape?: boolean } = {},
) {
  const rows = options.rows ?? 25_000;
  const calls = {
    unique: [] as { request: UniqueValuesRequest; signal?: AbortSignal }[],
    getData: [] as { columns: number[]; range: TableRange | undefined }[],
    getShape: 0,
  };
  const unknownHandle = () => new PFrameDriverError("Invalid PFrame handle");
  const driver: DataQueryDriver = {
    listColumns: async (h) => {
      if (h !== FRAME) throw unknownHandle();
      return COLUMNS;
    },
    getUniqueValues: async (_h, request, signal) => {
      calls.unique.push({ request, signal });
      return { values: strings(["IGHV1", null, "IGHV3"]), overflow: true };
    },
    getSpec: async (h) => {
      if (h !== TABLE) throw new PFrameDriverError("Invalid PTable handle");
      return TABLE_SPEC;
    },
    getShape: async (_h, signal) => {
      calls.getShape++;
      if (!options.hangShape) return { columns: 2, rows };
      // A shape read that only ends when its signal aborts.
      return await new Promise((_, reject) => {
        if (signal?.aborted) reject(signal.reason);
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    },
    getData: async (_h, columns, range) => {
      calls.getData.push({ columns, range });
      if (options.failGetData) throw new Error("engine exploded");
      const length = range?.length ?? rows;
      return columns.map((): PTableVector => ({
        type: "Int",
        data: Int32Array.from({ length }, (_, i) => (range?.offset ?? 0) + i),
      }));
    },
  };
  return { driver, calls };
}
