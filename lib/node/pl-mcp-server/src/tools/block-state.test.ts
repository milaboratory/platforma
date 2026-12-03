import { describe, expect, test } from "vitest";
import { asBlockId, type BlockCodeFeatureFlags } from "@milaboratories/pl-model-common";
import { ModelAPIVersionMismatchError } from "@milaboratories/pl-errors";
import type { MutateBlockStorageOps } from "@milaboratories/pl-middle-layer";
import { BlockStorageChangedError } from "@milaboratories/pl-middle-layer";
import type { BlockDataProject, ChangeProject, SetBlockDataInput } from "./block-state";
import {
  blockStatus,
  settleAfterChange,
  setBlockData,
  WRITE_RETRIES,
  writeAndSettle,
} from "./block-state";
import { RESULT_CHAR_LIMIT, textResult } from "./types";
import { UNSUPPORTED_BLOCK_API_TEXT } from "./block-api";
import { asPluginHandle } from "./ids";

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
    mutate?: (payload: Payload, ops: MutateBlockStorageOps | undefined) => void;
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
    mutateBlockStorage: async (_blockId, payload, _author, ops) => {
      options.mutate?.(payload, ops);
      writes.push(payload);
    },
  };
  return { project, writes };
}

const author = { authorId: "test", localVersion: 1 };

function input(
  overrides: Partial<SetBlockDataInput>,
): Omit<SetBlockDataInput, "projectId" | "wait" | "timeout"> {
  return { blockId: asBlockId("b1"), ...overrides };
}

type Result = { content: { text: string }[]; isError?: boolean };

function json(result: Result): unknown {
  expect(result.isError).toBeUndefined();
  return JSON.parse(result.content[0].text);
}

function errorText(result: Result): string {
  expect(result.isError).toBe(true);
  return result.content[0].text;
}

