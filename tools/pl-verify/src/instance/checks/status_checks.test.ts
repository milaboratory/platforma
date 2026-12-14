import { describe, expect, it } from "vitest";
import { InstanceReadings, parseReadings } from "../instance_readings";
import type { InstanceSnapshot } from "../instance_snapshot";
import type { VerifyContext } from "../verify_context";
import {
  adminExistsCheck,
  authProviderCheck,
  contextErrorsCheck,
  dataLibrariesCheck,
  databaseBackupCheck,
  jobWaitCheck,
  runnerSettingsCheck,
  uncleanStopsCheck,
  userCountCheck,
  volumeSpaceCheck,
} from "./status_checks";
import { jwtExpiryMs } from "./safety_checks";

const hourMs = 60 * 60 * 1000;

/** testContext is a context whose readings are the given ones, with no connection. */
function testContext(
  status: Record<string, unknown>,
  stats: Record<string, unknown> = {},
  before?: Partial<InstanceSnapshot>,
): VerifyContext {
  const readings = new InstanceReadings(
    new Map(Object.entries(status)),
    new Map(Object.entries(stats)),
  );
  return {
    options: { url: "http://test", logger: console, before },
    coldStartWaitMs: 60_000,
    readings: () => Promise.resolve(readings),
    stats: () => Promise.resolve(readings),
  } as unknown as VerifyContext;
}

const signal = new AbortController().signal;

describe("parseReadings", () => {
  it("keeps-the-keys-of-the-prefix-without-it", () => {
    const readings = parseReadings(
      [
        { key: "reading/status/users", value: '{"total":2}' },
        { key: "verification/session", value: "x" },
      ],
      "reading/status/",
    );
    expect([...readings.keys()]).toEqual(["users"]);
    expect(readings.get("users")).toEqual({ total: 2 });
  });
});

