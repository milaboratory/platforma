import { describe, expect, test } from "vitest";
import {
  asBlockId,
  asProjectId,
  type BlockCodeFeatureFlags,
  RuntimeCapabilities,
} from "@milaboratories/pl-model-common";
import { ModelAPIVersionMismatchError } from "@milaboratories/pl-errors";
import type { BlockPackSpec, BlockPackSpecAny } from "@milaboratories/pl-middle-layer";
import { UNSUPPORTED_BLOCK_API_TEXT } from "./block-api";
import {
  blockUpdatesOf,
  candidateChecker,
  countProgressReporter,
  listBlockUpdates,
  mlRunsFlags,
  NEEDS_NEWER_APP_TEXT,
  type PackFlagsLookup,
  registryFlagsLookup,
  type RegistryListings,
  type UpdateBlocksInput,
  type UpdateBlocksOptions,
  type UpdateBlocksProject,
  UPDATE_BLOCKER_CHARS,
  UPDATE_LABEL_CHARS,
  UPDATE_READINESS_BLOCKERS,
  UPDATE_REASON_CHARS,
  updateBlocks,
  type UpdatesOverviewBlock,
  type UpdateSpec,
  updateTargetInput,
} from "./block-updates";
import type { ReadinessOverviewBlock } from "./readiness";
import type { WaitContext } from "./settle";
import { updateBlockSpecInput } from "./blocks";
import { RESULT_CHAR_LIMIT } from "./types";
import { oneAtATime } from "./block-state";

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
    outputErrors: false,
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
 * throw is the middle layer refusing the pack. `refresh` is the overview's `refreshState`: the
 * application's update check, in at once by default.
 */
function fakeProject(
  blocks: FakeBlock[],
  outcome: (blockId: string) => Promise<void> | void = () => {},
  refresh: () => Promise<void> = async () => {},
) {
  const calls: Call[] = [];
  const project: UpdateBlocksProject = {
    overview: { getValue: async () => ({ blocks }), refreshState: refresh },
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
    check: unknownCheck,
    author: () => ({ authorId: "mcp", localVersion: ++version }),
    timeoutMs: 50_000,
    ...overrides,
  };
}

type Outcome = {
  blockId: string;
  label?: string;
  status: string;
  reason?: string;
  from?: unknown;
  to?: unknown;
  readiness?: { status: string; blockers?: { message: string }[]; moreBlockers?: number };
};
type Answer = {
  blocks: Outcome[];
  done: number;
  failed: number;
  skipped: number;
  unchanged: number;
  stoppedBy?: string;
  omitted?: number;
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

/** Holds the turn of block `blockId` with a change until the returned function is called. */
function holdQueue(project: UpdateBlocksProject, blockId: string): () => void {
  let release = () => {};
  void oneAtATime(project, asBlockId(blockId), async () => {
    await new Promise<void>((resolve) => (release = resolve));
  });
  return () => release();
}

/** Resolves once `condition` holds, checking every millisecond. */
async function until(condition: () => boolean): Promise<void> {
  while (!condition()) await new Promise((resolve) => setTimeout(resolve, 1));
}

/** No pack's flags are known. */
const unknownCheck = candidateChecker(
  async () => undefined,
  () => true,
);

/** The flags of a block that runs here: BlockModelV3, the PFrames and UI API this app has. */
const RUNNABLE: BlockCodeFeatureFlags = {
  requiresModelAPIVersion: 2,
  requiresUIAPIVersion: 3,
  requiresPFramesVersion: 4,
  requiresArgsIssues: true,
  supportsLazyState: true,
};

/**
 * A middle layer's check with fake capabilities: block API 1 and 2, UI API 1 to 3, PFrames 4,
 * args issues; the same class the middle layer enforces at load.
 */
function fakeCapabilities() {
  const caps = new RuntimeCapabilities()
    .addSupportedRequirement("requiresModelAPIVersion", 1)
    .addSupportedRequirement("requiresModelAPIVersion", 2)
    .addSupportedRequirement("requiresUIAPIVersion", 1)
    .addSupportedRequirement("requiresUIAPIVersion", 2)
    .addSupportedRequirement("requiresUIAPIVersion", 3)
    .addSupportedRequirement("requiresPFramesVersion", 4)
    .addSupportedRequirement("requiresArgsIssues");
  return mlRunsFlags({
    checkBlockCompatibility: (flags) => caps.checkCompatibility(flags),
  });
}

/** Flags known for these registry versions only, as the registry's listing gives them. */
function flagsByVersion(byVersion: Record<string, BlockCodeFeatureFlags>): PackFlagsLookup {
  return async (spec) =>
    spec.type === "from-registry-v2" ? byVersion[spec.id.version] : undefined;
}

/** A checker of the fake capabilities, with flags known for these versions. */
function checkerOf(byVersion: Record<string, BlockCodeFeatureFlags>) {
  return candidateChecker(flagsByVersion(byVersion), fakeCapabilities());
}

/** Flags that need a newer PFrames than the fake application has. */
const NEWER_PFRAMES: BlockCodeFeatureFlags = { ...RUNNABLE, requiresPFramesVersion: 5 };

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

/**
 * An update check that is not in until `arrive` is called; then `blocks` become `after`, the way
 * the overview offers a block's updates once the application's check is in.
 */
function pendingCheck(blocks: FakeBlock[], after: FakeBlock[]) {
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => (arrive = resolve));
  const refresh = async () => {
    await arrived;
    blocks.splice(0, blocks.length, ...after);
  };
  return { refresh, arrive };
}

