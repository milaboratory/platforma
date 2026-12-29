import { TEST_TIMEOUT } from "@milaboratories/test-helpers";
import { tplTest, type TplTestHelpers } from "@platforma-sdk/test";
import { vi } from "vitest";

vi.setConfig({ testTimeout: 12 * TEST_TIMEOUT });

async function render(
  helper: TplTestHelpers,
  signal: AbortSignal,
  template: string,
  probe: string,
) {
  const result = await helper.renderTemplate(false, `js.${template}`, ["result"], (tx) => ({
    probe: helper.createObject(tx, probe),
  }));
  return result.computeOutput("result", (node) => node?.getDataAsJson()).awaitStableValue(signal);
}

const mapValue = {
  weight: 1.25,
  nested: { label: "plain" },
  strict: { score: -2.5 },
  rows: [{ id: 1 }, { id: 2 }],
};

tplTest.concurrent.for([
  {
    name: "ordered arguments, nested JSON and null and undefined results",
    probe: "arguments",
    expected: [
      { args: [] },
      { args: ["α", { rows: [[false, 0, 1.25], [], {}] }, -7, null] },
      true,
      true,
      { values: [null, { ok: true }] },
    ],
  },
  {
    name: "strict maps preserve nested maps and floats, including inside immutable maps and lists",
    probe: "maps",
    expected: { args: [mapValue, { rows: [mapValue] }] },
  },
  {
    name: "direct calls and callJson share module state in both directions within a render",
    probe: "state",
    expected: [3, "3", "12", 12],
  },
  { name: "a module can allocate more than the default 32 MiB", probe: "memory", expected: 42 },
  {
    name: "an import alone leaves the entire WASM budget available",
    probe: "import",
    expected: [true, 64],
  },
])("$name", async ({ probe, expected }, { helper, pl, skip, expect, testCancel }) => {
  if (!pl.hasCapability("wasm:v1")) skip("the backend lacks wasm:v1");
  const template = probe === "import" ? "import" : "calls";
  expect(await render(helper, testCancel, template, probe)).toStrictEqual(expected);
});

tplTest.concurrent(
  "each call starts at time zero with the same random sequence",
  async ({ helper, pl, skip, expect, testCancel }) => {
    if (!pl.hasCapability("wasm:v1")) skip("the backend lacks wasm:v1");
    const values = await render(helper, testCancel, "calls", "samples");
    if (!Array.isArray(values)) throw new Error("expected two samples");
    expect(values).toStrictEqual([values[0], values[0]]);
    expect(values[0]).toEqual([0, expect.any(Number), expect.any(Number)]);
    expect(values[0][1]).not.toBe(values[0][2]);
  },
);

tplTest.concurrent(
  "callJson takes argument list text and returns result text without saturating large integers",
  async ({ helper, pl, skip, expect, testCancel }) => {
    if (!pl.hasCapability("wasm:v1")) skip("the backend lacks wasm:v1");
    const text = await render(helper, testCancel, "calls", "json");
    if (typeof text !== "string") throw new Error("expected JSON text");
    expect(text).not.toContain("9223372036854775807");
    expect(JSON.parse(text)).toStrictEqual({ args: [2 ** 63, { n: 1e20 }, null] });
  },
);

tplTest.concurrent.for([
  { probe: "throw", reason: /(?=.*RangeError)(?=.*outside the sample range)/s },
  { probe: "promise", reason: /SandboxValueError|wire contract|promise/i },
  { probe: "nan", reason: /SandboxValueError|wire contract|NaN|finite|json/i },
  { probe: "constant", reason: /function|callable/i },
  { probe: "missingJson", reason: /noSuchFunction/ },
  { probe: "function", reason: /function|callable|json/i },
  { probe: "bytes", reason: /bytes|json/i },
  { probe: "resource", reason: /resource|reference|json/i },
  { probe: "field", reason: /field|reference|json/i },
  { probe: "nested", reason: /field|reference|json/i },
  { probe: "nestedBytes", reason: /bytes|json/i },
  { probe: "memory", reason: /memory|allocation|wasm trap/i },
])("rejects $probe", async ({ probe, reason }, { helper, pl, skip, expect, testCancel }) => {
  if (!pl.hasCapability("wasm:v1")) skip("the backend lacks wasm:v1");
  await expect(render(helper, testCancel, "refuse", probe)).rejects.toThrow(reason);
});

tplTest.skipIf(process.env.PL_TEST_RUN_SLOW !== "1")(
  "a runaway call reaches the render deadline",
  { timeout: 36 * TEST_TIMEOUT },
  async ({ helper, pl, skip, expect, testCancel }) => {
    if (!pl.hasCapability("wasm:v1")) skip("the backend lacks wasm:v1");
    await expect(render(helper, testCancel, "refuse", "deadline")).rejects.toThrow(
      /wasm trap|deadline|timeout|exceeded|interrupt/i,
    );
  },
);
