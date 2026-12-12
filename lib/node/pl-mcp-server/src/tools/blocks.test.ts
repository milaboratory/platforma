import { describe, expect, test, vi } from "vitest";
import type { AddBlockOps, BlockPackSpecAny } from "@milaboratories/pl-middle-layer";
import { asBlockId, asProjectId, type BlockId } from "@milaboratories/pl-model-common";
import {
  BlockInitParamsRejectedError,
  ModelAPIVersionMismatchError,
} from "@milaboratories/pl-errors";
import type { BlockReadiness } from "@milaboratories/pl-middle-layer";
import type {
  AddBlockDeps,
  AddBlockInput,
  AddBlockProject,
  RemoveProject,
  ReorderProject,
  RunProject,
  StopProject,
  UpdateProject,
} from "./blocks";
import {
  addBlock,
  addNewBlock,
  removeBlock,
  reorderBlocks,
  RUN_MODEL_ERROR_CHARS,
  runBlock,
  stopBlock,
  updateBlock,
} from "./blocks";
import type { KindResolver } from "./block-packs";
import { changeResult } from "./change";
import type { Refusal } from "./errors";
import { refusalCodeOf } from "../test/refusal-code";
import type { ReadinessOverviewBlock } from "./readiness";
import { UNSUPPORTED_BLOCK_API_TEXT } from "./block-api";

/** The project of the run and update tests. */
const P = asProjectId("p");

const devSpec: AddBlockInput["spec"] = { type: "dev-v2", folder: "/blocks/enter-numbers" };
const resolvedSpec: BlockPackSpecAny = {
  type: "from-registry-v2",
  registryUrl: "https://registry.test/",
  id: { organization: "org", name: "block", version: "1.2.3" },
};

type AddBlockCall = {
  label: string;
  spec: BlockPackSpecAny;
  before: string | undefined;
  ops: AddBlockOps | undefined;
};

/** Dependencies whose project records each addBlock call and answers with `outcome`. */
function depsRecording(outcome: () => string, resolved: BlockPackSpecAny = resolvedSpec) {
  const calls: AddBlockCall[] = [];
  const kinds: { kind: string; registryUrl: string | undefined; allowUnstable: boolean }[] = [];
  const deps: AddBlockDeps = {
    project: {
      addBlock: async (label, spec, before, _author, _blockId, ops) => {
        calls.push({ label, spec, before, ops });
        return outcome();
      },
    },
    resolveKind: async (kind, registryUrl, allowUnstable) => {
      kinds.push({ kind, registryUrl, allowUnstable });
      return resolved;
    },
    author: { authorId: "test", localVersion: 1 },
  };
  return { deps, calls, kinds };
}

function input(overrides: Partial<AddBlockInput> = {}): Omit<AddBlockInput, "wait" | "timeout"> {
  return { projectId: asProjectId("project"), label: "Block", spec: devSpec, ...overrides };
}

/** The refusal of a refused add. */
function refusalOf(added: Awaited<ReturnType<typeof addNewBlock>>): Refusal {
  if (added.kind !== "refused") throw new Error("The block was added");
  return added.refusal;
}

describe("add_block", () => {
  test("adds a block in its default state when no params are given", async () => {
    const { deps, calls } = depsRecording(() => "new-block");

    const result = await addNewBlock(deps, input());

    expect(result).toEqual({ kind: "added", blockId: "new-block" });
    expect(calls).toEqual([
      {
        label: "Block",
        spec: devSpec,
        before: undefined,
        ops: { init: undefined, requireModelAPIVersion: 2 },
      },
    ]);
  });

  test("passes params, block ids and position to the project", async () => {
    const { deps, calls } = depsRecording(() => "new-block");

    await addNewBlock(
      deps,
      input({
        params: { numbers: [1] },
        blockIds: { alias: asBlockId("real") },
        before: asBlockId("other"),
      }),
    );

    expect(calls[0].before).toBe("other");
    expect(calls[0].ops).toEqual({
      init: { params: { numbers: [1] }, blockIds: { alias: "real" } },
      requireModelAPIVersion: 2,
    });
  });

  test("adds the block a kind resolves to", async () => {
    const { deps, calls, kinds } = depsRecording(() => "new-block");

    await addNewBlock(deps, input({ spec: { type: "kind", kind: "@org/block.kind@1.0.0" } }));

    expect(kinds).toEqual([
      { kind: "@org/block.kind@1.0.0", registryUrl: undefined, allowUnstable: false },
    ]);
    expect(calls[0].spec).toEqual(resolvedSpec);
  });

  test("reports a kind that resolves to no block and adds nothing", async () => {
    const { deps, calls } = depsRecording(() => "new-block");
    deps.resolveKind = async () => {
      throw new Error("no-matching-kind-version");
    };

    const result = await addNewBlock(
      deps,
      input({ spec: { type: "kind", kind: "@org/block.kind@9.0.0" } }),
    );

    expect(refusalOf(result).code).toBe("kind-not-resolved");
    expect(refusalOf(result).message).toContain("no-matching-kind-version");
    expect(calls).toEqual([]);
  });

  test("refuses a block on block API 1", async () => {
    const { deps } = depsRecording(() => {
      throw new ModelAPIVersionMismatchError("new-block", 2, 1);
    });

    const result = await addNewBlock(deps, input());

    expect(refusalOf(result)).toEqual({
      code: "unsupported-block-api",
      message: UNSUPPORTED_BLOCK_API_TEXT,
    });
  });

  test("reports params the block does not accept, in the block's words", async () => {
    const { deps } = depsRecording(() => {
      throw new BlockInitParamsRejectedError("'numbers' must be an array of numbers.");
    });

    const result = await addNewBlock(deps, input({ params: { numbers: "x" } }));

    expect(refusalOf(result).code).toBe("params-rejected");
    expect(refusalOf(result).message).toContain("'numbers' must be an array of numbers.");
  });

  test("lets an unexpected failure through", async () => {
    const { deps } = depsRecording(() => {
      throw new Error("backend is down");
    });

    await expect(addNewBlock(deps, input())).rejects.toThrow("backend is down");
  });
});

