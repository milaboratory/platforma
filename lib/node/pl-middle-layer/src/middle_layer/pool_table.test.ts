import {
  createColumnDiscoveredId,
  createGlobalPObjectId,
  type ColumnUniversalId,
  type PColumnSpec,
  type PTableDefV2,
  type PTableHandle,
} from "@milaboratories/pl-model-common";
import { describe, expect, test } from "vitest";
import { FakeProject, type Columns } from "../test/fake_project";
import { poolTable, type PoolTableEnv } from "./pool_table";

const SPEC: PColumnSpec = {
  kind: "PColumn",
  name: "pl7.app/test/value",
  valueType: "Int",
  axesSpec: [{ name: "sample", type: "String" }],
};

const HANDLE = "a".repeat(64) as PTableHandle;

/** A driver that records what it is asked to build and counts the references it gives back. */
function fakeEnv() {
  const built: string[][] = [];
  const counts = { refs: 0 };
  const env: PoolTableEnv = {
    driverKit: {
      pFrameDriver: {
        createPTableV2: (def) => {
          const ids: string[] = [];
          const visit = (q: unknown): void => {
            if (typeof q !== "object" || q === null) return;
            if ("type" in q && q.type === "column" && "column" in q) {
              const column = q.column;
              if (typeof column === "object" && column !== null && "id" in column)
                ids.push(String(column.id));
              return;
            }
            for (const v of Object.values(q)) visit(v);
          };
          visit(def.query);
          built.push(ids);
          counts.refs++;
          const unref = () => void counts.refs--;
          return { key: HANDLE, resource: {}, unref, [Symbol.dispose]: unref };
        },
      },
    },
  };
  return { env, built, counts };
}

/** A project of two blocks that export one column each, `a` and `b`, as `columns` say. */
function project(a: Columns[string], b: Columns[string]) {
  const prj = new FakeProject();
  prj.block("one", {
    prodCtx: prj.value("BContext", {}),
    prodUiCtx: prj.frame({ value: a }),
  });
  prj.block("two", {
    prodCtx: prj.value("BContext", {}),
    prodUiCtx: prj.frame({ value: b }),
  });
  return prj;
}

const A = createGlobalPObjectId("one", "value");
const B = createGlobalPObjectId("two", "value");

function join(...ids: ColumnUniversalId[]): PTableDefV2<ColumnUniversalId> {
  return {
    query: {
      type: "innerJoin",
      entries: ids.map((column) => ({ entry: { type: "column", column } })),
    },
  };
}

describe("poolTable", () => {
  test("builds a table over columns of two blocks and releases it on reset", async () => {
    const prj = project({ spec: SPEC, cells: ["1"] }, { spec: SPEC, cells: ["2"] });
    const { env, built, counts } = fakeEnv();
    const table = poolTable(prj.tree().entry(), join(A, B), env);

    expect(await table.getValue()).toEqual({ type: "ok", handle: HANDLE });
    expect(built).toEqual([[A, B]]);
    expect(counts.refs).toBe(1);
    expect(table.isChanged()).toBe(false);

    table.resetState();
    expect(counts.refs).toBe(0);
  });

  test("refuses unknown columns and columns without ready data, building nothing", async () => {
    const prj = project(
      { spec: SPEC, cells: ["1"], data: "notReady" },
      { spec: SPEC, cells: ["2"], data: "missing" },
    );
    const { env, built, counts } = fakeEnv();
    const unknown = createGlobalPObjectId("three", "value");
    const table = poolTable(prj.tree().entry(), join(A, B, unknown), env);

    expect(await table.getValue()).toEqual({
      type: "refused",
      refused: [
        { columnId: A, issue: "notReady" },
        { columnId: B, issue: "noData" },
        { columnId: unknown, issue: "unknown" },
      ],
    });
    expect(built).toEqual([]);
    expect(counts.refs).toBe(0);
  });

  test("refuses a column whose data is an error", async () => {
    const prj = project({ spec: SPEC, cells: ["1"] }, { spec: SPEC, cells: ["2"], data: "failed" });
    const { env, built } = fakeEnv();
    const value = await poolTable(prj.tree().entry(), join(A, B), env).getValue();

    expect(value).toMatchObject({
      type: "refused",
      refused: [{ columnId: B, issue: "failed", message: expect.stringContaining("boom") }],
    });
    expect(built).toEqual([]);
  });

  test("a discovered id builds through its linker when both are ready", async () => {
    const prj = project({ spec: SPEC, cells: ["1"] }, { spec: SPEC, cells: ["2"] });
    const { env, built } = fakeEnv();
    const discovered = createColumnDiscoveredId({
      column: A,
      path: [{ type: "linker", column: B }],
    });
    const table = poolTable(prj.tree().entry(), join(discovered), env);

    expect(await table.getValue()).toEqual({ type: "ok", handle: HANDLE });
    // The linker join the id stands for: the linker, then the leaf named by the whole id.
    expect(built).toEqual([[B, discovered]]);
    table.resetState();
  });

  test("a discovered id is refused by the readiness of its leaf, naming the whole id", async () => {
    const prj = project(
      { spec: SPEC, cells: ["1"], data: "notReady" },
      { spec: SPEC, cells: ["2"] },
    );
    const { env, built } = fakeEnv();
    const discovered = createColumnDiscoveredId({ column: A });
    const value = await poolTable(prj.tree().entry(), join(discovered), env).getValue();

    expect(value).toEqual({
      type: "refused",
      refused: [{ columnId: discovered, issue: "notReady" }],
    });
    expect(built).toEqual([]);
  });

  test("a linker a discovered id reads must be ready too", async () => {
    const prj = project(
      { spec: SPEC, cells: ["1"] },
      { spec: SPEC, cells: ["2"], data: "missing" },
    );
    const { env, built } = fakeEnv();
    const discovered = createColumnDiscoveredId({
      column: A,
      path: [{ type: "linker", column: B }],
    });
    const value = await poolTable(prj.tree().entry(), join(discovered), env).getValue();

    expect(value).toEqual({ type: "refused", refused: [{ columnId: B, issue: "noData" }] });
    expect(built).toEqual([]);
  });

  test("an empty project has no columns", async () => {
    const prj = new FakeProject();
    const { env } = fakeEnv();
    expect(await poolTable(prj.tree().entry(), join(A), env).getValue()).toEqual({
      type: "refused",
      refused: [{ columnId: A, issue: "unknown" }],
    });
  });
});
