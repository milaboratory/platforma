import { Pl } from "@milaboratories/pl-middle-layer";
import { TEST_TIMEOUT } from "@milaboratories/test-helpers";
import { tplTest } from "@platforma-sdk/test";
import { randomUUID } from "node:crypto";
import * as env from "../../env";

/**
 * Custom metrics (exec.formula.customMetric, MILAB-6912) against a live backend: a template
 * computes the metrics, two metrics of one template share its run, the job's RAM / CPU formulas
 * read them, and the backend grants what they compute. The job echoes the granted quota; see
 * exec.metrics.custom_metric.
 */
const MIB = 1024 * 1024;

// The backend is pl 1.45.3: it has no exec fallbacks (RunCommand v3), so the fallback cases cannot run.
const ON_LEGACY_BACKEND = process.env.PL_TEST_LEGACY_BACKEND === "1";

// core/platforma/assets/, mounted as the "library" storage: 327 bytes, 42 newlines
const FIXTURE_NAME = "maybe_the_number_of_lines_is_the_answer.txt";
const FIXTURE_NEWLINES = 42;

type Attempt = { attempt: number; plan: string; result: string; reason?: string };

async function fixtureHandle(driverKit: {
  lsDriver: {
    getStorageList: () => Promise<{ name: string; handle: unknown }[]>;
    listFiles: (h: unknown, p: string) => Promise<{ entries: { name: string; handle: unknown }[] }>;
  };
}) {
  const library = env.findLibraryStorage(await driverKit.lsDriver.getStorageList());
  if (!library) throw new Error(`library storage "${env.libraryStorage}" not found`);
  const files = await driverKit.lsDriver.listFiles(library.handle, "");
  const fixture = files.entries.find((f) => f.name === FIXTURE_NAME);
  if (!fixture) throw new Error(`fixture ${FIXTURE_NAME} not found in library storage`);
  return fixture.handle;
}

const json = (tx: { createValue: (t: typeof Pl.JsonObject, v: string) => unknown }, v: unknown) =>
  tx.createValue(Pl.JsonObject, JSON.stringify(v));

const cases = [
  {
    mode: "tag",
    desc: "two metrics of one template read the job's own tagged file",
    ram: 512 * MIB + FIXTURE_NEWLINES * MIB,
    cpu: 1, // 327 bytes, not above 400
    plans: ["root"],
  },
  {
    mode: "explicit",
    desc: "the metrics read files they were given, the job stages none",
    ram: 512 * MIB + 2 * FIXTURE_NEWLINES * MIB,
    cpu: 2, // 654 bytes
    plans: ["root"],
  },
  {
    mode: "single",
    desc: "one metric whose template writes a bare integer",
    ram: 512 * MIB + FIXTURE_NEWLINES * MIB,
    cpu: 1,
    plans: ["root"],
  },
  {
    mode: "fallback",
    desc: "a fallback plan's formula reads custom metrics",
    ram: 512 * MIB + FIXTURE_NEWLINES * MIB,
    cpu: 1,
    plans: ["root", "sized"],
  },
  {
    mode: "fallbackOnly",
    desc: "a metric only a fallback plan reads, whose template fails, does not run when the root succeeds",
    ram: 256 * MIB,
    cpu: 1,
    plans: ["root"],
  },
] as const;

for (const tc of cases) {
  tplTest.concurrent.skipIf(ON_LEGACY_BACKEND && tc.mode.startsWith("fallback"))(
    `custom metric (${tc.mode}): ${tc.desc}`,
    async ({ helper, expect, driverKit, signal: testCancel }) => {
      const handle = await fixtureHandle(driverKit);
      const result = await helper.renderTemplate(
        false,
        "exec.metrics.custom_metric",
        ["limits", "attempts"],
        (tx) => ({
          file: json(tx, handle),
          mode: json(tx, tc.mode),
          nonce: json(tx, randomUUID()),
        }),
      );

      const limits = await result
        .computeOutput("limits", (a) => a?.getDataAsString())
        .awaitStableValue(testCancel);
      const [ram, cpu] = limits!.split(",").map(Number);
      // eslint-disable-next-line no-console
      console.log(
        `[custom-metric ${tc.mode}] granted ram=${ram} cpu=${cpu}; expected ram=${tc.ram} cpu=${tc.cpu}`,
      );
      expect(ram).toBe(tc.ram);
      expect(cpu).toBe(tc.cpu);

      const attempts = await result
        .computeOutput("attempts", (a) => a?.getDataAsJson<Attempt[]>())
        .awaitStableValue(testCancel);
      expect(attempts?.map((a) => a.plan)).toEqual(tc.plans);
    },
    36 * TEST_TIMEOUT,
  );
}

