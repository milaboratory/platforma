import { describe, test, expect } from "vitest";
import { RegistryStorage, storageByUrl } from "../../io";
import { randomUUID } from "crypto";
import path from "path";
import fsp from "fs/promises";
import { BlockRegistryV2 } from "./registry";
import {
  UpdateSuggestions,
  BlockPackManifest,
  StableChannel,
} from "@milaboratories/pl-model-middle-layer";
import { inferUpdateSuggestions, RegistryReadError, RegistryV2Reader } from "./registry_reader";
import { folderReaderByUrl } from "../../io";
import { calculateSha256 } from "../../util";
import type { BlockKindReference } from "@milaboratories/pl-model-common";
import { OverviewSnapshotsPrefix } from "./schema_internal";
import {
  KindManifest,
  KindOverview,
  kindContentPrefix,
  kindOverviewPath,
  npmNameToKindPath,
} from "./schema_kinds";
import type { MiLogger } from "@milaboratories/ts-helpers";
import { makeParamsDeclaration } from "../kind/params-contract";
import { resolveKind } from "./kind_resolver";
import { buildKindDist } from "../build_kind_dist";

type TestStorageInstance = {
  storage: RegistryStorage;
  teardown: () => Promise<void>;
};
type TestStorageTarget = {
  name: string;
  storageProvider: () => TestStorageInstance;
};
const testStorages: TestStorageTarget[] = [
  {
    name: "local",
    storageProvider: () => {
      const uuid = randomUUID().toString();
      const tmp = path.resolve("tmp");
      const storagePath = path.resolve(tmp, uuid);
      const storage = storageByUrl("file://" + storagePath);
      return {
        storage,
        teardown: async () => {
          await fsp.rm(storagePath, { recursive: true, force: true });
        },
      };
    },
  },
];

const testS3Address = process.env.TEST_S3_ADDRESS;
if (testS3Address !== undefined) {
  testStorages.push({
    name: "s3",
    storageProvider: () => {
      const uuid = randomUUID().toString();
      const testS3AddressURL = new URL(testS3Address!);
      testS3AddressURL.pathname = `${testS3AddressURL.pathname.replace(/\/$/, "")}/${uuid}`;
      const storage = storageByUrl(testS3AddressURL.toString());
      return {
        storage,
        teardown: async () => {
          const allFiles = await storage.listFiles("");
          console.log("Deleting: ", allFiles);
          await storage.deleteFiles(...allFiles);
        },
      };
    },
  });
}

test.each(testStorages)("registry snapshots test with $name", async ({ storageProvider }) => {
  const { storage, teardown } = storageProvider();
  const registry = new BlockRegistryV2(storage);

  try {
    // Force an update to trigger snapshot creation (even with empty registry)
    await registry.updateIfNeeded("force");

    // Check that snapshot files actually exist in storage
    const snapshotFiles = await storage.listFiles(OverviewSnapshotsPrefix);
    expect(snapshotFiles.length).toBeGreaterThan(0);

    // Check that snapshots were created
    const snapshots = await registry.listGlobalOverviewSnapshots();
    expect(snapshots.length).toBeGreaterThan(0);
    expect(snapshots[0]).toHaveProperty("timestamp");
    expect(snapshots[0]).toHaveProperty("path");
    expect(snapshots[0].path).toMatch(/^_overview_snapshots_v2\/global\/.*\.json\.gz$/);

    // Test that global overview files exist (should be empty initially)
    const globalOverview = await registry.getGlobalOverview();
    expect(globalOverview).toBeDefined();
    expect(globalOverview?.packages).toHaveLength(0);

    // Test restore functionality
    const snapshotId = snapshots[0].timestamp;
    await registry.restoreGlobalOverviewFromSnapshot(snapshotId);

    // Verify restored overview is still valid
    const restoredOverview = await registry.getGlobalOverview();
    expect(restoredOverview).toBeDefined();
    expect(restoredOverview?.packages).toHaveLength(0);
  } finally {
    await teardown();
  }
});

test.each(testStorages)(
  "registry snapshots disabled test with $name",
  async ({ storageProvider }) => {
    const { storage, teardown } = storageProvider();
    const registry = new BlockRegistryV2(storage, undefined, { skipSnapshotCreation: true });

    try {
      // Force an update which would normally create snapshots
      await registry.updateIfNeeded("force");

      // Check that no snapshots were created
      const snapshots = await registry.listGlobalOverviewSnapshots();
      expect(snapshots).toHaveLength(0);

      const snapshotFiles = await storage.listFiles(OverviewSnapshotsPrefix);
      expect(snapshotFiles).toHaveLength(0);
    } finally {
      await teardown();
    }
  },
);

