import { field, Pl, resourceType } from "@milaboratories/pl-middle-layer";
import { awaitStableState } from "@platforma-sdk/test";
import { assertBlob, assertResource, eTplTest } from "./extended_tpl_test";
import { TEST_TIMEOUT } from "@milaboratories/test-helpers";
import { vi } from "vitest";

vi.setConfig({
  testTimeout: 15 * TEST_TIMEOUT,
});

const xsvSettings = {
  axes: [{ column: "a", spec: { name: "a", type: "Long" } }],
  columns: [{ column: "b", id: "b", spec: { valueType: "Long", name: "b" } }],
  storageFormat: "Json",
  partitionKeyLength: 0,
};

const inputSpec = {
  kind: "PColumn",
  name: "inputColumn",
  valueType: "File",
  axesSpec: [
    { name: "inputAxis1", type: "Long" },
    { name: "inputAxis2", type: "Int" },
  ],
};

const inputs: Record<string, string> = {
  "[1,1]": "a\tb\n1\t2\n2\t1\n",
  "[1,2]": "a\tb\n3\t2\n1\t3\n",
  "[2,1]": "a\tb\n5\t4\n",
};

const cases = [
  {
    name: "mapping, one group per shard",
    aggregate: undefined,
    maxGroupsPerShard: 1,
    expected: {
      "[1,1]": { "[1]": 2, "[2]": 1 },
      "[1,2]": { "[1]": 3, "[3]": 2 },
      "[2,1]": { "[5]": 4 },
    },
  },
  {
    name: "mapping, uneven shards",
    aggregate: undefined,
    maxGroupsPerShard: 2,
    expected: {
      "[1,1]": { "[1]": 2, "[2]": 1 },
      "[1,2]": { "[1]": 3, "[3]": 2 },
      "[2,1]": { "[5]": 4 },
    },
  },
  {
    name: "aggregation, one group per shard",
    aggregate: ["inputAxis1"],
    maxGroupsPerShard: 1,
    // groups by inputAxis2; the body reads the element with inputAxis1 = 1
    expected: {
      "[1]": { "[1]": 2, "[2]": 1 },
      "[2]": { "[1]": 3, "[3]": 2 },
    },
  },
];

// Partitioned Xsv output: its metadata has two keys, whose JSON order varies between shards.
const partitionedInputs: Record<string, string> = Object.fromEntries(
  Array.from({ length: 6 }, (_, i) => [`[${i},1]`, `a\tc\tb\n${i}\t7\t${i * 10}\n`]),
);

eTplTest.concurrent(
  "processColumn shards the work: partitioned output",
  async ({ helper, expect, stHelper, testCancel }) => {
    const result = await helper.renderTemplate(true, "pframes.proc_1", ["result"], (tx) => {
      const data = tx.createStruct(
        resourceType("PColumnData/ResourceMap", "1"),
        JSON.stringify({ keyLength: 2 }),
      );
      for (const [key, content] of Object.entries(partitionedInputs)) {
        tx.createField(
          field(data, key),
          "Input",
          tx.createValue(Pl.JsonObject, JSON.stringify(content)),
        );
      }
      tx.lockInputs(data);
      return {
        params: tx.createValue(
          Pl.JsonObject,
          JSON.stringify({
            xsvSettings: {
              ...xsvSettings,
              axes: [...xsvSettings.axes, { column: "c", spec: { name: "c", type: "Long" } }],
              partitionKeyLength: 1,
            },
            eph: false,
            maxGroupsPerShard: 1,
          }),
        ),
        data,
        spec: tx.createValue(Pl.JsonObject, JSON.stringify(inputSpec)),
      };
    });
    const finalResult = await awaitStableState(stHelper.tree(result.resultEntry), testCancel);
    assertResource(finalResult);
    const frame = finalResult.inputs["result"];
    assertResource(frame);
    const bData = frame.inputs["tsv.b.data"];
    assertResource(bData);
    expect(bData.resourceType.name).toEqual("PColumnData/Partitioned/JsonPartitioned");
    const actual: Record<string, unknown> = {};
    for (const [groupKey, group] of Object.entries(bData.inputs)) {
      assertResource(group);
      for (const [partKey, part] of Object.entries(group.inputs)) {
        assertBlob(part);
        actual[`${groupKey} ${partKey}`] = JSON.parse(Buffer.from(part.content).toString());
      }
    }
    expect(actual).toStrictEqual(
      Object.fromEntries(
        Array.from({ length: 6 }, (_, i) => [`[${i},1] [${i}]`, { "[7]": i * 10 }]),
      ),
    );
  },
);

for (const c of cases) {
  eTplTest.concurrent(
    `processColumn shards the work: ${c.name}`,
    async ({ helper, expect, stHelper, testCancel }) => {
      const result = await helper.renderTemplate(true, "pframes.proc_1", ["result"], (tx) => {
        const data = tx.createStruct(
          resourceType("PColumnData/ResourceMap", "1"),
          JSON.stringify({ keyLength: 2 }),
        );
        for (const [key, content] of Object.entries(inputs)) {
          tx.createField(
            field(data, key),
            "Input",
            tx.createValue(Pl.JsonObject, JSON.stringify(content)),
          );
        }
        tx.lockInputs(data);

        return {
          params: tx.createValue(
            Pl.JsonObject,
            JSON.stringify({
              xsvSettings,
              eph: false,
              aggregate: c.aggregate,
              maxGroupsPerShard: c.maxGroupsPerShard,
            }),
          ),
          data,
          spec: tx.createValue(Pl.JsonObject, JSON.stringify(inputSpec)),
        };
      });
      const finalResult = await awaitStableState(stHelper.tree(result.resultEntry), testCancel);
      assertResource(finalResult);
      const frame = finalResult.inputs["result"];
      assertResource(frame);
      const bData = frame.inputs["tsv.b.data"];
      assertResource(bData);
      expect(bData.resourceType.name).toEqual("PColumnData/JsonPartitioned");

      const actual: Record<string, unknown> = {};
      for (const [key, part] of Object.entries(bData.inputs)) {
        assertBlob(part);
        actual[key] = JSON.parse(Buffer.from(part.content).toString());
      }
      expect(actual).toStrictEqual(c.expected);
    },
  );
}
