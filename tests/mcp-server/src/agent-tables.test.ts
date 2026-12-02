import path from "node:path";
import type { Client } from "@modelcontextprotocol/client";
import { expect, test } from "vitest";
import { expectToolError, parseResult } from "./tool-call";
import { withMcpServer } from "./with-mcp";

function blockFolder(name: string): string {
  return path.resolve(import.meta.dirname, "..", "..", "..", "etc", "blocks", name, "block");
}

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<any> {
  return parseResult(await client.callTool({ name, arguments: args }));
}

async function callError(client: Client, name: string, args: Record<string, unknown>) {
  return expectToolError(await client.callTool({ name, arguments: args }));
}

type PoolEntry = {
  columnId: string;
  ref?: { name: string };
  path?: string[];
  name: string;
  producedBy: { blockId: string };
};

test(
  "a table of pool columns: built with a filter and a sort, read, dropped",
  { timeout: 240_000 },
  async () => {
    await withMcpServer(async ({ client }) => {
      const { projectId } = await call(client, "create_project", { label: "Agent tables" });
      // Two blocks that export the same columns over the same `name` axis (values A..E: 10..50,
      // scores 1.5, 2.7, 3.1, 4.8, 5.0). Their specs are equal, so the pool, as a block model
      // sees it, holds them once: as columns of the first block.
      const blocks: string[] = [];
      for (const label of ["Table A", "Table B"]) {
        const { blockId } = await call(client, "add_block", {
          projectId,
          label,
          spec: { type: "dev-v2", folder: blockFolder("table-test") },
        });
        blocks.push(blockId);
      }
      for (const blockId of blocks) {
        await call(client, "run_block", { projectId, blockId });
        const done = await call(client, "await_block_done", {
          projectId,
          blockId,
          timeout: 120_000,
        });
        expect(done.status).toBe("Done");
      }

      const pool = await call(client, "list_pool_columns", { projectId, limit: 200 });
      const entry = (blockId: string, name: string): PoolEntry => {
        const found = pool.columns.find(
          (c: PoolEntry) => c.producedBy.blockId === blockId && c.name === name,
        );
        if (found === undefined) throw new Error(`No column ${name} of block ${blockId}`);
        return found;
      };
      expect(pool.columns.some((c: PoolEntry) => c.producedBy.blockId === blocks[1])).toBe(false);
      const value = entry(blocks[0], "value").columnId;
      const scoreEntry = entry(blocks[0], "score");
      const score = scoreEntry.columnId;
      const description = entry(blocks[0], "description").columnId;

      // Value and score joined on `name`; value over 25, the largest first.
      const table = await call(client, "create_table", {
        projectId,
        columns: [value, score],
        filter: { type: "greaterThan", column: { column: value }, x: 25 },
        sort: [{ column: value, ascending: false }],
      });
      expect(table).toMatchObject({ rows: 3, expiresInSec: 180 });
      expect(table.pTableHandle).toMatch(/^[0-9a-f]{64}$/);
      const index = (name: string): number =>
        table.columns.find((c: { name: string }) => c.name === name).index;
      expect(table.columns.map((c: { type: string }) => c.type).toSorted()).toEqual([
        "axis",
        "column",
        "column",
      ]);

      const read = await call(client, "query_table", {
        pTableHandle: table.pTableHandle,
        columns: [index("name"), index("value"), index("score")],
      });
      expect(read).toMatchObject({ totalRows: 3, hasMore: false });
      expect(read.stale).toBeUndefined();
      expect(read.rows).toEqual([
        ["E", 50, 5],
        ["D", 40, 4.8],
        ["C", 30, 3.1],
      ]);

      // An axis by name in a filter.
      const byName = await call(client, "create_table", {
        projectId,
        columns: [value],
        filter: { type: "inSet", column: { axis: "name" }, value: ["A", "B"] },
      });
      expect(byName.rows).toBe(2);

      // Columns with no common axis are refused before anything is built, saying why.
      const apart = await callError(client, "create_table", {
        projectId,
        columns: [value, description],
      });
      expect(apart).toMatch(/share no axis[\s\S]*list_pool_columns/);
      const unknown = await callError(client, "create_table", {
        projectId,
        columns: [JSON.stringify({ __isRef: true, blockId: blocks[0], name: "nothing" })],
      });
      expect(unknown).toMatch(/No column .* in the result pool[\s\S]*list_pool_columns/);
      // A column of the second block that the listing holds as the first block's is found by
      // its id: the same export name, the second block's id.
      const hidden = await call(client, "create_table", {
        projectId,
        columns: [{ __isRef: true, blockId: blocks[1], name: scoreEntry.ref?.name }],
      });
      expect(hidden.rows).toBe(5);

      // `description` is over another axis than `value`, reached from it through a linker:
      // listed from `value` as an anchor, its discovered id joins onto `value` as secondary.
      const anchored = await call(client, "list_pool_columns", {
        projectId,
        anchors: { a: value },
        limit: 200,
      });
      const linked: PoolEntry | undefined = anchored.columns.find(
        (c: PoolEntry) => c.name === "description" && c.path !== undefined,
      );
      if (linked === undefined) throw new Error("description was not discovered from value");
      const withDescription = await call(client, "create_table", {
        projectId,
        columns: [value],
        secondary: [linked.columnId],
      });
      expect(withDescription.rows).toBe(5);
      expect(withDescription.columns).toContainEqual(
        expect.objectContaining({ type: "column", columnId: linked.columnId }),
      );

      // Dropped: a read says so and how to get it back; a second drop is not an error.
      expect(await call(client, "drop_table", { pTableHandle: table.pTableHandle })).toEqual({
        dropped: true,
      });
      const gone = await callError(client, "query_table", { pTableHandle: table.pTableHandle });
      expect(gone).toMatch(/dropped with drop_table[\s\S]*create_table again/);
      expect(await call(client, "drop_table", { pTableHandle: table.pTableHandle })).toEqual({
        dropped: false,
      });
      for (const t of [byName, hidden, withDescription])
        await call(client, "drop_table", { pTableHandle: t.pTableHandle });

      await call(client, "delete_project", { projectId });
    });
  },
);
