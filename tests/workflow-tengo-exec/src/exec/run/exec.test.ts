/* eslint-disable @typescript-eslint/no-unused-vars */
import { Pl } from "@milaboratories/pl-middle-layer";
import { tplTest } from "@platforma-sdk/test";
import * as env from "../../env";
import { TEST_TIMEOUT } from "@milaboratories/test-helpers";

/*
 * Checks, that default limits are applied based
 * on queue block developer choses when bulding the command
 */
tplTest.concurrent("run-hello-world-go", async ({ helper, expect, signal: testCancel }) => {
  const helloText = "Hello from go!";

  const result = await helper.renderTemplate(false, "exec.run.hello_go", ["main"], (tx) => ({
    text: tx.createValue(Pl.JsonObject, JSON.stringify(helloText)),
  }));
  const mainResult = result.computeOutput("main", (a) => a?.getDataAsString());

  expect(await mainResult.awaitStableValue(testCancel)).eq(helloText + "\n");
});

/*
 * Checks that default limits are applied per queue when no explicit cpu/ram is set.
 * Actual values are capped by min(queueLimit, queueDefault), so we assert > 0 and <= default.
 *
 * On k8s each job waits for Kueue admission; the backend caps its CPU request (3 in CI, so the
 * heavy one asks for 3, not 16). When several CI runs share one ClusterQueue, that wait alone
 * exceeds the 15s default timeout.
 */
// Every exec states its cpu and ram requests: one that leaves either out is refused
tplTest.concurrent.for([
  { missing: "cpu", expected: "exec.builder: a cpu request is required" },
  { missing: "ram", expected: "exec.builder: a ram request is required" },
])(
  "an exec without a $missing request is refused",
  async ({ missing, expected }, { helper, expect, signal: testCancel }) => {
    const result = await helper.renderTemplate(false, "exec.run.no_requests", ["out"], (tx) => ({
      missing: tx.createValue(Pl.JsonObject, JSON.stringify(missing)),
    }));
    const error = await result
      .computeOutput("out", (a) => a?.getDataAsString())
      .awaitStableValue(testCancel)
      .catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain(expected);
  },
);

tplTest.concurrent.for([
  { queue: "ui-tasks", defaultCpuCores: 1, defaultRamBytes: 100 * 1024 * 1024 },
  { queue: "heavy", defaultCpuCores: 16, defaultRamBytes: 32 * 1024 * 1024 * 1024 },
  { queue: "medium", defaultCpuCores: 2, defaultRamBytes: 1 * 1024 * 1024 * 1024 },
  { queue: "light", defaultCpuCores: 1, defaultRamBytes: 512 * 1024 * 1024 },
])(
  "queue-default-limits ($queue)",
  { timeout: 36 * TEST_TIMEOUT },
  async ({ queue, defaultCpuCores, defaultRamBytes }, { helper, expect, signal: testCancel }) => {
    const result = await helper.renderTemplate(
      false,
      "exec.run.echo_ui_queue_limits",
      ["limits"],
      (tx) => ({
        queue: tx.createValue(Pl.JsonObject, JSON.stringify(queue)),
        id: tx.createValue(Pl.JsonObject, JSON.stringify(Math.random())),
      }),
    );

    const limits = await result
      .computeOutput("limits", (a) => a?.getDataAsString())
      .awaitStableValue(testCancel);
    const [cpu, ram] = limits!.split(",");

    expect(Number(cpu)).gt(0).lte(defaultCpuCores);
    expect(Number(ram)).gt(0).lte(defaultRamBytes);
  },
);

/**
 * Verifies that .gpuMemory("16GiB") passes through the SDK template chain without breaking.
 * The template echoes the gpuMemory string back — we check it matches what was requested.
 */
tplTest.concurrent.for([{ gpuMemory: "16GiB" }])(
  "gpu-limits (gpuMemory=$gpuMemory)",
  async ({ gpuMemory }, { helper, expect, signal: testCancel }) => {
    const result = await helper.renderTemplate(
      false,
      "exec.run.hello_gpu_limits",
      ["gpuMemory"],
      (tx) => ({
        gpuMemory: tx.createValue(Pl.JsonObject, JSON.stringify(gpuMemory)),
      }),
    );

    const gpuOut = await result
      .computeOutput("gpuMemory", (a) => a?.getDataAsString()?.trim())
      .awaitStableValue(testCancel);
    console.log(`GPU test output: "${gpuOut}"`);
    expect(gpuOut).eq(gpuMemory);
  },
);

