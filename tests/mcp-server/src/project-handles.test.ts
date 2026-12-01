import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { MiddleLayer, ProjectHolder, ProjectId } from "@milaboratories/pl-middle-layer";
import { asProjectHolder, Project } from "@milaboratories/pl-middle-layer";
import { PlMcpServer } from "@milaboratories/pl-mcp-server";
import type { McpSecret } from "@milaboratories/pl-mcp-server";
import { describe, expect, test, vi } from "vitest";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { withMcpServer } from "./with-mcp";
import { expectToolError, parseResult } from "./tool-call";
import { countWriteTx, onceAfterWriteTx } from "./write-tx-hooks";

/**
 * The agent works on projects without opening or closing them, and the application holding or
 * letting go of the same project does not disturb it. Each test is one of the failures found in
 * the reliability diagnosis of 2026-11-30 (probe numbers in the titles), turned into what must
 * happen instead.
 */

const blocksFolder = path.resolve(import.meta.dirname, "..", "..", "..", "etc", "blocks");
const enterNumbers = {
  type: "dev-v2",
  folder: path.resolve(blocksFolder, "enter-numbers", "block"),
} as const;
const tableTest = {
  type: "dev-v2",
  folder: path.resolve(blocksFolder, "table-test", "block"),
} as const;

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<unknown> {
  return parseResult(await client.callTool({ name, arguments: args }));
}

async function newProject(client: Client, label: string): Promise<ProjectId> {
  const { projectId } = (await call(client, "create_project", { label })) as {
    projectId: ProjectId;
  };
  return projectId;
}

async function addBlock(
  client: Client,
  projectId: string,
  spec: Record<string, unknown>,
): Promise<string> {
  const { blockId } = (await call(client, "add_block", { projectId, label: "Block", spec })) as {
    blockId: string;
  };
  return blockId;
}

async function blockIds(client: Client, projectId: string): Promise<string[]> {
  const overview = (await call(client, "get_project_overview", { projectId })) as {
    blocks: { id: string }[];
  };
  return overview.blocks.map((b) => b.id);
}

/** The holder the tests take a hold under, standing in for the application. */
const DESKTOP = asProjectHolder("desktop");

/** The holders of the project other than test stand-ins, i.e. the MCP server's. */
function mcpHolders(ml: MiddleLayer, id: ProjectId): ProjectHolder[] {
  return ml.projectHolders(id).filter((holder) => holder.startsWith("mcp:"));
}

/**
 * A short idle time, for the tests that need the server to hold nothing between calls: the hold a
 * call keeps would otherwise hide whether the next call takes one of its own.
 */
const SHORT_IDLE_MS = 1_000;

/** Waits until the server holds nothing on the project: the hold it kept after its last call is gone. */
async function untilServerLetsGo(ml: MiddleLayer, id: ProjectId): Promise<void> {
  await vi.waitFor(() => expect(mcpHolders(ml, id)).toEqual([]), {
    timeout: SHORT_IDLE_MS * 10,
    interval: 100,
  });
}

/**
 * Runs `tool` while a stand-in for the application's tab holds the project, and lets the tab go
 * right after the transaction `txName` commits: what the desktop does when the user closes the tab.
 * The server holds nothing on the project when `tool` starts, so what keeps the project loaded
 * after the tab goes is the hold of the call itself.
 */
async function withTabClosedAfterCommit<T>(
  ml: MiddleLayer,
  id: ProjectId,
  txName: string,
  tool: () => Promise<T>,
): Promise<T> {
  const tab = await ml.acquireProject(id, DESKTOP);
  await untilServerLetsGo(ml, id);
  let heldByCall: string[] = [];
  const hook = onceAfterWriteTx(ml.pl, `ProjectAction: ${txName}`, async () => {
    await tab.release();
    heldByCall = mcpHolders(ml, id);
  });
  try {
    const result = await tool();
    expect(hook.fired()).toBe(true);
    expect(tab.ended).toBe(true);
    expect(heldByCall).toHaveLength(1);
    return result;
  } finally {
    hook.restore();
    await tab.release();
  }
}

/** A PTable as `get_block_outputs` summarizes it. */
type TableSummary = { handle: string; rows: number };

