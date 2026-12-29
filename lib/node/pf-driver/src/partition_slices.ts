import type {
  AxisFilterValue,
  DataQuery,
  DataQuerySliceAxes,
  PObjectId,
} from "@milaboratories/pl-model-common";
import { assertNever, traverseQueryData } from "@milaboratories/pl-model-common";
import type { PFrameInternal } from "@milaboratories/pl-model-middle-layer";
import { pick } from "es-toolkit";

/** Axis values one slice fixes, all of them at once. Axes are indices into the column's axes. */
export type AxisSlice = DataQuerySliceAxes["axisFilters"];

/**
 * The slices a query reads each column through, one per use of the column; an empty slice where it
 * reads the column whole. Only a slice right above the column counts: below any other node the axis
 * indices can mean something else.
 */
export function collectColumnSlices(query: DataQuery): Map<PObjectId, AxisSlice[]> {
  const slices = new Map<PObjectId, AxisSlice[]>();
  const add = (column: PObjectId, slice: AxisSlice) => {
    // Use Map.getOrInsert when Node has it (24 does not).
    const known = slices.get(column);
    if (known === undefined) slices.set(column, [slice]);
    else known.push(slice);
  };

  traverseQueryData<AxisSlice>(query, {
    context: [],
    visit: (node, slice) => {
      switch (node.type) {
        case "column":
          add(node.column, slice);
          return [];
        case "sparseToDenseColumn":
          add(node.column, []);
          return [];
        case "linkerJoin":
          add(node.linker.column, []);
          return [];
        case "sliceAxes":
          return node.axisFilters;
        case "inlineColumn":
        case "innerJoin":
        case "fullJoin":
        case "outerJoin":
        case "sort":
        case "filter":
        case "transformColumns":
          return [];
        default:
          return assertNever(node);
      }
    },
  });
  return slices;
}

/** Keys of the partitions with each value of one axis. */
type AxisIndex = Map<AxisFilterValue, Set<string>>;

/**
 * Data of one column, narrowed to the partitions that slices of it can read. Partition keys are
 * indexed once per axis, so many slices of one column do not each walk all its partitions.
 */
export class PartitionSlicer<Blob> {
  readonly #data: PFrameInternal.DataInfo<Blob>;
  readonly #axes = new Map<number, AxisIndex>();

  constructor(data: PFrameInternal.DataInfo<Blob>) {
    this.#data = data;
  }

  /**
   * The data with at least every partition that one of `slices` reads: all of them when a slice
   * fixes no partition axis to a value that some partition has. The slices still have to be applied
   * to the rows.
   */
  narrow(slices: readonly AxisSlice[]): PFrameInternal.DataInfo<Blob> {
    const data = this.#data;
    if (data.type === "Json") {
      return data;
    }

    const keys = new Set<string>();
    for (const slice of slices) {
      const sliceKeys = this.#partitionsOf(slice, data);
      if (sliceKeys === undefined) {
        return data;
      }
      for (const key of sliceKeys) keys.add(key);
    }

    const keptKeys = keys.values().toArray();
    // Split by type, or the compiler cannot relate `parts` to the rest of the data.
    switch (data.type) {
      case "JsonPartitioned":
        return { ...data, parts: pick(data.parts, keptKeys) };
      case "BinaryPartitioned":
        return { ...data, parts: pick(data.parts, keptKeys) };
      case "ParquetPartitioned":
        return { ...data, parts: pick(data.parts, keptKeys) };
      default:
        assertNever(data);
    }
  }

  /** Keys of the partitions a slice reads; `undefined` when it does not narrow them. */
  #partitionsOf(
    slice: AxisSlice,
    data: Exclude<PFrameInternal.DataInfo<Blob>, { type: "Json" }>,
  ): Set<string> | undefined {
    const matching = slice
      .filter(({ axisSelector }) => axisSelector < data.partitionKeyLength)
      .map(({ axisSelector, constant }) => this.#axisIndex(axisSelector, data.parts).get(constant))
      // No partition has the value: the engine has to see the keys, to refuse ones of a wrong type.
      .filter((keys) => keys !== undefined);
    if (matching.length === 0) {
      return undefined;
    }
    return matching.reduce((keys, other) => keys.intersection(other));
  }

  #axisIndex(axis: number, parts: Record<string, unknown>): AxisIndex {
    // Use Map.getOrInsertComputed when Node has it (24 does not).
    const known = this.#axes.get(axis);
    if (known !== undefined) {
      return known;
    }

    const valueOf = (key: string): AxisFilterValue => JSON.parse(key)[axis];
    const keysByValue = Map.groupBy(Object.keys(parts), valueOf);
    const index = new Map(keysByValue.entries().map(([value, keys]) => [value, new Set(keys)]));
    this.#axes.set(axis, index);
    return index;
  }
}
