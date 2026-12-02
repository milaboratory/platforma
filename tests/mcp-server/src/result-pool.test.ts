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

const NUMBERS = "pl7.app/test/numbers";

test(
  "the result pool as a block below sees it: list, filter, selectors, one column, paging",
  { timeout: 120_000 },
  async () => {
    await withMcpServer(async ({ client }) => {
      const { projectId } = await call(client, "create_project", { label: "Result pool" });
      // Two blocks that export a column each, and one below them that exports nothing.
      const exporters: string[] = [];
      for (const label of ["Numbers A", "Numbers B"]) {
        const { blockId } = await call(client, "add_block", {
          projectId,
          label,
          spec: { type: "dev-v2", folder: blockFolder("enter-numbers") },
        });
        await call(client, "set_block_data", {
          projectId,
          blockId,
          update: "({ ...data, numbers: [1, 2, 3] })",
        });
        exporters.push(blockId);
      }
      const { blockId: lower } = await call(client, "add_block", {
        projectId,
        label: "Sum",
        spec: { type: "dev-v2", folder: blockFolder("sum-numbers") },
      });

      // Before a run the pool has nothing: the columns are exported by the run.
      const before = await call(client, "list_pool_columns", { projectId, blockId: lower });
      expect(before).toMatchObject({ total: 0, hasMore: false, columns: [] });

      for (const blockId of exporters) {
        await call(client, "run_block", { projectId, blockId });
        const done = await call(client, "await_block_done", {
          projectId,
          blockId,
          timeout: 60_000,
        });
        expect(done.status).toBe("Done");
      }

      // As the lower block sees it: both exported columns, compact.
      const all = await call(client, "list_pool_columns", { projectId, blockId: lower });
      expect(all).toMatchObject({ total: 2, offset: 0, hasMore: false });
      expect(all.isComplete).toBeUndefined();
      const byBlock = new Map(
        all.columns.map((c: { producedBy: { blockId: string } }) => [c.producedBy.blockId, c]),
      );
      expect([...byBlock.keys()].toSorted()).toEqual([...exporters].toSorted());
      const first: any = byBlock.get(exporters[0]);
      const second: any = byBlock.get(exporters[1]);
      expect(first).toEqual({
        columnId: JSON.stringify({ __isRef: true, blockId: exporters[0], name: "numbers" }),
        ref: { __isRef: true, blockId: exporters[0], name: "numbers" },
        exportName: "numbers",
        producedBy: { blockId: exporters[0], label: "Numbers A" },
        name: NUMBERS,
        label: "Numbers",
        valueType: "Double",
        axes: [
          {
            name: "pl7.app/test/numberIndex",
            type: "String",
            domain: { "pl7.app/blockId": exporters[0] },
            label: "Index",
          },
        ],
        domain: { "pl7.app/blockId": exporters[0] },
      });

      // As the first block sees it: only its own column. The whole project: both.
      const upper = await call(client, "list_pool_columns", { projectId, blockId: exporters[0] });
      expect(upper.columns.map((c: { columnId: string }) => c.columnId)).toEqual([first.columnId]);
      expect((await call(client, "list_pool_columns", { projectId })).total).toBe(2);

      // Plain filters.
      const byText = await call(client, "list_pool_columns", {
        projectId,
        text: "numbers",
        domain: { "pl7.app/blockId": exporters[1] },
      });
      expect(byText).toMatchObject({ total: 1, inPool: 2 });
      expect(byText.columns[0].producedBy.blockId).toBe(exporters[1]);
      const noMatch = await call(client, "list_pool_columns", { projectId, valueType: "String" });
      expect(noMatch).toMatchObject({ total: 0, inPool: 2, columns: [] });
      const full = await call(client, "list_pool_columns", {
        projectId,
        axisName: "numberIndex",
        detail: "full",
        limit: 1,
      });
      expect(full.columns[0].annotations).toEqual({ "pl7.app/label": "Numbers" });

      // The selector a block model would pass to ColumnsCollection(["result_pool"]).filter(...).
      const matching = await call(client, "list_pool_columns", {
        projectId,
        blockId: lower,
        selector: {
          include: {
            name: { type: "exact", value: NUMBERS },
            axes: [{ name: { type: "exact", value: "pl7.app/test/numberIndex" } }],
          },
          exclude: { domain: { "pl7.app/blockId": { type: "exact", value: exporters[1] } } },
        },
      });
      expect(matching.columns.map((c: { columnId: string }) => c.columnId)).toEqual([
        first.columnId,
      ]);
      const notMatching = await call(client, "list_pool_columns", {
        projectId,
        blockId: lower,
        selector: { include: { name: "^pl7\\.app/vdj/", type: "Double" } },
      });
      expect(notMatching).toMatchObject({ total: 0, columns: [] });

      // The form resultPool.getOptions takes.
      const legacy = await call(client, "list_pool_columns", {
        projectId,
        legacySelector: [
          { name: NUMBERS, type: "Double", annotations: { "pl7.app/label": "Numbers" } },
        ],
      });
      expect(legacy.total).toBe(2);

      // Paging.
      const page1 = await call(client, "list_pool_columns", { projectId, limit: 1 });
      expect(page1).toMatchObject({ total: 2, offset: 0, hasMore: true, nextOffset: 1 });
      const page2 = await call(client, "list_pool_columns", { projectId, limit: 1, offset: 1 });
      expect(page2).toMatchObject({ total: 2, offset: 1, hasMore: false });
      expect(page2.columns[0].columnId).not.toBe(page1.columns[0].columnId);

      // One column, with its whole spec.
      const one = await call(client, "get_pool_column", {
        projectId,
        columnId: first.columnId,
        blockId: lower,
      });
      expect(one).toMatchObject({
        columnId: first.columnId,
        ref: first.ref,
        producedBy: { blockId: exporters[0], label: "Numbers A" },
        spec: {
          kind: "PColumn",
          name: NUMBERS,
          valueType: "Double",
          annotations: { "pl7.app/label": "Numbers" },
          axesSpec: [
            { name: "pl7.app/test/numberIndex", annotations: { "pl7.app/label": "Index" } },
          ],
        },
      });
      // The values of a pool column, read by the project and the column's id.
      const values = await call(client, "get_column_values", {
        projectId,
        columnId: first.columnId,
      });
      expect(values).toMatchObject({ columnId: first.columnId, valueType: "Double", count: 3 });
      expect(values.valueIds).toHaveLength(3);
      for (const valueId of values.valueIds) expect(valueId).toContain("numbers");
      const neither = await callError(client, "get_column_values", { columnId: first.columnId });
      expect(neither).toMatch(/`pFrameHandle` or `projectId`/);

      // A block does not see a column of a block below it.
      const unseen = await callError(client, "get_pool_column", {
        projectId,
        columnId: second.columnId,
        blockId: exporters[0],
      });
      expect(unseen).toMatch(/is not in the result pool .* as block .* sees it/);

      // Invalid selectors and an unknown block are refused, saying why.
      const unknownKey = await callError(client, "list_pool_columns", {
        projectId,
        selector: { include: { nme: NUMBERS } },
      });
      expect(unknownKey).toMatch(/nme/);
      const badRegex = await callError(client, "list_pool_columns", {
        projectId,
        selector: { include: { name: { type: "regex", value: "(" } } },
      });
      expect(badRegex).toMatch(/not a valid regular expression/);
      const badLegacy = await callError(client, "list_pool_columns", {
        projectId,
        legacySelector: { type: "Text" },
      });
      expect(badLegacy).toMatch(/legacySelector/);
      const noBlock = await callError(client, "list_pool_columns", {
        projectId,
        blockId: "no-such-block",
      });
      expect(noBlock).toMatch(/no-such-block[\s\S]*get_project_overview/);

      await call(client, "delete_project", { projectId });
    });
  },
);