test.each(testStorages)(
  "force mode removes deleted packages and versions with $name",
  async ({ storageProvider }) => {
    const { storage, teardown } = storageProvider();
    const registry = new BlockRegistryV2(storage);

    try {
      // Create mock manifests for testing
      const createMockManifest = (
        org: string,
        name: string,
        version: string,
      ): BlockPackManifest => ({
        schema: "v2",
        description: {
          id: { organization: org, name: name, version: version },
          title: `Test ${name}`,
          summary: "Test package",
          components: {
            workflow: { type: "workflow-v1", main: { type: "relative", path: "workflow.json" } },
            model: { type: "relative", path: "model.json" },
            ui: { type: "relative", path: "ui.json" },
          },
          meta: {
            title: `Test ${name}`,
            description: "Test package description",
            organization: {
              name: "Test Organization",
              url: "https://test.com",
            },
            tags: [],
          },
        },
        files: [
          {
            name: "model.json",
            size: 13,
            sha256: "6FD977DB9B2AFE87A9CEEE48432881299A6AAF83D935FBBE83007660287F9C2E",
          },
        ],
      });

      const mockFileReader = async (fileName: string) => {
        if (fileName === "model.json") {
          return Buffer.from('{"test":true}');
        }
        throw new Error(`Unknown file: ${fileName}`);
      };

      // 1. Publish multiple packages and versions
      const pkg1v1 = createMockManifest("testorg", "pkg1", "1.0.0");
      const pkg1v2 = createMockManifest("testorg", "pkg1", "2.0.0");
      const pkg2v1 = createMockManifest("testorg", "pkg2", "1.0.0");
      const pkg3v1 = createMockManifest("anotherorg", "pkg3", "1.0.0");

      await registry.publishPackage(pkg1v1, mockFileReader);
      await registry.publishPackage(pkg1v2, mockFileReader);
      await registry.publishPackage(pkg2v1, mockFileReader);
      await registry.publishPackage(pkg3v1, mockFileReader);

      // Update registry to create overviews
      await registry.updateIfNeeded("normal");

      // Verify initial state
      let globalOverview = await registry.getGlobalOverview();
      expect(globalOverview?.packages).toHaveLength(3); // testorg:pkg1, testorg:pkg2, anotherorg:pkg3

      let pkg1Overview = await registry.getPackageOverview({
        organization: "testorg",
        name: "pkg1",
      });
      expect(pkg1Overview?.versions).toHaveLength(2); // v1.0.0 and v2.0.0

      let pkg2Overview = await registry.getPackageOverview({
        organization: "testorg",
        name: "pkg2",
      });
      expect(pkg2Overview?.versions).toHaveLength(1); // v1.0.0

      let pkg3Overview = await registry.getPackageOverview({
        organization: "anotherorg",
        name: "pkg3",
      });
      expect(pkg3Overview?.versions).toHaveLength(1); // v1.0.0

      // 2. Manually delete some packages/versions from storage (simulating external deletion)
      // Delete pkg1 v1.0.0
      await storage.deleteFiles(
        "v2/testorg/pkg1/1.0.0/manifest.json",
        "v2/testorg/pkg1/1.0.0/model.json",
      );

      // Delete entire pkg2
      await storage.deleteFiles(
        "v2/testorg/pkg2/1.0.0/manifest.json",
        "v2/testorg/pkg2/1.0.0/model.json",
      );

      // Leave pkg1 v2.0.0 and pkg3 v1.0.0 intact

      // 3. Count snapshots before force mode
      const initialSnapshots = await storage.listFiles("_overview_snapshots_v2/");

      // 4. Run force mode - should create pre-write snapshots and rebuild from scratch
      await registry.updateIfNeeded("force");

      // 5. Verify pre-write snapshots were created
      const finalSnapshots = await storage.listFiles("_overview_snapshots_v2/");
      expect(finalSnapshots.length).toBeGreaterThan(initialSnapshots.length);

      // Check for pre-write snapshots (should contain "-prewrite-" in filename)
      const preWriteSnapshots = finalSnapshots.filter((s) => s.includes("-prewrite-"));
      expect(preWriteSnapshots.length).toBeGreaterThan(0);

      // 6. Verify overviews now only reflect what exists in storage
      globalOverview = await registry.getGlobalOverview();
      expect(globalOverview?.packages).toHaveLength(2); // Only testorg:pkg1 and anotherorg:pkg3 should remain

      const remainingPackageNames = globalOverview?.packages
        .map((p) => `${p.id.organization}:${p.id.name}`)
        .sort();
      expect(remainingPackageNames).toEqual(["anotherorg:pkg3", "testorg:pkg1"]);

      // 7. Verify pkg1 now only has v2.0.0
      pkg1Overview = await registry.getPackageOverview({ organization: "testorg", name: "pkg1" });
      expect(pkg1Overview?.versions).toHaveLength(1);
      expect(pkg1Overview?.versions[0].description.id.version).toBe("2.0.0");

      // 8. Verify pkg2 overview is unchanged (since pkg2 was completely deleted,
      // force mode doesn't process it, so the old overview file remains)
      pkg2Overview = await registry.getPackageOverview({ organization: "testorg", name: "pkg2" });
      expect(pkg2Overview?.versions).toHaveLength(1); // Old overview remains

      // 9. Verify pkg3 is unchanged
      pkg3Overview = await registry.getPackageOverview({
        organization: "anotherorg",
        name: "pkg3",
      });
      expect(pkg3Overview?.versions).toHaveLength(1);
      expect(pkg3Overview?.versions[0].description.id.version).toBe("1.0.0");
    } finally {
      await teardown();
    }
  },
);

