import type { SnapshotAPI_WatchSnapshotCreate_Response } from "../proto-grpc/github.com/milaboratory/pl/plapi/plapiproto/api";
import type { KeyValueString } from "./transaction";

/** The state of a snapshot create at one moment. */
export type SnapshotCreateState = {
  /** The key-values of the action context of the create: the `transition/` and `reading/` keys.
   * Empty when the create ended before the watch began. */
  readonly reports: readonly KeyValueString[];
  readonly finished: boolean;
  /** Set only for a failed create. */
  readonly createError?: string;
};

export function toSnapshotCreateState(
  frame: SnapshotAPI_WatchSnapshotCreate_Response,
): SnapshotCreateState {
  const decoder = new TextDecoder();
  const reports = frame.tree
    .flatMap((node) => node.kv)
    .map(({ key, value }) => ({ key, value: decoder.decode(value) }));

  return { reports, finished: frame.finished, createError: frame.createError };
}