describe("status checks", () => {
  it("a-missing-reading-names-the-source-error", async () => {
    const outcome = await volumeSpaceCheck.run(
      testContext({ "source-errors": ["cannot read the volume of /data"] }),
      signal,
    );
    expect(outcome.status).toBe("fail");
    expect(outcome.message).toContain("/data");
  });

  it("a-backend-without-status-skips", async () => {
    const outcome = await volumeSpaceCheck.run(testContext({}), signal);
    expect(outcome.status).toBe("skip");
  });

  it("a-recent-unclean-stop-fails-an-old-one-warns", async () => {
    const now = Date.now();
    const recent = {
      starts: 3,
      uncleanStops: 1,
      lastStartMs: now - hourMs,
      lastUncleanStopFoundMs: now - hourMs,
    };
    expect((await uncleanStopsCheck.run(testContext({ starts: recent }), signal)).status).toBe(
      "fail",
    );

    const old = {
      ...recent,
      lastStartMs: now - 48 * hourMs,
      lastUncleanStopFoundMs: now - 48 * hourMs,
    };
    expect((await uncleanStopsCheck.run(testContext({ starts: old }), signal)).status).toBe("warn");
  });

  it("an-unclean-stop-after-the-update-fails", async () => {
    const starts = { starts: 5, uncleanStops: 2, lastStartMs: Date.now() };
    const outcome = await uncleanStopsCheck.run(
      testContext({ starts }, {}, { uncleanStops: 1 }),
      signal,
    );
    expect(outcome.status).toBe("fail");
  });

  it("an-admin-grant-is-enough-for-an-admin", async () => {
    const users = { total: 1, admins: 0, adminGrants: 1, duplicateLogins: 0 };
    expect((await adminExistsCheck.run(testContext({ users }), signal)).status).toBe("pass");

    const none = { ...users, adminGrants: 0 };
    expect((await adminExistsCheck.run(testContext({ users: none }), signal)).status).toBe("fail");
  });

  it("lost-users-and-duplicate-logins-fail-after-an-update", async () => {
    const users = { total: 4, admins: 1, adminGrants: 0, duplicateLogins: 0 };
    expect(
      (await userCountCheck.run(testContext({ users }, {}, { usersTotal: 5 }), signal)).status,
    ).toBe("fail");
    const duplicates = { ...users, total: 5, duplicateLogins: 1 };
    expect(
      (await userCountCheck.run(testContext({ users: duplicates }, {}, { usersTotal: 5 }), signal))
        .status,
    ).toBe("fail");
  });

  it("a-volume-below-15-percent-warns", async () => {
    const volumes = { db: { path: "/db", totalBytes: 100, freeBytes: 10 } };
    expect((await volumeSpaceCheck.run(testContext({ volumes }), signal)).status).toBe("warn");
  });

  it("a-frozen-data-library-fails", async () => {
    const libraries = { lib1: { name: "Library", status: "frozen" } };
    const outcome = await dataLibrariesCheck.run(
      testContext({ "data-libraries": libraries }),
      signal,
    );
    expect(outcome.status).toBe("fail");
    expect(outcome.message).toContain("Library (frozen)");
  });

  it("an-old-backup-warns", async () => {
    const backup = { enabled: true, newestMs: Date.now() - 48 * hourMs };
    expect(
      (await databaseBackupCheck.run(testContext({ "db-backup": backup }), signal)).status,
    ).toBe("warn");
  });

  it("a-failed-resolver-fails-the-context-check", async () => {
    const errors = { contexts: 0, resolvers: 1 };
    expect(
      (await contextErrorsCheck.run(testContext({ "context-errors": errors }), signal)).status,
    ).toBe("fail");
  });

  it("the-runner-check-names-a-refused-verb-and-a-missing-gpu-quota", async () => {
    const runner = {
      gpuEnabled: true,
      extendedSelfCheckPassed: false,
      queues: [
        {
          name: "heavy",
          maxCpuRequest: 64000,
          maxRamRequest: 0,
          gpuMaxCpuRequest: 0,
          gpuMaxRamRequest: 0,
          maxGpuMemoryRequest: 0,
        },
      ],
      clusterSources: [
        {
          group: "kueue.x-k8s.io",
          version: "v1beta2",
          resource: "workloads",
          served: true,
          deniedVerbs: ["watch"],
        },
      ],
    };
    const outcome = await runnerSettingsCheck.run(
      testContext({}, { runner, source: "kueue", gpu: null, cpu: { total: 32000, current: 0 } }),
      signal,
    );
    expect(outcome.status).toBe("fail");
    expect(outcome.message).toContain("may not watch workloads.kueue.x-k8s.io/v1beta2");
    expect(outcome.message).toContain("no GPU quota");
    expect(outcome.message).toContain("queue heavy asks 64000m CPU");
  });

  it("a-long-wait-of-a-user-job-warns", async () => {
    const jobs = { running: 0, queued: 1, oldestQueuedSinceMs: Date.now() - 10 * 60_000 };
    expect((await jobWaitCheck.run(testContext({}, { jobs }), signal)).status).toBe("warn");
  });
});

describe("jwtExpiryMs", () => {
  it("reads-the-exp-claim", () => {
    const payload = Buffer.from(JSON.stringify({ exp: 100 })).toString("base64url");
    expect(jwtExpiryMs(`h.${payload}.s`)).toBe(100_000);
  });
});

describe("authProviderCheck", () => {
  it("passes-when-every-provider-answers", async () => {
    const ctx = testContext({ "auth-providers": [{ id: "corp", kind: "ldap" }] });
    const outcome = await authProviderCheck.run(ctx, signal);
    expect(outcome.status).toBe("pass");
    expect(outcome.message).toContain("ldap corp");
  });

  it("fails-and-names-the-provider-that-does-not-answer", async () => {
    const ctx = testContext({
      "auth-providers": [
        { id: "corp", kind: "ldap" },
        { id: "okta", kind: "sso", error: "sso issuer check failed: 404" },
      ],
    });
    const outcome = await authProviderCheck.run(ctx, signal);
    expect(outcome.status).toBe("fail");
    expect(outcome.message).toContain("1 of 2");
    expect(outcome.message).toContain("sso okta: sso issuer check failed: 404");
  });

  it("skips-without-an-ldap-or-sso-provider", async () => {
    const ctx = testContext({ users: { total: 1 } });
    expect((await authProviderCheck.run(ctx, signal)).status).toBe("skip");
  });
});
