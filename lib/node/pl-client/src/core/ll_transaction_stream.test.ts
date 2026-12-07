import { setTimeout as sleep } from "node:timers/promises";
import { expect, test } from "vitest";
import {
  ResourceAPI_Tree_Request,
  ResourceAPI_Tree_Response,
} from "../proto-grpc/github.com/milaboratory/pl/plapi/plapiproto/api";
import type { TxAPI_ServerMessage } from "../proto-grpc/github.com/milaboratory/pl/plapi/plapiproto/api";
import { LLPlTransaction } from "./ll_transaction";

/** One frame of a streamed `resourceTree` response to request 0. */
function treeFrame(id: number, isLast: boolean): TxAPI_ServerMessage {
  return {
    requestId: 0,
    multiMessage: { id, isLast, isEmpty: false },
    response: { oneofKind: "resourceTree", resourceTree: ResourceAPI_Tree_Response.create() },
  };
}

/**
 * A transaction over a stream that sends the first frame of a streamed response, then stops
 * once the transaction is aborted: with an error, as a cancelled gRPC call does, or by ending.
 */
function txWhoseStreamStopsMidResponse(stop: "breaks" | "ends"): LLPlTransaction {
  return new LLPlTransaction((signal) => ({
    requests: { send: async () => {}, complete: async () => {} },
    responses: (async function* () {
      yield treeFrame(1, false);
      await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
      if (stop === "breaks") throw new Error("stream cancelled");
    })(),
  }));
}

test.each(["breaks", "ends"] as const)(
  "a streamed response in progress fails when the transaction stream %s",
  async (stop) => {
    const tx = txWhoseStreamStopsMidResponse(stop);
    const frames = tx
      .sendStream({ oneofKind: "resourceTree", resourceTree: ResourceAPI_Tree_Request.create() })
      [Symbol.asyncIterator]();
    expect((await frames.next()).done).toBe(false);

    tx.abort(new Error("aborted by the test"));

    // Before, the reader waited for the rest of the response for good.
    const next = frames.next();
    const outcome = await Promise.race([
      next.then(
        () => "resolved",
        () => "rejected",
      ),
      sleep(2000).then(() => "hung"),
    ]);
    expect(outcome).toBe("rejected");
  },
);
