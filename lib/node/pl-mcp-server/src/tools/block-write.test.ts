import { describe, expect, test } from "vitest";
import { asBlockId, type BlockCodeFeatureFlags } from "@milaboratories/pl-model-common";
import { ModelAPIVersionMismatchError } from "@milaboratories/pl-errors";
import type { BlockDataProject, ChangeProject, WriteOutcome } from "./block-write";
import type { SetBlockDataInput } from "./block-data";
import { settleAfterChange, writeBlockData } from "./block-write";
import { writeAndSettle } from "./block-data";
import { UNSUPPORTED_BLOCK_API_TEXT } from "./block-api";
import { asPluginHandle } from "./ids";
import { DEFAULT_EXPRESSION_TIMEOUT_MS } from "./sandbox";
import type { Refusal } from "./errors";
import { storage } from "../test/block-storage";

type Payload = { operation: string; value: unknown; pluginId?: string };

/** The feature flags of a BlockModelV3 block, as the project overview gives them. */
const V3_FLAGS: BlockCodeFeatureFlags = { requiresModelAPIVersion: 2 };

/** A project with one block `b1` whose storage is `blockStorage`. It records the storage writes. */
function stubProject(
  blockStorage: unknown,
  options: {
    mutate?: (payload: Payload) => void;
    /**
     * The block's feature flags in the overview; a BlockModelV3 block's when not given, none
     * (the pack not loaded yet) when given as `undefined`.
     */
    featureFlags?: BlockCodeFeatureFlags | undefined;
  } = {},
) {
  const writes: Payload[] = [];
  const project: BlockDataProject = {
    overview: {
      getValue: async () => ({
        blocks: [
          { id: "b1", featureFlags: "featureFlags" in options ? options.featureFlags : V3_FLAGS },
        ],
      }),
    },
    getBlockState: () => ({ getValue: async () => ({ blockStorage }) }),
    mutateBlockStorage: async (_blockId, payload) => {
      options.mutate?.(payload);
      writes.push(payload);
    },
  };
  return { project, writes };
}

const author = { authorId: "test", localVersion: 1 };

function input(
  overrides: Partial<SetBlockDataInput>,
): Omit<SetBlockDataInput, "projectId" | "wait" | "timeout"> {
  return { blockId: asBlockId("b1"), updateTimeout: DEFAULT_EXPRESSION_TIMEOUT_MS, ...overrides };
}

/** What a written outcome says: whether the value was unchanged, and the changed paths. */
function written(outcome: WriteOutcome) {
  if (outcome.kind !== "written") throw new Error(outcome.refusal.message);
  return { unchanged: outcome.unchanged, ...outcome.changes };
}

/** The refusal of a refused write. */
function refusalOf(outcome: WriteOutcome): Refusal {
  if (outcome.kind !== "refused") throw new Error("The write was not refused");
  return outcome.refusal;
}

