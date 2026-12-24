/* pt.workflow() memory settings: auto-sized (with its OOM retry handlers where the backend supports
 * them) or given, the step runs and gives the same table. The request of each attempt is covered
 * by sizing.test.tengo. */
import { Pl } from "@milaboratories/pl-middle-layer";
import { getFileContent, tplTest } from "@platforma-sdk/test";
import { LONG_TEST_TIMEOUT } from "@milaboratories/test-helpers";
import dedent from "dedent";

// The backend is pl 1.45.3: it does not retry after an OOM.
const ON_LEGACY_BACKEND = process.env.PL_TEST_LEGACY_BACKEND === "1";

const input = dedent`
  a\tb
  1\tX
  4\tY
  9\tZ
`;
const expected = dedent`
  a\ta_sqrt
  1\t1.0
  4\t2.0
  9\t3.0
`;
const normalize = (s: string) => s.replace(/\r\n/g, "\n").trim();

tplTest.concurrent.for([
  { name: "auto-sized", settings: {} },
  { name: "auto-sized, given floor", settings: { memFloor: 3 * 1024 ** 3 } },
  { name: "given mem", settings: { mem: "2GiB" } },
  { name: "given mem with retries", settings: { mem: "1GiB", oomRetry: true } },
  { name: "given decimal mem with retries", settings: { mem: "1.5GiB", oomRetry: true } },
])(
  "pt.workflow() gives the same table whatever the memory settings ($name)",
  { timeout: LONG_TEST_TIMEOUT },
  async ({ name, settings }, { helper, expect, driverKit }) => {
    const result = await helper.renderTemplate(false, "pt.oom_retry", ["out"], (tx) => ({
      // Distinct unused values prevent a cached result from hiding a different resource plan.
      tsv: tx.createValue(Pl.JsonObject, JSON.stringify(input.replace("X", name))),
      settings: tx.createValue(Pl.JsonObject, JSON.stringify(settings)),
    }));
    const out = await getFileContent(result, "out", driverKit);
    expect(normalize(out)).toEqual(normalize(expected));
  },
);

// A size oomRetry cannot scale makes the retry itself fail the render, so each case proves that
// the option reached the exec. The table alone is the same with and without it.
tplTest.concurrent.for([
  "importParquet",
  "importJson",
  "importMap",
  "exportFrame",
  "fileBuilder",
  "tableBuilder",
  "processColumn",
  "processColumnBatch",
])(
  "oomRetry reaches the exec: %s",
  { timeout: LONG_TEST_TIMEOUT },
  async (path, { helper, expect, skip, driverKit }) => {
    if (ON_LEGACY_BACKEND) return skip("the backend does not retry after an OOM");

    const render = () =>
      helper.renderTemplate(false, "pt.oom_retry_passed_on", ["out"], (tx) => ({
        // Distinct tables: a cached step of another path would hide this one's RAM request.
        tsv: tx.createValue(Pl.JsonObject, JSON.stringify(input.replace("X", path))),
        path: tx.createValue(Pl.JsonObject, JSON.stringify(path)),
      }));

    await expect(async () => getFileContent(await render(), "out", driverKit)).rejects.toThrow(
      /oomRetry: cannot scale the RAM request/,
    );
  },
);
