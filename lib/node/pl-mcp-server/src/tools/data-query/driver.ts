import type { PFrameHandle, PTableHandle, PTableVector } from "@milaboratories/pl-middle-layer";
import {
  isPFrameDriverError,
  type PFrameDriver,
  type PTableShape,
  type TableRange,
  type UniqueValuesRequest,
  type UniqueValuesResponse,
} from "@milaboratories/pl-model-common";
import { refusalResult } from "../results";

/**
 * What the data query tools use of the PFrame driver: the public methods, and the internal
 * driver's `signal` on the ones that take it.
 */
export type DataQueryDriver = Pick<PFrameDriver, "getSpec" | "listColumns"> & {
  getShape(handle: PTableHandle, signal?: AbortSignal): Promise<PTableShape>;
  getUniqueValues(
    handle: PFrameHandle,
    request: UniqueValuesRequest,
    signal?: AbortSignal,
  ): Promise<UniqueValuesResponse>;
  getData(
    handle: PTableHandle,
    columnIndices: number[],
    range: TableRange | undefined,
    signal?: AbortSignal,
  ): Promise<PTableVector[]>;
};

/** What summing up the handles of block outputs uses of the PFrame driver. */
export type OutputsDriver = Pick<PFrameDriver, "getSpec" | "listColumns">;

/**
 * The error of a tool given a handle the driver does not know (any more). A handle lives as long as
 * a project it came from stays loaded, and the server lets a project go some time after the last
 * call on it.
 */
export function staleHandleResult(kind: "PFrame" | "PTable", handle: string, err: Error) {
  return refusalResult(
    "stale-handle",
    `${kind} handle ${handle} is not valid: ${err.message}`,
    "Handles stop working some time after the last call on their project. " +
      (kind === "PTable"
        ? "Call get_block_outputs again for a fresh handle, or create_table again for a table " +
          "of your own (those also go when dropped or not read for a while)."
        : "Call get_block_outputs again for a fresh handle."),
  );
}

/** Whether `err` is the driver's answer to a handle it does not know (any more). */
export function isUnknownHandleError(err: unknown): err is Error {
  return isPFrameDriverError(err) && /^Invalid P(Frame|Table) handle/.test(err.message);
}