describe("set_block_data", () => {
  test("a block on block API 1, refused by the middle layer, gets the shared error", async () => {
    const { project, writes } = stubProject(storage({ a: 1 }), {
      mutate: () => {
        throw new ModelAPIVersionMismatchError("b1", 2, 1);
      },
    });
    const result = await writeBlockData({ project, author, input: input({ data: { a: 2 } }) });
    expect(refusalOf(result)).toEqual({
      code: "unsupported-block-api",
      message: UNSUPPORTED_BLOCK_API_TEXT,
    });
    expect(writes).toEqual([]);
  });

  test("a block on block API 1 gets the shared error before its data is looked at", async () => {
    // Storage of block API 1: the data the agent sends would drop its top-level keys, which is
    // refused on its own; the block API is checked first.
    let mutated = false;
    const { project, writes } = stubProject(
      { args: { a: 1 }, uiState: {} },
      {
        featureFlags: {},
        mutate: () => {
          mutated = true;
        },
      },
    );
    const result = await writeBlockData({ project, author, input: input({ data: { a: 2 } }) });
    expect(refusalOf(result).code).toBe("unsupported-block-api");
    expect(writes).toEqual([]);
    expect(mutated).toBe(false);
  });

  test("a block whose pack is not loaded yet is left to the middle layer's check", async () => {
    const { project, writes } = stubProject(storage({ a: 1 }), { featureFlags: undefined });
    const result = await writeBlockData({ project, author, input: input({ data: { a: 2 } }) });
    expect(written(result).unchanged).toBe(false);
    expect(writes).toHaveLength(1);
  });

  test("writes the data whole: an `args` key is not unwrapped", async () => {
    const { project, writes } = stubProject(storage({ args: { a: 0 }, other: 1 }));
    const result = await writeBlockData({
      project,
      author,
      input: input({ data: { args: { a: 1 }, other: 2 } }),
    });
    expect(written(result)).toEqual({
      unchanged: false,
      changes: [
        { path: "args.a", op: "replace", from: 0, to: 1 },
        { path: "other", op: "replace", from: 1, to: 2 },
      ],
    });
    expect(writes).toEqual([
      { operation: "update-block-data", value: { args: { a: 1 }, other: 2 } },
    ]);
  });

  test("refuses a write that drops top-level keys", async () => {
    const { project, writes } = stubProject(storage({ numbers: [1], labels: [], description: "" }));
    const result = await writeBlockData({
      project,
      author,
      input: input({ data: { numbers: [10, 20] } }),
    });
    const { code, message } = refusalOf(result);
    expect(code).toBe("data-drops-keys");
    expect(message).toContain("labels, description");
    expect(refusalOf(result).hint).toContain("removeKeys");
    expect(writes).toEqual([]);
  });

  test("removeKeys lets the named keys go", async () => {
    const { project, writes } = stubProject(storage({ a: 1, b: 2, c: 3 }));
    const refused = await writeBlockData({
      project,
      author,
      input: input({ data: { a: 1 }, removeKeys: ["b"] }),
    });
    expect(refusalOf(refused).code).toBe("data-drops-keys");
    expect(refusalOf(refused).message).toContain(": c.");
    const result = await writeBlockData({
      project,
      author,
      input: input({ data: { a: 1 }, removeKeys: ["b", "c"] }),
    });
    expect(written(result).unchanged).toBe(false);
    expect(writes).toEqual([{ operation: "update-block-data", value: { a: 1 } }]);
  });

  test("an equal value is not written", async () => {
    const { project, writes } = stubProject(storage({ a: 1, b: [1, 2] }));
    const result = await writeBlockData({
      project,
      author,
      input: input({ data: { b: [1, 2], a: 1 } }),
    });
    expect(written(result)).toEqual({ unchanged: true, changes: [] });
    expect(writes).toEqual([]);
  });

  test("an update expression computes the new data from the current one", async () => {
    const { project, writes } = stubProject(storage({ numbers: [1], labels: ["x"] }));
    const result = await writeBlockData({
      project,
      author,
      input: input({ update: "({ ...data, numbers: [...data.numbers, 2] })" }),
    });
    expect(written(result)).toMatchObject({
      unchanged: false,
      changes: [{ path: "numbers[1]", op: "add", to: 2 }],
    });
    expect(writes).toEqual([
      { operation: "update-block-data", value: { numbers: [1, 2], labels: ["x"] } },
    ]);
  });

  test("an update expression that changes `data` in place writes every change", async () => {
    const { project, writes } = stubProject(
      storage({ a: 1, gone: true, nested: { b: 1 }, list: [1] }),
    );
    const result = await writeBlockData({
      project,
      author,
      input: input({
        update:
          "(() => { data.a = 2; data.nested.b = 2; delete data.gone; data.added = 3; " +
          "data.list.push(2); return data; })()",
        removeKeys: ["gone"],
      }),
    });
    expect(written(result)).toMatchObject({ unchanged: false });
    expect(writes).toEqual([
      {
        operation: "update-block-data",
        value: { a: 2, nested: { b: 2 }, list: [1, 2], added: 3 },
      },
    ]);
  });

  test("data and update together, or neither, are refused", async () => {
    const { project, writes } = stubProject(storage({ a: 1 }));
    expect(refusalOf(await writeBlockData({ project, author, input: input({}) })).code).toBe(
      "invalid-arguments",
    );
    expect(
      refusalOf(
        await writeBlockData({ project, author, input: input({ data: { a: 1 }, update: "data" }) }),
      ).code,
    ).toBe("invalid-arguments");
    expect(writes).toEqual([]);
  });

  test("an object is not replaced by a value of another type", async () => {
    const { project, writes } = stubProject(storage({ a: 1 }));
    expect(
      refusalOf(await writeBlockData({ project, author, input: input({ data: [1] }) })),
    ).toMatchObject({
      code: "data-not-object",
      message: expect.stringContaining("must be an object"),
    });
    expect(writes).toEqual([]);
  });

  test("writes a plugin's data with its handle", async () => {
    const { project, writes } = stubProject(
      storage({ a: 1 }, { counter: { count: 10, lastIncrement: "x" } }),
    );
    const result = await writeBlockData({
      project,
      author,
      input: input({
        pluginId: asPluginHandle("counter"),
        data: { count: 11, lastIncrement: "x" },
      }),
    });
    expect(written(result)).toMatchObject({
      unchanged: false,
      changes: [{ path: "count", op: "replace", from: 10, to: 11 }],
    });
    expect(writes).toEqual([
      {
        operation: "update-plugin-data",
        pluginId: asPluginHandle("counter"),
        value: { count: 11, lastIncrement: "x" },
      },
    ]);
  });

  test("the plugin data is guarded too", async () => {
    const { project, writes } = stubProject(storage({}, { counter: { count: 10, last: "x" } }));
    const result = await writeBlockData({
      project,
      author,
      input: input({ pluginId: asPluginHandle("counter"), data: { count: 11 } }),
    });
    expect(refusalOf(result).code).toBe("data-drops-keys");
    expect(writes).toEqual([]);
  });

  test("an unknown plugin handle is refused and nothing is written", async () => {
    const { project, writes } = stubProject(storage({ a: 1 }, { counter: { count: 1 } }));
    const result = await writeBlockData({
      project,
      author,
      input: input({ pluginId: asPluginHandle("nope"), data: { count: 2 } }),
    });
    const { code, message } = refusalOf(result);
    expect(code).toBe("plugin-not-found");
    expect(message).toContain('no plugin "nope"');
    expect(refusalOf(result).hint).toContain("counter");
    expect(writes).toEqual([]);
  });

  test.each(["toString", "constructor", "__proto__", "hasOwnProperty"])(
    "a plugin handle %s that only the prototype has is refused and nothing is written",
    async (handle) => {
      const { project, writes } = stubProject(storage({ a: 1 }, { counter: { count: 1 } }));
      for (const call of [{ data: { count: 2 } }, { update: "({ ...data, count: 2 })" }]) {
        const result = await writeBlockData({
          project,
          author,
          input: input({ pluginId: asPluginHandle(handle), ...call }),
        });
        expect(refusalOf(result).code).toBe("plugin-not-found");
      }
      expect(writes).toEqual([]);
    },
  );

  test("a plugin whose handle is a prototype key is written as any other", async () => {
    const { project, writes } = stubProject(storage({ a: 1 }, { constructor: { count: 1 } }));
    const result = await writeBlockData({
      project,
      author,
      input: input({ pluginId: asPluginHandle("constructor"), data: { count: 2 } }),
    });
    expect(written(result).unchanged).toBe(false);
    expect(writes).toEqual([
      { operation: "update-plugin-data", pluginId: "constructor", value: { count: 2 } },
    ]);
  });

  test("an unknown block is refused", async () => {
    const { project, writes } = stubProject(storage({ a: 1 }));
    const result = await writeBlockData({
      project,
      author,
      input: {
        ...input({ data: {} }),
        blockId: asBlockId("zz"),
      },
    });
    expect(refusalOf(result).code).toBe("block-not-found");
    expect(writes).toEqual([]);
  });
});