tplTest.concurrent(
  "custom metric (invalid): a template that writes a negative number fails the job, naming the metric",
  async ({ helper, expect, driverKit, signal: testCancel }) => {
    const handle = await fixtureHandle(driverKit);
    await expect(async () => {
      const result = await helper.renderTemplate(
        false,
        "exec.metrics.custom_metric",
        ["limits"],
        (tx) => ({
          file: json(tx, handle),
          mode: json(tx, "invalid"),
          nonce: json(tx, randomUUID()),
        }),
      );
      await result
        .computeOutput("limits", (a) => a?.getDataAsString())
        .awaitStableValue(testCancel);
    }).rejects.toThrow(/custom metric "lines": the template wrote -1\.5/);
  },
  36 * TEST_TIMEOUT,
);

/**
 * Custom metrics stay out of the exec's identity: the same job rendered with another metric
 * value, or with no custom metrics at all, deduplicates to the first render and reads back the
 * RAM that one was granted. A fresh nonce shows the other value is really computed.
 * See exec.metrics.custom_metric_cid.
 */
tplTest.concurrent(
  "custom metric (cid): metric values and their presence do not change the exec's identity",
  async ({ helper, expect, driverKit, signal: testCancel }) => {
    const handle = await fixtureHandle(driverKit);
    const ramOf = async (variant: string, nonce: string) => {
      const result = await helper.renderTemplate(
        false,
        "exec.metrics.custom_metric_cid",
        ["limits"],
        (tx) => ({
          file: json(tx, handle),
          variant: json(tx, variant),
          nonce: json(tx, nonce),
        }),
      );
      const limits = await result
        .computeOutput("limits", (a) => a?.getDataAsString())
        .awaitStableValue(testCancel);
      return Number(limits!.split(",")[0]);
    };

    const nonce = randomUUID();
    const one = await ramOf("one", nonce);
    const two = await ramOf("two", nonce);
    const fixed = await ramOf("static", nonce);
    const twoAlone = await ramOf("two", randomUUID());
    // eslint-disable-next-line no-console
    console.log(`[custom-metric cid] one=${one} two=${two} static=${fixed} two(fresh)=${twoAlone}`);

    expect(one).toBe(512 * MIB + FIXTURE_NEWLINES * MIB);
    // the same job: deduplicated to the first render, whatever its metrics
    expect(two).toBe(one);
    expect(fixed).toBe(one);
    // control: on its own, the second variant computes its own value
    expect(twoAlone).toBe(512 * MIB + 2 * FIXTURE_NEWLINES * MIB);
  },
  60 * TEST_TIMEOUT,
);

/**
 * Output metrics: a later job's RAM and CPU read the saved JSON outputs of an earlier one, in its
 * root plan or in a fallback plan only. See exec.metrics.output_metric.
 */
tplTest.concurrent.for([
  { fallback: false, plans: ["root"] },
  { fallback: true, plans: ["root", "sized"] },
])(
  "output metric: a job's resources read the saved JSON outputs of an earlier job (fallback: $fallback)",
  async ({ fallback, plans }, { helper, expect, skip, signal: testCancel }) => {
    if (fallback && ON_LEGACY_BACKEND) return skip("pl 1.45.3 has no exec fallbacks");
    const result = await helper.renderTemplate(
      false,
      "exec.metrics.output_metric",
      ["limits", "attempts"],
      (tx) => ({ nonce: json(tx, randomUUID()), fallback: json(tx, fallback) }),
    );
    const limits = await result
      .computeOutput("limits", (a) => a?.getDataAsString())
      .awaitStableValue(testCancel);
    const [ram, cpu] = limits!.split(",").map(Number);
    expect(ram).toBe(587 * MIB);
    expect(cpu).toBe(2);

    const attempts = await result
      .computeOutput("attempts", (a) => a?.getDataAsJson<Attempt[]>())
      .awaitStableValue(testCancel);
    expect(attempts?.map((a) => a.plan)).toEqual(plans);
  },
  60 * TEST_TIMEOUT,
);
