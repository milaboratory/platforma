/* Restart after a lost working directory (exec fallbacks spec §14), tested as decision D5 says: a
 * first render runs the command and returns its post-run working directory; the test deletes the
 * directory from disk; a second render runs the save chain and the wd-retrier on it.
 *
 * Needs the work storage root of the backend on this machine in PL_TEST_WORK_STORAGE_ROOT (CI sets
 * it to the pl-compose main root's work directory); skipped without it, and on a backend without
 * WorkdirSave v3. */
import { Pl } from "@milaboratories/pl-middle-layer";
import { tplTest } from "@platforma-sdk/test";
import { expect } from "vitest";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";
import type { PlTreeNodeAccessor } from "@milaboratories/pl-tree";
import { TEST_TIMEOUT } from "@milaboratories/test-helpers";

type Attempt = {
  attempt: number;
  plan: string;
  result: string;
  restart?: number;
  exitCode?: number;
};

const WORK_ROOT = process.env.PL_TEST_WORK_STORAGE_ROOT;
const json = (tx: Pl.PlTransaction, v: unknown) => tx.createValue(Pl.JsonObject, JSON.stringify(v));

type Helper = Parameters<Parameters<typeof tplTest>[1]>[0]["helper"];

/** The directory of a workdir location. A backend keeps its work storage in the folder of its
 * instance under the work root (`<work root>/<instance id>`), an older one in the work root itself. */
function workdirPath(location: string): string {
  const root = path.resolve(WORK_ROOT!);
  const instanceRoots = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => path.join(root, e.name));
  const found = [root, ...instanceRoots]
    .map((r) => path.resolve(r, location))
    .find((d) => fs.existsSync(d));
  return found ?? path.resolve(root, location);
}

/** The first render: a command whose post-run working directory is returned, then deleted or kept. */
async function firstRender(
  helper: Helper,
  deleteWorkdir: boolean | "file",
  testCancel: AbortSignal,
) {
  const first = await helper.renderTemplate(
    true,
    "exec.fallback.run_v3",
    ["outcome", "workdirOut"],
    (tx) => ({
      args: json(tx, ["-c", `echo first > out.txt; echo x > extra.txt # ${randomUUID()}`]),
      errorLines: json(tx, 10),
    }),
  );
  const wd = await first
    .computeOutput("workdirOut", (a) => {
      const storage = a?.traverse("storage")?.getDataAsString();
      if (a === undefined || storage === undefined) return undefined;
      return { id: a.id, location: (JSON.parse(storage) as { Location: string }).Location };
    })
    .awaitStableValue(testCancel);
  const dir = workdirPath(wd!.location);
  // the location comes from the backend: never delete outside the work storage
  expect(dir.startsWith(path.resolve(WORK_ROOT!) + path.sep)).toBe(true);
  expect(fs.existsSync(dir)).toBe(true);
  if (deleteWorkdir === true) fs.rmSync(dir, { recursive: true, force: true });
  // only a file the command wrote and the plan saves as a file, the directory kept: an Error
  // outcome, not a restart
  if (deleteWorkdir === "file") fs.rmSync(path.join(dir, "extra.txt"));
  const outcome = await first.computeOutput("outcome", (a) => a?.id).awaitStableValue(testCancel);
  return { workdir: wd!.id, outcome: outcome! };
}

type SecondOptions = {
  infraAttemptLimit: number;
  infraAttempts?: number;
  saveOutFile?: boolean;
  attempt?: number;
  restart?: number;
  withProcessor?: boolean;
  withCollection?: boolean;
};

type Collection = {
  type?: string;
  dynamic: string[];
  attempt1?: string;
  outcome1?: unknown;
  streamHash?: string;
};

function readCollection(a: PlTreeNodeAccessor | undefined): Collection {
  const json = (n: PlTreeNodeAccessor | undefined) => {
    const t = n?.getDataAsString();
    return t ? (JSON.parse(t) as unknown) : undefined;
  };
  return {
    type: a?.resourceType.name,
    dynamic: a?.listDynamicFields() ?? [],
    attempt1: a?.traverse("attempt1")?.resourceType.name,
    outcome1: json(a?.traverse("outcome1")),
    streamHash: (json(a?.traverse("stream")) as { hashValue?: string } | undefined)?.hashValue,
  };
}

