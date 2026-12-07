import { describe, expect, test } from "vitest";
import { isPlainObject } from "@milaboratories/helpers";
import type { BlockParamsModel, VersionedBlockData } from "./block_params_model";
import {
  putParamsOntoBlock,
  storedBlockData,
  type BlockParamsRefusal,
  type NewBlockParams,
  type SetBlockParamsResult,
  type StoredDataVersion,
} from "./block_params_put";

/**
 * `putParamsOntoBlock` over a hand-written model of a test block: the choice between the block's
 * `applyParams` and the merge, the check that the new data gives the params back, and the write at
 * the data version the new data was computed for. The merge itself is `params_merge.test.ts`.
 */

/**
 * The data of the test block: a threshold and groups the params drive, a file preset the params
 * cannot express, resources the kind accepts and the params leave out, and view state.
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

/** `templateParams` of the test block. */
function templateParams(d: unknown): Record<string, unknown> {
  if (!isPlainObject(d) || !Array.isArray(d.groups) || !isPlainObject(d.preset))
    throw new Error("not the test block's data");
  return {
    threshold: d.threshold,
    groups: d.groups.map((g: unknown) => (isPlainObject(g) ? { id: g.id, label: g.label } : g)),
    ...(d.preset.type === "name" ? { preset: d.preset } : {}),
  };
}

/** `init` of the test block, data version v2; the kind accepts numeric thresholds only. */
function init(p: unknown): VersionedBlockData {
  if (!isPlainObject(p) || typeof p.threshold !== "number" || !Array.isArray(p.groups))
    throw new Error("threshold must be a number");
  return {
    dataVersion: "v2",
    data: {
      threshold: p.threshold,
      groups: p.groups.map((g: unknown) => (isPlainObject(g) ? { ...g, color: "auto" } : g)),
      preset: p.preset ?? { type: "name", name: "default" },
      ...(p.memGB !== undefined ? { memGB: p.memGB } : {}),
      view: { sort: "none" },
    },
  };
}

/** `ResultOrError` of a model call that may throw. */
function attempt<T>(fn: () => T): { value: T; error?: undefined } | { error: Error } {
  try {
    return { value: fn() };
  } catch (e: unknown) {
    return { error: e instanceof Error ? e : new Error(String(e)) };
  }
}

/** The test block without `applyParams`. */
const mergingModel: BlockParamsModel = {
  givesParams: true,
  createsFromParams: true,
  appliesParams: false,
  paramsOf: ({ data: d }) => attempt(() => templateParams(d)),
  dataOf: (p) => attempt(() => init(p)),
  initialStorage: () => ({ error: new Error("not used here") }),
  applyParams: () => ({ error: new Error("this block does not apply params") }),
};

/**
 * `applyParams` of the test block: the params onto live data, the rest kept. A list element keeps
 * its colour by `id`, a file preset stays when the params name none.
 */
function applyParamsOf(d: Data, p: unknown): Data {
  const fresh = asData(init(p).data);
  if (!isPlainObject(p)) throw new Error("not the test block's params");
  const colours = new Map(d.groups.map((g) => [g.id, g.color]));
  return {
    ...d,
    threshold: fresh.threshold,
    groups: fresh.groups.map((g) => ({ ...g, color: colours.get(g.id) ?? g.color })),
    preset: isPlainObject(p.preset) ? fresh.preset : d.preset,
    ...(fresh.memGB !== undefined ? { memGB: fresh.memGB } : {}),
  };
}

/** The test block with `applyParams`; `dataOf` is `applyParams(defaults, params)`. */
function applyingModel(apply: (d: Data, p: unknown) => Data = applyParamsOf): {
  model: BlockParamsModel;
  calls: { applyParams: number };
} {
  const calls = { applyParams: 0 };
  const model: BlockParamsModel = {
    ...mergingModel,
    appliesParams: true,
    dataOf: (p) => attempt(() => ({ dataVersion: "v2", data: apply(defaultData(), p) })),
    applyParams: ({ dataVersion, data: d }, p) => {
      calls.applyParams++;
      if (dataVersion !== "v2") return { error: new Error("the data waits for a migration") };
      return attempt(() => ({ dataVersion: "v2", data: apply(asData(d), p) }));
    },
  };
  return { model, calls };
}