/**
 * Fixture for the kind-projection test: a block version whose description
 * carries a `{name}@{version}` kind reference. Only the id and that reference
 * matter to the reconciler's kind pass.
 */
const kindTestKindNpmName = "@platforma-open/kindorg.kindpkg.kind";
/** A second, unrelated kind — the migration target in the kind-change test. */
const kindTestOtherKindNpmName = "@platforma-open/kindorg.otherpkg.kind";

function kindImplementingManifest(
  version: string,
  kindVersion: string,
  kindNpmName: string = kindTestKindNpmName,
): BlockPackManifest {
  return BlockPackManifest.parse({
    schema: "v2",
    description: {
      id: { organization: "testorg", name: "kindblk", version },
      title: "Kind implementing block",
      summary: "Test package",
      kind: `${kindNpmName}@${kindVersion}`,
      components: {
        workflow: { type: "workflow-v1", main: { type: "relative", path: "workflow.json" } },
        model: { type: "relative", path: "model.json" },
        ui: { type: "relative", path: "ui.json" },
      },
      meta: {
        title: "Kind implementing block",
        description: "Test package description",
        organization: { name: "Test Organization", url: "https://test.com" },
        tags: [],
      },
    },
    files: [
      {
        name: "model.json",
        size: 13,
        sha256: "6FD977DB9B2AFE87A9CEEE48432881299A6AAF83D935FBBE83007660287F9C2E",
      },
    ],
  });
}

const kindTestFileReader = async (fileName: string) => {
  if (fileName === "model.json") return Buffer.from('{"test":true}');
  throw new Error(`Unknown file: ${fileName}`);
};

/**
 * Channel membership is per *block version* (`v2/{org}/{name}/{version}/channels/{channel}`),
 * and every writer of a channel marker drops an update seed for that same
 * version. So a `normal` (read-modify-write) reconcile pass always re-reads the
 * versions whose membership changed, and the per-entry `channels` snapshot
 * stored in `kinds/{org}/{name}/overview.json` cannot go stale behind it.
 *
 * This test pins that invariant on both sides of a stable-channel handover:
 * adding `stable` to a newer version (both versions stable — marking is not a
 * moving pointer, so the older one keeps its own membership) and then removing
 * `stable` from the older one. Either step must leave every entry's snapshot
 * equal to the markers actually present in storage, and stable resolution must
 * follow. Regression guard: any future change that mutates a marker without
 * seeding that exact version — or that turns `stable` into a single moving
 * pointer — leaves the kind index asserting a version is stable when it is not.
 */