/** Never in. */
const neverChecked = () => new Promise<void>(() => {});

/** Registry readers: one listing for any http(s) address; any other address cannot be read. */
const fakeRegistries: RegistryListings = {
  blockRegistryProvider: {
    getRegistry: (registryUrl) => {
      if (!/^https?:/.test(registryUrl))
        throw new Error(`Unknown protocol: ${registryUrl.split(":")[0]}:`);
      return { listBlockPacks: async () => [] };
    },
  },
};

describe("list_block_updates", () => {
  const blocks = [block("a"), upgradable("b"), upgradable("c")];

  test("lists only blocks with an update by default, every block with all", async () => {
    const { project } = fakeProject(blocks);
    const some = JSON.parse(
      (await listBlockUpdates(project, { projectId: P }, unknownCheck)).content[0].text,
    );
    expect(some.blocks.map((b: { blockId: string }) => b.blockId)).toEqual(["b", "c"]);
    expect(some).toMatchObject({ total: 2, offset: 0, hasMore: false });

    const every = JSON.parse(
      (await listBlockUpdates(project, { projectId: P, all: true }, unknownCheck)).content[0].text,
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
          unknownCheck,
        )
      ).content[0].text,
    );
    expect(result.blocks.map((b: { blockId: string }) => b.blockId)).toEqual(["b"]);
    expect(result).toMatchObject({ total: 2, hasMore: true, notFound: ["x"] });
  });

  test("waits for the application's update check before it lists", async () => {
    const blocks = [block("a")];
    const { refresh, arrive } = pendingCheck(blocks, [upgradable("a")]);
    const { project } = fakeProject(blocks, undefined, refresh);
    const answer = listBlockUpdates(project, { projectId: P }, unknownCheck);
    setTimeout(arrive, 5);
    const result = JSON.parse((await answer).content[0].text);
    expect(result.blocks.map((b: { blockId: string }) => b.blockId)).toEqual(["a"]);
    expect(result.blocks[0].recommended).toMatchObject({ version: "2.0.0" });
    expect(result.updateCheck).toBeUndefined();
  });

  test("says the update check is pending when it is not in, never that there is nothing", async () => {
    const { project } = fakeProject([block("a")], undefined, neverChecked);
    const result = JSON.parse(
      (await listBlockUpdates(project, { projectId: P }, unknownCheck, { updateCheckMs: 10 }))
        .content[0].text,
    );
    expect(result).toMatchObject({ blocks: [], updateCheck: "pending" });
    expect(result.note).toContain("has not finished");
  });

  async function listed(check: ReturnType<typeof checkerOf>) {
    const { project } = fakeProject([upgradable("b")]);
    const result = JSON.parse(
      (await listBlockUpdates(project, { projectId: P }, check)).content[0].text,
    );
    return result.blocks[0];
  }

  test("a candidate the application runs is ok; one without known flags is unknown", async () => {
    const b = await listed(checkerOf({ "2.0.0": RUNNABLE, "1.1.0": RUNNABLE }));
    expect(b.recommended).toEqual({
      version: "2.0.0",
      level: "major",
      spec: registrySpec("2.0.0"),
      compatibility: "ok",
    });
    // 1.0.1 is not the newest of its channel: the registry gives no flags for it.
    expect(b.available.map((c: { compatibility: string }) => c.compatibility)).toEqual([
      "ok",
      "ok",
      "unknown",
    ]);
  });

  test("a candidate that needs a newer PFrames or UI API needs a newer app, flags unnamed", async () => {
    const b = await listed(
      checkerOf({ "2.0.0": NEWER_PFRAMES, "1.1.0": { ...RUNNABLE, requiresUIAPIVersion: 4 } }),
    );
    // The recommended update stays what the middle layer recommends, and says it cannot run.
    expect(b.recommended).toEqual({
      version: "2.0.0",
      level: "major",
      spec: registrySpec("2.0.0"),
      compatibility: "needs-newer-app",
    });
    expect(b.available[1]).toEqual({
      version: "1.1.0",
      level: "minor",
      spec: registrySpec("1.1.0"),
      compatibility: "needs-newer-app",
    });
    expect(JSON.stringify(b)).not.toContain("requires");
  });

  test("a requirement the application has never heard of is incompatible too", async () => {
    const b = await listed(checkerOf({ "2.0.0": { ...RUNNABLE, requiresTimeTravel: true } }));
    expect(b.recommended.compatibility).toBe("needs-newer-app");
    expect(JSON.stringify(b)).not.toContain("requiresTimeTravel");
  });

  test("block API 1 is unsupported by this server though the application runs it", async () => {
    const b = await listed(checkerOf({ "2.0.0": { ...RUNNABLE, requiresModelAPIVersion: 1 } }));
    expect(b.recommended).toMatchObject({ compatibility: "ok", blockApi: "unsupported" });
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

  test("all: recommended leaves out what Update All leaves out", async () => {
    const dev: BlockPackSpec = { type: "dev-v2", folder: "/blocks/b", mtime: "1" };
    const pack: BlockPackSpec = { type: "from-pack-v2", packUrl: "file:///blocks/c" };
    const { project, calls } = fakeProject([
      upgradable("a"),
      block("b", { currentBlockPack: dev, updatedBlockPack: { ...dev, mtime: "2" } }),
      block("c", { currentBlockPack: pack, updatedBlockPack: pack }),
      upgradable("d", { isIncompatibleWithRuntime: true }),
    ]);
    const answer = answerOf(await run(project, { all: "recommended" }));
    expect(calls.map((c) => c.blockId)).toEqual(["a"]);
    expect(answer.blocks.map((b) => b.blockId)).toEqual(["a"]);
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

  test("a target known not to run here fails before it is applied; the rest go on", async () => {
    const { project, calls } = fakeProject([upgradable("a"), upgradable("b"), upgradable("c")]);
    const check = checkerOf({ "2.0.0": NEWER_PFRAMES, "1.1.0": RUNNABLE });
    const answer = answerOf(
      await run(
        project,
        {
          updates: [
            { blockId: asBlockId("a"), to: "recommended" },
            { blockId: asBlockId("b"), to: "minor" },
            { blockId: asBlockId("c"), to: targetSpec("2.0.0") },
          ],
        },
        { check },
      ),
    );
    expect(answer.blocks[0]).toMatchObject({
      blockId: "a",
      status: "failed",
      to: { version: "2.0.0" },
    });
    expect(answer.blocks[0].reason).toBe(NEEDS_NEWER_APP_TEXT);
    expect(answer.blocks[0].readiness).toBeUndefined();
    expect(answer.blocks[1]).toMatchObject({ blockId: "b", status: "done" });
    // A spec given explicitly is checked the same way.
    expect(answer.blocks[2]).toMatchObject({ blockId: "c", status: "failed" });
    expect(answer).toMatchObject({ done: 1, failed: 2 });
    expect(calls.map((c) => c.blockId)).toEqual(["b"]);
  });

  test("a target on block API 1 fails before it is applied", async () => {
    const { project, calls } = fakeProject([upgradable("a")]);
    const check = checkerOf({ "2.0.0": { ...RUNNABLE, requiresModelAPIVersion: 1 } });
    const answer = answerOf(await run(project, { all: "recommended" }, { check }));
    expect(answer.blocks[0]).toMatchObject({
      status: "failed",
      reason: UNSUPPORTED_BLOCK_API_TEXT,
    });
    expect(calls).toEqual([]);
  });

  test("a target whose flags are not known is applied", async () => {
    const { project, calls } = fakeProject([upgradable("a")]);
    const check = checkerOf({ "2.0.0": NEWER_PFRAMES });
    const answer = answerOf(
      await run(project, { updates: [{ blockId: asBlockId("a"), to: "patch" }] }, { check }),
    );
    expect(answer.blocks[0]).toMatchObject({ status: "done", to: { version: "1.0.1" } });
    expect(calls.map((c) => c.blockId)).toEqual(["a"]);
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
    const earlier = oneAtATime(project, asBlockId("a"), async () => {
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

  test("a cancel while a block waits for an earlier change of it skips it", async () => {
    const controller = new AbortController();
    const { project, calls } = fakeProject([upgradable("a"), upgradable("b"), upgradable("c")]);
    const release = holdQueue(project, "b");
    const updating = run(project, { all: "recommended" }, { signal: controller.signal });
    await until(() => calls.length === 1);
    await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort();
    release();
    const answer = answerOf(await updating);
    expect(calls.map((c) => c.blockId)).toEqual(["a"]);
    expect(answer.blocks.map((b) => b.status)).toEqual(["done", "skipped", "skipped"]);
    expect(answer.blocks[1].reason).toContain("cancelled while this block waited");
    expect(answer.stoppedBy).toBe("aborted");
  });

  test("a block whose turn comes after the timeout is skipped", async () => {
    const { project, calls } = fakeProject([upgradable("a"), upgradable("b")]);
    const release = holdQueue(project, "a");
    const updating = run(project, { all: "recommended" }, { timeoutMs: 10 });
    await new Promise((resolve) => setTimeout(resolve, 30));
    release();
    const answer = answerOf(await updating);
    expect(calls).toEqual([]);
    expect(answer.blocks.map((b) => b.status)).toEqual(["skipped", "skipped"]);
    expect(answer.blocks[0].reason).toContain("time ran out while this block waited");
    expect(answer.stoppedBy).toBe("timeout");
  });

  test("a large batch keeps its answer in bounds, with counts and every failed or skipped block", async () => {
    const total = 120;
    const controller = new AbortController();
    const blocks = Array.from({ length: total }, (_, i) =>
      upgradable(`block-${i}`, { title: `${i} ${"long label ".repeat(50)}` }),
    );
    const { project: base } = fakeProject(blocks, (blockId) => {
      const i = Number(blockId.slice("block-".length));
      if (i === 100) controller.abort();
      if (i % 6 === 0) throw new Error(`refused ${"because ".repeat(1000)}`);
    });
    // Every updated block comes back blocked by 20 long messages of its model.
    const project: UpdateBlocksProject = {
      ...base,
      getBlockReadiness: () => ({
        getValue: async () => ({
          args: {
            type: "blocked",
            issues: Array.from({ length: 20 }, (_, n) => ({
              severity: "error" as const,
              message: `issue ${n} ${"x".repeat(1000)}`,
            })),
          },
          prerun: { type: "staged", issues: [] },
          missingReferences: [],
        }),
      }),
    };
    const result = await run(project, { all: "recommended" }, { signal: controller.signal });
    expect(result.content[0].text.length).toBeLessThan(RESULT_CHAR_LIMIT);
    const answer = answerOf(result);
    const failed = blocks.filter((_, i) => i <= 100 && i % 6 === 0).map((b) => b.id);
    const skipped = blocks.slice(101).map((b) => b.id);
    expect(answer).toMatchObject({
      done: total - failed.length - skipped.length,
      failed: failed.length,
      skipped: skipped.length,
      unchanged: 0,
      stoppedBy: "aborted",
    });
    const ids = (status: string) =>
      answer.blocks.filter((b) => b.status === status).map((b) => b.blockId);
    expect(ids("failed")).toEqual(failed);
    expect(ids("skipped")).toEqual(skipped);
    expect(answer.omitted).toBeGreaterThan(0);
    expect(answer.blocks.length + (answer.omitted ?? 0)).toBe(total);
    expect(answer.note).toContain("list_block_updates");
    for (const b of answer.blocks) {
      expect(b.label?.length ?? 0).toBeLessThanOrEqual(UPDATE_LABEL_CHARS);
      expect(b.reason?.length ?? 0).toBeLessThanOrEqual(UPDATE_REASON_CHARS);
    }
  });

  test("an updated block's readiness is its status and the first blockers, cut", async () => {
    const { project: base } = fakeProject([upgradable("a")]);
    const project: UpdateBlocksProject = {
      ...base,
      getBlockReadiness: () => ({
        getValue: async () => ({
          args: {
            type: "blocked",
            issues: Array.from({ length: 5 }, (_, n) => ({
              severity: "error" as const,
              message: `issue ${n} ${"x".repeat(1000)}`,
            })),
          },
          prerun: { type: "staged", issues: [] },
          missingReferences: [],
        }),
      }),
    };
    const answer = answerOf(await run(project, { all: "recommended" }));
    const readiness = answer.blocks[0].readiness;
    expect(readiness?.blockers).toHaveLength(UPDATE_READINESS_BLOCKERS);
    expect(readiness?.moreBlockers).toBe(5 - UPDATE_READINESS_BLOCKERS);
    for (const b of readiness?.blockers ?? [])
      expect(b.message.length).toBeLessThanOrEqual(UPDATE_BLOCKER_CHARS);
    expect(answer.omitted).toBeUndefined();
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

  test("all: recommended waits for the update check, then updates what it recommends", async () => {
    const blocks = [block("a")];
    const { refresh, arrive } = pendingCheck(blocks, [upgradable("a")]);
    const { project, calls } = fakeProject(blocks, undefined, refresh);
    const answer = run(project, { all: "recommended" });
    setTimeout(arrive, 5);
    expect(answerOf(await answer)).toMatchObject({ done: 1 });
    expect(calls.map((c) => c.spec)).toEqual([registrySpec("2.0.0")]);
  });

  test("while the update check is not in, all: recommended changes nothing and says why", async () => {
    const { project, calls } = fakeProject([upgradable("a")], undefined, neverChecked);
    const result = await run(project, { all: "recommended" }, { updateCheckMs: 10 });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("has not finished");
    expect(result.content[0].text).toContain("Nothing was changed");
    expect(calls).toEqual([]);
  });

  test("while the update check is not in, only blocks named by a pack spec are updated", async () => {
    const { project, calls } = fakeProject(
      [upgradable("a"), upgradable("b")],
      undefined,
      neverChecked,
    );
    const answer = answerOf(
      await run(
        project,
        {
          updates: [
            { blockId: asBlockId("a"), to: "recommended" },
            { blockId: asBlockId("b"), to: targetSpec("1.1.0") },
          ],
        },
        { updateCheckMs: 10 },
      ),
    );
    expect(answer.blocks.map((b) => [b.blockId, b.status])).toEqual([
      ["a", "skipped"],
      ["b", "done"],
    ]);
    expect(answer.blocks[0].reason).toContain("has not finished");
    expect(calls.map((c) => c.blockId)).toEqual(["b"]);
  });

  test("a candidate's channel survives the input schema and reaches the update", async () => {
    const onBeta = { ...registrySpec("1.1.0"), channel: "beta" };
    const parsed = updateTargetInput.parse(onBeta);
    expect(parsed).toEqual(onBeta);
    expect(updateBlockSpecInput.parse(onBeta)).toEqual(onBeta);
    if (typeof parsed === "string") throw new Error("a spec parses as a spec");

    const { project, calls } = fakeProject([upgradable("a")]);
    await run(project, { updates: [{ blockId: asBlockId("a"), to: parsed }] });
    expect(calls[0].spec).toEqual(onBeta);
  });

  test("an address no registry reader can read fails nothing but its own block", async () => {
    const { project, calls } = fakeProject([upgradable("a"), upgradable("b")], (blockId) => {
      if (blockId === "a") throw new Error("Unknown protocol: ftp:");
    });
    const check = candidateChecker(registryFlagsLookup(fakeRegistries), () => true);
    const answer = answerOf(
      await run(
        project,
        {
          updates: [
            {
              blockId: asBlockId("a"),
              to: {
                type: "from-registry-v2",
                registryUrl: "ftp://example.test/",
                id: { organization: "org", name: "block", version: "1.1.0" },
              },
            },
            { blockId: asBlockId("b"), to: "minor" },
          ],
        },
        { check },
      ),
    );
    expect(answer.blocks.map((b) => [b.blockId, b.status])).toEqual([
      ["a", "failed"],
      ["b", "done"],
    ]);
    expect(answer.blocks[0].reason).toContain("Unknown protocol");
    expect(calls.map((c) => c.blockId)).toEqual(["a", "b"]);
  });

  test("a target that cannot be checked fails its block only", async () => {
    const { project, calls } = fakeProject([upgradable("a"), upgradable("b")]);
    const check = async (spec: BlockPackSpecAny) => {
      if (spec.type === "from-registry-v2" && spec.id.version === "1.0.1")
        throw new Error("listing unreadable");
      return { compatibility: "unknown" as const };
    };
    const answer = answerOf(
      await run(
        project,
        {
          updates: [
            { blockId: asBlockId("a"), to: "patch" },
            { blockId: asBlockId("b"), to: "minor" },
          ],
        },
        { check },
      ),
    );
    expect(answer.blocks.map((b) => [b.blockId, b.status])).toEqual([
      ["a", "failed"],
      ["b", "done"],
    ]);
    expect(answer.blocks[0].reason).toContain("listing unreadable");
    expect(calls.map((c) => c.blockId)).toEqual(["b"]);
  });

  test("says so when no block has a recommended update", async () => {
    const { project } = fakeProject([block("a")]);
    const answer = answerOf(await run(project, { all: "recommended" }));
    expect(answer.blocks).toEqual([]);
    expect(answer.note).toContain("No block");
  });
});
