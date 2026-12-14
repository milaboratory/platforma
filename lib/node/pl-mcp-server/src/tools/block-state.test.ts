import { asBlockId, asProjectId } from "@milaboratories/pl-model-common";
import { describe, expect, test, vi } from "vitest";
import type { BlockStateProject } from "./block-state";
import { BLOCK_STATE_KEPT_FIELDS, blockState, blockStateResult } from "./block-state";
import { refusalCodeOf } from "../test/refusal-code";
import type { Readiness } from "./readiness";
import { RESULT_CHAR_LIMIT } from "./results";
import { storage } from "../test/block-storage";

describe("get_block_state over the size limit", () => {
  const readiness: Readiness = {
    status: "blocked",
    blockers: [{ kind: "args", message: "Select a dataset." }],
    warnings: [],
    prerun: "staged",
  };

  test("keeps readiness and the other small fields whole", () => {
    const big = { rows: Array.from({ length: 20000 }, (_, i) => `row-${i}`) };
    const result = blockStateResult(
      { blockStorage: storage(big), outputs: { table: { ok: true, value: 1 } } },
      readiness,
    );
    const text = result.content[0].text;
    expect(text.length).toBeLessThanOrEqual(RESULT_CHAR_LIMIT);
    const parsed = JSON.parse(text) as Record<string, unknown>;
    expect(parsed).toMatchObject({
      resultTooLarge: true,
      dataVersion: "v1",
      outputsSettled: true,
      readiness,
      outline: { type: "object", fields: { data: { type: "object" } } },
    });
    for (const key of Object.keys(parsed.outline as object))
      expect(BLOCK_STATE_KEPT_FIELDS).not.toContain(key);
  });

  test("an answer under the limit is the whole view", () => {
    const result = blockStateResult({ blockStorage: storage({ a: 1 }), outputs: {} }, readiness);
    expect(JSON.parse(result.content[0].text)).toEqual({
      dataVersion: "v1",
      data: { a: 1 },
      outputs: [],
      outputsSettled: true,
      readiness,
    });
  });
});

describe("get_block_state", () => {
  /** A project of block `b`, or one whose overview is not computed yet. */
  function stateProject(options: { overviewReady?: boolean } = {}) {
    const getBlockState = vi.fn<BlockStateProject["getBlockState"]>(() => ({
      getValue: async () => ({ blockStorage: storage({ a: 1 }), outputs: {} }),
    }));
    const project: BlockStateProject = {
      overview: {
        getValue: async () =>
          options.overviewReady === false
            ? undefined
            : {
                blocks: [
                  {
                    id: "b",
                    calculationStatus: "NotCalculated",
                    stale: true,
                    canRun: true,
                    outputErrors: false,
                    missingReference: false,
                    upstreams: [],
                  },
                ],
              },
      },
      getBlockReadiness: () => ({ getValue: async () => undefined }),
      getBlockState,
    };
    return { project, getBlockState };
  }

  test("an unknown block is refused; its state is not read", async () => {
    const { project, getBlockState } = stateProject();
    const result = await blockState(project, asProjectId("p"), asBlockId("x"), {});
    expect(refusalCodeOf(result)).toBe("block-not-found");
    expect(getBlockState).not.toHaveBeenCalled();
  });

  test("a project whose overview is not computed yet is refused; no state is read", async () => {
    const { project, getBlockState } = stateProject({ overviewReady: false });
    const result = await blockState(project, asProjectId("p"), asBlockId("b"), {});
    expect(refusalCodeOf(result)).toBe("not-ready");
    expect(getBlockState).not.toHaveBeenCalled();
  });

  test("a block of the project is read", async () => {
    const { project } = stateProject();
    const result = await blockState(project, asProjectId("p"), asBlockId("b"), {});
    expect(refusalCodeOf(result)).toBeUndefined();
    expect(JSON.parse(result.content[0].text)).toMatchObject({ data: { a: 1 } });
  });
});