/** The second render: wave 2 on that working directory. Undefined without WorkdirSave v3. */
async function secondRender(
  helper: Helper,
  first: Awaited<ReturnType<typeof firstRender>>,
  opts: SecondOptions,
  testCancel: AbortSignal,
) {
  const result = await helper.renderTemplate(
    true,
    "exec.fallback.restart",
    ["workdirSaveV3", "out", "processed", "attempts", "collection"],
    (tx) => ({
      workdir: first.workdir,
      outcome: first.outcome,
      infraAttemptLimit: json(tx, opts.infraAttemptLimit),
      infraAttempts: json(tx, opts.infraAttempts ?? 0),
      nonce: json(tx, randomUUID()),
      attempt: json(tx, opts.attempt ?? 0),
      restart: json(tx, opts.restart ?? 0),
      withProcessor: json(tx, opts.withProcessor ?? false),
      withCollection: json(tx, opts.withCollection ?? false),
      saveOutFile: json(tx, opts.saveOutFile ?? false),
    }),
  );
  // an error here is the job's, reported on the whole result: the backend has WorkdirSave v3 then
  const v3 = await result
    .computeOutput("workdirSaveV3", (a) => a?.getDataAsJson<boolean>())
    .awaitStableValue(testCancel)
    .catch(() => true);
  if (!v3) return undefined;

  const out = await result
    .computeOutput("out", (a) => a?.getDataAsString())
    .awaitStableValue(testCancel)
    .catch((e: Error) => e);
  if (out instanceof Error) return { out };

  const attempts = await result
    .computeOutput("attempts", (a) => a?.getDataAsJson<Attempt[]>())
    .awaitStableValue(testCancel);
  const processed = opts.withProcessor
    ? await result
        .computeOutput("processed", (a) => a?.traverse("out")?.getDataAsString())
        .awaitStableValue(testCancel)
    : undefined;
  let collection: Collection | undefined;
  if (opts.withCollection) {
    while (!testCancel.aborted) {
      collection = await result.computeOutput("collection", (a) => readCollection(a)).getValue();
      if (collection?.streamHash) break;
      await new Promise((res) => setTimeout(res, 250));
    }
  }
  return { out, attempts, processed, collection };
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

tplTest.skipIf(WORK_ROOT === undefined)(
  "exec restart: a saved working directory is handed out, no restart",
  async ({ helper, expect, skip, signal: testCancel }) => {
    const r = await secondRender(
      helper,
      await firstRender(helper, false, testCancel),
      {
        infraAttemptLimit: 3,
      },
      testCancel,
    );
    if (r === undefined) return skip("no WorkdirSave v3 on the backend");
    expect(r.out).toBe("first\n");
    expect(r.attempts).toEqual([{ attempt: 0, plan: "root", result: "success", exitCode: 0 }]);
  },
  24 * TEST_TIMEOUT,
);

tplTest.skipIf(WORK_ROOT === undefined)(
  "exec restart: a lost working directory runs the same plan again",
  async ({ helper, expect, skip, signal: testCancel }) => {
    const r = await secondRender(
      helper,
      await firstRender(helper, true, testCancel),
      { infraAttemptLimit: 3 },
      testCancel,
    );
    if (r === undefined) return skip("no WorkdirSave v3 on the backend");
    expect(r.out).toBe("restarted\n");
    // the restart is the job's next attempt, numbered by the backend
    expect(r.attempts).toEqual([
      { attempt: 0, plan: "root", result: "workdirMissing", restart: 0 },
      { attempt: 1, plan: "root", result: "success", exitCode: 0 },
    ]);
  },
  24 * TEST_TIMEOUT,
);

// Only a lost working directory restarts. A saved file gone from a directory that is still there
// is the software's or the block's problem: the job fails with the file's error, as with v1 (its
// sibling outputs fail with it, decision D12), and nothing runs again.
tplTest.skipIf(WORK_ROOT === undefined)(
  "exec restart: a saved file gone from a kept directory fails the job, no restart",
  async ({ helper, expect, skip, signal: testCancel }) => {
    const r = await secondRender(
      helper,
      await firstRender(helper, "file", testCancel),
      {
        infraAttemptLimit: 3,
        saveOutFile: true,
      },
      testCancel,
    );
    if (r === undefined) return skip("no WorkdirSave v3 on the backend");
    expect(r.out).toBeInstanceOf(Error);
    expect((r.out as Error).message).toContain("extra.txt");
    expect((r.out as Error).message).toContain("not found");
    expect((r.out as Error).message).not.toContain("restarted");
  },
  24 * TEST_TIMEOUT,
);

tplTest.skipIf(WORK_ROOT === undefined)(
  "exec restart: the infrastructure attempt limit ends the job with the error",
  async ({ helper, expect, skip, signal: testCancel }) => {
    const r = await secondRender(
      helper,
      await firstRender(helper, true, testCancel),
      { infraAttemptLimit: 1 },
      testCancel,
    );
    if (r === undefined) return skip("no WorkdirSave v3 on the backend");
    expect(r.out).toBeInstanceOf(Error);
    expect((r.out as Error).message).toContain(
      "Working directory lost, infrastructure attempt limit (1) reached",
    );
    expect((r.out as Error).message).toContain(
      "#0 root workdirMissing (restart 0) → infrastructure attempt limit reached",
    );
  },
  24 * TEST_TIMEOUT,
);

// Review finding M1: a workdir processor reads the directory through a save of its own, before the
// main save; the wd-retrier probes the directory instead of waiting for the main save forever.
tplTest.skipIf(WORK_ROOT === undefined).for([{ lost: false }, { lost: true }])(
  "exec restart: with a workdir processor (lost: $lost)",
  async ({ lost }, { helper, expect, skip, signal: testCancel }) => {
    const r = await secondRender(
      helper,
      await firstRender(helper, lost, testCancel),
      {
        infraAttemptLimit: 3,
        withProcessor: true,
      },
      testCancel,
    );
    if (r === undefined) return skip("no WorkdirSave v3 on the backend");
    const text = lost ? "restarted\n" : "first\n";
    expect(r.out).toBe(text);
    expect(r.processed).toBe(text);
    expect(r.attempts?.map((a) => a.result)).toEqual(
      lost ? ["workdirMissing", "success"] : ["success"],
    );
  },
  24 * TEST_TIMEOUT,
);

// A restart of a fallback attempt: the same plan, the restart writes attempt<K> of the collection
// (spec §14.3), and the backend gives it the job's next attempt number.
tplTest.skipIf(WORK_ROOT === undefined)(
  "exec restart: a fallback attempt is restarted under its own plan",
  async ({ helper, expect, skip, signal: testCancel }) => {
    const r = await secondRender(
      helper,
      await firstRender(helper, true, testCancel),
      {
        infraAttemptLimit: 3,
        attempt: 1,
        withCollection: true,
      },
      testCancel,
    );
    if (r === undefined) return skip("no WorkdirSave v3 on the backend");
    expect(r.out).toBe("restarted\n");
    expect(r.attempts).toEqual([
      { attempt: 0, plan: "root", result: "fail", reason: "SoftwareError", exitCode: 2 },
      { attempt: 1, plan: "h1", result: "workdirMissing", restart: 0 },
      { attempt: 1, plan: "h1", result: "success", exitCode: 0 },
    ]);
    expect(r.collection?.type).toBe("StreamCollection");
    expect(r.collection?.attempt1).toBe("StreamManager");
    expect(r.collection?.outcome1).toEqual({
      attempt: 1,
      plan: "h1",
      result: "success",
      exitCode: 0,
    });
    expect(r.collection?.streamHash).toBe(sha256("restarted\n"));
  },
  24 * TEST_TIMEOUT,
);

tplTest.skipIf(WORK_ROOT === undefined)(
  "exec restart: the infrastructure budget is per job, across attempts",
  async ({ helper, expect, skip, signal: testCancel }) => {
    const r = await secondRender(
      helper,
      await firstRender(helper, true, testCancel),
      {
        infraAttemptLimit: 2,
        infraAttempts: 1,
        attempt: 1,
        restart: 1,
      },
      testCancel,
    );
    if (r === undefined) return skip("no WorkdirSave v3 on the backend");
    expect(r.out).toBeInstanceOf(Error);
    expect((r.out as Error).message).toContain("infrastructure attempt limit (2) reached");
    expect((r.out as Error).message).toContain(
      "#1 h1 workdirMissing (restart 1) → infrastructure attempt limit reached",
    );
  },
  24 * TEST_TIMEOUT,
);

// Review finding M2: a job starting on a collection that holds an earlier job's attempts.
tplTest(
  "exec streams: attempt 0 of a job removes an earlier job's attempts from the collection",
  async ({ helper, expect, signal: testCancel }) => {
    const result = await helper.renderTemplate(
      false,
      "exec.fallback.stale_collection",
      ["collection", "started"],
      (tx) => ({
        nonce: json(tx, randomUUID()),
      }),
    );
    expect(
      await result
        .computeOutput("started", (a) => a?.getDataAsJson<boolean>())
        .awaitStableValue(testCancel),
    ).toBe(true);
    let fields: string[] = [];
    while (!testCancel.aborted) {
      fields =
        (await result.computeOutput("collection", (a) => a?.listDynamicFields()).getValue()) ?? [];
      if (!fields.includes("attempt1")) break;
      await new Promise((res) => setTimeout(res, 250));
    }
    expect(fields.sort()).toEqual(["attempt0", "stream"]);
    const attempt0 = await result
      .computeOutput("collection", (a) => a?.traverse("attempt0")?.getDataAsString())
      .awaitStableValue(testCancel);
    expect(attempt0).toBe(JSON.stringify("new manager"));
  },
);