/** Finds the first PTable that `get_block_outputs` resolved. */
function firstTable(value: unknown): TableSummary | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  if ("_type" in value && value._type === "PTable" && "handle" in value && "rows" in value) {
    const { handle, rows } = value;
    return typeof handle === "string" && typeof rows === "number" ? { handle, rows } : undefined;
  }
  for (const nested of Object.values(value)) {
    const found = firstTable(nested);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Reads the first rows of a table through `query_table`; the table must be smaller than a page. */
async function rowCountOf(client: Client, table: TableSummary): Promise<number> {
  const { rowCount } = (await call(client, "query_table", { pTableHandle: table.handle })) as {
    rowCount: number;
  };
  return rowCount;
}

describe("project handles", () => {
  test(
    "T-M1 (probe 1): writes answer ok when the application lets go of the project after the commit",
    { timeout: 120_000 },
    async () => {
      await withMcpServer(
        async ({ client, ml }) => {
          const projectId = await newProject(client, "Tab closed under writes");

          const blockId = await withTabClosedAfterCommit(ml, projectId, "addBlock", () =>
            addBlock(client, projectId, enterNumbers),
          );
          expect(await blockIds(client, projectId)).toEqual([blockId]);

          await withTabClosedAfterCommit(ml, projectId, "mutateBlockStorage", () =>
            call(client, "set_block_data", {
              projectId,
              blockId,
              update: "({ ...data, numbers: [1, 2, 3] })",
            }),
          );
          expect(
            await call(client, "get_block_state", { projectId, blockId, transform: "data" }),
          ).toEqual({ numbers: [1, 2, 3], labels: [], description: "" });

          await withTabClosedAfterCommit(ml, projectId, "runBlock", () =>
            call(client, "run_block", { projectId, blockId }),
          );
          await withTabClosedAfterCommit(ml, projectId, "deleteBlock", () =>
            call(client, "remove_block", { projectId, blockId }),
          );
          expect(await blockIds(client, projectId)).toEqual([]);
        },
        { projectIdleReleaseMs: SHORT_IDLE_MS },
      );
    },
  );

  test("T-M2 (probe 1b): there is nothing to open or close", { timeout: 30_000 }, async () => {
    await withMcpServer(async ({ client }) => {
      const names = (await client.listTools()).tools.map((tool) => tool.name);
      expect(names).not.toContain("open_project");
      expect(names).not.toContain("close_project");
    });
  });

  test(
    "T-M3 (probe 2): concurrent first calls load the project once",
    { timeout: 60_000 },
    async () => {
      await withMcpServer(async ({ client, ml }) => {
        const projectId = await newProject(client, "Concurrent first calls");
        expect(ml.isProjectOpened(projectId)).toBe(false);

        const txs = countWriteTx(ml.pl);
        try {
          const overviews = await Promise.all(
            Array.from({ length: 8 }, () => call(client, "get_project_overview", { projectId })),
          );
          for (const overview of overviews)
            expect(overview).toMatchObject({ label: "Concurrent first calls", blocks: [] });
          expect(txs.count("ProjectAction: init")).toBe(1);
        } finally {
          txs.restore();
        }
        expect(mcpHolders(ml, projectId)).toHaveLength(1);
        expect(ml.projectHolders(projectId)).toHaveLength(1);
      });
    },
  );

  test(
    "T-M4 (probe 3): delete_project unloads the project, and is refused while someone else holds it",
    { timeout: 60_000 },
    async () => {
      await withMcpServer(async ({ client, ml }) => {
        const loaded = await newProject(client, "Loaded by the agent");
        await call(client, "get_project_overview", { projectId: loaded });
        expect(ml.isProjectOpened(loaded)).toBe(true);
        expect(await call(client, "delete_project", { projectId: loaded })).toEqual({ ok: true });
        expect(ml.isProjectOpened(loaded)).toBe(false);
        expect(
          expectToolError(
            await client.callTool({
              name: "get_project_overview",
              arguments: { projectId: loaded },
            }),
          ),
        ).toBe(`Project ${loaded} not found`);

        const inUse = await newProject(client, "Open in the application");
        await call(client, "get_project_overview", { projectId: inUse });
        const tab = await ml.acquireProject(inUse, DESKTOP);
        try {
          const refusal = expectToolError(
            await client.callTool({ name: "delete_project", arguments: { projectId: inUse } }),
          );
          expect(refusal).toBe(
            `Project ${inUse} was not deleted: it is still in use by another agent or by the ` +
              "user in the application.",
          );
          const { projects: listed } = (await call(client, "list_projects", {})) as {
            projects: { projectId: string }[];
          };
          expect(listed.map((p) => p.projectId)).toContain(inUse);
          // The refusal took nothing from the application.
          expect(tab.ended).toBe(false);
        } finally {
          await tab.release();
        }
        expect(await call(client, "delete_project", { projectId: inUse })).toEqual({ ok: true });
      });
    },
  );

  test(
    "T-M5 (probe 13): await_block_done is not disturbed by the application letting go",
    { timeout: 120_000 },
    async () => {
      await withMcpServer(
        async ({ client, ml }) => {
          const projectId = await newProject(client, "Await while the tab closes");
          const blockId = await addBlock(client, projectId, tableTest);

          // The application runs the block; the server holds nothing when the wait starts.
          const tab = await ml.acquireProject(projectId, DESKTOP);
          await untilServerLetsGo(ml, projectId);
          await tab.project.runBlock(blockId);
          let settled = false;
          const waiting = call(client, "await_block_done", {
            projectId,
            blockId,
            timeout: 120_000,
          }).finally(() => {
            settled = true;
          });
          await vi.waitFor(() => expect(mcpHolders(ml, projectId)).toHaveLength(1), {
            timeout: 10_000,
            interval: 20,
          });
          await tab.release();
          // Only the hold of the running wait keeps the project loaded.
          expect(settled).toBe(false);
          expect(ml.isProjectOpened(projectId)).toBe(true);

          expect(await waiting).toMatchObject({ status: "Done" });
        },
        { projectIdleReleaseMs: SHORT_IDLE_MS },
      );
    },
  );

  test(
    "T-M6: the agent builds, runs and reads a project without opening it",
    { timeout: 180_000 },
    async () => {
      await withMcpServer(async ({ client }) => {
        const projectId = await newProject(client, "Never opened");
        const blockId = await addBlock(client, projectId, tableTest);
        const data = (await call(client, "get_block_state", {
          projectId,
          blockId,
          transform: "data",
        })) as Record<string, unknown>;
        await call(client, "set_block_data", {
          projectId,
          blockId,
          data: { ...data, label: "Renamed table" },
        });
        await call(client, "run_block", { projectId, blockId });
        expect(
          await call(client, "await_block_done", { projectId, blockId, timeout: 120_000 }),
        ).toMatchObject({ status: "Done" });

        const table = firstTable(await call(client, "get_block_outputs", { projectId, blockId }));
        if (table === undefined) throw new Error("get_block_outputs resolved no table");
        expect(table.rows).toBeGreaterThan(0);
        expect(await rowCountOf(client, table)).toBe(table.rows);
      });
    },
  );

  test(
    "T-M7: the first call on a project nobody has loaded sees all its blocks",
    { timeout: 120_000 },
    async () => {
      await withMcpServer(async ({ client, ml }) => {
        // Made by the application, not through MCP.
        const projectId = await ml.createProject({ label: "Made in the application" });
        await ml.openProject(projectId);
        const project = ml.getOpenedProject(projectId);
        const first = await project.addBlock("First", enterNumbers);
        const second = await project.addBlock("Second", enterNumbers);
        const before = (await project.overview.awaitStableValue()).lastModified.toISOString();
        await ml.closeProject(projectId);
        expect(ml.isProjectOpened(projectId)).toBe(false);

        const lastModified = async () => {
          const { projects: listed } = (await call(client, "list_projects", {})) as {
            projects: { projectId: string; lastModified: string }[];
          };
          return listed.find((p) => p.projectId === projectId)?.lastModified;
        };
        // The list follows the backend with a delay; it has to show the last write first.
        await vi.waitFor(async () => expect(await lastModified()).toBe(before), {
          timeout: 15_000,
          interval: 250,
        });

        const startedAt = performance.now();
        expect(await blockIds(client, projectId)).toEqual([first, second]);
        const coldMs = performance.now() - startedAt;
        const warmStartedAt = performance.now();
        await blockIds(client, projectId);
        const warmMs = performance.now() - warmStartedAt;
        console.log(
          `first get_project_overview on an unloaded project: ${coldMs.toFixed(0)} ms; ` +
            `the next one: ${warmMs.toFixed(0)} ms`,
        );

        // Reading a project must not move it in the user's project list. Two maintenance passes.
        await sleep(5_000);
        expect(await lastModified()).toBe(before);
      });
    },
  );

  test(
    "T-M8: an idle project is let go, and the next call loads it again",
    { timeout: 180_000 },
    async () => {
      const IDLE_MS = 5_000;
      await withMcpServer(
        async ({ client, ml, log }) => {
          const projectId = await newProject(client, "Idle");
          const blockId = await addBlock(client, projectId, tableTest);
          await call(client, "run_block", { projectId, blockId });
          await call(client, "await_block_done", { projectId, blockId, timeout: 120_000 });
          const table = firstTable(await call(client, "get_block_outputs", { projectId, blockId }));
          if (table === undefined) throw new Error("get_block_outputs resolved no table");

          // A table read counts as a call on the project: it restarts the idle time.
          await sleep(IDLE_MS * 0.6);
          expect(await rowCountOf(client, table)).toBe(table.rows);
          await sleep(IDLE_MS * 0.6);
          expect(ml.isProjectOpened(projectId)).toBe(true);

          await vi.waitFor(() => expect(ml.isProjectOpened(projectId)).toBe(false), {
            timeout: IDLE_MS * 2,
            interval: 100,
          });
          expect(log.map((line) => line.text)).toContainEqual(
            expect.stringMatching(
              new RegExp(`^mcp-project-release .*project=${projectId} reason=idle$`),
            ),
          );

          // A table handle dies with the project: the tool says where to get a new one.
          const stale = expectToolError(
            await client.callTool({
              name: "query_table",
              arguments: { pTableHandle: table.handle },
            }),
          );
          expect(stale).toContain("get_block_outputs");

          // So does a handle no call returned: the driver does not know it either.
          const unknown = expectToolError(
            await client.callTool({
              name: "query_table",
              arguments: { pTableHandle: "f".repeat(64) },
            }),
          );
          expect(unknown).toContain(`PTable handle ${"f".repeat(64)} is not valid`);

          expect(await blockIds(client, projectId)).toEqual([blockId]);
          expect(ml.isProjectOpened(projectId)).toBe(true);
          const fresh = firstTable(await call(client, "get_block_outputs", { projectId, blockId }));
          if (fresh === undefined) throw new Error("get_block_outputs resolved no table");
          expect(await rowCountOf(client, fresh)).toBe(table.rows);
        },
        { projectIdleReleaseMs: IDLE_MS },
      );
    },
  );

  test(
    "T-M13: a table two projects return stays readable when one of them is deleted",
    { timeout: 240_000 },
    async () => {
      await withMcpServer(async ({ client }) => {
        /** Builds and runs a table-test project; its table as `get_block_outputs` returns it. */
        const tableOf = async (label: string) => {
          const projectId = await newProject(client, label);
          const blockId = await addBlock(client, projectId, tableTest);
          await call(client, "run_block", { projectId, blockId });
          expect(
            await call(client, "await_block_done", { projectId, blockId, timeout: 120_000 }),
          ).toMatchObject({ status: "Done" });
          const table = firstTable(await call(client, "get_block_outputs", { projectId, blockId }));
          if (table === undefined) throw new Error("get_block_outputs resolved no table");
          return { projectId, table };
        };
        const kept = await tableOf("Keeps the table");
        const deleted = await tableOf("Deleted with the same table");
        // Handles name what a table holds: the same block with the same data, the same handle.
        expect(deleted.table.handle).toBe(kept.table.handle);

        expect(await call(client, "delete_project", { projectId: deleted.projectId })).toEqual({
          ok: true,
        });
        expect(await rowCountOf(client, kept.table)).toBe(kept.table.rows);
      });
    },
  );

  test(
    "T-M14: a handle the server forgot is read while its project stays loaded",
    { timeout: 180_000 },
    async () => {
      await withMcpServer(async ({ client, ml, server }) => {
        const projectId = await newProject(client, "Forgotten handle");
        const blockId = await addBlock(client, projectId, tableTest);
        await call(client, "run_block", { projectId, blockId });
        await call(client, "await_block_done", { projectId, blockId, timeout: 120_000 });
        const table = firstTable(await call(client, "get_block_outputs", { projectId, blockId }));
        if (table === undefined) throw new Error("get_block_outputs resolved no table");

        const tab = await ml.acquireProject(projectId, DESKTOP);
        try {
          // A new middle layer forgets every handle and gives back every hold; the tab keeps the
          // project, and with it the table, loaded.
          server.setMiddleLayer(undefined);
          server.setMiddleLayer(ml);
          await untilServerLetsGo(ml, projectId);

          expect(await rowCountOf(client, table)).toBe(table.rows);
          // With no owner known the read held nothing: the driver alone answered.
          expect(mcpHolders(ml, projectId)).toEqual([]);
        } finally {
          await tab.release();
        }
      });
    },
  );

  test(
    "T-M9: delete_project is refused while another MCP server holds the project",
    { timeout: 60_000 },
    async () => {
      await withMcpServer(async ({ client, ml }) => {
        const projectId = await newProject(client, "Held by another agent");
        await call(client, "get_project_overview", { projectId });

        const other = new PlMcpServer({
          middleLayer: ml,
          port: 0,
          secret: randomUUID().replace(/-/g, "") as McpSecret,
        });
        await other.start();
        const otherClient = new Client({ name: "other-agent", version: "1.0.0" });
        try {
          await otherClient.connect(new StreamableHTTPClientTransport(new URL(other.url)));
          await call(otherClient, "get_project_overview", { projectId });
          expect(mcpHolders(ml, projectId)).toHaveLength(2);

          const refusal = expectToolError(
            await client.callTool({ name: "delete_project", arguments: { projectId } }),
          );
          expect(refusal).toBe(
            `Project ${projectId} was not deleted: it is still in use by another agent or by the ` +
              "user in the application.",
          );
          expect(mcpHolders(ml, projectId)).toHaveLength(2);
        } finally {
          await otherClient.close();
          await other.stop();
        }
        // The other server let go when it stopped.
        expect(await call(client, "delete_project", { projectId })).toEqual({ ok: true });
      });
    },
  );

  test(
    "T-M10: delete_project writes no snapshot of the project it deletes",
    { timeout: 60_000 },
    async () => {
      await withMcpServer(async ({ client, ml }) => {
        const projectId = await newProject(client, "Deleted while kept");
        await addBlock(client, projectId, enterNumbers);
        expect(mcpHolders(ml, projectId)).toHaveLength(1);

        const snapshots = vi.spyOn(Project.prototype, "snapshotOnClose");
        try {
          expect(await call(client, "delete_project", { projectId })).toEqual({ ok: true });
          expect(ml.isProjectOpened(projectId)).toBe(false);
          expect(snapshots).not.toHaveBeenCalled();
        } finally {
          snapshots.mockRestore();
        }
      });
    },
  );

  test(
    "T-M11: a call running when the server changes middle layer keeps no hold",
    { timeout: 60_000 },
    async () => {
      await withMcpServer(async ({ client, ml, server }) => {
        const projectId = await newProject(client, "Middle layer changed during a call");
        const swap = onceAfterWriteTx(ml.pl, "ProjectAction: addBlock", async () => {
          server.setMiddleLayer(undefined);
          server.setMiddleLayer(ml);
        });
        try {
          await addBlock(client, projectId, enterNumbers);
        } finally {
          swap.restore();
        }
        expect(swap.fired()).toBe(true);
        expect(mcpHolders(ml, projectId)).toEqual([]);
        expect(ml.isProjectOpened(projectId)).toBe(false);
      });
    },
  );

  test(
    "T-M12: a call running when the server stops keeps no hold",
    { timeout: 60_000 },
    async () => {
      await withMcpServer(async ({ client, ml, server }) => {
        const projectId = await newProject(client, "Server stopped during a call");
        const stop = onceAfterWriteTx(ml.pl, "ProjectAction: addBlock", async () => {
          void server.stop();
        });
        try {
          // The connection is closed under the call, and the client never hears back: the call is
          // not awaited. Its hold must be given back when it ends, not kept.
          const lost = client.callTool({
            name: "add_block",
            arguments: { projectId, label: "Block", spec: enterNumbers },
          });
          lost.catch(() => {});
          await vi.waitFor(() => expect(stop.fired()).toBe(true), { timeout: 10_000 });
          await vi.waitFor(() => expect(ml.isProjectOpened(projectId)).toBe(false), {
            timeout: 10_000,
            interval: 100,
          });
        } finally {
          stop.restore();
        }
        expect(mcpHolders(ml, projectId)).toEqual([]);
      });
    },
  );
});
