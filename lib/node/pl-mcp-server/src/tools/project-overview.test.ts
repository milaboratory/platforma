import { describe, expect, test } from "vitest";
import { asBlockId } from "@milaboratories/pl-model-common";
import type { BlockReadiness } from "@milaboratories/pl-middle-layer";
import { type OverviewBlock, type OverviewProject, projectOverview } from "./project-overview";
import { readinessOf } from "./readiness";
import { RESULT_CHAR_LIMIT } from "./results";

describe("get_project_overview", () => {
  function overviewBlock(overrides: Partial<OverviewBlock> & { id: string }): OverviewBlock {
    return {
      title: overrides.id.toUpperCase(),
      label: undefined,
      subtitle: undefined,
      calculationStatus: "NotCalculated",
      stale: true,
      canRun: true,
      inputsValid: true,
      outputErrors: false,
      missingReference: false,
      upstreams: [],
      downstreams: [],
      ...overrides,
    };
  }

  const runnable: BlockReadiness = {
    args: { type: "runnable", issues: [] },
    prerun: { type: "staged", issues: [] },
    missingReferences: [],
  };

  /**
   * A project of three blocks: `a` whose model refuses its data, `b` reading from `a`, and `c`
   * whose model cannot be run. It records the blocks whose model was asked.
   */
  function overviewProject(models: Record<string, () => BlockReadiness> = {}) {
    const blocks = [
      overviewBlock({ id: "a", canRun: false, inputsValid: false, downstreams: ["b"] }),
      overviewBlock({ id: "b", canRun: false, upstreams: ["a"] }),
      overviewBlock({ id: "c" }),
    ];
    const asked: string[] = [];
    const ownModels: Record<string, () => BlockReadiness> = {
      a: () => ({
        args: { type: "absent", error: "args() threw: Numbers are required!" },
        prerun: { type: "blocked", error: "Numbers are required!", issues: [] },
        missingReferences: [],
      }),
      b: () => ({
        ...runnable,
        args: { type: "runnable", issues: [{ severity: "warning", message: "Few numbers" }] },
      }),
      c: () => {
        throw new Error("the model cannot be run");
      },
      ...models,
    };
    const project: OverviewProject = {
      overview: { getValue: async () => ({ meta: { label: "Numbers" }, blocks }) },
      getBlockReadiness: (blockId) => ({
        getValue: async () => {
          asked.push(blockId);
          return ownModels[blockId]();
        },
      }),
    };
    return { project, asked };
  }

  async function overviewOf(
    project: OverviewProject,
    input: Parameters<typeof projectOverview>[1] = {},
  ) {
    const result = await projectOverview(project, input);
    expect("isError" in result).toBe(false);
    return JSON.parse(result.content[0].text);
  }

  test("each block carries its readiness, the one get_block_state gives", async () => {
    const { project } = overviewProject();
    const overview = await overviewOf(project);
    expect(overview.blocks.map((b: { id: string }) => b.id)).toEqual(["a", "b", "c"]);
    for (const block of overview.blocks)
      expect(block.readiness).toEqual(await readinessOf(project, asBlockId(block.id)));
    expect(overview.blocks[0].readiness).toEqual({
      status: "blocked",
      blockers: [{ kind: "args", message: "args() threw: Numbers are required!" }],
      warnings: [],
      prerun: "blocked",
      prerunReason: "Numbers are required!",
    });
    expect(overview.blocks[1].readiness).toMatchObject({
      status: "blocked",
      blockers: [{ kind: "upstream", blockId: "a" }],
      warnings: ["Few numbers"],
      prerun: "staged",
    });
    // A model that cannot be run leaves out what only the model says, and says why.
    expect(overview.blocks[2].readiness).toEqual({
      status: "ready",
      blockers: [],
      warnings: [],
      modelError: "the model cannot be run",
    });
    expect(overview).not.toHaveProperty("readinessClipped");
  });

  test("blockIds gives those blocks only, and runs only their models", async () => {
    const { project, asked } = overviewProject();
    const overview = await overviewOf(project, {
      blockIds: [asBlockId("b"), asBlockId("zz")],
    });
    expect(overview.blocks.map((b: { id: string }) => b.id)).toEqual(["b"]);
    expect(overview.notFound).toEqual(["zz"]);
    expect(overview.totalBlocks).toBe(1);
    // The block above is read from the stored overview: its model is not run.
    expect(overview.blocks[0].readiness.blockers).toMatchObject([{ kind: "upstream" }]);
    expect(asked).toEqual(["b"]);
  });

  test("a page runs the models of its blocks only", async () => {
    const { project, asked } = overviewProject();
    const overview = await overviewOf(project, { limit: 1, offset: 1 });
    expect(overview.blocks.map((b: { id: string }) => b.id)).toEqual(["b"]);
    expect(asked).toEqual(["b"]);
  });

  test("over the size limit, readiness messages are cut and every block keeps its fields", async () => {
    const long = "x".repeat(RESULT_CHAR_LIMIT);
    const { project } = overviewProject({
      a: () => ({
        args: { type: "absent", error: long },
        prerun: { type: "failed", error: long },
        missingReferences: [],
      }),
      b: () => ({
        ...runnable,
        args: { type: "runnable", issues: [{ severity: "warning", message: long }] },
      }),
    });
    const result = await projectOverview(project, {});
    const text = result.content[0].text;
    expect(text.length).toBeLessThanOrEqual(RESULT_CHAR_LIMIT);
    const overview = JSON.parse(text);
    expect(overview).toMatchObject({ readinessClipped: true, note: expect.any(String) });
    expect(overview.blocks.map((b: { id: string }) => b.id)).toEqual(["a", "b", "c"]);
    const [a, b] = overview.blocks;
    expect(a.status).toBe("blocked");
    expect(a.readiness.blockers[0]).toMatchObject({ kind: "args" });
    expect(a.readiness.blockers[0].message).toHaveLength(300);
    expect(a.readiness.prerunReason).toHaveLength(300);
    expect(b.readiness.warnings[0]).toHaveLength(300);
  });
});
