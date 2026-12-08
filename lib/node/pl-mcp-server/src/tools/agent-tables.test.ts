import type { PoolTable } from "@milaboratories/pl-middle-layer";
import {
  type ColumnUniversalId,
  type PTableColumnSpec,
  type PTableDefV2,
  type ProjectId,
} from "@milaboratories/pl-model-common";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { AgentTables } from "../agent-table-registry";
import {
  createTableResult,
  type PoolTableComputable,
  type TableDriver,
  type TableProject,
} from "./agent-tables";
import {
  colEntry,
  COUNT,
  DISCOVERED,
  HIDDEN,
  lookUp,
  QUALITY,
  READS,
  SAMPLE,
} from "../test/pool-columns";
import { queryTableResult } from "./data-query/table-rows";
import { type DataQueryDriver } from "./data-query/driver";
import { asPTableHandle } from "./ids";

/** The JSON of a tool result, or its error text prefixed with `ERROR: `. */
function out(result: { content: { text: string }[]; isError?: boolean }): any {
  const text = result.content[0].text;
  return result.isError ? `ERROR: ${text}` : JSON.parse(text);
}

const PROJECT = "p1" as ProjectId;
const HANDLE = asPTableHandle("b".repeat(64));

/**
 * A project whose pool columns, found by id, are `BY_ID` of the pool fixtures, and whose tables are what `build`
 * says. It has no listing of the pool: create_table looks each column up by its id.
 */
function fakeProject(
  build: () => Promise<PoolTable> = async () => ({ type: "ok", handle: HANDLE }),
) {
  const built: { def: PTableDefV2<ColumnUniversalId>; computable: FakeComputable }[] = [];
  const lookedUp: ColumnUniversalId[][] = [];
  class FakeComputable implements PoolTableComputable {
    resets = 0;
    getValue = build;
    resetState(): void {
      this.resets++;
    }
    isChanged(): boolean {
      return false;
    }
  }
  const project: TableProject = {
    getPoolColumnsById: (ids) => {
      lookedUp.push([...ids]);
      return { getValue: async () => ids.map(lookUp) };
    },
    createPoolTable: (def) => {
      const computable = new FakeComputable();
      built.push({ def, computable });
      return computable;
    },
  };
  return { project, built, lookedUp };
}

const SPEC: PTableColumnSpec[] = [
  { type: "axis", id: { name: "sample", type: "String" }, spec: SAMPLE },
  { type: "column", id: READS.columnId, spec: READS.spec },
];

function fakeDriver(shape: (signal?: AbortSignal) => Promise<number>): TableDriver {
  return {
    getSpec: async () => SPEC,
    getShape: async (_h, signal) => ({ columns: 2, rows: await shape(signal) }),
  };
}

/** A row count that never comes, until the signal aborts. */
function never(signal?: AbortSignal): Promise<number> {
  return new Promise((_resolve, reject) => {
    if (signal?.aborted) reject(new Error("aborted"));
    signal?.addEventListener("abort", () => reject(new Error("aborted")));
  });
}