/** `init` of the test block without params, as data. */
function defaultData(): Data {
  return data({ groups: [], view: { sort: "none" } });
}

/** `d` as the test block's data, or a throw. */
function asData(d: unknown): Data {
  if (
    !isPlainObject(d) ||
    !Array.isArray(d.groups) ||
    !isPlainObject(d.preset) ||
    !isPlainObject(d.view)
  )
    throw new Error("not the test block's data");
  return data({
    threshold: d.threshold,
    groups: d.groups.filter(
      (g: unknown): g is Data["groups"][number] =>
        isPlainObject(g) &&
        typeof g.id === "string" &&
        typeof g.label === "string" &&
        typeof g.color === "string",
    ),
    preset:
      d.preset.type === "file" && typeof d.preset.file === "string"
        ? { type: "file", file: d.preset.file }
        : { type: "name", name: typeof d.preset.name === "string" ? d.preset.name : "" },
    view: { sort: typeof d.view.sort === "string" ? d.view.sort : "" },
    ...(typeof d.memGB === "number" ? { memGB: d.memGB } : {}),
  });
}

/** Puts `params` onto block `b1` holding `current`; records what the transaction writes. */
async function put(
  current: unknown,
  params: NewBlockParams,
  options: {
    model?: BlockParamsModel;
    dataVersion?: StoredDataVersion;
    /** The data version the write transaction finds; by default the one read. */
    versionAtWrite?: StoredDataVersion;
    check?: (current: unknown, next: unknown) => Promise<void>;
  } = {},
): Promise<{ result: SetBlockParamsResult; writes: unknown[]; transactions: number }> {
  const writes: unknown[] = [];
  let transactions = 0;
  const dataVersion = "dataVersion" in options ? options.dataVersion : "v2";
  const result = await putParamsOntoBlock({
    blockId: "b1",
    model: options.model ?? mergingModel,
    stored: { dataVersion, data: current },
    params,
    check: options.check,
    transact: async (fn) => {
      transactions++;
      return fn({
        dataVersion: "versionAtWrite" in options ? options.versionAtWrite : dataVersion,
        write: (d) => writes.push(d),
      });
    },
  });
  return { result, writes, transactions };
}

function refusal(result: SetBlockParamsResult): BlockParamsRefusal {
  if (result.kind !== "refused") throw new Error("The write was not refused");
  return result;
}