test(
  "the result pool from anchors, and a column hidden by dedup found by its id",
  { timeout: 240_000 },
  async () => {
    await withMcpServer(async ({ client }) => {
      const { projectId } = await call(client, "create_project", { label: "Pool anchors" });
      // Two blocks that export the same table (export `tableFrame`): columns on name, group and
      // region axes, two linkers name -> group and one group -> region.
      const blocks: string[] = [];
      for (const label of ["Table A", "Table B"]) {
        const { blockId } = await call(client, "add_block", {
          projectId,
          label,
          spec: { type: "dev-v2", folder: blockFolder("table-test") },
        });
        await call(client, "run_block", { projectId, blockId });
        const done = await call(client, "await_block_done", {
          projectId,
          blockId,
          timeout: 120_000,
        });
        expect(done.status).toBe("Done");
        blocks.push(blockId);
      }
      const [tableA, tableB] = blocks;

      const listed = await call(client, "list_pool_columns", {
        projectId,
        blockId: tableA,
        limit: 200,
      });
      type Entry = {
        columnId: string;
        ref?: { name: string };
        path?: string[];
        exportName: string;
        name: string;
        producedBy: { blockId: string };
      };
      const leaf = (name: string): Entry => {
        const found = listed.columns.find((c: Entry) => c.name === name && c.ref !== undefined);
        if (found === undefined) throw new Error(`no leaf column ${name}`);
        return found;
      };
      const value = leaf("value");
      const regionName = leaf("regionName");
      const nameToGroup = [leaf("linker_name_group"), leaf("linker_name_group_alt")].map(
        (c) => c.columnId,
      );
      const groupToRegion = leaf("linker_group_region").columnId;
      const discoveredOf = (columns: Entry[], name: string): Entry[] =>
        columns.filter((c) => c.name === name && c.columnId.includes("__isDiscovered"));

      // From the `value` column (axis name), `regionName` (axis region) is reached through two
      // linkers: name -> group, then group -> region; one entry for each name -> group linker.
      const anchored = await call(client, "list_pool_columns", {
        projectId,
        blockId: tableA,
        anchors: { main: value.columnId },
        limit: 200,
      });
      const linked = discoveredOf(anchored.columns, "regionName");
      expect(linked).toHaveLength(2);
      for (const c of linked) {
        expect(c.ref).toBeUndefined();
        expect(c.exportName).toBe(regionName.exportName);
        expect(c.producedBy.blockId).toBe(tableA);
        expect(c.path).toHaveLength(2);
        expect(nameToGroup).toContain(c.path?.[0]);
        expect(c.path?.[1]).toBe(groupToRegion);
      }
      // `description` has two group axes: `enrichment` (the default mode) does not reach it from
      // a column on one name axis, `related` does, through one linker.
      expect(discoveredOf(anchored.columns, "description")).toEqual([]);
      const related = await call(client, "list_pool_columns", {
        projectId,
        blockId: tableA,
        anchors: { main: value.columnId },
        mode: "related",
        limit: 200,
      });
      const description = discoveredOf(related.columns, "description");
      expect(description.length).toBeGreaterThan(0);
      for (const c of description) expect(c.path).toHaveLength(1);
      // With no linker allowed, nothing on another axis is reached.
      const near = await call(client, "list_pool_columns", {
        projectId,
        blockId: tableA,
        anchors: { main: value.columnId },
        maxHops: 0,
        limit: 200,
      });
      expect(discoveredOf(near.columns, "regionName")).toEqual([]);

      // Its spec is the spec of the column the id comes down to.
      const hit = await call(client, "get_pool_column", {
        projectId,
        columnId: linked[0].columnId,
      });
      const exported = await call(client, "get_pool_column", {
        projectId,
        columnId: regionName.columnId,
      });
      expect(hit).toMatchObject({ exportName: regionName.exportName, path: linked[0].path });
      expect(hit.spec).toMatchObject({
        name: exported.spec.name,
        valueType: exported.spec.valueType,
        axesSpec: exported.spec.axesSpec.map((a: { name: string }) => ({ name: a.name })),
      });

      // The text filter matches the export name too, of a leaf and of a discovered column.
      const byExport = await call(client, "list_pool_columns", {
        projectId,
        blockId: tableA,
        text: value.exportName,
      });
      expect(byExport.columns.map((c: Entry) => c.columnId)).toContain(value.columnId);
      const discoveredByExport = await call(client, "list_pool_columns", {
        projectId,
        blockId: tableA,
        anchors: { main: value.columnId },
        text: regionName.exportName,
      });
      expect(discoveredByExport.columns.map((c: Entry) => c.columnId).toSorted()).toEqual(
        linked.map((c) => c.columnId).toSorted(),
      );

      // The second block's column with the same spec is found by its id, listed or not.
      const score = leaf("score");
      const scoreOfB = JSON.stringify({ __isRef: true, blockId: tableB, name: score.ref?.name });
      const found = await call(client, "get_pool_column", { projectId, columnId: scoreOfB });
      expect(found).toMatchObject({
        columnId: scoreOfB,
        producedBy: { blockId: tableB },
        spec: { name: "score" },
      });

      await call(client, "delete_project", { projectId });
    });
  },
);
