import type { AuthorMarker, MiddleLayer } from "@milaboratories/pl-middle-layer";
import { Client as LegacyClient } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport as LegacyTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import path from "node:path";
import { expect, test, vi } from "vitest";
import { parseResult } from "./tool-call";
import { withMcpServer } from "./with-mcp";

// The rest of the suite talks to the server in the current protocol revision. These tests use the
// 1.x SDK, the client of the 2025 revisions, the way applications released before the current
// revision do.

const enterNumbersSpec = {
  type: "dev-v2",
  folder: path.resolve(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "etc",
    "blocks",
    "enter-numbers",
    "block",
  ),
};

/** What the tests need from a client, whichever SDK it comes from. */
type ToolCaller = {
  callTool(params: { name: string; arguments?: Record<string, unknown> }): Promise<unknown>;
};

async function call(
  client: ToolCaller,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  return parseResult(await client.callTool({ name, arguments: args }));
}

/** Connects a client of the 2025 protocol revisions to the server and closes it afterwards. */
async function withLegacyClient(
  serverUrl: string,
  cb: (client: LegacyClient, transport: LegacyTransport) => Promise<void>,
): Promise<void> {
  const client = new LegacyClient({ name: "legacy-test-client", version: "1.0.0" });
  const transport = new LegacyTransport(new URL(serverUrl));
  try {
    await client.connect(transport);
    await cb(client, transport);
  } finally {
    await client.close();
  }
}

/** How long a write may take to show in the state the middle layer reads. */
const waitForWrite = { timeout: 15_000, interval: 100 };

/** The author recorded for the last change of the block's configuration. */
async function blockAuthor(
  ml: MiddleLayer,
  projectId: string,
  blockId: string,
): Promise<AuthorMarker | undefined> {
  const projects = await ml.projectList.awaitStableValue();
  const entry = projects.find((p) => p.id === projectId);
  if (entry === undefined) throw new Error(`Project ${projectId} not found`);
  // Not the stable value: the outputs of the block keep changing while it is being prepared, and
  // the author is there as soon as the write is.
  const state = await ml.getOpenedProject(entry.id).getBlockState(blockId).getValue();
  return state.author;
}

test("a client of the 2025 revisions connects without a session", { timeout: 30_000 }, async () => {
  await withMcpServer(async ({ client, serverUrl }) => {
    await withLegacyClient(serverUrl, async (legacy, transport) => {
      expect(transport.protocolVersion).toMatch(/^2025-/);
      expect(transport.sessionId).toBeUndefined();

      expect(legacy.getServerVersion()).toMatchObject(client.getServerVersion() ?? {});
      expect(legacy.getServerVersion()).toMatchObject({ name: "pl", title: "Platforma" });
      expect(legacy.getInstructions()).toContain("open_project");
      expect(legacy.getInstructions()).toBe(client.getInstructions());

      const legacyTools = (await legacy.listTools()).tools;
      const modernTools = (await client.listTools()).tools;
      expect(legacyTools.length).toBeGreaterThan(0);
      expect(legacyTools.map((tool) => tool.name)).toEqual(modernTools.map((tool) => tool.name));
    });
  });
});

test(
  "a client of the 2025 revisions configures and runs a block",
  { timeout: 90_000 },
  async () => {
    await withMcpServer(async ({ serverUrl }) => {
      await withLegacyClient(serverUrl, async (legacy) => {
        const { projectId } = (await call(legacy, "create_project", {
          label: "Legacy client",
        })) as {
          projectId: string;
        };
        await call(legacy, "open_project", { projectId });

        const { blockId } = (await call(legacy, "add_block", {
          projectId,
          label: "Enter Numbers",
          spec: enterNumbersSpec,
          params: { numbers: [3, 1, 2] },
        })) as { blockId: string };
        expect(
          await call(legacy, "get_block_state", { projectId, blockId, transform: "data" }),
        ).toMatchObject({ numbers: [3, 1, 2] });

        await call(legacy, "set_block_data", {
          projectId,
          blockId,
          data: { numbers: [10, 20, 30] },
        });
        await call(legacy, "run_block", { projectId, blockId });

        const done = (await call(legacy, "await_block_done", {
          projectId,
          blockId,
          timeout: 60_000,
        })) as { status: string; data: unknown };
        expect(done.status).toBe("Done");
        expect(done.data).toEqual({ numbers: [10, 20, 30] });

        const outputs = (await call(legacy, "get_block_outputs", { projectId, blockId })) as {
          numbers?: unknown;
        };
        expect(outputs.numbers).toEqual([10, 20, 30]);

        await call(legacy, "close_project", { projectId });
        await call(legacy, "delete_project", { projectId });
      });
    });
  },
);

test("writes of clients of both eras carry one author id", { timeout: 60_000 }, async () => {
  await withMcpServer(async ({ client, ml, serverUrl }) => {
    await withLegacyClient(serverUrl, async (legacy) => {
      const { projectId } = (await call(client, "create_project", { label: "Author" })) as {
        projectId: string;
      };
      await call(client, "open_project", { projectId });
      const { blockId } = (await call(client, "add_block", {
        projectId,
        label: "Enter Numbers",
        spec: enterNumbersSpec,
      })) as { blockId: string };

      await call(client, "set_block_data", { projectId, blockId, data: { numbers: [1] } });
      const afterModern = await vi.waitFor(async () => {
        const author = await blockAuthor(ml, projectId, blockId);
        if (author === undefined) throw new Error("No author recorded yet");
        return author;
      }, waitForWrite);
      expect(afterModern.authorId).toMatch(/^mcp-[0-9a-f]{8}$/);

      await call(legacy, "set_block_data", { projectId, blockId, data: { numbers: [2] } });
      const afterLegacy = await vi.waitFor(async () => {
        const author = await blockAuthor(ml, projectId, blockId);
        if (
          author === undefined ||
          (author.authorId === afterModern.authorId &&
            author.localVersion === afterModern.localVersion)
        )
          throw new Error("The second write is not visible yet");
        return author;
      }, waitForWrite);

      expect(afterLegacy.authorId).toBe(afterModern.authorId);
      expect(afterLegacy.localVersion).toBeGreaterThan(afterModern.localVersion);

      await call(client, "close_project", { projectId });
      await call(client, "delete_project", { projectId });
    });
  });
});
