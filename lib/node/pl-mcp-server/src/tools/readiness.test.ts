import { describe, expect, test } from "vitest";
import type { BlockReadiness } from "@milaboratories/pl-middle-layer";
import { asBlockId } from "@milaboratories/pl-model-common";
import type { ModelReadiness, ReadinessOverviewBlock } from "./readiness";
import { blockStatus, buildReadiness } from "./readiness";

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

describe("blockStatus", () => {
  test("derives the status from stored fields", () => {
    const base = {
      calculationStatus: "NotCalculated",
      stale: true,
      canRun: true,
      outputErrors: false,
    } as const;
    expect(blockStatus(base)).toBe("ready");
    expect(blockStatus({ ...base, canRun: false })).toBe("blocked");
    expect(blockStatus({ ...base, calculationStatus: "Running" })).toBe("running");
    expect(blockStatus({ ...base, calculationStatus: "Limbo" })).toBe("limbo");
    expect(blockStatus({ ...base, calculationStatus: "Done", stale: false })).toBe("up-to-date");
    expect(blockStatus({ ...base, calculationStatus: "Done", stale: true })).toBe("ready");
  });

  test.each([
    { stale: false, outputErrors: false, canRun: false, status: "up-to-date" },
    { stale: false, outputErrors: true, canRun: true, status: "failed" },
    { stale: false, outputErrors: true, canRun: false, status: "failed" },
    { stale: true, outputErrors: false, canRun: true, status: "ready" },
    { stale: true, outputErrors: true, canRun: true, status: "ready" },
    { stale: true, outputErrors: true, canRun: false, status: "blocked" },
  ] as const)(
    "a Done block, stale $stale, outputErrors $outputErrors, canRun $canRun, is $status",
    ({ status, ...fields }) => {
      expect(blockStatus({ calculationStatus: "Done", ...fields })).toBe(status);
    },
  );

  test("outputErrors of a running block or one in limbo does not change its status", () => {
    const failed = { stale: false, canRun: true, outputErrors: true } as const;
    expect(blockStatus({ ...failed, calculationStatus: "Running" })).toBe("running");
    expect(blockStatus({ ...failed, calculationStatus: "Limbo" })).toBe("limbo");
  });
});
