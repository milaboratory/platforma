import type { SnapshotCreateState } from "@milaboratories/pl-client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { backends, mockPlClient, newFakeBackend } from "./test_backend";
import type { FakeBackend } from "./test_backend";

vi.mock("@milaboratories/pl-client", (importOriginal) => mockPlClient(importOriginal));

const { run } = await import("./cli");

const ADDR = "127.0.0.1:16345";
const SNAPSHOT = "S0A1B2C3D";

const createRuns = transition("10", 1_000, "Running", "the create runs");
const dumpRuns = transition("11", 2_000, "Running", "dumps the DB");
const dumpCompletes = transition("11", 3_000, "Completed");
const dumpSize = { key: "reading/snapshot/11/dumpBytes", value: "2048" };
const createCompletes = transition("10", 4_000, "Completed");

const successfulCreate: SnapshotCreateState[] = [
  { reports: [createRuns], finished: false },
  { reports: [createRuns, dumpRuns], finished: false },
  { reports: [dumpSize, createRuns, createCompletes, dumpRuns, dumpCompletes], finished: true },
];

let out: string[];

beforeEach(() => {
  for (const v of ["PL_USER", "PL_PASSWORD", "PL_ADMIN_USER", "PL_ADMIN_PASSWORD", "PL_ADDRESS"])
    vi.stubEnv(v, undefined);
  backends.clear();
  out = [];
  vi.spyOn(console, "log").mockImplementation((m: string) => void out.push(m));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

test("create prints the snapshot ID and does not watch", async () => {
  const backend = serveSnapshotCreate(successfulCreate);

  await snapshotCli("create", "--description", "before the upgrade");

  expect(out).toEqual([SNAPSHOT]);
  expect(snapshotCalls(backend)).toEqual(["createSnapshot:before the upgrade", "close"]);
});

test("create --watch prints the ID first, then each new report one time", async () => {
  const backend = serveSnapshotCreate(successfulCreate);

  await snapshotCli("create", "--watch");

  expect(out).toEqual([
    SNAPSHOT,
    "1970-01-01 00:00:01Z  Running           the create runs",
    "1970-01-01 00:00:02Z  Running           dumps the DB",
    "1970-01-01 00:00:03Z  Completed         dumps the DB",
    "1970-01-01 00:00:04Z  Completed         the create runs",
    "DB dump size: 2048 bytes",
    `Snapshot ${SNAPSHOT} is ready.`,
  ]);
  expect(snapshotCalls(backend)).toEqual([
    "createSnapshot:",
    `watchSnapshotCreate:${SNAPSHOT}`,
    "close",
  ]);
});

test("create --watch -f json prints one JSON object on each line", async () => {
  serveSnapshotCreate(successfulCreate);

  await snapshotCli("create", "--watch", "-f", "json");

  const objects = out.map((line) => JSON.parse(line));
  expect(objects).toHaveLength(1 + successfulCreate.length);
  expect(objects[0]).toEqual({ snapshotId: SNAPSHOT });
  expect(objects[1]).toEqual({
    snapshotId: SNAPSHOT,
    finished: false,
    createError: null,
    dumpBytes: null,
    transitions: [
      {
        reporter: "10",
        at: "1970-01-01T00:00:01.000Z",
        state: "Running",
        detail: "the create runs",
        reason: "",
      },
    ],
  });
  expect(objects.at(-1)).toMatchObject({ finished: true, dumpBytes: 2048 });
});

test("watch prints a report before the next one arrives", async () => {
  const printedBeforeSecondState: string[] = [];
  serveSnapshotCreate(async function* () {
    yield successfulCreate[0];
    printedBeforeSecondState.push(...out);
    yield successfulCreate[2];
  });

  await snapshotCli("watch", SNAPSHOT);

  expect(printedBeforeSecondState).toEqual([
    "1970-01-01 00:00:01Z  Running           the create runs",
  ]);
});

test("watch names a completed step by the last detail before it", async () => {
  const completes = transition("11", 3_000, "Completed");
  const nextStepRuns = transition("11", 4_000, "Running", "checks the dump");
  serveSnapshotCreate([{ reports: [dumpRuns, completes, nextStepRuns], finished: true }]);

  await snapshotCli("watch", SNAPSHOT);

  expect(out[1]).toBe("1970-01-01 00:00:03Z  Completed         dumps the DB");
});

test("watch of a create that ended before prints only the result", async () => {
  serveSnapshotCreate([{ reports: [], finished: true }]);

  await snapshotCli("watch", SNAPSHOT);

  expect(out).toEqual([`Snapshot ${SNAPSHOT} is ready.`]);
});

test("watch fails with the error of a failed create and closes the client", async () => {
  const backend = serveSnapshotCreate([
    { reports: [createRuns], finished: true, createError: "a work file is missing" },
  ]);

  await expect(snapshotCli("watch", SNAPSHOT)).rejects.toThrow(
    `The create of snapshot ${SNAPSHOT} failed: a work file is missing`,
  );
  expect(snapshotCalls(backend)).toContain("close");
});

test("watch succeeds when the connection breaks after the create ended", async () => {
  serveSnapshotCreate(async function* () {
    yield { reports: [], finished: true };
    throw new Error("connection reset");
  });

  await snapshotCli("watch", SNAPSHOT);

  expect(out).toEqual([`Snapshot ${SNAPSHOT} is ready.`]);
});

test("watch tells that the create goes on when the connection breaks before the end", async () => {
  serveSnapshotCreate(async function* () {
    yield successfulCreate[0];
    throw new Error("connection reset");
  });

  await expect(snapshotCli("watch", SNAPSHOT)).rejects.toThrow(
    `The watch of snapshot ${SNAPSHOT} failed: connection reset. This does not stop the create.`,
  );
});

test("watch fails when the stream stops before the create ends", async () => {
  serveSnapshotCreate([{ reports: [createRuns], finished: false }]);

  await expect(snapshotCli("watch", SNAPSHOT)).rejects.toThrow("stopped before the create ended");
});

test("create names its description when the Backend refuses it", async () => {
  const backend = serveSnapshotCreate([]);
  backend.clientMembers.createSnapshot = async () => {
    throw new Error("a snapshot create already runs");
  };

  await expect(snapshotCli("create", "--description", "nightly")).rejects.toThrow(
    'Cannot start a snapshot create with the description "nightly": a snapshot create already runs',
  );
});

test("create on a Backend without the snapshot API fails with a clear error and sends no call", async () => {
  const backend = newFakeBackend("inst-A", {
    requireAuth: false,
    clientMembers: { hasCapability: () => false },
  });
  backends.set(ADDR, backend);

  await expect(snapshotCli("create")).rejects.toThrow("does not support snapshots");
  expect(snapshotCalls(backend)).toEqual(["close"]);
});

async function snapshotCli(...args: string[]): Promise<void> {
  await run(["node", "pl-cli", "admin", "snapshot", ...args, "-a", ADDR]);
}

function serveSnapshotCreate(
  states: SnapshotCreateState[] | (() => AsyncGenerator<SnapshotCreateState>),
): FakeBackend {
  const backend = newFakeBackend("inst-A", { requireAuth: false });
  backend.clientMembers = {
    hasCapability: (capability) => capability === "snapshotCreate:v1",
    createSnapshot: async (description) => {
      backend.calls.push(`createSnapshot:${description}`);
      return SNAPSHOT;
    },
    watchSnapshotCreate: async function* (snapshotId) {
      backend.calls.push(`watchSnapshotCreate:${snapshotId}`);
      yield* Array.isArray(states) ? states : states();
    },
  };
  backends.set(ADDR, backend);
  return backend;
}

function snapshotCalls(backend: FakeBackend): string[] {
  return backend.calls.filter((call) => /^(createSnapshot|watchSnapshotCreate|close)/.test(call));
}

function transition(reporter: string, atMs: number, state: string, detail = "") {
  return {
    key: `transition/snapshot/${reporter}/${BigInt(atMs) * 1_000_000n}`,
    value: JSON.stringify({ state, detail, reason: "" }),
  };
}