describe("add_block on a project", () => {
  test("an unknown `before` is refused before the marker is taken, the kind resolved or the block added", async () => {
    const block: ReadinessOverviewBlock = {
      id: "a",
      title: "A",
      calculationStatus: "NotCalculated",
      stale: true,
      canRun: true,
      outputErrors: false,
      missingReference: false,
      upstreams: [],
    };
    const addProjectBlock = vi.fn<AddBlockProject["addBlock"]>(async () => "new-block");
    const project: AddBlockProject = {
      overview: { getValue: async () => ({ blocks: [block] }) },
      getBlockState: () => ({
        getFullValue: async () => ({ value: {}, uTag: "t" }),
        awaitChange: async () => {},
      }),
      getBlockReadiness: () => ({ getValue: async () => undefined }),
      addBlock: addProjectBlock,
    };
    const resolveKind = vi.fn<KindResolver>(async () => resolvedSpec);
    const author = vi.fn(() => ({ authorId: "test", localVersion: 1 }));

    const outcome = await addBlock(
      { project, resolveKind, author },
      {
        ...input({ spec: { type: "kind", kind: "@org/block.kind@1.0.0" } }),
        before: asBlockId("x"),
        wait: false,
        timeout: 1000,
      },
    );

    expect(outcome).toMatchObject({
      kind: "refused",
      refusal: {
        code: "block-not-found",
        message: expect.stringContaining("Nothing was changed."),
      },
    });
    expect(author).not.toHaveBeenCalled();
    expect(resolveKind).not.toHaveBeenCalled();
    expect(addProjectBlock).not.toHaveBeenCalled();
  });
});

/** A block of the overview, with neutral defaults. */
function overviewBlock(overrides: Partial<ReadinessOverviewBlock> = {}): ReadinessOverviewBlock {
  return {
    id: "b",
    title: "Block",
    calculationStatus: "NotCalculated",
    stale: true,
    canRun: true,
    outputErrors: false,
    missingReference: false,
    upstreams: [],
    ...overrides,
  };
}

const runnable: BlockReadiness = {
  args: { type: "runnable", issues: [] },
  prerun: { type: "staged", issues: [] },
  missingReferences: [],
};

/** A project with `blocks` whose block `b` reads as `readiness`; `runBlock` answers `started`. */
function runProject(options: {
  blocks?: ReadinessOverviewBlock[];
  readiness?: BlockReadiness;
  started?: readonly BlockId[] | void;
}) {
  const runs: string[] = [];
  const project: RunProject = {
    overview: { getValue: async () => ({ blocks: options.blocks ?? [overviewBlock()] }) },
    getBlockReadiness: () => ({ getValue: async () => options.readiness ?? runnable }),
    runBlock: async (blockId) => {
      runs.push(blockId);
      return options.started;
    },
  };
  return { project, runs };
}

type Result = { content: { text: string }[]; isError?: boolean };

/** What run_block answers. */
async function runBlockResult(project: RunProject, projectId: typeof P, blockId: BlockId) {
  return changeResult(await runBlock(project, projectId, blockId));
}

