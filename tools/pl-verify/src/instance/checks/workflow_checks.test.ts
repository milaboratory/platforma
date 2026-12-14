import { describe, expect, it } from "vitest";
import { InstanceReadings } from "../instance_readings";
import type { VerifyContext } from "../verify_context";
import { defaultQueueNames, workflowQueues } from "./workflow_checks";

/** queueContext is a context whose runner reports the given queues; before marks an update. */
function queueContext(queues: string[] | undefined, before?: object): VerifyContext {
  const stats = new Map<string, unknown>();
  if (queues !== undefined) {
    stats.set("runner", {
      gpuEnabled: false,
      extendedSelfCheckPassed: false,
      queues: queues.map((name) => ({ name })),
    });
  }
  const readings = new InstanceReadings(new Map(), stats);
  return {
    options: { url: "http://test", logger: console, before },
    readings: () => Promise.resolve(readings),
  } as unknown as VerifyContext;
}

describe("workflowQueues", () => {
  it("runs-on-every-reported-queue-at-install", async () => {
    expect(await workflowQueues(queueContext(["light", "heavy"]))).toEqual(["light", "heavy"]);
  });

  it("leaves-out-the-heavy-queue-after-an-update", async () => {
    expect(await workflowQueues(queueContext(["light", "heavy"], {}))).toEqual(["light"]);
  });

  it("falls-back-to-the-default-queues", async () => {
    expect(await workflowQueues(queueContext(undefined))).toEqual(defaultQueueNames);
  });
});
