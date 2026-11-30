import { test, expect } from "vitest";
import { withMcpServer } from "./with-mcp";
import { expectToolError, parseResult } from "./tool-call";
import path from "node:path";

const modelTestBlockFolder = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "etc",
  "blocks",
  "model-test",
  "block",
);

type PluginView = { name: string; dataVersion: string; data: unknown };

test("plugin data is read and written by its handle", { timeout: 60_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const { projectId } = parseResult(
      await client.callTool({ name: "create_project", arguments: { label: "Plugin Test" } }),
    ) as { projectId: string };

    const { blockId } = parseResult(
      await client.callTool({
        name: "add_block",
        arguments: {
          projectId,
          label: "Model Test",
          spec: { type: "dev-v2", folder: modelTestBlockFolder },
        },
      }),
    ) as { blockId: string };

    const before = parseResult(
      await client.callTool({ name: "get_block_state", arguments: { projectId, blockId } }),
    ) as { plugins: Record<string, PluginView>; data: Record<string, unknown> };
    expect(before.plugins.counter).toEqual({
      name: "counterPlugin",
      dataVersion: "v1",
      data: { count: 10 },
    });

    const written = parseResult(
      await client.callTool({
        name: "set_block_data",
        arguments: {
          projectId,
          blockId,
          pluginId: "counter",
          data: { ...(before.plugins.counter.data as object), count: 11 },
        },
      }),
    ) as { ok: boolean; changes: { path: string }[] };
    expect(written.ok).toBe(true);
    expect(written.changes).toEqual([{ path: "count", op: "replace", from: 10, to: 11 }]);

    const after = parseResult(
      await client.callTool({ name: "get_block_state", arguments: { projectId, blockId } }),
    ) as { plugins: Record<string, PluginView>; data: Record<string, unknown> };
    expect(after.plugins.counter.data).toEqual({ count: 11 });
    // The block's own data is not touched by a plugin write.
    expect(after.data).toEqual(before.data);

    // An unknown handle is refused, and no plugin entry is created for it.
    const refused = expectToolError(
      await client.callTool({
        name: "set_block_data",
        arguments: { projectId, blockId, pluginId: "nope", data: { count: 1 } },
      }),
    );
    expect(refused).toContain('no plugin "nope"');
    expect(refused).toContain("counter");
    const plugins = parseResult(
      await client.callTool({
        name: "get_block_state",
        arguments: { projectId, blockId, transform: "Object.keys(plugins)" },
      }),
    );
    expect(plugins).toEqual(["counter"]);

    await client.callTool({ name: "delete_project", arguments: { projectId } });
  });
});