test.each(testStorages)(
  "channel handover keeps kind overview channel snapshots correct in normal mode with $name",
  async ({ storageProvider }) => {
    const { storage, teardown } = storageProvider();
    const registry = new BlockRegistryV2(storage, undefined, { skipSnapshotCreation: true });

    const ovPath = kindOverviewPath(npmNameToKindPath(kindTestKindNpmName));
    const readKindOverview = async (): Promise<KindOverview> => {
      const content = await storage.getFile(ovPath);
      expect(content).toBeDefined();
      return KindOverview.parse(JSON.parse(content!.toString()));
    };
    const channelsOf = (overview: KindOverview, version: string): string[] => {
      const entry = overview.implementers.find((i) => i.id.version === version);
      expect(entry, `no implementer entry for ${version}`).toBeDefined();
      return [...entry!.channels].sort();
    };
    const stableResolution = (overview: KindOverview) =>
      resolveKind(overview, "1.0.0", { allowUnstable: false });

    try {
      // Two versions of one block, both implementing kind 1.0.0.
      const a = kindImplementingManifest("1.0.0", "1.0.0");
      const b = kindImplementingManifest("2.0.0", "1.0.0");
      await registry.publishPackage(a, kindTestFileReader);
      await registry.publishPackage(b, kindTestFileReader);

      // A stable, reconcile.
      await registry.addPackageToChannel(a.description.id, StableChannel);
      await registry.updateIfNeeded("normal");

      let overview = await readKindOverview();
      expect(channelsOf(overview, "1.0.0")).toEqual([StableChannel]);
      expect(channelsOf(overview, "2.0.0")).toEqual([]);
      expect(stableResolution(overview)).toEqual({
        ok: true,
        blockId: a.description.id,
        channel: StableChannel,
      });

      // B stable, reconcile in normal mode. A keeps its own marker (marking is
      // additive per version), so both entries must read stable and resolution
      // must move to the newer version.
      await registry.addPackageToChannel(b.description.id, StableChannel);
      await registry.updateIfNeeded("normal");

      overview = await readKindOverview();
      expect(channelsOf(overview, "1.0.0")).toEqual([StableChannel]);
      expect(channelsOf(overview, "2.0.0")).toEqual([StableChannel]);
      expect(await storage.listFiles(`v2/testorg/kindblk/1.0.0/channels/`)).toEqual([
        StableChannel,
      ]);
      expect(stableResolution(overview)).toEqual({
        ok: true,
        blockId: b.description.id,
        channel: StableChannel,
      });

      // Now the losing side of a real handover: drop stable from A. The version
      // losing membership is the one seeded, so a normal pass must clear its
      // snapshot rather than carry the stale `["stable"]`.
      await registry.removePackageFromChannel(a.description.id, StableChannel);
      await registry.updateIfNeeded("normal");

      overview = await readKindOverview();
      expect(channelsOf(overview, "1.0.0")).toEqual([]);
      expect(channelsOf(overview, "2.0.0")).toEqual([StableChannel]);
      expect(await storage.listFiles(`v2/testorg/kindblk/1.0.0/channels/`)).toEqual([]);
      expect(stableResolution(overview)).toEqual({
        ok: true,
        blockId: b.description.id,
        channel: StableChannel,
      });

      // Dropping the last stable marker must make the kind unresolvable on the
      // stable channel — not silently fall back to a no-longer-stable version.
      await registry.removePackageFromChannel(b.description.id, StableChannel);
      await registry.updateIfNeeded("normal");

      overview = await readKindOverview();
      expect(channelsOf(overview, "1.0.0")).toEqual([]);
      expect(channelsOf(overview, "2.0.0")).toEqual([]);
      expect(stableResolution(overview)).toEqual({
        ok: false,
        reason: "no-stable-implementation",
      });
      expect(resolveKind(overview, "1.0.0", { allowUnstable: true })).toEqual({
        ok: true,
        blockId: b.description.id,
        channel: "any",
      });
    } finally {
      await teardown();
    }
  },
);

/**
 * A block version can change which kind it implements: `publishPackage` overwrites
 * same-version content (unlike `publishKind`, which is source-hash guarded), so a
 * re-publish can move `{org}:{name}:{version}` from kind A to kind B.
 *
 * A `normal` pass only ever reads the CURRENT manifest, which names B — so nothing
 * in the fresh scan points at A. Without an explicit visit A keeps listing the block
 * as its implementer, and `resolveKind(A)` answers with a block whose manifest
 * implements B: a mismatch that surfaces only at apply time, as rejected params.
 * The reconciler recovers the old ref from the package overview it already loaded.
 *
 * Both halves are pinned here: A survives, minus the migrated version, while it
 * still has an implementer — and is deleted once the last one leaves.
 */
