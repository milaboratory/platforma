import type { InstanceCheck } from "../instance_check";
import type { CheckOutcome } from "../check_result";
import { failed, passed, skipped, warned } from "../check_result";
import type { InstanceReadings } from "../instance_readings";

/**
 * The checks of this file read the health readings that the health controller of the backend writes
 * into the instance statistics context. The readings do not change during a run, so no check retries.
 */

/** volumeWarningFreeShare is the free share of a volume below which INS-STO-01 warns. */
export const volumeWarningFreeShare = 0.15;

/** recentUncleanStopMs is how long after the start that found it an unclean stop fails INS-BE-02;
 * an older one gives a warning, so one crash long ago does not fail every run until a restart. */
export const recentUncleanStopMs = 24 * 60 * 60 * 1000;

/** missingReading is the outcome of a check whose health reading is absent. */
function missingReading(readings: InstanceReadings, reading: string): CheckOutcome {
  if (!readings.hasHealth) {
    return skipped("this backend has no health controller: it writes no health readings");
  }
  return skipped(`this backend does not report ${reading}`);
}

/** formatTime returns a time in UTC, to the minute. */
function formatTime(time: Date): string {
  return time.toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

/**
 * uncleanStopsCheck (INS-BE-02): the backend did not crash since the start, or since the update.
 * After an update it compares the count of unclean stops with the snapshot.
 */
export const uncleanStopsCheck: InstanceCheck = {
  id: "INS-BE-02",
  // "backend", not "session": BE-02 comes before INS-AUTH-01 in the catalog, and readings() signs
  // in by itself.
  needs: "backend",
  retryOnFail: false,
  async run(ctx) {
    const readings = await ctx.readings();
    const stops = readings.uncleanStops;
    if (stops === undefined) return missingReading(readings, "its unclean stops");

    const next =
      "read the backend log and the events of its pod for a crash or an out of memory kill";
    const before = ctx.options.before?.uncleanStops;
    if (before !== undefined) {
      const newStops = stops.count - before;
      if (newStops > 0) {
        return failed(
          `the backend stopped without a clean shutdown ${newStops} times since the update`,
          next,
        );
      }
      return passed("no unclean stop since the update");
    }

    if (stops.lastAt === undefined)
      return passed("the backend never stopped without a clean shutdown");
    const found = new Date(stops.lastAt);
    const message =
      `the start at ${formatTime(found)} came after a stop without a clean shutdown ` +
      `(${stops.count} unclean stops in all)`;
    if (Date.now() - found.getTime() < recentUncleanStopMs) return failed(message, next);
    return warned(message, next);
  },
};

/** volumeSpaceCheck (INS-STO-01): the volumes of the backend have space. Warning below 15% free. */
export const volumeSpaceCheck: InstanceCheck = {
  id: "INS-STO-01",
  needs: "session",
  retryOnFail: false,
  async run(ctx) {
    const readings = await ctx.readings();
    const volumes = readings.volumes;
    if (volumes === undefined) return missingReading(readings, "its volumes");

    const full: string[] = [];
    const low: string[] = [];
    for (const [name, volume] of Object.entries(volumes)) {
      if (volume.totalBytes <= 0) continue;
      const share = volume.freeBytes / volume.totalBytes;
      const text = `${name} (${Math.round(share * 100)}% free)`;
      if (volume.freeBytes <= 0) full.push(text);
      else if (share < volumeWarningFreeShare) low.push(text);
    }
    if (full.length > 0) {
      return failed(
        `volumes with no free space: ${full.join(", ")}`,
        "free space or grow the volumes",
      );
    }
    if (low.length > 0) {
      return warned(
        `volumes with less than ${volumeWarningFreeShare * 100}% free: ${low.join(", ")}`,
        "free space or grow the volumes",
      );
    }
    return passed(`${Object.keys(volumes).length} volumes have space`);
  },
};
