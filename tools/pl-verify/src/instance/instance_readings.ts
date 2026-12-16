import type { PlClient } from "@milaboratories/pl-client";

/** statsReadingPrefix is the prefix of the readings of the instance statistics context, which the
 * runner writes every few seconds and every user can read. */
const statsReadingPrefix = "reading/instance/";

/** healthReadingPrefix is the prefix of the health readings, which the health controller of the
 * backend writes into the instance statistics context (pl: healthctl.HealthReadingPrefix). */
const healthReadingPrefix = "reading/health/";

/** instanceStatsContextTypeName is the resource type of the instance statistics context. */
const instanceStatsContextTypeName = "InstanceStatsContext";

/** HealthVolume is one volume of the volumes reading (pl: healthctl.HealthVolume). It has no path. */
export interface HealthVolume {
  totalBytes: number;
  freeBytes: number;
}

/** HealthUncleanStops is the unclean-stops reading (pl: healthctl.HealthUncleanStops). lastAt is the
 * start that found the latest unclean stop, an RFC 3339 time; absent when there was none. */
export interface HealthUncleanStops {
  count: number;
  lastAt?: string;
}

/** StatsCapacity is a CPU, RAM or GPU reading of the instance statistics. */
export interface StatsCapacity {
  total?: number;
  current: number;
}

/** StatsJobs is the jobs reading of the instance statistics. */
export interface StatsJobs {
  running: number;
  queued: number;
}

/**
 * InstanceReadings are the readings of one run: the health readings and the instance statistics. A
 * reading that is absent is undefined: the backend does not report it.
 */
export class InstanceReadings {
  constructor(
    private readonly health: ReadonlyMap<string, unknown>,
    private readonly stats: ReadonlyMap<string, unknown>,
  ) {}

  /** volumes is the space of the volumes of the backend, by volume name: db, logs, work, packages. */
  get volumes(): Record<string, HealthVolume> | undefined {
    return this.health.get("volumes") as Record<string, HealthVolume> | undefined;
  }

  get uncleanStops(): HealthUncleanStops | undefined {
    return this.health.get("unclean-stops") as HealthUncleanStops | undefined;
  }

  /** hasHealth is false when the backend has no health controller: it is older. */
  get hasHealth(): boolean {
    return this.health.size > 0;
  }

  get cpu(): StatsCapacity | undefined {
    return this.stats.get("cpu") as StatsCapacity | undefined;
  }

  get ram(): StatsCapacity | undefined {
    return this.stats.get("ram") as StatsCapacity | undefined;
  }

  /** gpu is null when the instance has no GPU, undefined when the reading is absent. */
  get gpu(): StatsCapacity | null | undefined {
    return this.stats.get("gpu") as StatsCapacity | null | undefined;
  }

  get jobs(): StatsJobs | undefined {
    return this.stats.get("jobs") as StatsJobs | undefined;
  }

  /** statsSource names the scheduler of the numbers: "scheduler" or "kueue". */
  get statsSource(): string | undefined {
    return this.stats.get("source") as string | undefined;
  }
}

/** parseReadings returns the JSON values of the keys with the prefix, by the key without it. */
export function parseReadings(
  keyValues: readonly { key: string; value: string }[],
  prefix: string,
): Map<string, unknown> {
  const readings = new Map<string, unknown>();
  for (const { key, value } of keyValues) {
    if (!key.startsWith(prefix)) continue;
    readings.set(key.slice(prefix.length), JSON.parse(value));
  }
  return readings;
}

/**
 * readInstanceReadings reads the health readings and the instance statistics from the instance
 * statistics context. Any signed-in client can read them. Empty when the backend has no context.
 */
export async function readInstanceReadings(client: PlClient): Promise<InstanceReadings> {
  const contexts = await client.listSharedResourcesByType(instanceStatsContextTypeName);
  if (contexts[0] === undefined) return new InstanceReadings(new Map(), new Map());
  const statsContext = contexts[0];
  return await client.withReadTx("verifyReadings", async (tx) => {
    const keyValues = await tx.listKeyValuesString(statsContext);
    return new InstanceReadings(
      parseReadings(keyValues, healthReadingPrefix),
      parseReadings(keyValues, statsReadingPrefix),
    );
  });
}
