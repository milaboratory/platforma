import fs from "node:fs/promises";
import type { VerifyContext } from "./verify_context";

/** InstanceSnapshotVersion is the format version of the snapshot file. Bump it on a breaking change. */
export const InstanceSnapshotVersion = 1;

/**
 * InstanceSnapshot is what the updater keeps from before an update (`--snapshot`, D18), so the
 * checks marked "after an update" can compare. It is not a check and does not stop the update.
 * It holds versions, IDs and counts only, never user data.
 */
export interface InstanceSnapshot {
  version: typeof InstanceSnapshotVersion;
  /** When the snapshot was taken, ISO 8601 in UTC. */
  takenAt: string;
  instanceId: string;
  coreVersion: string;
  coreFullVersion: string;
  capabilities: string[];
  /** The count of unclean stops before the update. Absent when the backend had no health controller. */
  uncleanStops?: number;
}

/** takeInstanceSnapshot reads what the after-update checks compare with. It signs in as the
 * verification account to read the health readings of the backend. */
export async function takeInstanceSnapshot(ctx: VerifyContext): Promise<InstanceSnapshot> {
  const ping = await ctx.ping();
  const readings = await ctx.readings();
  return {
    version: InstanceSnapshotVersion,
    takenAt: new Date().toISOString(),
    instanceId: ping.instanceId,
    coreVersion: ping.coreVersion,
    coreFullVersion: ping.coreFullVersion,
    capabilities: [...ping.capabilities],
    uncleanStops: readings.uncleanStops?.count,
  };
}

/** writeInstanceSnapshot writes the snapshot file of `--snapshot`. */
export async function writeInstanceSnapshot(
  path: string,
  snapshot: InstanceSnapshot,
): Promise<void> {
  await fs.writeFile(path, JSON.stringify(snapshot, null, 2) + "\n");
}

/** readInstanceSnapshot reads the snapshot file of `--before`. */
export async function readInstanceSnapshot(path: string): Promise<InstanceSnapshot> {
  const parsed = JSON.parse(await fs.readFile(path, "utf8")) as Partial<InstanceSnapshot>;
  if (parsed.version !== InstanceSnapshotVersion) {
    throw new Error(
      `snapshot file ${path} has version ${String(parsed.version)}, ` +
        `this verify reads version ${InstanceSnapshotVersion}`,
    );
  }
  if (!Array.isArray(parsed.capabilities) || typeof parsed.instanceId !== "string") {
    throw new Error(`snapshot file ${path} is not a snapshot of verify instance`);
  }
  return parsed as InstanceSnapshot;
}
