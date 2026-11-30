import { test, expect } from "vitest";
import { withMcpServer } from "./with-mcp";
import { expectToolError, parseResult } from "./tool-call";
import path from "node:path";

const enterNumbersBlockFolder = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "etc",
  "blocks",
  "enter-numbers",
  "block",
);

test("get_project_overview returns block info", { timeout: 30_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const { projectId } = parseResult(
      await client.callTool({ name: "create_project", arguments: { label: "State Test" } }),
    ) as { projectId: string };

    await client.callTool({
      name: "add_block",
      arguments: {
        projectId,
        label: "Enter Numbers",
        spec: { type: "dev-v2", folder: enterNumbersBlockFolder },
      },
    });

    const overview = parseResult(
      await client.callTool({ name: "get_project_overview", arguments: { projectId } }),
    ) as { label: string; blocks: { id: string; title: string; calculationStatus: string }[] };

    expect(overview.label).toBe("State Test");
    expect(overview.blocks).toHaveLength(1);
    expect(overview.blocks[0].title).toBeDefined();
    expect(overview.blocks[0].calculationStatus).toBeDefined();

    await client.callTool({ name: "delete_project", arguments: { projectId } });
  });
});

test("get_project_overview pages and picks blocks by id", { timeout: 60_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const { projectId } = parseResult(
      await client.callTool({ name: "create_project", arguments: { label: "Overview Paging" } }),
    ) as { projectId: string };
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const { blockId } = parseResult(
        await client.callTool({
          name: "add_block",
          arguments: {
            projectId,
            label: `Numbers ${i}`,
            spec: { type: "dev-v2", folder: enterNumbersBlockFolder },
            wait: false,
          },
        }),
      ) as { blockId: string };
      ids.push(blockId);
    }

    type Overview = {
      blocks: { id: string }[];
      totalBlocks: number;
      offset: number;
      hasMore: boolean;
      notFound?: string[];
    };
    const overview = async (args: Record<string, unknown>) =>
      parseResult(
        await client.callTool({
          name: "get_project_overview",
          arguments: { projectId, ...args },
        }),
      ) as Overview;

    const all = await overview({});
    expect(all).toMatchObject({ totalBlocks: 3, offset: 0, hasMore: false });
    expect(all.blocks.map((b) => b.id)).toEqual(ids);

    const page = await overview({ limit: 1, offset: 1 });
    expect(page).toMatchObject({ totalBlocks: 3, offset: 1, hasMore: true });
    expect(page.blocks.map((b) => b.id)).toEqual([ids[1]]);

    const picked = await overview({ blockIds: [ids[2], ids[0], "no-such-block"] });
    expect(picked.blocks.map((b) => b.id)).toEqual([ids[0], ids[2]]);
    expect(picked.notFound).toEqual(["no-such-block"]);

    await client.callTool({ name: "delete_project", arguments: { projectId } });
  });
});

test("set_block_data and get_block_state", { timeout: 30_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const { projectId } = parseResult(
      await client.callTool({ name: "create_project", arguments: { label: "Data Test" } }),
    ) as { projectId: string };

    const { blockId } = parseResult(
      await client.callTool({
        name: "add_block",
        arguments: {
          projectId,
          label: "Enter Numbers",
          spec: { type: "dev-v2", folder: enterNumbersBlockFolder },
        },
      }),
    ) as { blockId: string };

    // Read: the block view of a BlockModelV3 block.
    const before = parseResult(
      await client.callTool({ name: "get_block_state", arguments: { projectId, blockId } }),
    ) as { modelApiVersion: number; dataVersion: string; data: Record<string, unknown> };
    expect(before.modelApiVersion).toBe(2);
    expect(before.dataVersion).toBe("v3");
    expect(before.data).toEqual({ numbers: [], labels: [], description: "" });

    // Mutate, write whole.
    const setResult = parseResult(
      await client.callTool({
        name: "set_block_data",
        arguments: { projectId, blockId, data: { ...before.data, numbers: [10, 20, 30] } },
      }),
    ) as { ok: boolean; changes: { path: string; op: string }[] };
    expect(setResult.ok).toBe(true);
    expect(setResult.changes.map((c) => c.path)).toEqual([
      "numbers[0]",
      "numbers[1]",
      "numbers[2]",
    ]);

    const state = parseResult(
      await client.callTool({ name: "get_block_state", arguments: { projectId, blockId } }),
    ) as { data: unknown; outputs: { key: string; status: string }[] };
    expect(state.data).toEqual({ numbers: [10, 20, 30], labels: [], description: "" });
    expect(Array.isArray(state.outputs)).toBe(true);

    // The same data again is not written.
    const again = parseResult(
      await client.callTool({
        name: "set_block_data",
        arguments: { projectId, blockId, data: state.data },
      }),
    ) as { ok: boolean; unchanged?: boolean };
    expect(again).toMatchObject({ ok: true, unchanged: true });

    await client.callTool({ name: "delete_project", arguments: { projectId } });
  });
});

