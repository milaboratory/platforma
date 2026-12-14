import type { PlClient } from "@milaboratories/pl-client";

/** statusReadingPrefix is the prefix of the status readings that the backend writes into the root
 * of the verification account at each of its sign-ins (D14). */
const statusReadingPrefix = "reading/status/";

/** statsReadingPrefix is the prefix of the readings of the instance statistics context, which the
 * runner writes every few seconds and every user can read. */
const statsReadingPrefix = "reading/instance/";

/** instanceStatsContextTypeName is the resource type of the instance statistics context. */
const instanceStatsContextTypeName = "InstanceStatsContext";

/** StatusUsers is the users reading (pl: plapi.InstanceStatusUsers). */
export interface StatusUsers {
  total: number;
  admins: number;
  adminGrants: number;
  duplicateLogins: number;
}

/** StatusStarts is the starts reading (pl: plapi.InstanceStatusStarts). */
export interface StatusStarts {
  starts: number;
  uncleanStops: number;
  lastStartMs: number;
  lastUncleanStopFoundMs?: number;
}

/** StatusDBBackup is the db-backup reading (pl: plapi.InstanceStatusDBBackup). */
export interface StatusDBBackup {
  enabled: boolean;
  newestMs?: number;
}

/** StatusVolume is one volume of the volumes reading (pl: plapi.InstanceStatusVolume). */
export interface StatusVolume {
  path: string;
  totalBytes: number;
  freeBytes: number;
}

/** StatusDataLibrary is one data library of the data-libraries reading. Status "active" is the
 * usable state (pl: plapi.InstanceStatusDataLibrary). */
export interface StatusDataLibrary {
  name?: string;
  status: string;
}

/** StatusContextErrors is the context-errors reading (pl: plapi.InstanceStatusContextErrors). */
export interface StatusContextErrors {
  contexts: number;
  resolvers: number;
}

/**
 * StatusAuthProvider is one entry of the auth-providers reading (pl: plapi.InstanceStatusAuthProvider).
 * error is absent when the provider answered the backend.
 */
export interface StatusAuthProvider {
  id: string;
  kind: "ldap" | "sso";
  error?: string;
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
  oldestQueuedSinceMs?: number;
}

/** StatsRunnerQueue is the largest job of one queue (pl: plapi.InstanceStatsRunnerQueue). CPU in
 * millicores, RAM in bytes, zero means no limit. */
export interface StatsRunnerQueue {
  name: string;
  maxCpuRequest: number;
  maxRamRequest: number;
  gpuMaxCpuRequest: number;
  gpuMaxRamRequest: number;
  maxGpuMemoryRequest: number;
}

/** StatsClusterSource is the access of the runner to one resource of its watch config. */
export interface StatsClusterSource {
  group: string;
  version: string;
  resource: string;
  served: boolean;
  deniedVerbs?: string[];
}

/** StatsRunner is the runner reading of the instance statistics (pl: plapi.InstanceStatsRunner). */
export interface StatsRunner {
  gpuEnabled: boolean;
  extendedSelfCheckPassed: boolean;
  queues: StatsRunnerQueue[];
  clusterSources?: StatsClusterSource[];
  clusterCheckFailed?: boolean;
}

/**
 * InstanceReadings are the readings of one run: the status readings of the verification account and
 * the instance statistics. A reading that is absent is undefined: the backend does not report it, or
 * its source failed (sourceErrors then names why).
 */
export class InstanceReadings {
  constructor(
    private readonly status: ReadonlyMap<string, unknown>,
    private readonly stats: ReadonlyMap<string, unknown>,
  ) {}

  get users(): StatusUsers | undefined {
    return this.status.get("users") as StatusUsers | undefined;
  }

  get dbSchemaVersion(): number | undefined {
    return this.status.get("db-schema-version") as number | undefined;
  }

  get starts(): StatusStarts | undefined {
    return this.status.get("starts") as StatusStarts | undefined;
  }

  get dbBackup(): StatusDBBackup | undefined {
    return this.status.get("db-backup") as StatusDBBackup | undefined;
  }

  get volumes(): Record<string, StatusVolume> | undefined {
    return this.status.get("volumes") as Record<string, StatusVolume> | undefined;
  }

  get dataLibraries(): Record<string, StatusDataLibrary> | undefined {
    return this.status.get("data-libraries") as Record<string, StatusDataLibrary> | undefined;
  }

  get contextErrors(): StatusContextErrors | undefined {
    return this.status.get("context-errors") as StatusContextErrors | undefined;
  }

  /** authProviders are the LDAP and SSO sign-in providers; absent when none is set. */
  get authProviders(): StatusAuthProvider[] | undefined {
    return this.status.get("auth-providers") as StatusAuthProvider[] | undefined;
  }

  /** sourceErrors are the errors of the status sources that could not read their part. */
  get sourceErrors(): string[] {
    return (this.status.get("source-errors") as string[] | undefined) ?? [];
  }

  /** hasStatus is false when the backend wrote no status reading: it is older than D14. */
  get hasStatus(): boolean {
    return this.status.size > 0;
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

  get runner(): StatsRunner | undefined {
    return (this.stats.get("runner") as StatsRunner | null | undefined) ?? undefined;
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
 * readInstanceReadings reads the status readings from the root of the signed-in account and the
 * readings of the instance statistics context. client must work in the root of the account, not in
 * an alternative root.
 */
export async function readInstanceReadings(client: PlClient): Promise<InstanceReadings> {
  const root = await client.getUserRoot({ createIfNotExists: true });
  const contexts = await client.listSharedResourcesByType(instanceStatsContextTypeName);

  return await client.withReadTx("verifyReadings", async (tx) => {
    const status = parseReadings(await tx.listKeyValuesString(root), statusReadingPrefix);
    const stats =
      contexts[0] === undefined
        ? new Map<string, unknown>()
        : parseReadings(await tx.listKeyValuesString(contexts[0]), statsReadingPrefix);
    return new InstanceReadings(status, stats);
  });
}

/**
 * readStatsReadings reads only the instance statistics, fresh: the runner writes them every 10 s.
 * Any signed-in client can read them. Empty when the backend has no instance statistics context.
 */
export async function readStatsReadings(client: PlClient): Promise<InstanceReadings> {
  const contexts = await client.listSharedResourcesByType(instanceStatsContextTypeName);
  if (contexts[0] === undefined) return new InstanceReadings(new Map(), new Map());
  const statsContext = contexts[0];
  return await client.withReadTx("verifyStatsReadings", async (tx) => {
    const stats = parseReadings(await tx.listKeyValuesString(statsContext), statsReadingPrefix);
    return new InstanceReadings(new Map(), stats);
  });
}