test.each(testStorages)(
  "changing a block's kind clears its old kind overview in normal mode with $name",
  async ({ storageProvider }) => {
    const { storage, teardown } = storageProvider();
    const registry = new BlockRegistryV2(storage, undefined, { skipSnapshotCreation: true });

    const ovPathA = kindOverviewPath(npmNameToKindPath(kindTestKindNpmName));
    const ovPathB = kindOverviewPath(npmNameToKindPath(kindTestOtherKindNpmName));
    const readOverview = async (ovPath: string): Promise<KindOverview | undefined> => {
      const content = await storage.getFile(ovPath);
      return content === undefined ? undefined : KindOverview.parse(JSON.parse(content.toString()));
    };
    const implementerVersions = (overview: KindOverview | undefined): string[] =>
      (overview?.implementers ?? []).map((i) => i.id.version).sort();

    try {
      // Two versions of one block, both implementing kind A, both stable.
      const a1 = kindImplementingManifest("1.0.0", "1.0.0");
      const a2 = kindImplementingManifest("2.0.0", "1.0.0");
      await registry.publishPackage(a1, kindTestFileReader);
      await registry.publishPackage(a2, kindTestFileReader);
      await registry.addPackageToChannel(a1.description.id, StableChannel);
      await registry.addPackageToChannel(a2.description.id, StableChannel);
      await registry.updateIfNeeded("normal");

      expect(implementerVersions(await readOverview(ovPathA))).toEqual(["1.0.0", "2.0.0"]);
      expect(await readOverview(ovPathB)).toBeUndefined();

      // Re-publish 1.0.0 against kind B — same block id, different kind.
      const b1 = kindImplementingManifest("1.0.0", "1.0.0", kindTestOtherKindNpmName);
      await registry.publishPackage(b1, kindTestFileReader);
      await registry.updateIfNeeded("normal");

      const overviewA = await readOverview(ovPathA);
      const overviewB = await readOverview(ovPathB);
      expect(implementerVersions(overviewA)).toEqual(["2.0.0"]);
      expect(implementerVersions(overviewB)).toEqual(["1.0.0"]);
      // Each kind must resolve to the block that actually implements it now.
      expect(resolveKind(overviewA!, "1.0.0", { allowUnstable: false })).toEqual({
        ok: true,
        blockId: a2.description.id,
        channel: StableChannel,
      });
      expect(resolveKind(overviewB!, "1.0.0", { allowUnstable: false })).toEqual({
        ok: true,
        blockId: b1.description.id,
        channel: StableChannel,
      });

      // Migrate the last implementer off A: its overview is orphaned and removed.
      const b2 = kindImplementingManifest("2.0.0", "1.0.0", kindTestOtherKindNpmName);
      await registry.publishPackage(b2, kindTestFileReader);
      await registry.updateIfNeeded("normal");

      expect(await readOverview(ovPathA)).toBeUndefined();
      expect(implementerVersions(await readOverview(ovPathB))).toEqual(["1.0.0", "2.0.0"]);
      expect(
        resolveKind((await readOverview(ovPathB))!, "1.0.0", { allowUnstable: false }),
      ).toEqual({ ok: true, blockId: b2.description.id, channel: StableChannel });
    } finally {
      await teardown();
    }
  },
);

test("readKindFile reads the files of a published kind version", async () => {
  const storagePath = path.resolve("tmp", randomUUID().toString());
  const registry = new BlockRegistryV2(storageByUrl("file://" + storagePath));
  const reader = new RegistryV2Reader(folderReaderByUrl("file://" + storagePath));
  const kindDts = Buffer.from("export declare const kind: CompiledBlockKind<{ a: number }>;\n");
  const ref = `${kindTestKindNpmName}@1.0.0` as BlockKindReference;

  try {
    await registry.publishKind(
      KindManifest.parse({
        schema: "v1",
        kind: { name: kindTestKindNpmName, version: "1.0.0" },
        sourceHash: "0".repeat(64),
        files: [
          { name: "kind.d.ts", size: kindDts.length, sha256: await calculateSha256(kindDts) },
        ],
      }),
      async (fileName) => {
        if (fileName === "kind.d.ts") return kindDts;
        throw new Error(`Unknown file: ${fileName}`);
      },
    );

    expect(await reader.readKindFile(ref, "kind.d.ts")).toEqual(kindDts);
    // A file the version does not have, and a version that is not published, read as absent.
    expect(await reader.readKindFile(ref, "no-such-file.d.ts")).toBeUndefined();
    expect(
      await reader.readKindFile(`${kindTestKindNpmName}@2.0.0` as BlockKindReference, "kind.d.ts"),
    ).toBeUndefined();
    // Only exact versions and plain file names.
    await expect(
      reader.readKindFile(`${kindTestKindNpmName}@^1.0.0` as BlockKindReference, "kind.d.ts"),
    ).rejects.toThrow(/exact version/);
    await expect(reader.readKindFile(ref, "../overview.json")).rejects.toThrow(/file name/);
  } finally {
    await fsp.rm(storagePath, { recursive: true, force: true });
  }
});

