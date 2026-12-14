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
        projectId,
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

      // Columns with no common axis are refused by the engine, saying why.
      const apart = await callError(client, "create_table", {
        projectId,
        columns: [value, description],
      });
      expect(apart).toMatch(
        /could not be built[\s\S]*axes sets are disjoint[\s\S]*list_pool_columns/,
      );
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

      // `regionName` is on the region axis, reached from `value` (axis name) through two
      // linkers: name -> group (linker A covers A, B, C; linker B covers C, D, E), then
      // group -> region (G1 -> North, G2 -> South). Listed from `value` as an anchor, it comes
      // once per name -> group linker, and its discovered id joins onto `value` as secondary.
      const anchored = await call(client, "list_pool_columns", {
        projectId,
        anchors: { a: value },
        limit: 200,
      });
      const viaLinker = (linker: string): PoolEntry => {
        const found = anchored.columns.find(
          (c: PoolEntry) =>
            c.name === "regionName" &&
            c.columnId.includes("__isDiscovered") &&
            c.path?.[0] === entry(blocks[0], linker).columnId,
        );
        if (found === undefined) throw new Error(`regionName was not discovered via ${linker}`);
        return found;
      };
      const viaA = viaLinker("linker_name_group");
      const viaB = viaLinker("linker_name_group_alt");
      expect(viaA.path).toHaveLength(2);
      expect(viaA.ref).toBeUndefined();
      const withRegion = await call(client, "create_table", {
        projectId,
        columns: [value],
        secondary: [viaA.columnId, viaB.columnId],
        sort: [{ axis: "name" }],
      });
      expect(withRegion.rows).toBe(5);
      const regionIndex = (id: string): number => {
        const found = withRegion.columns.find((c: { columnId?: string }) => c.columnId === id);
        if (found === undefined) throw new Error(`No table column ${id}`);
        return found.index;
      };
      const regions = await call(client, "query_table", {
        projectId,
        pTableHandle: withRegion.pTableHandle,
        columns: [
          withRegion.columns.find((c: { name: string }) => c.name === "name").index,
          regionIndex(viaA.columnId),
          regionIndex(viaB.columnId),
        ],
      });
      expect(regions.rows).toEqual([
        ["A", "North", null],
        ["B", "North", null],
        ["C", "South", "South"],
        ["D", null, "South"],
        ["E", null, "North"],
      ]);
      // A discovered column alone: its rows are over `name`, the axis its linkers lead to, not
      // over `region`, the axis of its own spec; a sort refers to the axis the rows are over.
      const regionsByName = await call(client, "create_table", {
        projectId,
        columns: [viaA.columnId],
        sort: [{ axis: "name", ascending: false }],
      });
      expect(regionsByName.rows).toBe(3);
      const indexOf = (t: { columns: { name: string; index: number }[] }, name: string) => {
        const found = t.columns.find((c) => c.name === name);
        if (found === undefined) throw new Error(`No table column ${name}`);
        return found.index;
      };
      const descending = await call(client, "query_table", {
        projectId,
        pTableHandle: regionsByName.pTableHandle,
        columns: [indexOf(regionsByName, "name"), indexOf(regionsByName, "regionName")],
      });
      expect(descending.rows).toEqual([
        ["C", "South"],
        ["B", "North"],
        ["A", "North"],
      ]);
      const notRegion = await callError(client, "create_table", {
        projectId,
        columns: [viaA.columnId],
        sort: [{ axis: "region" }],
      });
      expect(notRegion).toMatch(/selector matched no axes[\s\S]*"region"[\s\S]*"name"/);
      // Nor does it join onto a column over `region`, though its spec and a linker of its are:
      // refused, rather than joined into every row of one times every row of the other.
      const population = entry(blocks[0], "population").columnId;
      const byRegion = await callError(client, "create_table", {
        projectId,
        columns: [population],
        secondary: [viaA.columnId],
      });
      expect(byRegion).toMatch(/axes sets are disjoint/);
      expect(
        await callError(client, "create_table", {
          projectId,
          columns: [viaA.columnId, population],
        }),
      ).toMatch(/axes sets are disjoint/);

      // A discovered column is referred to by its id in a filter, too.
      const north = await call(client, "create_table", {
        projectId,
        columns: [value],
        secondary: [viaA.columnId],
        filter: { type: "patternEquals", column: { column: viaA.columnId }, value: "North" },
      });
      expect(north.rows).toBe(2);

      // Dropped: a read says so and how to get it back; a second drop is not an error.
      expect(await call(client, "drop_table", { pTableHandle: table.pTableHandle })).toEqual({
        dropped: true,
      });
      const gone = await callError(client, "query_table", {
        projectId,
        pTableHandle: table.pTableHandle,
      });
      expect(gone).toMatch(/not valid[\s\S]*create_table again/);
      expect(await call(client, "drop_table", { pTableHandle: table.pTableHandle })).toEqual({
        dropped: false,
      });
      for (const t of [byName, hidden, withRegion, regionsByName, north])
        await call(client, "drop_table", { pTableHandle: t.pTableHandle });

      await call(client, "delete_project", { projectId });
    });
  },
);
