import type { InstanceCheck } from "../instance_check";
import type { CheckOutcome } from "../check_result";
import { failed, passed, skipped, warned } from "../check_result";
import type { InstanceReadings } from "../instance_readings";

/**
 * The checks of this file read the readings of the backend (D14): the status readings that the
 * backend writes into the root of the verification account at its sign-in, and the instance
 * statistics. The readings do not change during a run, so no check retries.
 */

/** volumeWarningFreeShare is the free share of a volume below which INS-STO-01 warns. */
export const volumeWarningFreeShare = 0.15;

/** backupMaxAgeMs is the age of the newest database backup above which INS-DATA-01 warns. */
export const backupMaxAgeMs = 24 * 60 * 60 * 1000;

/** recentUncleanStopMs is how long after the start that found it an unclean stop fails INS-BE-02;
 * an older one gives a warning, so one crash long ago does not fail every run until a restart. */
export const recentUncleanStopMs = 24 * 60 * 60 * 1000;

/** activeDataLibraryStatus is the status of a usable data library (pl: cfg.StorageStatus). */
const activeDataLibraryStatus = "active";

/** missingReading is the outcome of a check whose reading is absent: the source of the reading
 * failed, or the backend is older than the reading. */
function missingReading(readings: InstanceReadings, reading: string): CheckOutcome {
  if (readings.sourceErrors.length > 0) {
    return failed(
      `the backend could not read ${reading}: ${readings.sourceErrors.join("; ")}`,
      "read the backend log for the error of the instance status",
    );
  }
  if (!readings.hasStatus) {
    return skipped("this backend writes no instance status for the verification account (D14)");
  }
  return skipped(`this backend does not report ${reading}`);
}

/** formatTime returns the time of Unix milliseconds in UTC, to the minute. */
function formatTime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";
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
    const starts = readings.starts;
    if (starts === undefined) return missingReading(readings, "its starts");

    const before = ctx.options.before?.uncleanStops;
    if (before !== undefined) {
      const newStops = starts.uncleanStops - before;
      if (newStops > 0) {
        return failed(
          `the backend stopped without a clean shutdown ${newStops} times since the update`,
          "read the backend log and the events of its pod for a crash or an out of memory kill",
        );
      }
      return passed(`no unclean stop since the update (${starts.starts} starts in all)`);
    }

    const found = starts.lastUncleanStopFoundMs;
    if (found === undefined || found < starts.lastStartMs) {
      return passed(`no unclean stop before the last start, at ${formatTime(starts.lastStartMs)}`);
    }
    const message =
      `the last start, at ${formatTime(starts.lastStartMs)}, came after a stop without a clean ` +
      `shutdown (${starts.uncleanStops} of ${starts.starts} starts in all)`;
    const next =
      "read the backend log and the events of its pod for a crash or an out of memory kill";
    if (Date.now() - found < recentUncleanStopMs) return failed(message, next);
    return warned(message, next);
  },
};

/**
 * authProviderCheck (INS-AUTH-02): each LDAP and SSO sign-in provider answers the backend. The backend
 * checks them at the sign-in of the verification account; no user signs in.
 */
export const authProviderCheck: InstanceCheck = {
  id: "INS-AUTH-02",
  needs: "session",
  retryOnFail: false,
  async run(ctx) {
    const readings = await ctx.readings();
    const providers = readings.authProviders;
    if (providers === undefined) {
      if (!readings.hasStatus) return missingReading(readings, "its sign-in providers");
      return skipped("no LDAP or SSO sign-in provider is set");
    }

    const silent = providers.filter((provider) => provider.error !== undefined);
    if (silent.length > 0) {
      return failed(
        `${silent.length} of ${providers.length} sign-in providers did not answer the backend: ` +
          silent.map((provider) => `${provider.kind} ${provider.id}: ${provider.error}`).join("; "),
        "check the address, the TLS settings and the search user of the provider, and the network from the backend to it",
      );
    }
    const names = providers.map((provider) => `${provider.kind} ${provider.id}`).join(", ");
    return passed(`the sign-in providers answer the backend: ${names}`);
  },
};

/** adminExistsCheck (INS-AUTH-03): at least one admin exists, or the settings can make one. */
export const adminExistsCheck: InstanceCheck = {
  id: "INS-AUTH-03",
  needs: "session",
  retryOnFail: false,
  async run(ctx) {
    const readings = await ctx.readings();
    const users = readings.users;
    if (users === undefined) return missingReading(readings, "its users");

    if (users.admins > 0) {
      return passed(`${users.admins} of ${users.total} users signed in as admin`);
    }
    if (users.adminGrants > 0) {
      return passed(
        `no admin signed in yet, but ${users.adminGrants} settings give the admin role`,
      );
    }
    return failed(
      "no user is an admin, and no setting gives the admin role",
      "add an admin user or an admin role rule to the sign-in settings of the backend",
    );
  },
};