describe("createTableResult", () => {
  let tables: AgentTables;

  beforeEach(() => {
    tables = new AgentTables({ idleMs: 180_000, maxTables: 1 });
  });

  afterEach(() => {
    tables.releaseAll();
  });

  test("builds the table, keeps it and answers its handle, rows and columns", async () => {
    const { project, built } = fakeProject();
    const result = out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [READS.columnId] },
        {
          driver: fakeDriver(async () => 7),
          tables,
        },
      ),
    );
    expect(result).toEqual({
      pTableHandle: HANDLE,
      rows: 7,
      expiresInSec: 180,
      columns: [
        { index: 0, type: "axis", name: "sample" },
        { index: 1, type: "column", name: "reads", label: "Reads", columnId: READS.columnId },
      ],
    });
    expect(built).toHaveLength(1);
    expect(tables.use(HANDLE)).toMatchObject({ projectId: PROJECT });
    tables.releaseAll();
    expect(built[0].computable.resets).toBe(1);
  });

  test("answers without the row count when counting takes too long", async () => {
    const { project } = fakeProject();
    const result = out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [READS.columnId] },
        {
          driver: fakeDriver(never),
          tables,
          rowsTimeoutMs: 10,
        },
      ),
    );
    expect(result).toMatchObject({ pTableHandle: HANDLE, rows: null });
    expect(result.note).toMatch(/took too long.*query_table/);
    expect(tables.size).toBe(1);
  });

  test("a cancelled call says so", async () => {
    const { project } = fakeProject();
    const abort = new AbortController();
    const pending = createTableResult(
      project,
      PROJECT,
      { columns: [READS.columnId] },
      { driver: fakeDriver(never), tables },
      abort.signal,
    );
    abort.abort();
    expect(out(await pending)).toMatch(/^ERROR: \[cancelled\] /);
  });

  test("a column hidden by dedup is used by its id", async () => {
    const { project, built } = fakeProject();
    const result = out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [HIDDEN.columnId] },
        { driver: fakeDriver(async () => 1), tables },
      ),
    );
    expect(result.pTableHandle).toBe(HANDLE);
    expect(built[0].def.query).toEqual({ type: "innerJoin", entries: [colEntry(HIDDEN)] });
  });

  test("names the columns the middle layer refused, with what to do, and keeps nothing", async () => {
    const { project, built } = fakeProject(async () => ({
      type: "refused",
      refused: [
        { columnId: DISCOVERED.columnId, issue: "notReady" },
        { columnId: COUNT.columnId, issue: "noData" },
      ],
    }));
    const result = out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [READS.columnId, COUNT.columnId], secondary: [DISCOVERED.columnId] },
        { driver: fakeDriver(async () => 1), tables },
        undefined,
        (id) => `Block ${id.toUpperCase()}`,
      ),
    );
    expect(result).toMatch(/^ERROR: \[columns-unreadable\] No table was built/);
    expect(result).toMatch(
      /Description .*__isDiscovered.*still being calculated by block Block META/,
    );
    expect(result).toMatch(/Count .*has no data; block Block CLONES has not run/);
    expect(result).toMatch(/await_block_done.*run_block/s);
    expect(built[0].computable.resets).toBe(1);
    expect(tables.size).toBe(0);
  });

  test("a table the engine refuses is given back, with its error", async () => {
    const { project, built } = fakeProject(async () => {
      throw new Error("axes are incompatible");
    });
    const result = out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [READS.columnId] },
        {
          driver: fakeDriver(async () => 1),
          tables,
        },
      ),
    );
    expect(result).toMatch(
      /^ERROR: \[table-build-failed\] .*could not be built: axes are incompatible/,
    );
    expect(built[0].computable.resets).toBe(1);
  });

  test("a filter or sort builds the table once, its axes named by selectors", async () => {
    const { project, built } = fakeProject();
    const request = { columns: [DISCOVERED.columnId], sort: [{ axis: "sample" }] };
    const result = out(
      await createTableResult(project, PROJECT, request, {
        driver: fakeDriver(async () => 3),
        tables,
      }),
    );
    expect(result).toMatchObject({ pTableHandle: HANDLE, rows: 3 });
    expect(built.map((b) => b.def.query)).toEqual([
      {
        type: "sort",
        input: { type: "innerJoin", entries: [colEntry(DISCOVERED)] },
        sortBy: [
          {
            expression: { type: "axisRef", value: { name: "sample" } },
            ascending: true,
            nullsFirst: false,
          },
        ],
      },
    ]);
  });

  test("names the tables the cap dropped", async () => {
    const other = asPTableHandle("c".repeat(64));
    const { project } = fakeProject(async () => ({ type: "ok", handle: other }));
    const first = fakeProject();
    await createTableResult(
      first.project,
      PROJECT,
      { columns: [READS.columnId] },
      {
        driver: fakeDriver(async () => 1),
        tables,
      },
    );
    const result = out(
      await createTableResult(
        project,
        PROJECT,
        { columns: [QUALITY.columnId] },
        {
          driver: fakeDriver(async () => 1),
          tables,
        },
      ),
    );
    expect(result.evicted).toEqual([HANDLE]);
    expect(result.evictedNote).toMatch(/least recently used/);
    expect(first.built[0].computable.resets).toBe(1);
  });
});

describe("query_table on a table of the agent's own", () => {
  const driver: DataQueryDriver = {
    getSpec: async () => SPEC,
    getShape: async () => ({ columns: 2, rows: 1 }),
    getData: async () => [
      { type: "String", data: ["s1"], isNA: new Uint8Array(1) },
      { type: "Double", data: new Float64Array([3]), isNA: new Uint8Array(1) },
    ],
    listColumns: async () => [],
    getUniqueValues: async () => {
      throw new Error("not used");
    },
  };
  const input = {
    pTableHandle: HANDLE,
    offset: 0,
    limit: 10,
    transformTimeout: 1000,
  };

  test("says when the table is stale, and only then", async () => {
    const stale = out(await queryTableResult(driver, input, undefined, { stale: true }));
    expect(stale).toMatchObject({ stale: true, rows: [["s1", 3]] });
    expect(stale.staleNote).toMatch(/create_table again/);
    const fresh = out(await queryTableResult(driver, input, undefined, { stale: false }));
    expect(fresh.stale).toBeUndefined();
  });

  test("points to create_table for the column indices", async () => {
    const result = out(
      await queryTableResult(driver, { ...input, columns: [5] }, undefined, { stale: false }),
    );
    expect(result).toMatch(/^ERROR: \[column-not-found\] /);
    expect(result).toMatch(/create_table listed the table's columns/);
  });
});