describe("putParamsOntoBlock without applyParams", () => {
  test("writes what the params changed and keeps the rest", async () => {
    const p1 = {
      ...templateParams(data()),
      threshold: 2,
      groups: [
        { id: "g2", label: "Second" },
        { id: "g1", label: "Group 1" },
      ],
    };
    const { result, writes } = await put(data(), { params: p1 });
    expect(result).toEqual({ kind: "written", unchanged: false });
    expect(writes).toEqual([
      data({
        threshold: 2,
        groups: [
          { id: "g2", label: "Second", color: "blue" },
          { id: "g1", label: "Group 1", color: "red" },
        ],
      }),
    ]);
  });

  test("an update computes the new params from a copy of the current ones", async () => {
    const { result, writes } = await put(data({ threshold: 3 }), {
      update: (p) => {
        if (!isPlainObject(p) || typeof p.threshold !== "number") throw new Error("no params");
        p.threshold *= 2;
        return p;
      },
    });
    expect(result).toEqual({ kind: "written", unchanged: false });
    expect(writes).toEqual([data({ threshold: 6 })]);
  });

  test("an error the update throws propagates; nothing is written", async () => {
    const outcome = put(data(), {
      update: () => {
        throw new Error("the caller's own");
      },
    });
    await expect(outcome).rejects.toThrow("the caller's own");
  });

  test("params equal to the current ones write nothing and open no transaction", async () => {
    const { result, writes, transactions } = await put(data(), {
      params: templateParams(data()),
    });
    expect(result).toEqual({ kind: "written", unchanged: true });
    expect(writes).toEqual([]);
    expect(transactions).toBe(0);
  });

  test("a key the kind accepts and the params leave out is written", async () => {
    const { writes } = await put(data(), { params: { ...templateParams(data()), memGB: 8 } });
    expect(writes).toEqual([data({ memGB: 8 })]);
  });

  test("params the block rejects are refused in the block's words", async () => {
    const { result, writes } = await put(data(), {
      params: { ...templateParams(data()), threshold: "high" },
    });
    expect(refusal(result)).toMatchObject({ code: "params-rejected" });
    expect(refusal(result).message).toContain("threshold must be a number");
    expect(writes).toEqual([]);
  });

  test("a merge conflict is refused, naming the path", async () => {
    // The file preset is something the params cannot express; another named preset replaces it
    // where base, theirs and ours all differ.
    const ours = data({ preset: { type: "file", file: "preset.json" } });
    const { result, writes } = await put(ours, {
      params: { ...templateParams(ours), preset: { type: "name", name: "other" } },
    });
    expect(refusal(result)).toMatchObject({ code: "merge-conflict" });
    expect(refusal(result).paths).toContain("preset.name");
    expect(refusal(result).message).toContain("preset.name");
    expect(writes).toEqual([]);
  });

  test("merged data that would not give the params back is refused", async () => {
    // Naming the default preset leaves base and theirs equal, so the merge keeps the file preset,
    // which the new params do not describe.
    const ours = data({ preset: { type: "file", file: "preset.json" } });
    const { result, writes } = await put(ours, {
      params: { ...templateParams(ours), preset: { type: "name", name: "default" } },
    });
    expect(refusal(result)).toMatchObject({ code: "merge-not-given-back", paths: ["preset"] });
    expect(refusal(result).message).toContain("would not give these params back");
    expect(writes).toEqual([]);
  });

  test("data at another version than the model builds is refused", async () => {
    const { result, writes } = await put(
      data(),
      { params: templateParams(data()) },
      {
        dataVersion: "v1",
      },
    );
    expect(refusal(result)).toMatchObject({ code: "data-awaits-migration" });
    expect(refusal(result).message).toContain("waits for a migration");
    expect(writes).toEqual([]);
  });

  test("a block that gives no params, or keeps no versioned data, is refused", async () => {
    const noParams = await put(
      data(),
      { params: {} },
      {
        model: { ...mergingModel, givesParams: false },
      },
    );
    expect(refusal(noParams.result)).toMatchObject({ code: "gives-no-params" });
    expect(refusal(noParams.result).message).toContain("Block b1 gives no params");

    const unversioned = await put(data(), { params: {} }, { dataVersion: undefined });
    expect(refusal(unversioned.result)).toMatchObject({ code: "unversioned-data" });

    const early = await put(data(), { params: {} }, { dataVersion: 1 });
    expect(refusal(early.result)).toMatchObject({ code: "early-data-format" });
  });
});

describe("putParamsOntoBlock with applyParams", () => {
  test("the block puts the params onto its data and keeps the rest", async () => {
    const ours = data({ memGB: 4, view: { sort: "desc" } });
    const { model, calls } = applyingModel();
    const p1 = { ...templateParams(ours), threshold: 2, groups: [{ id: "g2", label: "Second" }] };
    const { result, writes } = await put(ours, { params: p1 }, { model });
    expect(result).toEqual({ kind: "written", unchanged: false });
    expect(calls.applyParams).toBe(1);
    expect(writes).toEqual([
      { ...ours, threshold: 2, groups: [{ id: "g2", label: "Second", color: "blue" }] },
    ]);
  });

  test("a block's own params write nothing", async () => {
    const { model } = applyingModel();
    const { result, writes } = await put(data(), { params: templateParams(data()) }, { model });
    expect(result).toEqual({ kind: "written", unchanged: true });
    expect(writes).toEqual([]);
  });

  test("an applyParams that does not give its params back is refused", async () => {
    // This block keeps the old threshold when the data is sorted descending.
    const { model } = applyingModel((d, p) => {
      const next = applyParamsOf(d, p);
      return d.view.sort === "desc" ? { ...next, threshold: d.threshold } : next;
    });
    const ours = data({ view: { sort: "desc" } });
    const { result, writes } = await put(
      ours,
      { params: { ...templateParams(ours), threshold: 9 } },
      { model },
    );
    expect(refusal(result)).toMatchObject({ code: "apply-not-given-back", paths: ["threshold"] });
    expect(refusal(result).message).toContain("applyParams does not give its params back");
    expect(writes).toEqual([]);
  });

  test("params the block rejects are refused in the block's words", async () => {
    const { model } = applyingModel();
    const { result, writes } = await put(
      data(),
      { params: { ...templateParams(data()), threshold: "high" } },
      { model },
    );
    expect(refusal(result)).toMatchObject({ code: "apply-failed" });
    expect(refusal(result).message).toContain("threshold must be a number");
    expect(writes).toEqual([]);
  });

  test("an applyParams that fails on the current data is refused", async () => {
    const { model } = applyingModel((d, p) => {
      if (d.view.sort === "desc") throw new Error("cannot read this view");
      return applyParamsOf(d, p);
    });
    const { result, writes } = await put(
      data({ view: { sort: "desc" } }),
      { params: templateParams(data()) },
      { model },
    );
    expect(refusal(result)).toMatchObject({ code: "apply-failed" });
    expect(refusal(result).message).toContain("cannot read this view");
    expect(writes).toEqual([]);
  });

  test("the write the merge refuses is served by a block that applies params", async () => {
    const ours = data({ preset: { type: "file", file: "preset.json" } });
    const params = { ...templateParams(ours), preset: { type: "name", name: "other" } };
    const merged = await put(ours, { params });
    expect(refusal(merged.result)).toMatchObject({ code: "merge-conflict" });

    const applied = await put(ours, { params }, { model: applyingModel().model });
    expect(applied.result).toEqual({ kind: "written", unchanged: false });
    expect(applied.writes).toEqual([data({ preset: { type: "name", name: "other" } })]);
  });
});