describe("run_block", () => {
  test("names the blocks the run started", async () => {
    const { project, runs } = runProject({ started: [asBlockId("up"), asBlockId("b")] });
    const result: Result = await runBlockResult(project, P, asBlockId("b"));
    expect(JSON.parse(result.content[0].text)).toEqual({ ok: true, started: ["up", "b"] });
    expect(runs).toEqual(["b"]);
  });

  test("says when there was nothing to run", async () => {
    const { project } = runProject({ started: [] });
    const result = JSON.parse((await runBlockResult(project, P, asBlockId("b"))).content[0].text);
    expect(result).toMatchObject({ ok: true, nothingToRun: true });
  });

  test("with a middle layer that does not say what it started, reads the status", async () => {
    const done = runProject({
      blocks: [overviewBlock({ calculationStatus: "Done", stale: false })],
      started: undefined,
    });
    expect(
      JSON.parse((await runBlockResult(done.project, P, asBlockId("b"))).content[0].text),
    ).toMatchObject({ nothingToRun: true });
    const ready = runProject({ started: undefined });
    expect(
      JSON.parse((await runBlockResult(ready.project, P, asBlockId("b"))).content[0].text),
    ).toEqual({
      ok: true,
      started: true,
    });
  });

  test("with a middle layer that does not say what it started, runs a failed block", async () => {
    const failed = runProject({
      blocks: [overviewBlock({ calculationStatus: "Done", stale: false, outputErrors: true })],
      started: undefined,
    });
    expect(
      JSON.parse((await runBlockResult(failed.project, P, asBlockId("b"))).content[0].text),
    ).toEqual({ ok: true, started: true });
    expect(failed.runs).toEqual(["b"]);
  });

  test("runs a block whose model failed, and says that the model could not check it", async () => {
    const { project, runs } = runProject({ started: [asBlockId("b")] });
    const failing: RunProject = {
      ...project,
      getBlockReadiness: () => ({
        getValue: async () => {
          throw new Error("model exploded");
        },
      }),
    };
    const result: Result = await runBlockResult(failing, P, asBlockId("b"));
    expect(JSON.parse(result.content[0].text)).toEqual({
      ok: true,
      started: ["b"],
      modelError: "model exploded",
    });
    expect(runs).toEqual(["b"]);
  });

  test("cuts a long model error", async () => {
    const { project } = runProject({ started: [asBlockId("b")] });
    const failing: RunProject = {
      ...project,
      getBlockReadiness: () => ({
        getValue: async () => {
          throw new Error("m".repeat(RUN_MODEL_ERROR_CHARS * 3));
        },
      }),
    };
    const result: Result = await runBlockResult(failing, P, asBlockId("b"));
    const { modelError } = JSON.parse(result.content[0].text);
    expect(modelError).toHaveLength(RUN_MODEL_ERROR_CHARS);
    expect(modelError.endsWith("…")).toBe(true);
  });

  test("a block that cannot run is refused with its blockers; nothing is started", async () => {
    const { project, runs } = runProject({
      blocks: [
        overviewBlock({ id: "up", title: "Upstream", canRun: false }),
        overviewBlock({ upstreams: ["up"] }),
      ],
      readiness: {
        ...runnable,
        args: { type: "absent", error: "Sources are required" },
      },
    });
    const result: Result = await runBlockResult(project, P, asBlockId("b"));
    expect(refusalCodeOf(result)).toBe("block-cannot-run");
    expect(result.content[0].text).toContain("nothing was started");
    expect(result.content[0].text).toContain("[args] Sources are required");
    expect(result.content[0].text).toContain("[upstream up]");
    expect(runs).toEqual([]);
  });

  test("an unknown block is refused", async () => {
    const { project, runs } = runProject({});
    const result: Result = await runBlockResult(project, P, asBlockId("nope"));
    expect(refusalCodeOf(result)).toBe("block-not-found");
    expect(runs).toEqual([]);
  });
});

describe("update_block", () => {
  function updateProject(outcome: () => void) {
    const calls: { blockId: string; resetArgs: boolean | undefined; required?: number }[] = [];
    const project: UpdateProject = {
      overview: { getValue: async () => ({ blocks: [{ id: "b" }] }) },
      updateBlockPack: async (blockId, _spec, resetArgs, _author, ops) => {
        calls.push({ blockId, resetArgs, required: ops?.requireModelAPIVersion });
        outcome();
      },
    };
    return { project, calls };
  }
  const update = { projectId: P, blockId: asBlockId("b"), spec: resolvedSpec };
  const author = { authorId: "test", localVersion: 1 };

  test("asks for a pack on the current block API", async () => {
    const { project, calls } = updateProject(() => {});
    expect(await updateBlock(project, update, author)).toEqual({
      kind: "changed",
      change: { ok: true },
    });
    expect(calls).toEqual([{ blockId: "b", resetArgs: false, required: 2 }]);
  });

  test("refuses a pack on block API 1 with the shared error", async () => {
    const { project } = updateProject(() => {
      throw new ModelAPIVersionMismatchError("b", 2, 1);
    });
    const result = await updateBlock(project, update, author);
    expect(result).toMatchObject({ kind: "refused", refusal: { code: "unsupported-block-api" } });
  });
});

