import { describe, expect, test } from "vitest";
import { asBlockId, type BlockCodeFeatureFlags } from "@milaboratories/pl-model-common";
import { ModelAPIVersionMismatchError } from "@milaboratories/pl-errors";
import type { BlockReadiness } from "@milaboratories/pl-middle-layer";
import type {
  BlockDataProject,
  ChangeProject,
  OverviewBlock,
  OverviewProject,
  SetBlockDataInput,
  WriteOutcome,
} from "./block-state";
import {
  BLOCK_STATE_KEPT_FIELDS,
  blockStateResult,
  blockStatus,
  projectOverview,
  readinessOf,
  settleAfterChange,
  writeAndSettle,
  writeBlockData,
} from "./block-state";
import { RESULT_CHAR_LIMIT, textResult } from "./types";
import { UNSUPPORTED_BLOCK_API_TEXT } from "./block-api";
import { asPluginHandle } from "./ids";
import { DEFAULT_EXPRESSION_TIMEOUT_MS } from "./sandbox";
import type { Readiness } from "./readiness";
import type { Refusal } from "./errors";

type Payload = { operation: string; value: unknown; pluginId?: string };

/** Raw block storage of a BlockModelV3 block, in the format the SDK writes. */
function storage(data: unknown, plugins: Record<string, unknown> = {}) {
  return {
    __pl_a7f3e2b9__: "v1",
    __dataVersion: "v1",
    __data: data,
    __pluginRegistry: Object.fromEntries(Object.keys(plugins).map((h) => [h, `${h}Plugin`])),
    __plugins: Object.fromEntries(
      Object.entries(plugins).map(([h, d]) => [h, { __dataVersion: "v1", __data: d }]),
    ),
  };
}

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

describe("tool results", () => {
  test("binary data is replaced by its size", () => {
    const result = textResult({
      organization: { logo: { content: new Uint8Array(24439), mimeType: "image/png" } },
    });
    expect(JSON.parse(result.content[0].text)).toEqual({
      organization: { logo: { content: { bytes: 24439 }, mimeType: "image/png" } },
    });
  });

  test("a result over the limit is an outline with a hint, not an error", () => {
    const big = { small: 1, rows: Array.from({ length: 20000 }, (_, i) => `row-${i}`) };
    const result = textResult(big, { hint: "Use transform." });
    const text = result.content[0].text;
    expect(text.length).toBeLessThanOrEqual(RESULT_CHAR_LIMIT);
    expect("isError" in result).toBe(false);
    const parsed: unknown = JSON.parse(text);
    expect(parsed).toMatchObject({
      resultTooLarge: true,
      limit: RESULT_CHAR_LIMIT,
      hint: "Use transform.",
      outline: {
        type: "object",
        fields: { small: { type: "number" }, rows: { type: "array", length: 20000 } },
      },
    });
  });

  test("a result under the limit is the JSON itself", () => {
    expect(textResult({ a: 1 }).content[0].text).toBe('{"a":1}');
  });

  test("a result over the limit keeps the named top-level fields whole", () => {
    const big = {
      status: { ok: false, blockers: ["no input"] },
      rows: Array.from({ length: 20000 }, (_, i) => `row-${i}`),
      chars: "a field named like the outline's own",
    };
    const parsed: unknown = JSON.parse(
      textResult(big, { keep: ["status", "chars", "absent"] }).content[0].text,
    );
    expect(parsed).toMatchObject({
      resultTooLarge: true,
      status: { ok: false, blockers: ["no input"] },
      outline: { type: "object", fields: { rows: { type: "array", length: 20000 } } },
    });
    const outlined = parsed as { chars: unknown; note: string; outline: { fields: object } };
    // `chars` of the outline's head is not replaced by the field of that name.
    expect(typeof outlined.chars).toBe("number");
    expect(outlined.note).toContain("status are given whole");
    expect(Object.keys(outlined.outline.fields)).toEqual(["rows", "chars"]);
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
