import { describe, expect, test } from "vitest";
import { asBlockId, type BlockCodeFeatureFlags } from "@milaboratories/pl-model-common";
import { ModelAPIVersionMismatchError } from "@milaboratories/pl-errors";
import type {
  BlockParamsModel,
  MutateBlockStorageOps,
  VersionedBlockData,
} from "@milaboratories/pl-middle-layer";
import { BlockStorageChangedError } from "@milaboratories/pl-middle-layer";
import type { BlockParamsProject, SetBlockParamsInput } from "./block-params";
import { setBlockParams } from "./block-params";
import { WRITE_RETRIES } from "./block-state";
import { UNSUPPORTED_BLOCK_API_TEXT } from "./block-api";
import { isRecord } from "./value-outline";

type Payload = { operation: string; value: unknown };

/**
 * The data of the block in these tests: a threshold and groups the params drive, a file preset
 * the params cannot express, resources the kind accepts and the params leave out, and view state.
 */
type Data = {
  threshold: unknown;
  groups: { id: string; label: string; color: string }[];
  preset: { type: "name"; name: string } | { type: "file"; file: string };
  memGB?: number;
  view: { sort: string };
};

function data(overrides: Partial<Data> = {}): Data {
  return {
    threshold: 1,
    groups: [
      { id: "g1", label: "Group 1", color: "red" },
      { id: "g2", label: "Group 2", color: "blue" },
    ],
    preset: { type: "name", name: "default" },
    view: { sort: "asc" },
    ...overrides,
  };
}

/** Raw block storage of a BlockModelV3 block, in the format the SDK writes. */
function storage(value: unknown, dataVersion = "v2") {
  return {
    __pl_a7f3e2b9__: "v1",
    __dataVersion: dataVersion,
    __data: value,
    __pluginRegistry: {},
    __plugins: {},
  };
}

/** `templateParams` of the test block. */
function templateParams(d: unknown): unknown {
  if (!isRecord(d) || !Array.isArray(d.groups) || !isRecord(d.preset))
    throw new Error("not the test block's data");
  return {
    threshold: d.threshold,
    groups: d.groups.map((g: unknown) => (isRecord(g) ? { id: g.id, label: g.label } : g)),
    ...(d.preset.type === "name" ? { preset: d.preset } : {}),
  };
}

/** `init` of the test block, data version v2; the kind accepts numeric thresholds only. */
function init(p: unknown): VersionedBlockData {
  if (!isRecord(p) || typeof p.threshold !== "number" || !Array.isArray(p.groups))
    throw new Error("threshold must be a number");
  return {
    dataVersion: "v2",
    data: {
      threshold: p.threshold,
      groups: p.groups.map((g: unknown) => (isRecord(g) ? { ...g, color: "auto" } : g)),
      preset: p.preset ?? { type: "name", name: "default" },
      ...(p.memGB !== undefined ? { memGB: p.memGB } : {}),
      view: { sort: "none" },
    },
  };
}

const testModel: BlockParamsModel = {
  givesParams: true,
  paramsOf: ({ data: d }) => {
    try {
      return { value: templateParams(d) };
    } catch (e: unknown) {
      return { error: e instanceof Error ? e : new Error(String(e)) };
    }
  },
  dataOf: (p) => {
    try {
      return { value: init(p) };
    } catch (e: unknown) {
      return { error: e instanceof Error ? e : new Error(String(e)) };
    }
  },
};

const V3_FLAGS: BlockCodeFeatureFlags = { requiresModelAPIVersion: 2 };

/** A project with one block `b1` whose storage is `blockStorage`. It records the storage writes. */
function stubProject(
  blockStorage: unknown,
  options: {
    mutate?: (payload: Payload, ops: MutateBlockStorageOps | undefined) => void;
    featureFlags?: BlockCodeFeatureFlags;
    model?: () => Promise<BlockParamsModel>;
  } = {},
) {
  const writes: Payload[] = [];
  const project: BlockParamsProject = {
    overview: {
      getValue: async () => ({
        blocks: [{ id: "b1", featureFlags: options.featureFlags ?? V3_FLAGS }],
      }),
    },
    getBlockState: () => ({ getValue: async () => ({ blockStorage }) }),
    mutateBlockStorage: async (_blockId, payload, _author, ops) => {
      options.mutate?.(payload, ops);
      writes.push(payload);
    },
    getBlockParamsModel: options.model ?? (async () => testModel),
  };
  return { project, writes };
}