describe("set_block_data and import handles", () => {
  const handle = (p: string) =>
    `upload://upload/${encodeURIComponent(JSON.stringify({ localPath: p }))}`;
  const good = handle("/data/good.fastq");
  const changed = handle("/data/changed.fastq");
  /** An ls driver for which only `good` names an unchanged file. */
  const ls = {
    getLocalFileSize: async (h: string) => {
      if (h !== good) throw new Error("File has changed since the handle was created.");
      return 1;
    },
  };

  test("a new handle whose file changed is refused by its path; nothing is written", async () => {
    const { project, writes } = stubProject(storage({ files: [] }));
    const result = await writeBlockData({
      project,
      author,
      input: input({ update: `({ ...data, files: [${JSON.stringify(changed)}] })` }),
      importHandles: ls,
    });
    expect(refusalOf(result)).toMatchObject({
      code: "invalid-import-handles",
      message: expect.stringMatching(/files\[0\]: File has changed.*Nothing was changed/s),
    });
    expect(writes).toEqual([]);
  });

  test("a stored handle whose file changed does not block a write next to it", async () => {
    const { project, writes } = stubProject(storage({ files: [changed], label: "a" }));
    const result = await writeBlockData({
      project,
      author,
      input: input({ data: { files: [changed, good], label: "b" } }),
      importHandles: ls,
    });
    expect(result.kind).toBe("written");
    expect(writes).toHaveLength(1);
  });
});

describe("a write whose block cannot be read afterwards", () => {
  /** A block `b1` whose storage writes land, and whose state then fails to read. */
  function projectFailingAfterWrite() {
    const writes: Payload[] = [];
    const block = {
      id: "b1",
      featureFlags: V3_FLAGS,
      calculationStatus: "NotCalculated" as const,
      stale: true,
      canRun: true,
      outputErrors: false,
      missingReference: false,
      upstreams: [],
    };
    const project: BlockDataProject & ChangeProject = {
      overview: { getValue: async () => ({ blocks: [block] }) },
      getBlockState: () => ({
        getValue: async () => ({ blockStorage: storage({ a: 1 }) }),
        getFullValue: async () => {
          throw new Error("backend went away");
        },
        awaitChange: async () => {},
      }),
      getBlockReadiness: () => ({ getValue: async () => undefined }),
      mutateBlockStorage: async (_blockId, payload) => {
        writes.push(payload);
      },
    };
    return { project, writes };
  }

  test("is ok with settled: false and the error, so the agent does not write again", async () => {
    const { project, writes } = projectFailingAfterWrite();
    const result = await writeAndSettle(project, author, {
      ...input({ data: { a: 2 } }),
      wait: true,
      timeout: 1000,
    });
    expect(result).toMatchObject({ kind: "changed" });
    expect(result.kind === "changed" ? result.change : undefined).toMatchObject({
      ok: true,
      changes: [{ path: "a", op: "replace", from: 1, to: 2 }],
      settled: false,
      settleError: "backend went away",
    });
    expect(writes).toHaveLength(1);
  });

  test("settleAfterChange never throws", async () => {
    const { project } = projectFailingAfterWrite();
    expect(
      await settleAfterChange(project, asBlockId("b1"), {
        wait: true,
        timeoutMs: 1000,
        notePrerun: false,
      }),
    ).toMatchObject({ settled: false, settleError: "backend went away" });
  });
});
