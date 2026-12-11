/* pt.workflow() memory settings: auto-sized (with its OOM retry handlers where the backend supports
 * them) or given, the step runs and gives the same table. The request of each attempt is covered
 * by sizing.test.tengo. */
import { Pl } from "@milaboratories/pl-middle-layer";
import { getFileContent, tplTest } from "@platforma-sdk/test";
import { LONG_TEST_TIMEOUT } from "@milaboratories/test-helpers";
import dedent from "dedent";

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
])(
  "pt.workflow() gives the same table whatever the memory settings ($name)",
  async ({ settings }, { helper, expect, driverKit }) => {
    const result = await helper.renderTemplate(false, "pt.oom_retry", ["out"], (tx) => ({
      tsv: tx.createValue(Pl.JsonObject, JSON.stringify(input)),
      settings: tx.createValue(Pl.JsonObject, JSON.stringify(settings)),
    }));
    const out = await getFileContent(result, "out", driverKit);
    expect(normalize(out)).toEqual(normalize(expected));
  },
  LONG_TEST_TIMEOUT,
);
