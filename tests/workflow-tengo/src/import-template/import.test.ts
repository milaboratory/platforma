import { Pl } from "@milaboratories/pl-middle-layer";
import { tplTest } from "@platforma-sdk/test";

tplTest.concurrent(
  "test import template in pure template",
  async ({ helper, expect, signal: testCancel }) => {
    const result = await helper.renderTemplate(
      false,
      "import-template.pure-template",
      ["main"],
      (tx) => ({
        a: tx.createValue(Pl.JsonObject, JSON.stringify("A")),
        b: tx.createValue(Pl.JsonObject, JSON.stringify("B")),
      }),
    );
    const mainResult = result.computeOutput("main", (a, ctx) => {
      const result = a?.getDataAsJson();
      if (result === undefined) {
        ctx.markUnstable();
      }

      return result;
    });

    expect(await mainResult.awaitStableValue(testCancel)).eq("AB");
  },
);

tplTest.concurrent(
  "test import template in workflow",
  async ({ helper, expect, signal: testCancel }) => {
    const wf = await helper.renderWorkflow("import-template.workflow", false, { a: "c", b: "d" });

    const output = wf.output("main", (a, ctx) => {
      const result = a?.getDataAsJson();
      if (result === undefined) ctx.markUnstable();
      return result;
    });

    expect(await output.awaitStableValue(testCancel)).eq("cd");
  },
);