/**
 * userCountCheck (INS-AUTH-05): after an update, no user has two accounts and no user was lost.
 * A large growth of the user count gives a warning.
 */
export const userCountCheck: InstanceCheck = {
  id: "INS-AUTH-05",
  needs: "session",
  retryOnFail: false,
  async run(ctx) {
    const before = ctx.options.before;
    if (before === undefined) return skipped("no snapshot");

    const readings = await ctx.readings();
    const users = readings.users;
    if (users === undefined) return missingReading(readings, "its users");

    if (users.duplicateLogins > 0) {
      return failed(
        `${users.duplicateLogins} logins have more than one account`,
        "roll back the update: the users of these logins see two different accounts",
      );
    }
    if (before.usersTotal === undefined) {
      return passed(`no login has two accounts (${users.total} users; no count before the update)`);
    }
    if (users.total < before.usersTotal) {
      return failed(
        `the update lost users: ${before.usersTotal} before, ${users.total} now`,
        "roll back the update and restore the database backup from before it",
      );
    }
    if (users.total > 2 * before.usersTotal && users.total - before.usersTotal > 10) {
      return warned(
        `the user count jumped from ${before.usersTotal} to ${users.total} in the update`,
        "check that the sign-in settings did not change the logins of the users",
      );
    }
    return passed(
      `no login has two accounts; ${before.usersTotal} users before, ${users.total} now`,
    );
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
      const text = `${name} (${volume.path}, ${Math.round(share * 100)}% free)`;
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

/** dataLibrariesCheck (INS-STO-02): every data library is usable: not frozen, its secret not lost. */
export const dataLibrariesCheck: InstanceCheck = {
  id: "INS-STO-02",
  needs: "session",
  retryOnFail: false,
  async run(ctx) {
    const readings = await ctx.readings();
    const libraries = readings.dataLibraries;
    if (libraries === undefined) return missingReading(readings, "its data libraries");

    const entries = Object.entries(libraries);
    const unusable = entries.filter(([, library]) => library.status !== activeDataLibraryStatus);
    if (unusable.length > 0) {
      return failed(
        "data libraries that cannot be used: " +
          unusable.map(([id, library]) => `${library.name ?? id} (${library.status})`).join(", "),
        "check the settings and the secrets of these data libraries, then restart the backend",
      );
    }
    return passed(`${entries.length} data libraries are usable`);
  },
};

/** databaseBackupCheck (INS-DATA-01): the newest database backup is less than 24 hours old. A
 * warning only: a new instance has no backup yet. */
export const databaseBackupCheck: InstanceCheck = {
  id: "INS-DATA-01",
  needs: "session",
  retryOnFail: false,
  async run(ctx) {
    const readings = await ctx.readings();
    const backup = readings.dbBackup;
    if (backup === undefined) return missingReading(readings, "its database backups");

    if (backup.newestMs === undefined) {
      return warned(
        backup.enabled
          ? "no database backup exists yet"
          : "automatic database backups are off, and no backup exists",
        "turn on automatic database backups (--db-backup-interval)",
      );
    }
    const ageMs = Date.now() - backup.newestMs;
    if (ageMs > backupMaxAgeMs) {
      return warned(
        `the newest database backup is from ${formatTime(backup.newestMs)}, more than 24 hours ago`,
        backup.enabled
          ? "read the backend log for failed backups"
          : "turn on automatic database backups (--db-backup-interval)",
      );
    }
    return passed(`the newest database backup is from ${formatTime(backup.newestMs)}`);
  },
};

/** migrationCheck (INS-DATA-03): after an update, the database schema is not older than before. */
export const migrationCheck: InstanceCheck = {
  id: "INS-DATA-03",
  needs: "session",
  retryOnFail: false,
  async run(ctx) {
    const before = ctx.options.before;
    if (before === undefined) return skipped("no snapshot");

    const readings = await ctx.readings();
    const version = readings.dbSchemaVersion;
    if (version === undefined) return missingReading(readings, "its database schema version");
    if (before.dbSchemaVersion === undefined) {
      return passed(`the database schema is at version ${version}; no version before the update`);
    }
    if (version < before.dbSchemaVersion) {
      return failed(
        `the database schema went back from version ${before.dbSchemaVersion} to ${version}`,
        "roll back the update: the backend runs on a database of another version",
      );
    }
    return passed(
      `the database schema is at version ${version} (${before.dbSchemaVersion} before)`,
    );
  },
};

/** contextErrorsCheck (INS-DATA-04): no block context and no context resolver has an error. */
export const contextErrorsCheck: InstanceCheck = {
  id: "INS-DATA-04",
  needs: "session",
  retryOnFail: false,
  async run(ctx) {
    const readings = await ctx.readings();
    const errors = readings.contextErrors;
    if (errors === undefined) return missingReading(readings, "the errors of the block contexts");

    if (errors.contexts + errors.resolvers > 0) {
      return failed(
        `${errors.contexts} block contexts and ${errors.resolvers} context resolvers have errors`,
        "open the projects of the users and look for blocks with errors in their context",
      );
    }
    return passed("no block context and no context resolver has an error");
  },
};

/**
 * runnerSettingsCheck (INS-CMP-01): the settings of the runner agree with its cluster. The runner
 * reports its access to the resources of its watch config (the Kueue and AppWrapper APIs); with Kueue,
 * the GPU flag and the largest job of each queue are compared with the quota of the cluster queues.
 */
export const runnerSettingsCheck: InstanceCheck = {
  id: "INS-CMP-01",
  needs: "session",
  retryOnFail: false,
  async run(ctx) {
    const readings = await ctx.readings();
    const runner = readings.runner;
    if (runner === undefined) return skipped("this backend does not report its runner settings");

    const problems: string[] = [];
    if (runner.clusterCheckFailed === true) {
      problems.push("the runner cannot check its cluster access; the runner log has the error");
    }
    for (const source of runner.clusterSources ?? []) {
      const name = `${source.resource}.${source.group === "" ? "core" : source.group}/${source.version}`;
      if (!source.served) problems.push(`the cluster does not serve ${name}`);
      else if ((source.deniedVerbs ?? []).length > 0) {
        problems.push(`the backend may not ${source.deniedVerbs!.join(", ")} ${name}`);
      }
    }

    if (readings.statsSource === "kueue") {
      const gpuTotal = readings.gpu?.total ?? 0;
      if (runner.gpuEnabled && gpuTotal === 0) {
        problems.push("GPU jobs are on, but the cluster queues have no GPU quota");
      }
      for (const queue of runner.queues) {
        const cpuTotal = readings.cpu?.total;
        const ramTotal = readings.ram?.total;
        if (cpuTotal !== undefined && queue.maxCpuRequest > cpuTotal) {
          problems.push(
            `the largest job of queue ${queue.name} asks ${queue.maxCpuRequest}m CPU, ` +
              `the cluster queues have ${cpuTotal}m`,
          );
        }
        if (ramTotal !== undefined && queue.maxRamRequest > ramTotal) {
          problems.push(
            `the largest job of queue ${queue.name} asks ${queue.maxRamRequest} bytes RAM, ` +
              `the cluster queues have ${ramTotal}`,
          );
        }
      }
    }

    if (problems.length > 0) {
      return failed(
        problems.join("; "),
        "align the runner settings of the backend (Helm values) with the cluster, or grant the rights",
      );
    }
    const selfCheck = runner.extendedSelfCheckPassed
      ? "the extended self-check passed"
      : "the extended self-check did not run";
    return passed(
      `${runner.queues.length} queues, GPU ${runner.gpuEnabled ? "on" : "off"}, ` +
        `${(runner.clusterSources ?? []).length} cluster resources usable; ${selfCheck}`,
    );
  },
};

/**
 * jobWaitCheck (INS-CMP-06): no job waits more than twice the cold start wait. The jobs the
 * backend reports are the jobs of the users, so a long wait gives a warning; the jobs of verify fail
 * their own checks when they wait too long.
 */
export const jobWaitCheck: InstanceCheck = {
  id: "INS-CMP-06",
  needs: "session",
  retryOnFail: false,
  async run(ctx) {
    const readings = await ctx.readings();
    const jobs = readings.jobs;
    if (jobs === undefined) return skipped("this backend does not report its jobs");

    if (jobs.queued === 0) return passed(`no job waits (${jobs.running} running)`);
    if (jobs.oldestQueuedSinceMs === undefined || jobs.oldestQueuedSinceMs === 0) {
      return passed(`${jobs.queued} jobs wait; the backend does not report since when`);
    }
    const waitMs = Date.now() - jobs.oldestQueuedSinceMs;
    const limitMs = 2 * ctx.coldStartWaitMs;
    if (waitMs > limitMs) {
      return warned(
        `a job of a user waits for ${Math.round(waitMs / 1000)} s, ` +
          `more than twice the cold start wait (${Math.round(limitMs / 1000)} s)`,
        "check that the cluster can start nodes for the queues and that the quota is not used up",
      );
    }
    return passed(`${jobs.queued} jobs wait, the longest for ${Math.round(waitMs / 1000)} s`);
  },
};
