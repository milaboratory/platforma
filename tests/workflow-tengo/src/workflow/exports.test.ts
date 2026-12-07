/* eslint-disable @typescript-eslint/no-unused-vars */
import { getLongTestTimeout } from "@milaboratories/test-helpers";
import { awaitStableState, tplTest } from "@platforma-sdk/test";
import { vi } from "vitest";

// The workflows here are small, but on a loaded CI backend (Kubernetes lane) one step can take more
// than the 5s default of awaitStableState: a 5s wait fails there while the backend still works.
const TIMEOUT = getLongTestTimeout(60_000);

vi.setConfig({
  testTimeout: TIMEOUT,
});

tplTest.concurrent("resolve: should return resolved export", async ({ helper, expect }) => {
  const wf1 = await helper.renderWorkflow("workflow.exports.wf1", false, {
    a: "a",
    b: "b",
  });

  const out1 = wf1.output("concat", (a) => a?.getDataAsJson());
  expect(await awaitStableState(out1, TIMEOUT)).eq("ab");

  const exp1 = await awaitStableState(
    wf1.export("e1.spec", (a) => a?.getDataAsJson()),
    TIMEOUT,
  );

  const ctx = await awaitStableState(wf1.context(), TIMEOUT);

  const wf2 = await helper.renderWorkflow("workflow.exports.wf2", false, {}, { parent: ctx });

  const query = await awaitStableState(
    wf2.output("query", (a) => a?.getDataAsJson()),
    TIMEOUT,
  );
  console.dir(query, { depth: 5 });

  const join = await awaitStableState(
    wf2.output("join", (a) => a?.getDataAsJson()),
    TIMEOUT,
  );
  expect(join).eq("ab");
});

tplTest.concurrent(
  "resolve: should return resolved anchors and anchored columns",
  async ({ helper, expect }) => {
    const wf1 = await helper.renderWorkflow(
      "workflow.exports.wf1",
      false,
      {
        a: "a",
        b: "b",
      },
      { blockId: "b1" },
    );

    const ctx = await awaitStableState(wf1.context(), TIMEOUT);

    const wf4 = await helper.renderWorkflow(
      "workflow.exports.wf4",
      false,
      {},
      { parent: ctx, blockId: "b2" },
    );

    const anchorSpec = await awaitStableState(
      wf4.output("anchorSpec", (a) => a?.getDataAsJson()),
      TIMEOUT,
    );
    expect(anchorSpec).toMatchObject({
      kind: "PColumn",
      name: "pl7.app/test1",
    });

    const r1 = await awaitStableState(
      wf4.output("r1", (a) => a?.getDataAsJson()),
      TIMEOUT,
    );
    expect(r1).toMatchObject({
      kind: "PColumn",
      name: "pl7.app/test2",
    });
  },
);

tplTest.concurrent("should return undefined", async ({ helper, expect }) => {
  const wf2 = await helper.renderWorkflow("workflow.exports.wf3", false, {});

  const str = await awaitStableState(
    wf2.output("str", (a) => a?.getDataAsJson()),
    TIMEOUT,
  );
  expect(str).toStrictEqual("<undefined>");
});

tplTest.concurrent(
  "a V1 bundle gets a column by its serialized value id",
  async ({ helper, expect }) => {
    const producer = await helper.renderWorkflow(
      "workflow.exports.wf1",
      false,
      { a: "a", b: "b" },
      { blockId: "serialized-producer" },
    );
    const ctx = await awaitStableState(producer.context(), TIMEOUT);
    const id = JSON.stringify({ __isRef: true, blockId: "serialized-producer", name: "e1" });
    const consumer = await helper.renderWorkflow(
      "workflow.bundle-serialized",
      false,
      { id },
      { parent: ctx, blockId: "serialized-consumer" },
    );
    expect(
      await awaitStableState(
        consumer.output("kind", (a) => a?.getDataAsJson()),
        TIMEOUT,
      ),
    ).eq("Json");
    expect(
      await awaitStableState(
        consumer.output("data", (a) => a?.getDataAsJson()),
        TIMEOUT,
      ),
    ).toStrictEqual(["a", "b"]);
  },
);