describe("set_block_data", () => {
  test("a block on block API 1, refused by the middle layer, gets the shared error", async () => {
    const { project, writes } = stubProject(storage({ a: 1 }), {
      mutate: () => {
        throw new ModelAPIVersionMismatchError("b1", 2, 1);
      },
    });
    const result = await setBlockData(project, author, input({ data: { a: 2 } }));
    expect(errorText(result)).toBe(UNSUPPORTED_BLOCK_API_TEXT);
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
    const result = await setBlockData(project, author, input({ data: { a: 2 } }));
    expect(errorText(result)).toBe(UNSUPPORTED_BLOCK_API_TEXT);
    expect(writes).toEqual([]);
    expect(mutated).toBe(false);
  });

  test("a block whose pack is not loaded yet is left to the middle layer's check", async () => {
    const { project, writes } = stubProject(storage({ a: 1 }), { featureFlags: undefined });
    const result = await setBlockData(project, author, input({ data: { a: 2 } }));
    expect(json(result)).toMatchObject({ ok: true });
    expect(writes).toHaveLength(1);
  });

  test("writes the data whole: an `args` key is not unwrapped", async () => {
    const { project, writes } = stubProject(storage({ args: { a: 0 }, other: 1 }));
    const result = await setBlockData(
      project,
      author,
      input({ data: { args: { a: 1 }, other: 2 } }),
    );
    expect(json(result)).toEqual({
      ok: true,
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
    const result = await setBlockData(project, author, input({ data: { numbers: [10, 20] } }));
    const text = errorText(result);
    expect(text).toContain("labels, description");
    expect(text).toContain("removeKeys");
    expect(writes).toEqual([]);
  });

  test("removeKeys lets the named keys go", async () => {
    const { project, writes } = stubProject(storage({ a: 1, b: 2, c: 3 }));
    const refused = await setBlockData(
      project,
      author,
      input({ data: { a: 1 }, removeKeys: ["b"] }),
    );
    expect(errorText(refused)).toContain(": c.");
    const result = await setBlockData(
      project,
      author,
      input({ data: { a: 1 }, removeKeys: ["b", "c"] }),
    );
    expect(json(result)).toMatchObject({ ok: true });
    expect(writes).toEqual([{ operation: "update-block-data", value: { a: 1 } }]);
  });

  test("an equal value is not written", async () => {
    const { project, writes } = stubProject(storage({ a: 1, b: [1, 2] }));
    const result = await setBlockData(project, author, input({ data: { b: [1, 2], a: 1 } }));
    expect(json(result)).toEqual({ ok: true, unchanged: true, changes: [] });
    expect(writes).toEqual([]);
  });

  test("an update expression computes the new data from the current one", async () => {
    const { project, writes } = stubProject(storage({ numbers: [1], labels: ["x"] }));
    const result = await setBlockData(
      project,
      author,
      input({ update: "({ ...data, numbers: [...data.numbers, 2] })" }),
    );
    expect(json(result)).toMatchObject({
      ok: true,
      changes: [{ path: "numbers[1]", op: "add", to: 2 }],
    });
    expect(writes).toEqual([
      { operation: "update-block-data", value: { numbers: [1, 2], labels: ["x"] } },
    ]);
  });

  test("data and update together, or neither, are refused", async () => {
    const { project, writes } = stubProject(storage({ a: 1 }));
    errorText(await setBlockData(project, author, input({})));
    errorText(await setBlockData(project, author, input({ data: { a: 1 }, update: "data" })));
    expect(writes).toEqual([]);
  });

  test("an object is not replaced by a value of another type", async () => {
    const { project, writes } = stubProject(storage({ a: 1 }));
    expect(errorText(await setBlockData(project, author, input({ data: [1] })))).toContain(
      "must be an object",
    );
    expect(writes).toEqual([]);
  });

  test("writes a plugin's data with its handle", async () => {
    const { project, writes } = stubProject(
      storage({ a: 1 }, { counter: { count: 10, lastIncrement: "x" } }),
    );
    const result = await setBlockData(
      project,
      author,
      input({ pluginId: asPluginHandle("counter"), data: { count: 11, lastIncrement: "x" } }),
    );
    expect(json(result)).toMatchObject({
      ok: true,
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
    const result = await setBlockData(
      project,
      author,
      input({ pluginId: asPluginHandle("counter"), data: { count: 11 } }),
    );
    expect(errorText(result)).toContain("last");
    expect(writes).toEqual([]);
  });

  test("an unknown plugin handle is refused and nothing is written", async () => {
    const { project, writes } = stubProject(storage({ a: 1 }, { counter: { count: 1 } }));
    const result = await setBlockData(
      project,
      author,
      input({ pluginId: asPluginHandle("nope"), data: { count: 2 } }),
    );
    const text = errorText(result);
    expect(text).toContain('no plugin "nope"');
    expect(text).toContain("counter");
    expect(writes).toEqual([]);
  });

  test.each(["toString", "constructor", "__proto__", "hasOwnProperty"])(
    "a plugin handle %s that only the prototype has is refused and nothing is written",
    async (handle) => {
      const { project, writes } = stubProject(storage({ a: 1 }, { counter: { count: 1 } }));
      for (const call of [{ data: { count: 2 } }, { update: "({ ...data, count: 2 })" }]) {
        const result = await setBlockData(
          project,
          author,
          input({ pluginId: asPluginHandle(handle), ...call }),
        );
        const text = errorText(result);
        expect(text).toContain(`no plugin "${handle}"`);
        expect(text).toContain("counter");
      }
      expect(writes).toEqual([]);
    },
  );

  test("a plugin whose handle is a prototype key is written as any other", async () => {
    const { project, writes } = stubProject(storage({ a: 1 }, { constructor: { count: 1 } }));
    const result = await setBlockData(
      project,
      author,
      input({ pluginId: asPluginHandle("constructor"), data: { count: 2 } }),
    );
    expect(json(result)).toMatchObject({ ok: true });
    expect(writes).toEqual([
      { operation: "update-plugin-data", pluginId: "constructor", value: { count: 2 } },
    ]);
  });

  test("a write that finds the data changed is computed again on the new data", async () => {
    // The read says {count: 0}; another write has stored {count: 5, extra: 1} meanwhile.
    let stored = storage({ count: 5, extra: 1 });
    const { project, writes } = stubProject(storage({ count: 0 }), {
      mutate: (payload, ops) => {
        if (ops?.precondition !== undefined && !ops.precondition(stored))
          throw new BlockStorageChangedError(asBlockId("b1"), stored);
        stored = storage(payload.value);
      },
    });
    const result = await setBlockData(
      project,
      author,
      input({ update: "({ ...data, count: data.count + 1 })" }),
    );
    expect(json(result)).toEqual({
      ok: true,
      changes: [{ path: "count", op: "replace", from: 5, to: 6 }],
    });
    // The first try was refused by the precondition; only the second one is recorded as stored.
    expect(stored.__data).toEqual({ count: 6, extra: 1 });
    expect(writes.at(-1)).toEqual({
      operation: "update-block-data",
      value: { count: 6, extra: 1 },
    });
  });

  test("the guards run again on the new data", async () => {
    // A key added in between must not be dropped by a write computed from the earlier read.
    const stored = storage({ a: 1, added: true });
    const { project } = stubProject(storage({ a: 1 }), {
      mutate: (_payload, ops) => {
        if (ops?.precondition !== undefined && !ops.precondition(stored))
          throw new BlockStorageChangedError(asBlockId("b1"), stored);
      },
    });
    const result = await setBlockData(project, author, input({ data: { a: 2 } }));
    expect(errorText(result)).toContain("added");
  });

  test("a write whose data keeps changing is refused after the retries", async () => {
    let tries = 0;
    const { project } = stubProject(storage({ n: 0 }), {
      mutate: () => {
        tries++;
        throw new BlockStorageChangedError(asBlockId("b1"), storage({ n: tries }));
      },
    });
    const result = await setBlockData(project, author, input({ update: "({ n: data.n + 1 })" }));
    expect(errorText(result)).toContain("changed while writing");
    expect(tries).toBe(WRITE_RETRIES + 1);
  });

  test("ten writes at once to one block all land", async () => {
    // The read always shows the first value (a state that lags behind the writes); the stored
    // storage is what the precondition sees.
    let stored = storage({ count: 0 });
    const { project } = stubProject(storage({ count: 0 }), {
      mutate: (payload, ops) => {
        if (ops?.precondition !== undefined && !ops.precondition(stored))
          throw new BlockStorageChangedError(asBlockId("b1"), stored);
        stored = storage(payload.value);
      },
    });
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        setBlockData(project, author, input({ update: "({ count: data.count + 1 })" })),
      ),
    );
    for (const result of results) expect(json(result)).toMatchObject({ ok: true });
    expect(stored.__data).toEqual({ count: 10 });
  });

  test("the precondition compares the plugin's data for a plugin write", async () => {
    let seen: MutateBlockStorageOps | undefined;
    const { project } = stubProject(storage({ a: 1 }, { counter: { n: 1 } }), {
      mutate: (_payload, ops) => {
        seen = ops;
      },
    });
    await setBlockData(
      project,
      author,
      input({ pluginId: asPluginHandle("counter"), data: { n: 2 } }),
    );
    const precondition = seen?.precondition;
    expect(precondition?.(storage({ a: 99 }, { counter: { n: 1 } }))).toBe(true);
    expect(precondition?.(storage({ a: 1 }, { counter: { n: 3 } }))).toBe(false);
    expect(precondition?.(storage({ a: 1 }))).toBe(false);
  });

  test("an unknown block is refused", async () => {
    const { project, writes } = stubProject(storage({ a: 1 }));
    const result = await setBlockData(project, author, {
      ...input({ data: {} }),
      blockId: asBlockId("zz"),
    });
    expect(errorText(result)).toContain("not found");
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
    const result = await setBlockData(
      project,
      author,
      input({ update: `({ ...data, files: [${JSON.stringify(changed)}] })` }),
      ls,
    );
    expect(errorText(result)).toMatch(/files\[0\]: File has changed.*Nothing was changed/s);
    expect(writes).toEqual([]);
  });

  test("a stored handle whose file changed does not block a write next to it", async () => {
    const { project, writes } = stubProject(storage({ files: [changed], label: "a" }));
    const result = await setBlockData(
      project,
      author,
      input({ data: { files: [changed, good], label: "b" } }),
      ls,
    );
    expect(json(result)).toMatchObject({ ok: true });
    expect(writes).toHaveLength(1);
  });
});

describe("set_block_data and binary data shown as {bytes: N}", () => {
  /** 24 bytes as a typed array is stored after it went through JSON: keyed "0".."23". */
  const storedBytes = Object.fromEntries(Array.from({ length: 24 }, (_, i) => [String(i), i]));

  test("a stub written back over binary data is refused, naming its path", async () => {
    const { project, writes } = stubProject(
      storage({ title: "a", logo: { mimeType: "image/png", content: storedBytes } }),
    );
    const result = await setBlockData(
      project,
      author,
      input({ data: { title: "b", logo: { mimeType: "image/png", content: { bytes: 24 } } } }),
    );
    const text = errorText(result);
    expect(text).toContain("logo.content");
    expect(text).toContain("`update`");
    expect(writes).toEqual([]);
  });

  test("an update expression that puts the stub in is refused too", async () => {
    const { project, writes } = stubProject(storage({ blob: storedBytes }));
    const result = await setBlockData(
      project,
      author,
      input({ update: "({ ...data, blob: { bytes: 24 } })" }),
    );
    expect(errorText(result)).toContain("at blob,");
    expect(writes).toEqual([]);
  });

  test("a stub written back into plugin data is refused", async () => {
    const { project, writes } = stubProject(
      storage({ a: 1 }, { counter: { buf: { type: "Buffer", data: [1, 2, 3] } } }),
    );
    const result = await setBlockData(
      project,
      author,
      input({ pluginId: asPluginHandle("counter"), data: { buf: { bytes: 3 } } }),
    );
    expect(errorText(result)).toContain("at buf,");
    expect(writes).toEqual([]);
  });

  test("an update of another field keeps the binary data", async () => {
    const { project, writes } = stubProject(storage({ title: "a", logo: storedBytes }));
    const result = await setBlockData(
      project,
      author,
      input({ update: '({ ...data, title: "b" })' }),
    );
    expect(json(result)).toEqual({
      ok: true,
      changes: [{ path: "title", op: "replace", from: "a", to: "b" }],
    });
    expect(writes).toEqual([
      { operation: "update-block-data", value: { title: "b", logo: storedBytes } },
    ]);
  });

  test("a stub moved by an array shift is refused", async () => {
    const other = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [String(i), 255 - i]));
    const { project, writes } = stubProject(storage({ files: [storedBytes, other] }));
    // The first file removed, the second read as a stub and written back at index 0.
    const result = await setBlockData(project, author, input({ data: { files: [{ bytes: 20 }] } }));
    expect(errorText(result)).toContain("files[0]");
    expect(writes).toEqual([]);
  });

  test("a stub moved to another key is refused", async () => {
    const { project, writes } = stubProject(storage({ logo: storedBytes, icon: null }));
    const result = await setBlockData(
      project,
      author,
      input({ data: { logo: null, icon: { bytes: 24 } } }),
    );
    expect(errorText(result)).toContain("icon");
    expect(writes).toEqual([]);
  });

  test("a stub the stored value holds as it is, at the same path, may stay", async () => {
    const { project, writes } = stubProject(
      storage({ title: "a", logo: storedBytes, limits: { bytes: 7 } }),
    );
    const result = await setBlockData(
      project,
      author,
      input({ update: '({ ...data, title: "b", limits: { bytes: 7 } })' }),
    );
    expect(json(result)).toMatchObject({ ok: true });
    expect(writes).toHaveLength(1);
  });

  test("a genuine {bytes: 5} where the stored value holds no binary data is written", async () => {
    const { project, writes } = stubProject(storage({ limits: { bytes: 1 } }));
    const result = await setBlockData(project, author, input({ data: { limits: { bytes: 5 } } }));
    expect(json(result)).toMatchObject({ ok: true });
    expect(writes).toEqual([{ operation: "update-block-data", value: { limits: { bytes: 5 } } }]);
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
      blockId: asBlockId("b1"),
      data: { a: 2 },
    });
    expect(json(result)).toMatchObject({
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