/**
 * A command asks for scratch space and prints back what the runner told it: the size it was
 * given and where to put its temporary data. This is the only check that the request survives
 * the whole path — builder, quota, compute allocation, driver — rather than being dropped in
 * the middle.
 *
 * Needs a deployment that actually has scratch storage. Since pl #2192 that is opt-in
 * (`--has-scratch-space`), and without it `{system.scratch.*}` has nothing to resolve to and
 * the render fails outright, so the test self-skips on a backend that advertises no scratch.
 */
// The size is deliberately small: this test is about the request reaching the command, not
// about how much can be allocated. A deployment with a minimum scratch size gives at least that
// minimum (PL_TEST_SCRATCH_MIN_GIB). Once the backend plans real storage capacity, a test that
// asks for hundreds of gigabytes would start failing on whichever runner happens to be smaller.
tplTest.concurrent.for([{ scratchFreeSpace: "1GiB", expectedGiB: env.expectedScratchGiB(1) }])(
  "scratch-space (scratchFreeSpace=$scratchFreeSpace)",
  { timeout: 12 * TEST_TIMEOUT },
  async ({ scratchFreeSpace, expectedGiB }, { helper, pl, expect, skip, signal: testCancel }) => {
    if (!pl.hasCapability("scratchSpace:v1")) {
      skip("deployment has no scratch storage (pl started without --has-scratch-space)");
    }

    const result = await helper.renderTemplate(
      false,
      "exec.run.scratch_space",
      ["scratch"],
      (tx) => ({
        scratchFreeSpace: tx.createValue(Pl.JsonObject, JSON.stringify(scratchFreeSpace)),
      }),
    );

    const scratchOut = await result
      .computeOutput("scratch", (a) => a?.getDataAsString()?.trim())
      .awaitStableValue(testCancel);
    console.log(`scratch test output: "${scratchOut}"`);

    const [gib, path] = (scratchOut ?? "").split(" ");
    expect(gib).eq(expectedGiB);
    expect(path).toBeTruthy();
    // Local execution points temporary data at the working directory.
    expect(path?.startsWith("/")).toBe(true);
  },
);

/**
 * A scratch size written as a formula, with and without a .staticFallback(). Both shapes
 * evaluate to the same 2 GiB: on any backend that honours a scratch request, the formula is
 * evaluated and the fallback is never consulted.
 *
 * A fallback on a SCRATCH formula is therefore useless — not wrong, just inert. Scratch control
 * arrived after formula support, so a backend that cannot evaluate formulas has no scratch
 * storage to give either: whatever size the fallback supplies is ignored, and the command gets
 * its default temporary directory exactly as it would with no request at all. That is why the
 * builder drops an unresolvable scratch size instead of failing, where a ram or cpu formula —
 * which older backends do honour — must still produce a number.
 *
 * Both cases are kept because the two shapes must not diverge in what they let through: the
 * exec runs either way, and the size the command sees is the evaluated one.
 */
tplTest.concurrent.for([
  { withFallback: true, expectedGiB: env.expectedScratchGiB(2) },
  { withFallback: false, expectedGiB: env.expectedScratchGiB(2) },
])(
  "scratch-formula (withFallback=$withFallback)",
  { timeout: 12 * TEST_TIMEOUT },
  async ({ withFallback, expectedGiB }, { helper, pl, expect, skip, signal: testCancel }) => {
    if (!pl.hasCapability("scratchSpace:v1")) {
      skip("deployment has no scratch storage (pl started without --has-scratch-space)");
    }

    const result = await helper.renderTemplate(
      false,
      "exec.run.scratch_formula",
      ["scratch"],
      (tx) => ({
        withFallback: tx.createValue(Pl.JsonObject, JSON.stringify(withFallback)),
      }),
    );

    const scratchOut = await result
      .computeOutput("scratch", (a) => a?.getDataAsString()?.trim())
      .awaitStableValue(testCancel);
    console.log(`scratch formula output (withFallback=${withFallback}): "${scratchOut}"`);
    expect(scratchOut).eq(expectedGiB);
  },
);

/**
 * Requests a secret and checks its value is not empty.
 */
tplTest.concurrent("check-secret", async ({ helper, expect, signal: testCancel }) => {
  const result = await helper.renderTemplate(
    false,
    "exec.run.use_secret",
    ["customEnv", "defaultEnv"],
    (tx) => ({}),
  );
  const customEnvResult = result.computeOutput("customEnv", (a) => a?.getDataAsString());
  const defaultEnvResult = result.computeOutput("defaultEnv", (a) => a?.getDataAsString());

  const secretValue1 = await customEnvResult.awaitStableValue(testCancel);
  expect(secretValue1).not.toBe("");
  expect(secretValue1).not.toBeNull();

  const secretValue2 = await defaultEnvResult.awaitStableValue(testCancel);
  expect(secretValue2).not.toBe("");
  expect(secretValue2).not.toBeNull();
});