/** A logger that keeps the warnings. */
function warningsLogger(): { logger: MiLogger; warnings: string[] } {
  const warnings: string[] = [];
  return {
    warnings,
    logger: { info: () => {}, warn: (msg) => warnings.push(String(msg)), error: () => {} },
  };
}

/** The kind manifest of `files` for `kindTestKindNpmName@{version}`. */
async function kindManifestOf(
  files: Record<string, Buffer>,
  version = "1.0.0",
): Promise<KindManifest> {
  return KindManifest.parse({
    schema: "v1",
    kind: { name: kindTestKindNpmName, version },
    sourceHash: "0".repeat(64),
    files: await Promise.all(
      Object.entries(files).map(async ([name, bytes]) => ({
        name,
        size: bytes.length,
        sha256: await calculateSha256(bytes),
      })),
    ),
  });
}

function readerOf(files: Record<string, Buffer>) {
  return async (fileName: string) => {
    const bytes = files[fileName];
    if (bytes === undefined) throw new Error(`Unknown file: ${fileName}`);
    return bytes;
  };
}

const paramsKindDts = Buffer.from(`
type CompiledBlockKind<P> = { parse: (value: unknown) => P };
/** Numbers to sum. */
export type BlockParams = { numbers?: number[]; source?: PlRef };
export declare const kind: CompiledBlockKind<BlockParams>;
`);

