import { tplTest } from "@platforma-sdk/test";

tplTest.concurrent(
  "should return results when run body of the workflow",
  async ({ helper, expect, signal }) => {
    const prod = await helper.renderWorkflow("workflow.wf1", false, {
      testValue: "Truman Prod",
    });

    expect(
      await prod.output("outputResult", (a) => a?.getDataAsJson()).awaitStableValue(signal),
    ).eq("Truman Prod Show Run");
  },
);

tplTest.concurrent(
  "should return results when pre run of the workflow",
  async ({ helper, expect, signal }) => {
    const prerun = await helper.renderWorkflow("workflow.wf1", true, {
      testValue: "Truman PreRun",
    });

    expect(
      await prerun.output("outputResult", (a) => a?.getDataAsJson()).awaitStableValue(signal),
    ).eq("Truman PreRun Show Run");
  },
);

tplTest.concurrent(
  "should return dummy result and ctx for staging if pre-run template not specified",
  async ({ helper, expect, signal }) => {
    const prerun = await helper.renderWorkflow("workflow.wf2", true, {
      testValue: "Truman PreRun",
    });

    expect(
      await prerun.renderResult
        .computeOutput("context", (c, ctx) => {
          const ready = c?.getIsReadyOrError();
          if (!ready) ctx.markUnstable("not_ready");
          return ready;
        })
        .awaitStableValue(signal),
    ).eq(true);

    expect(
      await prerun.renderResult
        .computeOutput("result", (c, ctx) => {
          const ready = c?.getIsReadyOrError();
          if (!ready) ctx.markUnstable("not_ready");
          return ready;
        })
        .awaitStableValue(signal),
    ).eq(true);
  },
);
