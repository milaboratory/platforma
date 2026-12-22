import { describe, expect, it } from "vitest";
import type { VerifyContext } from "../verify_context";
import { defaultQueueNames, workflowQueues } from "./workflow_checks";

/** queueContext is a context of a run; before marks an update. */
function queueContext(before?: object): VerifyContext {
  return { options: { url: "http://test", logger: console, before } } as unknown as VerifyContext;
}

describe("workflowQueues", () => {
  it("runs-on-every-queue-at-install", () => {
    expect(workflowQueues(queueContext())).toEqual(defaultQueueNames);
  });

  it("leaves-out-the-heavy-queue-after-an-update", () => {
    expect(workflowQueues(queueContext({}))).toEqual(["ui-tasks", "light", "medium"]);
  });
});