describe("the params declaration of a published kind", () => {
  const ref = `${kindTestKindNpmName}@1.0.0` as BlockKindReference;
  const paramsPath = `${kindContentPrefix(kindTestKindNpmName, "1.0.0")}/params.d.ts`;

  async function withRegistry(
    body: (ctx: {
      storage: RegistryStorage;
      registry: BlockRegistryV2;
      warnings: string[];
      storageUrl: string;
    }) => Promise<void>,
  ): Promise<void> {
    const storagePath = path.resolve("tmp", randomUUID().toString());
    const storageUrl = "file://" + storagePath;
    const storage = storageByUrl(storageUrl);
    const { logger, warnings } = warningsLogger();
    try {
      await body({ storage, registry: new BlockRegistryV2(storage, logger), warnings, storageUrl });
    } finally {
      await fsp.rm(storagePath, { recursive: true, force: true });
    }
  }

  test("publishing a kind writes params.d.ts cut out of kind.d.ts", async () => {
    await withRegistry(async ({ storage, registry, warnings, storageUrl }) => {
      const files = { "kind.d.ts": paramsKindDts };
      await registry.publishKind(await kindManifestOf(files), readerOf(files));

      const expected = makeParamsDeclaration(paramsKindDts.toString(), { kind: ref }).text!;
      expect(expected).toContain("type BlockParams = { numbers?: number[]; source?: PlRef };");
      expect((await storage.getFile(paramsPath))?.toString()).toBe(expected);
      expect(warnings).toEqual([]);
      // Derived content: the manifest lists the build's files only.
      const manifest = KindManifest.parse(
        JSON.parse(
          (await storage.getFile(
            `${kindContentPrefix(kindTestKindNpmName, "1.0.0")}/manifest.json`,
          ))!.toString(),
        ),
      );
      expect(manifest.files.map((f) => f.name)).toEqual(["kind.d.ts"]);

      const reader = new RegistryV2Reader(folderReaderByUrl(storageUrl));
      expect((await reader.readKindFile(ref, "params.d.ts"))?.toString()).toBe(expected);
    });
  });

  test("a republish adds params.d.ts to a version without it and keeps a current one", async () => {
    await withRegistry(async ({ storage, registry }) => {
      const files = { "kind.d.ts": paramsKindDts };
      await registry.publishKind(await kindManifestOf(files), readerOf(files));
      // A version published before params declarations existed.
      await storage.deleteFiles(paramsPath);

      await registry.publishKind(await kindManifestOf(files), readerOf(files));
      const made = (await storage.getFile(paramsPath))?.toString();
      expect(made).toContain("export type { BlockParams };");

      // One the current generator made stays as it is.
      const current = `${made}// kept\n`;
      await storage.putFile(paramsPath, Buffer.from(current));
      await registry.publishKind(await kindManifestOf(files), readerOf(files));
      expect((await storage.getFile(paramsPath))?.toString()).toBe(current);
    });
  });

  test("a republish makes anew a params.d.ts an older generator made, or one not stamped", async () => {
    await withRegistry(async ({ storage, registry }) => {
      const files = { "kind.d.ts": paramsKindDts };
      await registry.publishKind(await kindManifestOf(files), readerOf(files));
      const expected = makeParamsDeclaration(paramsKindDts.toString(), { kind: ref }).text!;

      for (const old of [
        // Version 0: made before files were stamped.
        `// The init params of block kind ${ref}: \`BlockParams\` and the types it uses.\n` +
          "// Generated from kind.d.ts by @platforma-sdk/block-tools at publish.\n" +
          "type BlockParams = { numbers?: number[]; source?: Imported };\n",
        "// Generated by @platforma-sdk/block-tools params-contract v0: cut out of kind.d.ts.\n",
        "// written by hand, not listed in the manifest\n",
      ]) {
        await storage.putFile(paramsPath, Buffer.from(old));
        await registry.publishKind(await kindManifestOf(files), readerOf(files));
        expect((await storage.getFile(paramsPath))?.toString()).toBe(expected);
      }
    });
  });

  test("an outdated params.d.ts that the current cut refuses is removed", async () => {
    await withRegistry(async ({ storage, registry, warnings }) => {
      const kindDts = Buffer.from(`
import type { Imported } from "./elsewhere";
type CompiledBlockKind<P> = { parse: (value: unknown) => P };
export type BlockParams = { source?: Imported };
export declare const kind: CompiledBlockKind<BlockParams>;
`);
      const files = { "kind.d.ts": kindDts };
      await registry.publishKind(await kindManifestOf(files), readerOf(files));
      expect(await storage.getFile(paramsPath)).toBeUndefined();

      // What the generator before the stamp published for it: a file naming an undeclared type.
      await storage.putFile(
        paramsPath,
        Buffer.from(
          `// The init params of block kind ${ref}: \`BlockParams\` and the types it uses.\n` +
            "// Generated from kind.d.ts by @platforma-sdk/block-tools at publish.\n" +
            "type BlockParams = { source?: Imported };\nexport type { BlockParams };\n",
        ),
      );
      await registry.publishKind(await kindManifestOf(files), readerOf(files));
      expect(await storage.getFile(paramsPath)).toBeUndefined();
      expect(warnings.at(-1)).toContain("the params use types the cut leaves out: Imported");
    });
  });

  /**
   * A built kind package in a temporary folder: `package.json`, `src/`, and `dist/` with `dist`
   * files; its manifest made by `buildKindDist`, and a reader of its `dist/`.
   */
  async function builtKind(dist: Record<string, Buffer>) {
    const modulePath = path.resolve("tmp", randomUUID().toString());
    const distDir = path.join(modulePath, "dist");
    await fsp.mkdir(path.join(modulePath, "src"), { recursive: true });
    await fsp.mkdir(distDir, { recursive: true });
    await fsp.writeFile(
      path.join(modulePath, "package.json"),
      JSON.stringify({ name: kindTestKindNpmName, version: "1.0.0" }),
    );
    await fsp.writeFile(path.join(modulePath, "src", "index.ts"), "export {};\n");
    for (const [name, bytes] of Object.entries(dist))
      await fsp.writeFile(path.join(distDir, name), bytes);
    const manifest = await buildKindDist({ modulePath });
    const reader = async (fileName: string) =>
      Buffer.from(await fsp.readFile(path.join(distDir, fileName)));
    return { manifest, reader, cleanup: () => fsp.rm(modulePath, { recursive: true }) };
  }

  test("a params.d.ts the kind build ships is listed by buildKindDist and published as built", async () => {
    const shipped = Buffer.from("export interface BlockParams { own: true }\n");
    const kind = await builtKind({
      "kind.js": Buffer.from("export const kind = {};\n"),
      "kind.d.ts": paramsKindDts,
      "params.d.ts": shipped,
    });
    try {
      expect(kind.manifest.files.map((f) => f.name)).toEqual([
        "kind.js",
        "kind.d.ts",
        "params.d.ts",
      ]);
      await withRegistry(async ({ storage, registry, warnings }) => {
        await registry.publishKind(kind.manifest, kind.reader);
        expect((await storage.getFile(paramsPath))?.toString()).toBe(shipped.toString());
        expect(warnings).toEqual([]);
        // A republish never replaces it, stamped or not.
        await registry.publishKind(kind.manifest, kind.reader);
        expect((await storage.getFile(paramsPath))?.toString()).toBe(shipped.toString());
      });
    } finally {
      await kind.cleanup();
    }
  });

  test("without a shipped params.d.ts, buildKindDist lists none and the publish derives it", async () => {
    const kind = await builtKind({
      "kind.js": Buffer.from("export const kind = {};\n"),
      "kind.d.ts": paramsKindDts,
    });
    try {
      expect(kind.manifest.files.map((f) => f.name)).toEqual(["kind.js", "kind.d.ts"]);
      await withRegistry(async ({ storage, registry }) => {
        await registry.publishKind(kind.manifest, kind.reader);
        expect((await storage.getFile(paramsPath))?.toString()).toBe(
          makeParamsDeclaration(paramsKindDts.toString(), { kind: ref }).text,
        );
      });
    } finally {
      await kind.cleanup();
    }
  });

  test("a kind whose params are over the limit publishes no params.d.ts and warns", async () => {
    await withRegistry(async ({ storage, registry, warnings }) => {
      const fields = Array.from({ length: 600 }, (_, i) => `  field${i}?: "a long literal type";`);
      const kindDts = Buffer.from(`
type CompiledBlockKind<P> = { parse: (value: unknown) => P };
type BlockParams = {
${fields.join("\n")}
};
export declare const kind: CompiledBlockKind<BlockParams>;
`);
      // A params.d.ts left by an earlier publish of this version that did not finish.
      await storage.putFile(paramsPath, Buffer.from("// stale\n"));
      const files = { "kind.d.ts": kindDts };
      await registry.publishKind(await kindManifestOf(files), readerOf(files));

      expect(await storage.getFile(paramsPath)).toBeUndefined();
      expect(warnings).toEqual([
        expect.stringMatching(
          new RegExp(
            `^No params\\.d\\.ts is published for kind ${ref.replace(/\./g, "\\.")}: the ` +
              "params declaration is too large: \\d+ bytes, over the limit of 16384\\. " +
              "Readers cut the params out of kind\\.d\\.ts instead\\.$",
          ),
        ),
      ]);
      // The kind itself is published.
      expect(
        await storage.getFile(`${kindContentPrefix(kindTestKindNpmName, "1.0.0")}/manifest.json`),
      ).toBeDefined();
    });
  });
});

