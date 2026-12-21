/* eslint-disable @typescript-eslint/no-unused-vars */
import { awaitStableState, tplTest } from "@platforma-sdk/test";
import { TEST_TIMEOUT } from "@milaboratories/test-helpers";

tplTest.concurrent(
  "resolve: should return resolved export",
  // This timeout is set due to very slow performance of Platforma on large transactions, where thousands of fields and resources are created.
  // the test itself does almost nothing (concatenates 2 strings) and should pass immediately.
  // But because of tests execution nature in CI (when we several parallel test threads each creating large resource tree)
  // it may take long for test to complete.
  async ({ helper, expect, testCancel }) => {
    const wf1 = await helper.renderWorkflow("workflow.exports.wf1", false, {
      a: "a",
      b: "b",
    });

    const out1 = wf1.output("concat", (a) => a?.getDataAsJson());
    expect(await awaitStableState(out1, testCancel)).eq("ab");

    const exp1 = await awaitStableState(
      wf1.export("e1.spec", (a) => a?.getDataAsJson()),
      testCancel,
    );

    const ctx = await awaitStableState(wf1.context(), testCancel);

    const wf2 = await helper.renderWorkflow("workflow.exports.wf2", false, {}, { parent: ctx });

    const query = await awaitStableState(
      wf2.output("query", (a) => a?.getDataAsJson()),
      testCancel,
    );
    console.dir(query, { depth: 5 });

    const join = await awaitStableState(
      wf2.output("join", (a) => a?.getDataAsJson()),
      testCancel,
    );
    expect(join).eq("ab");
  },
);

tplTest.concurrent(
  "resolve: should return resolved anchors and anchored columns",
  // This timeout is set due to very slow performance of Platforma on large transactions, where thousands of fields and resources are created.
  // the test itself does almost nothing (concatenates 2 strings) and should pass immediately.
  // But because of tests execution nature in CI (when we several parallel test threads each creating large resource tree)
  // it may take long for test to complete.
  async ({ helper, expect, testCancel }) => {
    const wf1 = await helper.renderWorkflow(
      "workflow.exports.wf1",
      false,
      {
        a: "a",
        b: "b",
      },
      { blockId: "b1" },
    );

    const ctx = await awaitStableState(wf1.context(), testCancel);

    const wf4 = await helper.renderWorkflow(
      "workflow.exports.wf4",
      false,
      {},
      { parent: ctx, blockId: "b2" },
    );

    const anchorSpec = await awaitStableState(
      wf4.output("anchorSpec", (a) => a?.getDataAsJson()),
      testCancel,
    );
    expect(anchorSpec).toMatchObject({
      kind: "PColumn",
      name: "pl7.app/test1",
    });

    const r1 = await awaitStableState(
      wf4.output("r1", (a) => a?.getDataAsJson()),
      testCancel,
    );
    expect(r1).toMatchObject({
      kind: "PColumn",
      name: "pl7.app/test2",
    });
  },
);

tplTest.concurrent(
  "should return undefined",
  // This timeout is set due to very slow performance of Platforma on large transactions, where thousands of fields and resources are created.
  // the test itself does almost nothing and should pass immediately.
  // But because of tests execution nature in CI (when we several parallel test threads each creating large resource tree)
  // it may take long for test to complete.
  async ({ helper, expect, testCancel }) => {
    const wf2 = await helper.renderWorkflow("workflow.exports.wf3", false, {});

    const str = await awaitStableState(
      wf2.output("str", (a) => a?.getDataAsJson()),
      testCancel,
    );
    expect(str).toStrictEqual("<undefined>");
  },
);

tplTest.concurrent(
  "a V1 bundle gets a column by its serialized value id",
  async ({ helper, expect, testCancel }) => {
    const producer = await helper.renderWorkflow(
      "workflow.exports.wf1",
      false,
      { a: "a", b: "b" },
      { blockId: "serialized-producer" },
    );
    const ctx = await awaitStableState(producer.context(), testCancel);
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
        testCancel,
      ),
    ).eq("Json");
    expect(
      await awaitStableState(
        consumer.output("data", (a) => a?.getDataAsJson()),
        testCancel,
      ),
    ).toStrictEqual(["a", "b"]);
  },
);

tplTest.concurrent(
  "a V1 bundle reads the spec of a split column whose source is a serialized value id",
  async ({ helper, expect, testCancel }) => {
    const producer = await helper.renderWorkflow(
      "workflow.exports.wf1",
      false,
      { a: "a", b: "b" },
      { blockId: "split-producer" },
    );
    const ctx = await awaitStableState(producer.context(), testCancel);
    // As the SDK writes a split id: canonical JSON, `source` a column id string.
    const id = JSON.stringify({
      __isSplit: true,
      axes: [{ idx: 0, value: "sample-0001" }],
      source: JSON.stringify({ __isRef: true, blockId: "split-producer", name: "e4" }),
    });
    const consumer = await helper.renderWorkflow(
      "workflow.bundle-serialized",
      false,
      { id, read: "spec" },
      { parent: ctx, blockId: "split-consumer" },
    );
    expect(
      await awaitStableState(
        consumer.output("kind", (accessor) => accessor?.getDataAsJson()),
        testCancel,
      ),
    ).eq("PColumn");
    expect(
      await awaitStableState(
        consumer.output("axes", (accessor) => accessor?.getDataAsJson()),
        testCancel,
      ),
    ).eq(1);
  },
);