/*
 * Checks that we preserve original image entrypoint when executing software in docker
 */
tplTest.concurrent(
  "check-docker-entrypoint-preserved",
  async ({ helper, expect, signal: testCancel }) => {
    const result = await helper.renderTemplate(
      false,
      "exec.run.docker_constraints",
      ["main"],
      (tx) => ({
        epName: tx.createValue(Pl.JsonObject, JSON.stringify("docker-true-ep")),
      }),
    );
    const mainResult = result.computeOutput("main", (a) => a?.getDataAsString());

    expect(await mainResult.awaitStableValue(testCancel)).eq("");
  },
);

/*
 * Checks that we use cmd parameter from package.json when executing software in docker
 */
tplTest.concurrent("check-docker-cmd-preserved", async ({ helper, expect, signal: testCancel }) => {
  const result = await helper.renderTemplate(
    false,
    "exec.run.docker_constraints",
    ["main"],
    (tx) => ({
      epName: tx.createValue(Pl.JsonObject, JSON.stringify("docker-true-cmd")),
    }),
  );
  const mainResult = result.computeOutput("main", (a) => a?.getDataAsString());

  expect(await mainResult.awaitStableValue(testCancel)).eq("");
});

tplTest.concurrent(
  "run-empty-conda-env",
  { timeout: 24 * TEST_TIMEOUT },
  async ({ helper, expect, signal: testCancel }) => {
    const helloText = "2.3.2";

    const result = await helper.renderTemplate(
      false,
      "exec.run.conda_empty_run",
      ["main"],
      (tx) => ({
        text: tx.createValue(Pl.JsonObject, JSON.stringify(helloText)),
      }),
    );
    const mainResult = result.computeOutput("main", (a) => a?.getDataAsString());

    expect(await mainResult.awaitStableValue(testCancel)).eq(helloText + "\n");
  },
);

/*
 * Checks, that custom limits applied to the command do not
 * break anything it its execution. We can't check what _controller_ saw,
 * but we at least know SDK does not get broken when custom limits are applied.
 */
tplTest.concurrent.for([
  { cpuLimit: 1, ramLimit: "20MiB" },
  { cpuLimit: 2, ramLimit: "20mib" },
  { cpuLimit: 1, ramLimit: "20mb" },
  { cpuLimit: 1, ramLimit: "20m" },
  { cpuLimit: 1, ramLimit: "20M" },
  { cpuLimit: 1, ramLimit: "20480k" },
  { cpuLimit: 1, ramLimit: "20480kb" },
  { cpuLimit: 1, ramLimit: "20480Kb" },
  { cpuLimit: 1, ramLimit: "20480kB" },
  { cpuLimit: 1, ramLimit: "20480Kib" },
  { cpuLimit: 1, ramLimit: "20480KiB" },
  { cpuLimit: 1, ramLimit: "20480kiB" },
  { cpuLimit: 1, ramLimit: 20971520 },
])(
  "run-hello-world-go (limits) CPU=$cpuLimit, RAM=$ramLimit",
  async ({ cpuLimit, ramLimit }, { helper, expect, signal: testCancel }) => {
    const helloText = "Hello from go!";

    const result = await helper.renderTemplate(
      false,
      "exec.run.hello_go_limits",
      ["main"],
      (tx) => ({
        text: tx.createValue(Pl.JsonObject, JSON.stringify(helloText)),
        cpu: tx.createValue(Pl.JsonObject, JSON.stringify(cpuLimit)),
        ram: tx.createValue(Pl.JsonObject, JSON.stringify(ramLimit)),
      }),
    );
    const mainResult = result.computeOutput("main", (a) => a?.getDataAsString());

    expect(await mainResult.awaitStableValue(testCancel)).eq(helloText + "\n");
  },
);

// tplTest(
//   'use-asset-in-exec',
//   async ({ helper, expect }) => {
//     const helloText = "file2.txt content"

//     const result = await helper.renderTemplate(
//       false,
//       'exec.run.use_asset',
//       ['main'],
//       (tx) => ({
//         text: tx.createValue(Pl.JsonObject, JSON.stringify(helloText))
//       })
//     );
//     const mainResult = result.computeOutput('main', (a) =>
//       a?.getDataAsString()
//     );

//     expect(await mainResult.awaitStableValue(testCancel)).eq(helloText + '\n');
//   }
// );

