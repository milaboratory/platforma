import { describe, expect, test } from "vitest";
import type { BlockReadiness } from "@milaboratories/pl-middle-layer";
import { asBlockId, asProjectId } from "@milaboratories/pl-model-common";
import type { ModelReadiness, ReadinessOverviewBlock } from "./readiness";
import { buildReadiness, findBlock } from "./readiness";
import { dedupeHandleSummaries } from "./data-query";

function overviewBlock(
  overrides: Partial<ReadinessOverviewBlock> & { id: string },
): ReadinessOverviewBlock {
  return {
    calculationStatus: "NotCalculated",
    stale: true,
    canRun: true,
    outputErrors: false,
    missingReference: false,
    upstreams: [],
    title: overrides.id.toUpperCase(),
    ...overrides,
  };
}

function model(overrides: Partial<BlockReadiness> = {}): ModelReadiness {
  return {
    model: {
      args: { type: "runnable", issues: [] },
      prerun: { type: "staged", issues: [] },
      missingReferences: [],
      ...overrides,
    },
  };
}

describe("buildReadiness", () => {
  test("a block that can run has no blockers and a staged pre-run", () => {
    const b = overviewBlock({ id: "b" });
    expect(buildReadiness(b, [b], model())).toEqual({
      status: "ready",
      blockers: [],
      warnings: [],
      prerun: "staged",
    });
  });

  test("args the model refuses are blockers in the model's words; warnings are kept apart", () => {
    const b = overviewBlock({ id: "b", canRun: false });
    const absent = buildReadiness(
      b,
      [b],
      model({ args: { type: "absent", error: "args() threw: Numbers are required!" } }),
    );
    expect(absent.status).toBe("blocked");
    expect(absent.blockers).toEqual([
      { kind: "args", message: "args() threw: Numbers are required!" },
    ]);

    const blocked = buildReadiness(
      b,
      [b],
      model({
        args: {
          type: "blocked",
          issues: [
            { severity: "warning", message: "Only two samples" },
            { severity: "error", message: "Set a threshold" },
          ],
        },
        prerun: {
          type: "blocked",
          error: "argsIssues() found errors (fallback): Set a threshold",
          issues: [{ severity: "warning", message: "Only two samples" }],
        },
      }),
    );
    expect(blocked).toEqual({
      status: "blocked",
      blockers: [{ kind: "args", message: "Set a threshold" }],
      warnings: ["Only two samples"],
      prerun: "blocked",
      prerunReason: "argsIssues() found errors (fallback): Set a threshold",
    });
  });

  test("missing references and blocked upstreams are blockers naming the block", () => {
    const up = overviewBlock({ id: "up", canRun: false });
    const below = overviewBlock({ id: "below" });
    const b = overviewBlock({ id: "b", canRun: false, upstreams: ["up"] });
    const readiness = buildReadiness(
      b,
      [up, b, below],
      model({
        missingReferences: [
          { blockId: asBlockId("gone"), reason: "unknown-block" },
          { blockId: asBlockId("below"), reason: "not-above" },
        ],
      }),
    );
    expect(readiness.blockers).toEqual([
      {
        kind: "missing-reference",
        blockId: "gone",
        message: "The data refers to block gone, which is not in the project.",
      },
      {
        kind: "missing-reference",
        blockId: "below",
        message: 'The data refers to block "BELOW" (below), which is not above this block.',
      },
      {
        kind: "upstream",
        blockId: "up",
        message: 'Block "UP" (up) above cannot run; get_block_state on it says why.',
      },
    ]);
  });

  test("a pre-run that does not run on the data says why", () => {
    const b = overviewBlock({ id: "b" });
    expect(
      buildReadiness(b, [b], model({ prerun: { type: "failed", error: "prerunArgs() threw: x" } })),
    ).toMatchObject({ prerun: "failed", prerunReason: "prerunArgs() threw: x" });
    expect(
      buildReadiness(b, [b], model({ prerun: { type: "skipped", issues: [] } })),
    ).toMatchObject({ prerun: "skipped", prerunReason: expect.any(String) });
  });

  test("without model readiness there is no pre-run and the stored facts stay", () => {
    const b = overviewBlock({ id: "b", canRun: false, missingReference: true });
    const readiness = buildReadiness(b, [b], { model: undefined });
    expect(readiness.prerun).toBeUndefined();
    expect(readiness.modelError).toBeUndefined();
    expect(readiness.blockers).toEqual([
      { kind: "missing-reference", message: expect.any(String) },
    ]);
  });

  test("a model that could not tell its readiness says why, with the stored facts", () => {
    const b = overviewBlock({ id: "b", canRun: false, missingReference: true });
    const readiness = buildReadiness(b, [b], { modelError: "args() threw: boom" });
    expect(readiness).toEqual({
      status: "blocked",
      blockers: [{ kind: "missing-reference", message: expect.any(String) }],
      warnings: [],
      modelError: "args() threw: boom",
    });
  });

  test("status follows the stored fields", () => {
    const status = (o: Partial<ReadinessOverviewBlock>) =>
      buildReadiness(overviewBlock({ id: "b", ...o }), [], model()).status;
    expect(status({ calculationStatus: "Running" })).toBe("running");
    expect(status({ calculationStatus: "Limbo" })).toBe("limbo");
    expect(status({ calculationStatus: "Done", stale: false })).toBe("up-to-date");
    expect(status({ calculationStatus: "Done", stale: false, outputErrors: true })).toBe("failed");
    expect(status({ calculationStatus: "Done", stale: true, outputErrors: true })).toBe("ready");
  });
});

describe("findBlock", () => {
  const project = { overview: { getValue: async () => ({ blocks: [{ id: "b", x: 1 }] }) } };

  test("finds a block of the project", async () => {
    expect(await findBlock(project, asProjectId("p"), asBlockId("b"))).toEqual({
      block: { id: "b", x: 1 },
    });
  });

  test("an unknown block is a refusal naming it and pointing to the overview", async () => {
    const { refusal } = await findBlock(project, asProjectId("p"), asBlockId("zz"));
    expect(refusal).toEqual({
      code: "block-not-found",
      message: "Block zz is not in project p.",
      hint: "Use get_project_overview to list the block ids of the project.",
    });
  });

  test("a project whose overview is not computed yet is a refusal to try again", async () => {
    const pending = { overview: { getValue: async () => undefined } };
    const { refusal } = await findBlock(pending, asProjectId("p"), asBlockId("b"));
    expect(refusal?.code).toBe("not-ready");
  });
});

describe("dedupeHandleSummaries", () => {
  const table = (handle: string) => ({ _type: "PTable", handle, columns: [{ index: 0 }] });

  test("a repeated handle is given by the path to its first summary", () => {
    expect(
      dedupeHandleSummaries({
        main: { table: table("h1") },
        alsoMain: table("h1"),
        list: [table("h2"), table("h1"), table("h2")],
        plain: "h1",
      }),
    ).toEqual({
      main: { table: table("h1") },
      alsoMain: { sameAs: "main.table" },
      list: [table("h2"), { sameAs: "main.table" }, { sameAs: "list[0]" }],
      plain: "h1",
    });
  });

  test("two tables of one output, each repeated, stay told apart", () => {
    expect(
      dedupeHandleSummaries({
        "the tables": { counts: table("h1"), "per sample": [table("h2")] },
        again: [table("h2"), { nested: table("h1") }],
      }),
    ).toEqual({
      "the tables": { counts: table("h1"), "per sample": [table("h2")] },
      again: [
        { sameAs: '["the tables"]["per sample"][0]' },
        { nested: { sameAs: '["the tables"].counts' } },
      ],
    });
  });
});
