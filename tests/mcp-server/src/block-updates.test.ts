import { describe, expect, test } from "vitest";
import { BlockPackManifest } from "@milaboratories/pl-middle-layer";
import { BlockRegistryV2, storageByUrl } from "@platforma-sdk/block-tools";
import fsp from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { withMcpServer } from "./with-mcp";
import { expectToolError, parseResult } from "./tool-call";
import type { Client } from "@modelcontextprotocol/client";

/** The built block pack of the enter-numbers test block. */
const enterNumbersPack = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "etc",
  "blocks",
  "enter-numbers",
  "block",
  "block-pack",
);

/** The versions the test registry holds by default, all on the stable channel. */
const VERSIONS = ["1.0.0", "1.0.1", "1.1.0"];

/** A version the test registry holds, with feature flags changed from the built pack's. */
type TestVersion = { version: string; featureFlags?: Record<string, number | boolean> };

/**
 * Runs `cb` with a block registry served over HTTP on this machine, holding the enter-numbers
 * block pack under each of `versions` (the same files, the version and the given feature flags
 * changed in the manifest).
 */
async function withTestRegistry(
  cb: (registryUrl: string) => Promise<void>,
  versions: TestVersion[] = VERSIONS.map((version) => ({ version })),
): Promise<void> {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), `mcp-block-updates-${randomUUID()}`));
  const server = http.createServer((req, res) => {
    const relative = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    const file = path.join(root, relative);
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    fsp.readFile(file).then(
      (bytes) => res.writeHead(200).end(bytes),
      () => res.writeHead(404).end(),
    );
  });
  try {
    const manifest = BlockPackManifest.parse(
      JSON.parse(await fsp.readFile(path.join(enterNumbersPack, "manifest.json"), "utf8")),
    );
    const quiet = { info: () => {}, warn: () => {}, error: () => {} };
    const registry = new BlockRegistryV2(storageByUrl(`file://${root}`), quiet);
    for (const { version, featureFlags } of versions) {
      const id = { ...manifest.description.id, version };
      const description = {
        ...manifest.description,
        id,
        featureFlags: { ...manifest.description.featureFlags, ...featureFlags },
      };
      await registry.publishPackage(
        { ...manifest, description },
        async (name) => await fsp.readFile(path.join(enterNumbersPack, name)),
      );
      await registry.addPackageToChannel(id, "stable");
    }
    await registry.updateIfNeeded("force");

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    await cb(`http://127.0.0.1:${port}/`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fsp.rm(root, { recursive: true, force: true });
  }
}

type Candidate = {
  version: string;
  level: string;
  spec: unknown;
  compatibility: string;
  blockApi?: string;
};
type Listed = {
  blockId: string;
  label: string;
  current?: { source: string; version?: string };
  recommended?: Candidate;
  available: Candidate[];
};
type Listing = { blocks: Listed[]; total: number };
type Outcome = {
  blockId: string;
  status: string;
  reason?: string;
  from?: { version?: string };
  to?: { version?: string };
  readiness?: { status: string };
};
type Updated = { blocks: Outcome[]; done: number; failed: number; skipped: number };

async function listUpdates(client: Client, args: Record<string, unknown>): Promise<Listing> {
  return parseResult(
    await client.callTool({ name: "list_block_updates", arguments: args }),
  ) as Listing;
}

