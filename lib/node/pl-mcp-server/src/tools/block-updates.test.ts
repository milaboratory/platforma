import { describe, expect, test } from "vitest";
import {
  asBlockId,
  asProjectId,
  type BlockCodeFeatureFlags,
} from "@milaboratories/pl-model-common";
import { ModelAPIVersionMismatchError } from "@milaboratories/pl-errors";
import type { BlockPackSpec, BlockPackSpecAny } from "@milaboratories/pl-middle-layer";
import { UNSUPPORTED_BLOCK_API_TEXT } from "./block-api";
import {
  blockUpdatesOf,
  countProgressReporter,
  listBlockUpdates,
  type UpdateBlocksInput,
  type UpdateBlocksOptions,
  type UpdateBlocksProject,
  updateBlocks,
  type UpdatesOverviewBlock,
  type UpdateSpec,
} from "./block-updates";
import type { ReadinessOverviewBlock } from "./readiness";
import type { WaitContext } from "./settle";
import { writeQueueOf } from "./write-queue";

const P = asProjectId("p");
const REGISTRY = "https://registry.test/";

type FakeBlock = UpdatesOverviewBlock & ReadinessOverviewBlock;

function registrySpec(version: string): BlockPackSpec {
  return targetSpec(version);
}

/** A registry pack as update_blocks takes it in `to`. */
function targetSpec(version: string): UpdateSpec {
  return {
    type: "from-registry-v2",
    registryUrl: REGISTRY,
    id: { organization: "org", name: "block", version },
  };
}

/** A block on 1.0.0 with the given suggestions; neutral defaults for the rest. */
function block(id: string, overrides: Partial<FakeBlock> = {}): FakeBlock {
  return {
    id,
    title: `Block ${id}`,
    label: `Block ${id}`,
    currentBlockPack: registrySpec("1.0.0"),
    updatedBlockPack: undefined,
    updateSuggestions: [],
    settings: {},
    isIncompatibleWithRuntime: false,
    calculationStatus: "NotCalculated",
    stale: true,
    canRun: true,
    missingReference: false,
    upstreams: [],
    ...overrides,
  };
}

/** A block with patch 1.0.1, minor 1.1.0 and major 2.0.0 offered, 2.0.0 recommended. */
function upgradable(id: string, overrides: Partial<FakeBlock> = {}): FakeBlock {
  return block(id, {
    updatedBlockPack: registrySpec("2.0.0"),
    updateSuggestions: [
      { type: "major", update: registrySpec("2.0.0") },
      { type: "minor", update: registrySpec("1.1.0") },
      { type: "patch", update: registrySpec("1.0.1") },
    ],
    ...overrides,
  });
}

type Call = { blockId: string; spec: BlockPackSpecAny; required: number | undefined };

/**
 * A project of `blocks` whose `updateBlockPack` records each call and runs `outcome` for it: a
 * throw is the middle layer refusing the pack.
 */
function fakeProject(
  blocks: FakeBlock[],
  outcome: (blockId: string) => Promise<void> | void = () => {},
) {
  const calls: Call[] = [];
  const project: UpdateBlocksProject = {
    overview: { getValue: async () => ({ blocks }) },
    updateBlockPack: async (blockId, spec, _resetArgs, _author, ops) => {
      calls.push({ blockId, spec, required: ops?.requireModelAPIVersion });
      await outcome(blockId);
    },
    getBlockReadiness: () => ({ getValue: async () => undefined }),
  };
  return { project, calls };
}

function options(overrides: Partial<UpdateBlocksOptions> = {}): UpdateBlocksOptions {
  let version = 0;
  return {
    author: () => ({ authorId: "mcp", localVersion: ++version }),
    timeoutMs: 50_000,
    ...overrides,
  };
}

type Outcome = {
  blockId: string;
  status: string;
  reason?: string;
  from?: unknown;
  to?: unknown;
  readiness?: { status: string };
};
type Answer = {
  blocks: Outcome[];
  done: number;
  failed: number;
  skipped: number;
  unchanged: number;
  stoppedBy?: string;
  note?: string;
};