describe("putParamsOntoBlock writes", () => {
  test("data whose version changed since it was read is refused; nothing is written", async () => {
    const { result, writes, transactions } = await put(
      data(),
      { params: { ...templateParams(data()), threshold: 2 } },
      { versionAtWrite: "v3" },
    );
    expect(refusal(result)).toMatchObject({ code: "data-version-changed" });
    expect(refusal(result).message).toContain("from version v2 to v3");
    expect(writes).toEqual([]);
    expect(transactions).toBe(1);
  });

  test("the check sees the current and the new data before the write", async () => {
    const events: unknown[] = [];
    const result = await putParamsOntoBlock({
      blockId: "b1",
      model: mergingModel,
      stored: { dataVersion: "v2", data: data() },
      params: { params: { ...templateParams(data()), threshold: 2 } },
      check: async (current, next) => {
        events.push({ check: [current, next] });
      },
      transact: async (fn) => fn({ dataVersion: "v2", write: (d) => events.push({ write: d }) }),
    });
    expect(result).toEqual({ kind: "written", unchanged: false });
    expect(events).toEqual([
      { check: [data(), data({ threshold: 2 })] },
      { write: data({ threshold: 2 }) },
    ]);
  });

  test("an error the check throws propagates; nothing is written", async () => {
    let transactions = 0;
    const outcome = putParamsOntoBlock({
      blockId: "b1",
      model: mergingModel,
      stored: { dataVersion: "v2", data: data() },
      params: { params: { ...templateParams(data()), threshold: 2 } },
      check: async () => {
        throw new Error("a handle does not check out");
      },
      transact: async (fn) => {
        transactions++;
        return fn({ dataVersion: "v2", write: () => {} });
      },
    });
    await expect(outcome).rejects.toThrow("a handle does not check out");
    expect(transactions).toBe(0);
  });
});

describe("storedBlockData", () => {
  test("reads the data and its version out of a block storage", () => {
    const storage = {
      __pl_a7f3e2b9__: "v1",
      __dataVersion: "v2",
      __data: data(),
      __pluginRegistry: {},
      __plugins: {},
    };
    expect(storedBlockData(JSON.stringify(storage))).toEqual({ dataVersion: "v2", data: data() });
    expect(storedBlockData(JSON.stringify({ ...storage, __dataVersion: 1 }))).toEqual({
      dataVersion: 1,
      data: data(),
    });
  });

  test("storage in another format is the data itself, with no version", () => {
    expect(storedBlockData(JSON.stringify({ args: {} }))).toEqual({
      dataVersion: undefined,
      data: { args: {} },
    });
    expect(storedBlockData(undefined)).toEqual({ dataVersion: undefined, data: undefined });
  });
});
