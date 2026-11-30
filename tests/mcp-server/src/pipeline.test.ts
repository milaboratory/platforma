import { test, expect } from "vitest";
import { withMcpServer } from "./with-mcp";
import { parseResult } from "./tool-call";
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

test("await_block_done waits for completion", { timeout: 60_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const { projectId } = parseResult(
      await client.callTool({ name: "create_project", arguments: { label: "Pipeline Test" } }),
    ) as { projectId: string };

    // Add enter-numbers block and set data
    const { blockId: enterId } = parseResult(
      await client.callTool({
        name: "add_block",
        arguments: {
          projectId,
          label: "Enter Numbers",
          spec: { type: "dev-v2", folder: enterNumbersBlockFolder },
        },
      }),
    ) as { blockId: string };

    parseResult(
      await client.callTool({
        name: "set_block_data",
        arguments: { projectId, blockId: enterId, update: "({ ...data, numbers: [10, 20, 30] })" },
      }),
    );

    // Run and await
    await client.callTool({ name: "run_block", arguments: { projectId, blockId: enterId } });

    const result = parseResult(
      await client.callTool({
        name: "await_block_done",
        arguments: { projectId, blockId: enterId, timeout: 30000 },
      }),
    ) as { status: string; data: unknown; outputs: unknown };

    expect(result.status).toBe("Done");
    expect(result.data).toEqual({ numbers: [10, 20, 30], labels: [], description: "" });

    // Cleanup
    await client.callTool({ name: "delete_project", arguments: { projectId } });
  });
});

test(
  "await_block_done answers at once for a block that never ran, and a short wait is not an error",
  { timeout: 60_000 },
  async () => {
    await withMcpServer(async ({ client }) => {
      const { projectId } = parseResult(
        await client.callTool({ name: "create_project", arguments: { label: "Timeout Test" } }),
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

      // Not run: nothing to wait for, a result with a note rather than an error.
      const started = Date.now();
      const notRun = parseResult(
        await client.callTool({
          name: "await_block_done",
          arguments: { projectId, blockId, timeout: 30000 },
        }),
      ) as { status: string; note: string };
      expect(Date.now() - started).toBeLessThan(10_000);
      expect(notRun.status).toBe("NotCalculated");
      expect(notRun.note).toContain("run_block");

      // A wait shorter than the run: either the run finished, or a "call again" result.
      parseResult(
        await client.callTool({
          name: "set_block_data",
          arguments: { projectId, blockId, update: "({ ...data, numbers: [1, 2] })" },
        }),
      );
      await client.callTool({ name: "run_block", arguments: { projectId, blockId } });
      const short = await client.callTool({
        name: "await_block_done",
        arguments: { projectId, blockId, timeout: 1000 },
      });
      const r = parseResult(short) as {
        status: string;
        timedOut?: boolean;
        pendingOutputs?: string[];
        runningUpstreams?: string[];
        hint?: string;
      };
      // Ran out of time: a "call again" result naming what is pending. Else the run is done.
      expect(
        r.timedOut === true
          ? {
              pendingOutputs: Array.isArray(r.pendingOutputs),
              runningUpstreams: r.runningUpstreams,
              callAgain: r.hint?.includes("Call await_block_done again"),
            }
          : { status: r.status },
      ).toEqual(
        r.timedOut === true
          ? { pendingOutputs: true, runningUpstreams: [], callAgain: true }
          : { status: "Done" },
      );

      const done = parseResult(
        await client.callTool({ name: "await_block_done", arguments: { projectId, blockId } }),
      ) as { status: string };
      expect(done.status).toBe("Done");

      await client.callTool({ name: "delete_project", arguments: { projectId } });
    });
  },
);