async function run(
  project: UpdateBlocksProject,
  input: Omit<UpdateBlocksInput, "projectId">,
  opts: Partial<UpdateBlocksOptions> = {},
) {
  const result: { content: { text: string }[]; isError?: boolean } = await updateBlocks(
    project,
    { projectId: P, ...input },
    options(opts),
  );
  return result;
}

function answerOf(result: { content: { text: string }[] }): Answer {
  return JSON.parse(result.content[0].text);
}

const noFlags = async () => undefined;

describe("blockUpdatesOf", () => {
  test("lists the suggestions with their level and the recommended one with its level", () => {
    const updates = blockUpdatesOf(upgradable("a", { settings: { versionLock: "major" } }));
    expect(updates).toEqual({
      blockId: "a",
      label: "Block a",
      current: { source: "registry", registry: REGISTRY, version: "1.0.0" },
      recommended: { version: "2.0.0", level: "major", spec: registrySpec("2.0.0") },
      available: [
        { version: "2.0.0", level: "major", spec: registrySpec("2.0.0") },
        { version: "1.1.0", level: "minor", spec: registrySpec("1.1.0") },
        { version: "1.0.1", level: "patch", spec: registrySpec("1.0.1") },
      ],
      versionLock: "major",
    });
  });

  test("a dev block with a newer build is recommended as rebuilt", () => {
    const dev: BlockPackSpec = { type: "dev-v2", folder: "/blocks/a", mtime: "1" };
    const updates = blockUpdatesOf(
      block("a", { currentBlockPack: dev, updatedBlockPack: { ...dev, mtime: "2" } }),
    );
    expect(updates.current).toEqual({ source: "dev", folder: "/blocks/a" });
    expect(updates.recommended).toEqual({ level: "rebuilt", spec: { ...dev, mtime: "2" } });
    expect(updates.available).toEqual([]);
  });

  test("says when a block is incompatible and leaves out what is not known", () => {
    const updates = blockUpdatesOf(
      block("a", { currentBlockPack: undefined, isIncompatibleWithRuntime: true }),
    );
    expect(updates).toEqual({
      blockId: "a",
      label: "Block a",
      available: [],
      incompatible: true,
    });
  });
});

describe("list_block_updates", () => {
  const blocks = [block("a"), upgradable("b"), upgradable("c")];

  test("lists only blocks with an update by default, every block with all", async () => {
    const { project } = fakeProject(blocks);
    const some = JSON.parse(
      (await listBlockUpdates(project, { projectId: P }, noFlags)).content[0].text,
    );
    expect(some.blocks.map((b: { blockId: string }) => b.blockId)).toEqual(["b", "c"]);
    expect(some).toMatchObject({ total: 2, offset: 0, hasMore: false });

    const every = JSON.parse(
      (await listBlockUpdates(project, { projectId: P, all: true }, noFlags)).content[0].text,
    );
    expect(every.blocks.map((b: { blockId: string }) => b.blockId)).toEqual(["a", "b", "c"]);
  });

  test("pages, and names the asked-for ids the project lacks", async () => {
    const { project } = fakeProject(blocks);
    const result = JSON.parse(
      (
        await listBlockUpdates(
          project,
          {
            projectId: P,
            blockIds: [asBlockId("c"), asBlockId("b"), asBlockId("x")],
            limit: 1,
          },
          noFlags,
        )
      ).content[0].text,
    );
    expect(result.blocks.map((b: { blockId: string }) => b.blockId)).toEqual(["b"]);
    expect(result).toMatchObject({ total: 2, hasMore: true, notFound: ["x"] });
  });

  test("marks a candidate on block API 1 where its flags are known", async () => {
    const { project } = fakeProject([upgradable("b")]);
    const flagsOf = async (spec: BlockPackSpec): Promise<BlockCodeFeatureFlags | undefined> => {
      if (spec.type !== "from-registry-v2") return undefined;
      if (spec.id.version === "2.0.0") return { requiresModelAPIVersion: 1 };
      if (spec.id.version === "1.1.0") return { requiresModelAPIVersion: 2 };
      return undefined;
    };
    const result = JSON.parse(
      (await listBlockUpdates(project, { projectId: P }, flagsOf)).content[0].text,
    );
    const [b] = result.blocks;
    expect(b.recommended.blockApi).toBe("unsupported");
    expect(b.available.map((c: { blockApi?: string }) => c.blockApi)).toEqual([
      "unsupported",
      undefined,
      undefined,
    ]);
  });
});