test(
  "set_block_data refuses a partial write unless removeKeys names the keys",
  { timeout: 30_000 },
  async () => {
    await withMcpServer(async ({ client }) => {
      const { projectId } = parseResult(
        await client.callTool({ name: "create_project", arguments: { label: "Strict Test" } }),
      ) as { projectId: string };

      const { blockId } = parseResult(
        await client.callTool({
          name: "add_block",
          arguments: {
            projectId,
            label: "Enter Numbers",
            spec: { type: "dev-v2", folder: enterNumbersBlockFolder },
          },
        }),
      ) as { blockId: string };

      const refused = expectToolError(
        await client.callTool({
          name: "set_block_data",
          arguments: { projectId, blockId, data: { numbers: [10, 20, 30] } },
        }),
      );
      expect(refused).toContain("labels");
      expect(refused).toContain("description");
      expect(refused).toContain("Nothing was changed");

      const unchanged = parseResult(
        await client.callTool({ name: "get_block_state", arguments: { projectId, blockId } }),
      ) as { data: unknown };
      expect(unchanged.data).toEqual({ numbers: [], labels: [], description: "" });

      // An update expression computes the whole value from the current one.
      parseResult(
        await client.callTool({
          name: "set_block_data",
          arguments: { projectId, blockId, update: "({ ...data, numbers: [1, 2] })" },
        }),
      );
      const updated = parseResult(
        await client.callTool({
          name: "get_block_state",
          arguments: { projectId, blockId, transform: "data" },
        }),
      );
      expect(updated).toEqual({ numbers: [1, 2], labels: [], description: "" });

      await client.callTool({ name: "delete_project", arguments: { projectId } });
    });
  },
);

test("get_project_overview carries status and model API version", { timeout: 30_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const { projectId } = parseResult(
      await client.callTool({ name: "create_project", arguments: { label: "Overview Test" } }),
    ) as { projectId: string };

    await client.callTool({
      name: "add_block",
      arguments: {
        projectId,
        label: "Enter Numbers",
        spec: { type: "dev-v2", folder: enterNumbersBlockFolder },
      },
    });

    const overview = parseResult(
      await client.callTool({ name: "get_project_overview", arguments: { projectId } }),
    ) as {
      blocks: { modelApiVersion: number; status: string; missingReference: boolean }[];
    };
    // No numbers yet: args() throws, so the block cannot run.
    expect(overview.blocks[0]).toMatchObject({
      modelApiVersion: 2,
      status: "blocked",
      missingReference: false,
    });

    await client.callTool({ name: "delete_project", arguments: { projectId } });
  });
});

test("state tools are listed", { timeout: 30_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toContain("get_project_overview");
    expect(names).toContain("get_block_state");
    expect(names).toContain("set_block_data");
  });
});

test("ten concurrent `update` writes all land", { timeout: 60_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const { projectId } = parseResult(
      await client.callTool({ name: "create_project", arguments: { label: "Concurrent" } }),
    ) as { projectId: string };
    const { blockId } = parseResult(
      await client.callTool({
        name: "add_block",
        arguments: {
          projectId,
          label: "Enter Numbers",
          spec: { type: "dev-v2", folder: enterNumbersBlockFolder },
        },
      }),
    ) as { blockId: string };

    // Each write appends the count of numbers so far: a lost write leaves a gap or a repeat.
    const writes = await Promise.all(
      Array.from({ length: 10 }, () =>
        client.callTool({
          name: "set_block_data",
          arguments: {
            projectId,
            blockId,
            update: "({ ...data, numbers: [...data.numbers, data.numbers.length] })",
            wait: false,
          },
        }),
      ),
    );
    for (const write of writes) expect(parseResult(write)).toMatchObject({ ok: true });

    const after = parseResult(
      await client.callTool({ name: "get_block_state", arguments: { projectId, blockId } }),
    ) as { data: { numbers: number[] } };
    expect(after.data.numbers).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

    await client.callTool({ name: "delete_project", arguments: { projectId } });
  });
});