/** Lists the block's updates until `ready` holds for its entry (the update check runs in the background). */
async function awaitUpdates(
  client: Client,
  projectId: string,
  blockId: string,
  ready: (entry: Listed | undefined) => boolean,
): Promise<Listed | undefined> {
  const deadline = Date.now() + 30_000;
  for (;;) {
    const { blocks } = await listUpdates(client, { projectId, blockIds: [blockId], all: true });
    const entry = blocks[0];
    if (ready(entry)) return entry;
    if (Date.now() > deadline)
      throw new Error(`The block's updates did not come: ${JSON.stringify(entry)}`);
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

describe("block updates", () => {
  test(
    "lists the updates of a registry block and moves it up by level, then to the recommended",
    { timeout: 120_000 },
    async () => {
      await withTestRegistry(async (registryUrl) => {
        await withMcpServer(async ({ client }) => {
          const { projectId } = parseResult(
            await client.callTool({ name: "create_project", arguments: { label: "Updates" } }),
          ) as { projectId: string };
          const { blockId } = parseResult(
            await client.callTool({
              name: "add_block",
              arguments: {
                projectId,
                label: "Numbers",
                spec: {
                  type: "from-registry-v2",
                  registryUrl,
                  id: {
                    organization: "milaboratories",
                    name: "test-enter-numbers",
                    version: "1.0.0",
                  },
                },
              },
            }),
          ) as { blockId: string };

          const listed = await awaitUpdates(
            client,
            projectId,
            blockId,
            (e) => e?.recommended !== undefined,
          );
          expect(listed?.current).toMatchObject({ source: "registry", version: "1.0.0" });
          expect(listed?.recommended).toMatchObject({ version: "1.1.0", level: "minor" });
          expect(listed?.available.map((c) => `${c.level} ${c.version}`)).toEqual([
            "minor 1.1.0",
            "patch 1.0.1",
          ]);
          // 1.1.0 is the newest of the stable channel, so the registry's listing gives its flags;
          // 1.0.1 is not, so whether it runs here is not known.
          expect(listed?.available.map((c) => c.compatibility)).toEqual(["ok", "unknown"]);
          expect(listed?.available.every((c) => c.blockApi === undefined)).toBe(true);
          // Listed by default too, since it has an update.
          expect((await listUpdates(client, { projectId })).total).toBe(1);

          // A level the block does not have fails it, and nothing is changed.
          const noMajor = parseResult(
            await client.callTool({
              name: "update_blocks",
              arguments: { projectId, updates: [{ blockId, to: "major" }] },
            }),
          ) as Updated;
          expect(noMajor.blocks[0]).toMatchObject({ status: "failed" });
          expect(noMajor.blocks[0].reason).toContain("No major update");

          // The patch, with progress.
          const progress: number[] = [];
          const patched = parseResult(
            await client.callTool(
              {
                name: "update_blocks",
                arguments: { projectId, updates: [{ blockId, to: "patch" }] },
              },
              { onprogress: (p) => progress.push(p.progress) },
            ),
          ) as Updated;
          expect(patched.blocks[0]).toMatchObject({
            blockId,
            status: "done",
            from: { version: "1.0.0" },
            to: { version: "1.0.1" },
          });
          expect(patched.blocks[0].readiness).toBeDefined();
          expect(progress).toEqual([1]);

          // The update check runs again for the new version: 1.1.0 is still recommended.
          await awaitUpdates(
            client,
            projectId,
            blockId,
            (e) => e?.current?.version === "1.0.1" && e.recommended?.version === "1.1.0",
          );
          const all = parseResult(
            await client.callTool({
              name: "update_blocks",
              arguments: { projectId, all: "recommended" },
            }),
          ) as Updated;
          expect(all).toMatchObject({ done: 1, failed: 0, skipped: 0 });
          expect(all.blocks[0]).toMatchObject({
            from: { version: "1.0.1" },
            to: { version: "1.1.0" },
          });

          const after = await awaitUpdates(
            client,
            projectId,
            blockId,
            (e) => e?.current?.version === "1.1.0",
          );
          expect(after?.recommended).toBeUndefined();
          expect(after?.available).toEqual([]);
          expect((await listUpdates(client, { projectId })).total).toBe(0);

          await client.callTool({ name: "delete_project", arguments: { projectId } });
        });
      });
    },
  );

  test(
    "says which update needs a newer application and refuses it, leaving the block as it was",
    { timeout: 120_000 },
    async () => {
      /** A PFrames version far beyond any this application has. */
      const tooNew = 999_999_999;
      await withTestRegistry(
        async (registryUrl) => {
          await withMcpServer(async ({ client }) => {
            const { projectId } = parseResult(
              await client.callTool({
                name: "create_project",
                arguments: { label: "Updates too new" },
              }),
            ) as { projectId: string };
            const { blockId } = parseResult(
              await client.callTool({
                name: "add_block",
                arguments: {
                  projectId,
                  label: "Numbers",
                  spec: {
                    type: "from-registry-v2",
                    registryUrl,
                    id: {
                      organization: "milaboratories",
                      name: "test-enter-numbers",
                      version: "1.0.0",
                    },
                  },
                },
              }),
            ) as { blockId: string };

            const listed = await awaitUpdates(
              client,
              projectId,
              blockId,
              (e) => e?.recommended !== undefined,
            );
            // Still the one the middle layer recommends, saying it cannot run here.
            expect(listed?.recommended).toMatchObject({
              version: "2.0.0",
              level: "major",
              compatibility: "needs-newer-app",
            });
            // Which requirement fails is not named.
            expect(JSON.stringify(listed)).not.toContain("requiresPFramesVersion");
            expect(listed?.available.map((c) => `${c.level} ${c.compatibility}`)).toEqual([
              "major needs-newer-app",
              "patch unknown",
            ]);

            const refused = parseResult(
              await client.callTool({
                name: "update_blocks",
                arguments: { projectId, all: "recommended" },
              }),
            ) as Updated;
            expect(refused).toMatchObject({ done: 0, failed: 1 });
            expect(refused.blocks[0]).toMatchObject({ status: "failed", to: { version: "2.0.0" } });
            expect(refused.blocks[0].reason).toBe(
              "This version needs a newer version of the application; nothing was changed.",
            );
            const after = await listUpdates(client, { projectId, blockIds: [blockId] });
            expect(after.blocks[0].current).toMatchObject({ version: "1.0.0" });

            // A version whose flags are not known is applied.
            const patched = parseResult(
              await client.callTool({
                name: "update_blocks",
                arguments: { projectId, updates: [{ blockId, to: "patch" }] },
              }),
            ) as Updated;
            expect(patched.blocks[0]).toMatchObject({ status: "done", to: { version: "1.0.1" } });

            await client.callTool({ name: "delete_project", arguments: { projectId } });
          });
        },
        [
          { version: "1.0.0" },
          { version: "1.0.1" },
          { version: "2.0.0", featureFlags: { requiresPFramesVersion: tooNew } },
        ],
      );
    },
  );

  test("refuses unclear input and unknown blocks", { timeout: 30_000 }, async () => {
    await withMcpServer(async ({ client }) => {
      const { projectId } = parseResult(
        await client.callTool({ name: "create_project", arguments: { label: "Updates input" } }),
      ) as { projectId: string };
      expect(
        expectToolError(await client.callTool({ name: "update_blocks", arguments: { projectId } })),
      ).toContain("Give either `updates` or `all`");
      expect(
        expectToolError(
          await client.callTool({
            name: "update_blocks",
            arguments: { projectId, updates: [{ blockId: "nope", to: "patch" }] },
          }),
        ),
      ).toContain("is not in project");
      const none = parseResult(
        await client.callTool({
          name: "update_blocks",
          arguments: { projectId, all: "recommended" },
        }),
      ) as Updated & { note?: string };
      expect(none.blocks).toEqual([]);
      await client.callTool({ name: "delete_project", arguments: { projectId } });
    });
  });
});