tplTest.concurrent(
  "should run bash from the template, echo a string to stdout and returns a value resource",
  async ({ helper, expect, signal: testCancel }) => {
    const helloText = "Hello from bash";

    const result = await helper.renderTemplate(false, "exec.run.echo_to_value", ["main"], (tx) => ({
      text: tx.createValue(Pl.JsonObject, JSON.stringify(helloText)),
    }));
    const mainResult = result.computeOutput("main", (a) => a?.getDataAsString());

    expect(await mainResult.awaitStableValue(testCancel)).eq(helloText);
  },
);

tplTest.concurrent(
  "should run bash from the template, echo a string to stdout and returns a stream log",
  async ({ driverKit, helper, expect, signal: testCancel }) => {
    const result = await helper.renderTemplate(
      false,
      "exec.run.echo_to_stream",
      ["main"],
      (tx) => ({}),
    );

    const mainResult = result.computeOutput("main", (a) => {
      const entry = a?.persist();
      if (entry === undefined) return;
      return driverKit.logDriver.getLastLogs(entry, 10);
    });

    expect(await mainResult.awaitStableValue(testCancel)).eq("Hello from bash\n");
  },
);

tplTest.concurrent(
  "should run bash from the template, cat a file from a directory and returns its content as a value resource",
  async ({ driverKit, helper, expect, signal: testCancel }) => {
    const storages = await driverKit.lsDriver.getStorageList();
    const library = env.findLibraryStorage(storages);
    expect(library).toBeDefined();
    const files = await driverKit.lsDriver.listFiles(library!.handle, "");
    const ourFile = files.entries.find((f) => f.name == "answer_to_the_ultimate_question.txt");
    expect(ourFile).toBeDefined();
    expect(ourFile?.type).toBe("file");

    const result = await helper.renderTemplate(false, "exec.run.cat_on_file", ["main"], (tx) => ({
      file: tx.createValue(
        Pl.JsonObject,
        //
        JSON.stringify((ourFile as any).handle),
      ),
    }));

    const mainResult = result.computeOutput("main", (a) => a?.getDataAsString());

    expect(await mainResult.awaitStableValue(testCancel)).eq("42");
  },
);

tplTest.concurrent(
  "should run bash from the template, cat a file created by content and gets a content from stdout",
  async ({ driverKit, helper, expect, signal: testCancel }) => {
    const result = await helper.renderTemplate(
      false,
      "exec.run.cat_on_value",
      ["main"],
      (tx) => ({}),
    );

    const mainResult = result.computeOutput("main", (a) => a?.getDataAsString());

    expect(await mainResult.awaitStableValue(testCancel)).eq(
      ">asd\nATGCTA\n>asdasd\nASD\n>asdasd\nD\n>asdasd\nAD\n",
    );
  },
);

tplTest.concurrent(
  "should save file set by regex",
  async ({ driverKit, helper, expect, signal: testCancel }) => {
    const result = await helper.renderTemplate(
      false,
      "exec.run.save_file_set",
      ["p", "x", "all"],
      (tx) => ({}),
    );

    const p = await result
      .computeOutput("p", (p) => p?.listInputFields())
      .awaitStableValue(testCancel);
    const x = await result
      .computeOutput("x", (x) => x?.listInputFields())
      .awaitStableValue(testCancel);
    const all = await result
      .computeOutput("all", (all) => all?.listInputFields())
      .awaitStableValue(testCancel);

    expect(p?.sort()).toEqual(["p1", "p2", "p3", "p4"].sort());
    expect(x?.sort()).toEqual(["x1", "x2"].sort());
    // expect(all?.sort()).toContainAll(['p1', 'p2', 'p3', 'p4', 'x1', 'x2'].sort());
  },
);

tplTest.concurrent(
  "should run workdir processor",
  async ({ driverKit, helper, expect, signal: testCancel }) => {
    const result = await helper.renderTemplate(
      false,
      "exec.run.with_wd_processor",
      ["p"],
      (tx) => ({}),
    );

    const p = await result
      .computeOutput("p", (p) => p?.listInputFields())
      .awaitStableValue(testCancel);

    const data = await result
      .computeOutput("p", (p) => p?.traverse("data")?.getDataAsString())
      .awaitStableValue(testCancel);

    // const file = await result
    //   .computeOutput('p', (p) => driverKit.blobDriver.get p?.traverse('file')?.)
    //   .awaitStableValue(testCancel);

    expect(data).eq("text1\n");
  },
);

tplTest.concurrent(
  "should run exec and eval all arguments as expressions",
  async ({ helper, expect, signal: testCancel }) => {
    const result = await helper.renderTemplate(
      false,
      "exec.run.arg_with_var",
      ["out"],
      (_) => ({}),
    );

    const out = await result
      .computeOutput("out", (out) => out?.getDataAsString())
      .awaitStableValue(testCancel);

    expect(out).toBe("4{2}");
  },
);