describe("update_blocks", () => {
  test("updates the blocks top to bottom, whatever order they are named in", async () => {
    const { project, calls } = fakeProject([upgradable("a"), upgradable("b"), upgradable("c")]);
    const result = await run(project, {
      updates: [
        { blockId: asBlockId("c"), to: "patch" },
        { blockId: asBlockId("a"), to: "minor" },
      ],
    });
    expect(calls).toEqual([
      { blockId: "a", spec: registrySpec("1.1.0"), required: 2 },
      { blockId: "c", spec: registrySpec("1.0.1"), required: 2 },
    ]);
    const answer = answerOf(result);
    expect(answer).toMatchObject({ done: 2, failed: 0, skipped: 0, unchanged: 0 });
    expect(answer.blocks[0]).toMatchObject({
      blockId: "a",
      status: "done",
      from: { source: "registry", version: "1.0.0" },
      to: { source: "registry", version: "1.1.0" },
      readiness: { status: "ready" },
    });
  });

  test("all: recommended takes every block with a recommended update", async () => {
    const { project, calls } = fakeProject([upgradable("a"), block("b"), upgradable("c")]);
    const answer = answerOf(await run(project, { all: "recommended" }));
    expect(calls.map((c) => c.blockId)).toEqual(["a", "c"]);
    expect(calls[0].spec).toEqual(registrySpec("2.0.0"));
    expect(answer.done).toBe(2);
  });

  test("a level the block does not have fails that block only", async () => {
    const onlyPatch = block("a", {
      updatedBlockPack: registrySpec("1.0.1"),
      updateSuggestions: [{ type: "patch", update: registrySpec("1.0.1") }],
    });
    const { project, calls } = fakeProject([onlyPatch, upgradable("b")]);
    const answer = answerOf(
      await run(project, {
        updates: [
          { blockId: asBlockId("a"), to: "major" },
          { blockId: asBlockId("b"), to: "major" },
        ],
      }),
    );
    expect(answer.blocks[0]).toMatchObject({ blockId: "a", status: "failed" });
    expect(answer.blocks[0].reason).toContain("No major update is available");
    expect(answer.blocks[0].reason).toContain("patch 1.0.1");
    expect(answer.blocks[1]).toMatchObject({ blockId: "b", status: "done" });
    expect(calls.map((c) => c.blockId)).toEqual(["b"]);
  });

  test("a block without a recommended update, or already on the version, is unchanged", async () => {
    const { project, calls } = fakeProject([
      block("a", { settings: { versionLock: "patch" } }),
      upgradable("b"),
    ]);
    const answer = answerOf(
      await run(project, {
        updates: [
          { blockId: asBlockId("a"), to: "recommended" },
          { blockId: asBlockId("b"), to: targetSpec("1.0.0") },
        ],
      }),
    );
    expect(answer.blocks.map((b) => b.status)).toEqual(["unchanged", "unchanged"]);
    expect(answer.blocks[0].reason).toContain("versionLock is patch");
    expect(answer.unchanged).toBe(2);
    expect(calls).toEqual([]);
  });

  test("a pack on block API 1 is refused through the shared guard; the rest go on", async () => {
    const { project } = fakeProject([upgradable("a"), upgradable("b")], (blockId) => {
      if (blockId === "a") throw new ModelAPIVersionMismatchError("a", 2, 1);
    });
    const answer = answerOf(await run(project, { all: "recommended" }));
    expect(answer.blocks[0]).toMatchObject({
      status: "failed",
      reason: UNSUPPORTED_BLOCK_API_TEXT,
    });
    expect(answer.blocks[1]).toMatchObject({ status: "done" });
  });

  test("any other failure of the middle layer fails the block with its message", async () => {
    const { project } = fakeProject([upgradable("a"), upgradable("b")], (blockId) => {
      if (blockId === "a") throw new Error("runtime too old");
    });
    const answer = answerOf(await run(project, { all: "recommended" }));
    expect(answer.blocks[0].status).toBe("failed");
    expect(answer.blocks[0].reason).toContain("runtime too old");
    expect(answer.blocks[1].status).toBe("done");
  });

  test("a cancel lets the block under way finish and skips the ones waiting", async () => {
    const controller = new AbortController();
    const { project, calls } = fakeProject(
      [upgradable("a"), upgradable("b"), upgradable("c")],
      () => controller.abort(),
    );
    const answer = answerOf(
      await run(project, { all: "recommended" }, { signal: controller.signal }),
    );
    expect(calls.map((c) => c.blockId)).toEqual(["a"]);
    expect(answer.blocks.map((b) => b.status)).toEqual(["done", "skipped", "skipped"]);
    expect(answer.stoppedBy).toBe("aborted");
  });

  test("after the timeout no block starts", async () => {
    const { project, calls } = fakeProject([upgradable("a"), upgradable("b")], async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    const answer = answerOf(await run(project, { all: "recommended" }, { timeoutMs: 10 }));
    expect(calls.map((c) => c.blockId)).toEqual(["a"]);
    expect(answer.blocks.map((b) => b.status)).toEqual(["done", "skipped"]);
    expect(answer.blocks[1].reason).toContain("time ran out");
    expect(answer.stoppedBy).toBe("timeout");
  });

  test("an update waits for a change of the same block queued before it", async () => {
    const order: string[] = [];
    const { project } = fakeProject([upgradable("a")], () => {
      order.push("update");
    });
    let release = () => {};
    const earlier = writeQueueOf(project).run({ blockId: asBlockId("a") }, async () => {
      await new Promise<void>((resolve) => (release = resolve));
      order.push("earlier write");
    });
    const updating = run(project, { all: "recommended" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(order).toEqual([]);
    release();
    await Promise.all([earlier, updating]);
    expect(order).toEqual(["earlier write", "update"]);
  });

  test("progress counts the blocks and only grows", async () => {
    const sent: { progress: number; total?: number }[] = [];
    const ctx: WaitContext = {
      mcpReq: {
        signal: new AbortController().signal,
        _meta: { progressToken: "t" },
        notify: async (n) => {
          sent.push(n.params);
        },
      },
    };
    const report = countProgressReporter(ctx);
    const { project } = fakeProject([upgradable("a"), block("b"), upgradable("c")]);
    await run(
      project,
      {
        updates: [
          { blockId: asBlockId("a"), to: "recommended" },
          { blockId: asBlockId("b"), to: "major" },
          { blockId: asBlockId("c"), to: "recommended" },
        ],
      },
      {
        onProgress: (done, total, message) => {
          report?.(done, total, message);
          // a repeated count is not sent again
          report?.(done, total, message);
        },
      },
    );
    expect(sent.map((p) => p.progress)).toEqual([1, 2, 3]);
    expect(sent.every((p) => p.total === 3)).toBe(true);
    expect(countProgressReporter(undefined)).toBeUndefined();
  });

  test("refuses unclear input and unknown blocks before changing anything", async () => {
    const { project, calls } = fakeProject([upgradable("a")]);
    const both = await run(project, {
      all: "recommended",
      updates: [{ blockId: asBlockId("a"), to: "patch" }],
    });
    const neither = await run(project, {});
    const empty = await run(project, { updates: [] });
    const twice = await run(project, {
      updates: [
        { blockId: asBlockId("a"), to: "patch" },
        { blockId: asBlockId("a"), to: "major" },
      ],
    });
    const unknown = await run(project, { updates: [{ blockId: asBlockId("x"), to: "patch" }] });
    for (const result of [both, neither, empty, twice, unknown]) {
      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("Nothing was changed");
    }
    expect(calls).toEqual([]);
  });

  test("says so when no block has a recommended update", async () => {
    const { project } = fakeProject([block("a")]);
    const answer = answerOf(await run(project, { all: "recommended" }));
    expect(answer.blocks).toEqual([]);
    expect(answer.note).toContain("No block");
  });
});
