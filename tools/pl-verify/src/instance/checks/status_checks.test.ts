import { describe, expect, it } from "vitest";
import { InstanceReadings, parseReadings } from "../instance_readings";
import type { InstanceSnapshot } from "../instance_snapshot";
import type { VerifyContext } from "../verify_context";
import { uncleanStopsCheck, volumeSpaceCheck } from "./status_checks";

const hourMs = 60 * 60 * 1000;

/** testContext is a context whose health readings are the given ones, with no connection. */
function testContext(
  health: Record<string, unknown>,
  before?: Partial<InstanceSnapshot>,
): VerifyContext {
  const readings = new InstanceReadings(new Map(Object.entries(health)), new Map());
  return {
    options: { url: "http://test", logger: console, before },
    readings: () => Promise.resolve(readings),
  } as unknown as VerifyContext;
}

const signal = new AbortController().signal;

describe("parseReadings", () => {
  it("keeps-the-keys-of-the-prefix-without-it", () => {
    const readings = parseReadings(
      [
        { key: "reading/health/volumes", value: '{"db":{"totalBytes":2,"freeBytes":1}}' },
        { key: "reading/instance/cpu", value: '{"current":0}' },
      ],
      "reading/health/",
    );
    expect([...readings.keys()]).toEqual(["volumes"]);
  });
});

describe("health checks", () => {
  it("skips-without-a-health-controller", async () => {
    const outcome = await volumeSpaceCheck.run(testContext({}), signal);
    expect(outcome.status).toBe("skip");
    expect(outcome.message).toContain("no health controller");
  });

  it("warns-on-a-volume-with-little-space", async () => {
    const volumes = {
      db: { totalBytes: 100, freeBytes: 50 },
      work: { totalBytes: 100, freeBytes: 5 },
    };
    const outcome = await volumeSpaceCheck.run(testContext({ volumes }), signal);
    expect(outcome.status).toBe("warn");
    expect(outcome.message).toContain("work (5% free)");
  });

  it("fails-on-a-full-volume", async () => {
    const volumes = { db: { totalBytes: 100, freeBytes: 0 } };
    expect((await volumeSpaceCheck.run(testContext({ volumes }), signal)).status).toBe("fail");
  });

  it("passes-with-no-unclean-stop", async () => {
    const outcome = await uncleanStopsCheck.run(
      testContext({ "unclean-stops": { count: 0 } }),
      signal,
    );
    expect(outcome.status).toBe("pass");
  });

  it("fails-on-a-recent-unclean-stop-and-warns-on-an-old-one", async () => {
    const recent = { count: 1, lastAt: new Date(Date.now() - hourMs).toISOString() };
    const old = { count: 2, lastAt: new Date(Date.now() - 48 * hourMs).toISOString() };
    expect(
      (await uncleanStopsCheck.run(testContext({ "unclean-stops": recent }), signal)).status,
    ).toBe("fail");
    expect(
      (await uncleanStopsCheck.run(testContext({ "unclean-stops": old }), signal)).status,
    ).toBe("warn");
  });

  it("compares-the-unclean-stops-with-the-snapshot", async () => {
    const stops = { count: 3, lastAt: new Date().toISOString() };
    const same = await uncleanStopsCheck.run(
      testContext({ "unclean-stops": stops }, { uncleanStops: 3 }),
      signal,
    );
    expect(same.status).toBe("pass");
    const more = await uncleanStopsCheck.run(
      testContext({ "unclean-stops": stops }, { uncleanStops: 1 }),
      signal,
    );
    expect(more.status).toBe("fail");
    expect(more.message).toContain("2 times since the update");
  });
});