const author = { authorId: "test", localVersion: 1 };

function input(
  overrides: Partial<SetBlockParamsInput>,
): Omit<SetBlockParamsInput, "projectId" | "wait" | "timeout"> {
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

/** The current params of the test block over `d`. */
function paramsOf(d: Data) {
  const p = templateParams(d);
  if (!isRecord(p)) throw new Error("params are an object");
  return p;
}

describe("set_block_params", () => {
  test("writes what the params changed and keeps the rest; the answer lists no paths", async () => {
    const { project, writes } = stubProject(storage(data()));
    const p1 = {
      ...paramsOf(data()),
      threshold: 2,
      groups: [
        { id: "g2", label: "Second" },
        { id: "g1", label: "Group 1" },
      ],
    };
    const result = await setBlockParams(project, author, input({ params: p1 }));
    expect(json(result)).toEqual({ ok: true });
    expect(writes).toEqual([
      {
        operation: "update-block-data",
        value: data({
          threshold: 2,
          groups: [
            { id: "g2", label: "Second", color: "blue" },
            { id: "g1", label: "Group 1", color: "red" },
          ],
        }),
      },
    ]);
  });

  test("an update expression computes the new params from the current ones", async () => {
    const { project, writes } = stubProject(storage(data({ threshold: 3 })));
    const result = await setBlockParams(
      project,
      author,
      input({ update: "({ ...params, threshold: params.threshold * 2 })" }),
    );
    expect(json(result)).toEqual({ ok: true });
    expect(writes[0].value).toEqual(data({ threshold: 6 }));
  });

  test("params equal to the current ones write nothing", async () => {
    const { project, writes } = stubProject(storage(data()));
    const result = await setBlockParams(project, author, input({ params: paramsOf(data()) }));
    expect(json(result)).toEqual({ ok: true, unchanged: true });
    expect(writes).toEqual([]);
  });

  test("a key the kind accepts and the params leave out is written, and not reported", async () => {
    const { project, writes } = stubProject(storage(data()));
    const result = await setBlockParams(
      project,
      author,
      input({ params: { ...paramsOf(data()), memGB: 8 } }),
    );
    expect(json(result)).toEqual({ ok: true });
    expect(writes[0].value).toEqual(data({ memGB: 8 }));
  });

  test("params and update together, or neither, are refused", async () => {
    const { project, writes } = stubProject(storage(data()));
    expect(errorText(await setBlockParams(project, author, input({})))).toContain(
      "Give either `params` or `update`",
    );
    expect(
      errorText(await setBlockParams(project, author, input({ params: {}, update: "params" }))),
    ).toContain("Give either `params` or `update`");
    expect(writes).toEqual([]);
  });

  test("params the block rejects are refused in the block's words", async () => {
    const { project, writes } = stubProject(storage(data()));
    const text = errorText(
      await setBlockParams(
        project,
        author,
        input({ params: { ...paramsOf(data()), threshold: "high" } }),
      ),
    );
    expect(text).toContain("threshold must be a number");
    expect(text).toContain("Nothing was changed");
    expect(writes).toEqual([]);
  });

  test("a merge conflict is refused, naming the path and set_block_data", async () => {
    // The file preset is something the params cannot express; another named preset replaces it
    // where base, theirs and ours all differ.
    const ours = data({ preset: { type: "file", file: "preset.json" } });
    const { project, writes } = stubProject(storage(ours));
    const text = errorText(
      await setBlockParams(
        project,
        author,
        input({ params: { ...paramsOf(ours), preset: { type: "name", name: "other" } } }),
      ),
    );
    expect(text).toContain("preset.name");
    expect(text).toContain("set_block_data");
    expect(writes).toEqual([]);
  });

  test("merged data that would not give the params back is refused", async () => {
    // Naming the default preset leaves base and theirs equal, so the merge keeps the file preset,
    // which the new params do not describe.
    const ours = data({ preset: { type: "file", file: "preset.json" } });
    const { project, writes } = stubProject(storage(ours));
    const text = errorText(
      await setBlockParams(
        project,
        author,
        input({ params: { ...paramsOf(ours), preset: { type: "name", name: "default" } } }),
      ),
    );
    expect(text).toContain("would not give these params back");
    expect(text).toContain("preset");
    expect(text).toContain("set_block_data");
    expect(writes).toEqual([]);
  });

  test("data at another version than the model builds is refused", async () => {
    const { project, writes } = stubProject(storage(data(), "v1"));
    const text = errorText(
      await setBlockParams(project, author, input({ params: paramsOf(data()) })),
    );
    expect(text).toContain("waits for a migration");
    expect(text).toContain("set_block_data");
    expect(writes).toEqual([]);
  });

  test("a block that gives no params is refused", async () => {
    const { project, writes } = stubProject(storage(data()), {
      model: async () => ({ ...testModel, givesParams: false }),
    });
    const text = errorText(await setBlockParams(project, author, input({ params: {} })));
    expect(text).toContain("gives no params");
    expect(text).toContain("set_block_data");
    expect(writes).toEqual([]);
  });

  test("a block on block API 1 gets the shared error before its model is asked", async () => {
    let asked = false;
    const { project, writes } = stubProject(
      { args: {}, uiState: {} },
      {
        featureFlags: {},
        model: async () => {
          asked = true;
          return testModel;
        },
      },
    );
    const result = await setBlockParams(project, author, input({ params: {} }));
    expect(errorText(result)).toBe(UNSUPPORTED_BLOCK_API_TEXT);
    expect(asked).toBe(false);
    expect(writes).toEqual([]);
  });

  test("a block on block API 1, refused by the middle layer, gets the shared error", async () => {
    const { project, writes } = stubProject(storage(data()), {
      model: async () => {
        throw new ModelAPIVersionMismatchError("b1", 2, 1);
      },
    });
    const result = await setBlockParams(project, author, input({ params: paramsOf(data()) }));
    expect(errorText(result)).toBe(UNSUPPORTED_BLOCK_API_TEXT);
    expect(writes).toEqual([]);
  });

  test("an unknown block is refused", async () => {
    const { project } = stubProject(storage(data()));
    const result = await setBlockParams(
      project,
      author,
      input({ blockId: asBlockId("nope"), params: {} }),
    );
    expect(errorText(result)).toContain("Block nope not found");
  });

  test("a write that finds the data changed merges again on the newer data", async () => {
    // The read says threshold 1, sort asc; another write has stored threshold 5, sort desc.
    let stored = storage(data({ threshold: 5, view: { sort: "desc" } }));
    let tries = 0;
    const { project } = stubProject(storage(data()), {
      mutate: (payload, ops) => {
        tries++;
        if (ops?.precondition !== undefined && !ops.precondition(stored))
          throw new BlockStorageChangedError(asBlockId("b1"), stored);
        stored = storage(payload.value);
      },
    });
    const result = await setBlockParams(
      project,
      author,
      input({ update: "({ ...params, threshold: params.threshold + 1 })" }),
    );
    expect(json(result)).toEqual({ ok: true });
    expect(tries).toBe(2);
    // The expression ran again on the newer params, and the newer view state stays.
    expect(stored.__data).toEqual(data({ threshold: 6, view: { sort: "desc" } }));
  });

  test("a write whose data keeps changing is refused after the retries", async () => {
    let tries = 0;
    const { project } = stubProject(storage(data()), {
      mutate: () => {
        tries++;
        throw new BlockStorageChangedError(asBlockId("b1"), storage(data({ threshold: tries })));
      },
    });
    const result = await setBlockParams(
      project,
      author,
      input({ params: { ...paramsOf(data()), threshold: 100 } }),
    );
    expect(errorText(result)).toContain("changed while writing");
    expect(tries).toBe(WRITE_RETRIES + 1);
  });
});