test("readKindFile reports an unreadable registry as a read error", async () => {
  // A registry root that is a file: every read under it fails with ENOTDIR, not ENOENT.
  const filePath = path.resolve("tmp", randomUUID().toString());
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(filePath, "not a folder");
  const reader = new RegistryV2Reader(folderReaderByUrl("file://" + filePath));
  try {
    const read = reader.readKindFile(
      `${kindTestKindNpmName}@1.0.0` as BlockKindReference,
      "kind.d.ts",
    );
    await expect(read).rejects.toBeInstanceOf(RegistryReadError);
    await expect(read).rejects.toThrow(/kindorg\/kindpkg\/1\.0\.0\/kind\.d\.ts.*ENOTDIR/);
  } finally {
    await fsp.rm(filePath, { force: true });
  }
});

test.each([
  {
    name: "test1",
    current: "1.2.3",
    available: ["1.1.2", "1.2.3", "1.2.4", "1.2.5", "1.3.4", "1.3.5", "3.4.1", "3.4.2"],
    expected: [
      { type: "patch", update: "1.2.5" },
      { type: "minor", update: "1.3.5" },
      { type: "major", update: "3.4.2" },
    ],
  },
  {
    name: "test2",
    current: "1.2.3",
    available: ["1.1.2", "1.2.3", "1.3.4", "1.3.5", "3.4.1", "3.4.2"],
    expected: [
      { type: "minor", update: "1.3.5" },
      { type: "major", update: "3.4.2" },
    ],
  },
  {
    name: "test3",
    current: "1.2.3",
    available: ["1.1.2", "1.2.3", "1.2.4", "1.2.5", "3.4.1", "3.4.2"],
    expected: [
      { type: "patch", update: "1.2.5" },
      { type: "major", update: "3.4.2" },
    ],
  },
  {
    name: "test4",
    current: "1.2.3",
    available: ["1.1.2", "1.2.3", "1.2.4", "1.3.0", "2.0.0"],
    expected: [
      { type: "patch", update: "1.2.4" },
      { type: "minor", update: "1.3.0" },
      { type: "major", update: "2.0.0" },
    ],
  },
] as { name: string; current: string; available: string[]; expected: UpdateSuggestions<string> }[])(
  "infer updates test $name",
  ({ current, available, expected }) => {
    const a = [...available];
    a.reverse();
    expect(inferUpdateSuggestions(current, a)).toStrictEqual(expected);
  },
);
