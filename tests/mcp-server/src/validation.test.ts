import { describe, expect, test } from "vitest";
import type { Client } from "@modelcontextprotocol/client";
import path from "node:path";
import { withMcpServer } from "./with-mcp";
import { expectToolError, parseResult } from "./tool-call";

const blocksFolder = path.resolve(import.meta.dirname, "..", "..", "..", "etc", "blocks");
const enterNumbers = {
  type: "dev-v2",
  folder: path.resolve(blocksFolder, "enter-numbers", "block"),
};
const sumNumbers = { type: "dev-v2", folder: path.resolve(blocksFolder, "sum-numbers", "block") };

type Readiness = {
  status: string;
  blockers: { kind: string; message: string; blockId?: string }[];
  warnings: string[];
  prerun?: string;
  prerunReason?: string;
};

type WriteResult = {
  ok: boolean;
  unchanged?: boolean;
  settled: boolean;
  waitedMs: number;
  readiness: Readiness;
  outputs: { key: string; status: string }[];
  superseded?: boolean;
  note?: string;
  pendingOutputs?: string[];
};

async function call(client: Client, name: string, args: Record<string, unknown>) {
  return parseResult(await client.callTool({ name, arguments: args }));
}

async function newProject(client: Client, label: string): Promise<string> {
  const { projectId } = (await call(client, "create_project", { label })) as { projectId: string };
  return projectId;
}

async function addBlock(
  client: Client,
  projectId: string,
  label: string,
  spec: unknown,
  extra: Record<string, unknown> = {},
) {
  return (await call(client, "add_block", { projectId, label, spec, ...extra })) as {
    blockId: string;
    readiness: Readiness;
    settled: boolean;
    outputs: { key: string; status: string }[];
  };
}

/** Writes the enter-numbers data with these numbers and returns the result of set_block_data. */
async function writeNumbers(
  client: Client,
  projectId: string,
  blockId: string,
  numbers: number[],
  extra: Record<string, unknown> = {},
): Promise<WriteResult> {
  return (await call(client, "set_block_data", {
    projectId,
    blockId,
    update: `({ ...data, numbers: ${JSON.stringify(numbers)} })`,
    ...extra,
  })) as WriteResult;
}

/** The pre-run args the block's staging was rendered with, read from its `prerunArgsJson` output. */
async function prerunArgs(client: Client, projectId: string, blockId: string) {
  return await call(client, "get_block_state", {
    projectId,
    blockId,
    transform: "outputs.prerunArgsJson?.value",
  });
}