describe("remove_block and stop_block", () => {
  const overview = { getValue: async () => ({ blocks: [{ id: "b" }] }) };

  test("remove_block on an unknown block takes no marker and deletes nothing", async () => {
    const deleteBlock = vi.fn<RemoveProject["deleteBlock"]>(async () => {});
    const author = vi.fn(() => ({ authorId: "test", localVersion: 1 }));
    const outcome = await removeBlock({ overview, deleteBlock }, P, asBlockId("x"), author);
    expect(outcome).toMatchObject({ kind: "refused", refusal: { code: "block-not-found" } });
    expect(author).not.toHaveBeenCalled();
    expect(deleteBlock).not.toHaveBeenCalled();
  });

  test("remove_block deletes a block of the project with the marker of the call", async () => {
    const deleteBlock = vi.fn<RemoveProject["deleteBlock"]>(async () => {});
    const marker = { authorId: "test", localVersion: 1 };
    const outcome = await removeBlock({ overview, deleteBlock }, P, asBlockId("b"), () => marker);
    expect(outcome).toEqual({ kind: "changed", change: { ok: true } });
    expect(deleteBlock).toHaveBeenCalledWith("b", marker);
  });

  test("stop_block on an unknown block is refused; nothing is stopped", async () => {
    const stop = vi.fn<StopProject["stopBlock"]>(async () => {});
    const outcome = await stopBlock({ overview, stopBlock: stop }, P, asBlockId("x"));
    expect(outcome).toMatchObject({ kind: "refused", refusal: { code: "block-not-found" } });
    expect(stop).not.toHaveBeenCalled();
  });

  test("stop_block stops a block of the project", async () => {
    const stop = vi.fn<StopProject["stopBlock"]>(async () => {});
    const outcome = await stopBlock({ overview, stopBlock: stop }, P, asBlockId("b"));
    expect(outcome).toEqual({ kind: "changed", change: { ok: true } });
    expect(stop).toHaveBeenCalledWith("b");
  });
});

describe("reorder_blocks", () => {
  const author = { authorId: "test", localVersion: 1 };

  /** A project of blocks `a` and `b`, or one whose overview is not computed yet. */
  function reorderProject(options: { overviewReady?: boolean } = {}) {
    const calls: { blocks: string[]; author: unknown }[] = [];
    const project: ReorderProject = {
      overview: {
        getValue: async () =>
          options.overviewReady === false ? undefined : { blocks: [{ id: "a" }, { id: "b" }] },
      },
      reorderBlocks: async (blocks, author) => {
        calls.push({ blocks, author });
      },
    };
    return { project, calls };
  }

  test("puts the blocks in the order given, with the author marker of the call", async () => {
    const { project, calls } = reorderProject();
    const outcome = await reorderBlocks(project, P, [asBlockId("b"), asBlockId("a")], () => author);
    expect(outcome).toEqual({ kind: "changed", change: { ok: true } });
    expect(calls).toEqual([{ blocks: ["b", "a"], author }]);
  });

  test("a project whose overview is not computed yet is refused; nothing is changed", async () => {
    const { project, calls } = reorderProject({ overviewReady: false });
    const marker = vi.fn(() => author);
    const outcome = await reorderBlocks(project, P, [asBlockId("a")], marker);
    expect(outcome).toMatchObject({
      kind: "refused",
      refusal: { code: "not-ready", message: expect.stringContaining("Nothing was changed.") },
    });
    expect(refusalCodeOf(changeResult(outcome))).toBe("not-ready");
    expect(calls).toEqual([]);
    expect(marker).not.toHaveBeenCalled();
  });

  test("an id that is no block of the project is refused; nothing is changed", async () => {
    const { project, calls } = reorderProject();
    const marker = vi.fn(() => author);
    const outcome = await reorderBlocks(project, P, [asBlockId("a"), asBlockId("x")], marker);
    expect(outcome).toMatchObject({
      kind: "refused",
      refusal: { code: "block-not-found", message: expect.stringContaining("Block x") },
    });
    expect(calls).toEqual([]);
    expect(marker).not.toHaveBeenCalled();
  });
});
