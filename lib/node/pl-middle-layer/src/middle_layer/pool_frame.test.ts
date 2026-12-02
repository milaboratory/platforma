import {
  createColumnFilteredId,
  createGlobalPObjectId,
  stringifyColumnDiscoveredId,
  type PColumnSpec,
  type PFrameHandle,
} from "@milaboratories/pl-model-common";
import { describe, expect, test } from "vitest";
import { FakeProject, type Columns } from "../test/fake_project";
import { poolFrame, type PoolFrameEnv } from "./pool_frame";

const SPEC: PColumnSpec = {
  kind: "PColumn",
  name: "pl7.app/test/value",
  valueType: "Int",
  axesSpec: [{ name: "sample", type: "String" }],
};

const HANDLE = "b".repeat(64) as PFrameHandle;

/** A driver that records the column ids of each frame it builds and counts its references. */
function fakeEnv() {
  const built: string[][] = [];
  const counts = { refs: 0 };
  const env: PoolFrameEnv = {
    driverKit: {
      pFrameDriver: {
        createPFrame: (def) => {
          built.push(def.map((c) => c.id));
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
  prj.block("one", { prodCtx: prj.value("BContext", {}), prodUiCtx: prj.frame({ value: a }) });
  prj.block("two", { prodCtx: prj.value("BContext", {}), prodUiCtx: prj.frame({ value: b }) });
  return prj;
}

const A = createGlobalPObjectId("one", "value");
const B = createGlobalPObjectId("two", "value");

describe("poolFrame", () => {
  test("builds a frame whose columns keep the ids they were asked by, released on reset", async () => {
    const prj = project({ spec: SPEC, cells: ["1"] }, { spec: SPEC, cells: ["2"] });
    const { env, built, counts } = fakeEnv();
    const discovered = stringifyColumnDiscoveredId({
      column: B,
      path: [{ type: "linker", column: A }],
    });
    const frame = poolFrame(prj.tree().entry(), [A, discovered], env);

    expect(await frame.getValue()).toEqual({ type: "ok", handle: HANDLE });
    expect(built).toEqual([[A, discovered]]);
    expect(counts.refs).toBe(1);

    frame.resetState();
    expect(counts.refs).toBe(0);
  });

  test("refuses unknown columns and columns without ready data, building nothing", async () => {
    const prj = project(
      { spec: SPEC, cells: ["1"], data: "notReady" },
      { spec: SPEC, cells: ["2"], data: "missing" },
    );
    const { env, built } = fakeEnv();
    const unknown = createGlobalPObjectId("three", "value");
    const value = await poolFrame(prj.tree().entry(), [A, B, unknown], env).getValue();

    expect(value).toEqual({
      type: "refused",
      refused: [
        { columnId: A, issue: "notReady" },
        { columnId: B, issue: "noData" },
        { columnId: unknown, issue: "unknown" },
      ],
    });
    expect(built).toEqual([]);
  });

  test("refuses a column whose data is an error", async () => {
    const prj = project({ spec: SPEC, cells: ["1"] }, { spec: SPEC, cells: ["2"], data: "failed" });
    const { env, built } = fakeEnv();
    const value = await poolFrame(prj.tree().entry(), [A, B], env).getValue();

    expect(value).toMatchObject({
      type: "refused",
      refused: [{ columnId: B, issue: "failed", message: expect.stringContaining("boom") }],
    });
    expect(built).toEqual([]);
  });

  test("refuses an id that filters an axis, also inside a discovered id", async () => {
    const prj = project({ spec: SPEC, cells: ["1"] }, { spec: SPEC, cells: ["2"] });
    const { env, built } = fakeEnv();
    const filtered = createColumnFilteredId({ source: A, axisFilters: [[0, "s0"]] });
    const wrapped = stringifyColumnDiscoveredId({ column: filtered });
    const value = await poolFrame(prj.tree().entry(), [filtered, wrapped, B], env).getValue();

    expect(value).toEqual({
      type: "refused",
      refused: [
        { columnId: filtered, issue: "filtered" },
        { columnId: wrapped, issue: "filtered" },
      ],
    });
    expect(built).toEqual([]);
  });
});