describe("readiness", () => {
  test(
    "enter-numbers: blocked by its own message, ready after a valid write",
    { timeout: 60_000 },
    async () => {
      await withMcpServer(async ({ client }) => {
        const projectId = await newProject(client, "Readiness");
        const added = await addBlock(client, projectId, "Numbers", enterNumbers);
        expect(added.readiness.status).toBe("blocked");
        expect(added.readiness.blockers).toEqual([
          { kind: "args", message: expect.stringContaining("Numbers are required!") },
        ]);
        expect(added.readiness.prerun).toBe("staged");

        const state = (await call(client, "get_block_state", {
          projectId,
          blockId: added.blockId,
        })) as { readiness: Readiness; outputsSettled: boolean };
        expect(state.readiness).toEqual(added.readiness);
        expect(typeof state.outputsSettled).toBe("boolean");

        const written = await writeNumbers(client, projectId, added.blockId, [1, 2]);
        expect(written.readiness).toMatchObject({
          status: "ready",
          blockers: [],
          prerun: "staged",
        });
        expect(written.note).toBeUndefined();

        await call(client, "delete_project", { projectId });
      });
    },
  );

  test(
    "sum-numbers: a missing reference and a block above that cannot run are blockers",
    { timeout: 60_000 },
    async () => {
      await withMcpServer(async ({ client }) => {
        const projectId = await newProject(client, "References");
        const numbers = await addBlock(client, projectId, "Numbers", enterNumbers);
        const sum = await addBlock(client, projectId, "Sum", sumNumbers);
        expect(sum.readiness.blockers).toEqual([
          { kind: "args", message: expect.stringContaining("Sources are required") },
        ]);

        const set = async (sources: unknown[]) =>
          (await call(client, "set_block_data", {
            projectId,
            blockId: sum.blockId,
            data: { sources },
          })) as WriteResult;

        const unknown = await set([{ __isRef: true, blockId: "no-such-block", name: "numbers" }]);
        expect(unknown.readiness.status).toBe("blocked");
        expect(unknown.readiness.blockers).toContainEqual({
          kind: "missing-reference",
          blockId: "no-such-block",
          message: expect.stringContaining("not in the project"),
        });

        // Enter-numbers has no numbers: it cannot run, so neither can the block reading it.
        const fromAbove = await set([{ __isRef: true, blockId: numbers.blockId, name: "numbers" }]);
        expect(fromAbove.readiness.status).toBe("blocked");
        expect(fromAbove.readiness.blockers).toEqual([
          { kind: "upstream", blockId: numbers.blockId, message: expect.stringContaining("above") },
        ]);

        // A block below is not readable: move the numbers below the sum.
        await call(client, "reorder_blocks", {
          projectId,
          blockIds: [sum.blockId, numbers.blockId],
        });
        const state = (await call(client, "get_block_state", {
          projectId,
          blockId: sum.blockId,
        })) as { readiness: Readiness };
        expect(state.readiness.blockers).toContainEqual({
          kind: "missing-reference",
          blockId: numbers.blockId,
          message: expect.stringContaining("not above"),
        });

        await call(client, "delete_project", { projectId });
      });
    },
  );
});

describe("settling", () => {
  test(
    "a write settles the pre-run outputs of a block that never ran, without run_block",
    { timeout: 60_000 },
    async () => {
      await withMcpServer(async ({ client }) => {
        const projectId = await newProject(client, "Settle");
        const { blockId } = await addBlock(client, projectId, "Numbers", enterNumbers);

        const written = await writeNumbers(client, projectId, blockId, [1, 2, 3, 4]);
        expect(written.settled).toBe(true);
        expect(written.outputs.find((o) => o.key === "prerunArgsJson")?.status).toBe("ok");
        expect(await prerunArgs(client, projectId, blockId)).toEqual({ evenNumbers: [2, 4] });

        const overview = (await call(client, "get_project_overview", { projectId })) as {
          blocks: { id: string; calculationStatus: string }[];
        };
        expect(overview.blocks[0].calculationStatus).toBe("NotCalculated");

        // The same data again is skipped and still waits without a write to look for.
        const again = await writeNumbers(client, projectId, blockId, [1, 2, 3, 4]);
        expect(again).toMatchObject({ unchanged: true, settled: true });

        await call(client, "delete_project", { projectId });
      });
    },
  );

  test(
    "two writes in a row: the second result never shows the first write",
    { timeout: 240_000 },
    async () => {
      await withMcpServer(async ({ client }) => {
        const projectId = await newProject(client, "Two writes");
        const { blockId } = await addBlock(client, projectId, "Numbers", enterNumbers);

        for (let i = 0; i < 20; i++) {
          const first = [2 * i, 2 * i + 1];
          const second = [2 * i + 2, 2 * i + 3, 2 * i + 4];
          await writeNumbers(client, projectId, blockId, first, { wait: false });
          const result = await writeNumbers(client, projectId, blockId, second);
          expect(result.settled, `iteration ${i}`).toBe(true);
          expect(await prerunArgs(client, projectId, blockId), `iteration ${i}`).toEqual({
            // The block sorts with the default (string) order, as `toSorted()` does.
            evenNumbers: [...second].sort().filter((n) => n % 2 === 0),
          });
        }

        await call(client, "delete_project", { projectId });
      });
    },
  );

  test("add_block with wait settles the new block's outputs", { timeout: 60_000 }, async () => {
    await withMcpServer(async ({ client }) => {
      const projectId = await newProject(client, "Add and wait");
      const added = await addBlock(client, projectId, "Numbers", enterNumbers, {
        wait: true,
        params: { numbers: [6, 7, 8] },
      });
      expect(added.settled).toBe(true);
      expect(added.readiness.status).toBe("ready");
      expect(await prerunArgs(client, projectId, added.blockId)).toEqual({ evenNumbers: [6, 8] });

      await call(client, "delete_project", { projectId });
    });
  });
});

describe("await_block_done", () => {
  test(
    "a block that never ran, and a block in limbo, are answers with a note, not errors",
    { timeout: 180_000 },
    async () => {
      await withMcpServer(async ({ client }) => {
        const projectId = await newProject(client, "Limbo");
        const numbers = await addBlock(client, projectId, "Numbers", enterNumbers);
        await writeNumbers(client, projectId, numbers.blockId, [1, 2]);
        const sum = await addBlock(client, projectId, "Sum", sumNumbers);
        await call(client, "set_block_data", {
          projectId,
          blockId: sum.blockId,
          data: { sources: [{ __isRef: true, blockId: numbers.blockId, name: "numbers" }] },
        });

        const notRun = (await call(client, "await_block_done", {
          projectId,
          blockId: sum.blockId,
        })) as { status: string; note: string; readiness: Readiness };
        expect(notRun.status).toBe("NotCalculated");
        expect(notRun.note).toContain("run_block");
        expect(notRun.readiness.status).toBe("ready");

        await call(client, "run_block", { projectId, blockId: sum.blockId });
        const done = (await call(client, "await_block_done", {
          projectId,
          blockId: sum.blockId,
          timeout: 120_000,
        })) as { status: string; readiness: Readiness };
        expect(done.status).toBe("Done");
        expect(done.readiness.status).toBe("up-to-date");

        // A run of the block above moves the settled block below it to limbo.
        await writeNumbers(client, projectId, numbers.blockId, [3, 4]);
        await call(client, "run_block", { projectId, blockId: numbers.blockId });
        const limbo = (await call(client, "await_block_done", {
          projectId,
          blockId: sum.blockId,
        })) as { status: string; note: string };
        expect(limbo.status).toBe("Limbo");
        expect(limbo.note).toContain("was run again");

        await call(client, "delete_project", { projectId });
      });
    },
  );
});

describe("an unknown block id", () => {
  test(
    "is an error result naming the block and pointing to get_project_overview",
    { timeout: 60_000 },
    async () => {
      await withMcpServer(async ({ client }) => {
        const projectId = await newProject(client, "Unknown");
        const { blockId } = await addBlock(client, projectId, "Numbers", enterNumbers);
        const missing = "no-such-block";

        const calls: [string, Record<string, unknown>][] = [
          ["get_block_state", { blockId: missing }],
          ["set_block_data", { blockId: missing, data: {} }],
          ["get_block_outputs", { blockId: missing }],
          ["get_block_logs", { blockId: missing }],
          ["get_block_params", { blockId: missing }],
          ["get_block_action_context", { blockId: missing }],
          ["await_block_done", { blockId: missing, timeout: 1000 }],
          ["run_block", { blockId: missing }],
          ["stop_block", { blockId: missing }],
          ["remove_block", { blockId: missing }],
          ["update_block", { blockId: missing, spec: enterNumbers }],
          ["reorder_blocks", { blockIds: [blockId, missing] }],
          ["add_block", { label: "X", spec: enterNumbers, before: missing }],
        ];
        for (const [name, args] of calls) {
          const text = expectToolError(
            await client.callTool({ name, arguments: { projectId, ...args } }),
          );
          expect({ name, text }).toEqual({
            name,
            text: expect.stringMatching(/no-such-block[\s\S]*get_project_overview/),
          });
        }

        // Nothing was added by the refused add_block.
        const overview = (await call(client, "get_project_overview", { projectId })) as {
          blocks: unknown[];
        };
        expect(overview.blocks).toHaveLength(1);

        await call(client, "delete_project", { projectId });
      });
    },
  );
});
