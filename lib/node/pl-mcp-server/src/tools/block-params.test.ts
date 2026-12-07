import { describe, expect, test } from "vitest";
import { asBlockId, type BlockCodeFeatureFlags } from "@milaboratories/pl-model-common";
import { ModelAPIVersionMismatchError } from "@milaboratories/pl-errors";
import type {
  BlockPackSpecAny,
  BlockParamsModel,
  DescribedBlockPack,
  VersionedBlockData,
} from "@milaboratories/pl-middle-layer";
import { isPlainObject } from "@milaboratories/helpers";
import type {
  BlockParamsProject,
  GetBlockContractDeps,
  GetBlockContractInput,
  SetBlockParamsInput,
} from "./block-params";
import {
  blockParamsResult,
  DECLARATION_CAP_BYTES,
  getBlockContract,
  writeBlockParams,
} from "./block-params";
import { SDK_TYPES } from "./sdk-types";
import type { BlockKindReference } from "@platforma-sdk/model";
import { writeBlockData, type WriteOutcome } from "./block-state";
import { UNSUPPORTED_BLOCK_API_TEXT } from "./block-api";

const kind = "@platforma-open/org.numbers.kind@1.0.0" as BlockKindReference;
const resolvedSpec: BlockPackSpecAny = {
  type: "from-registry-v2",
  registryUrl: "https://registry.test/",
  id: { organization: "org", name: "numbers", version: "1.2.3" },
};
const contractUrl = "https://registry.test/kinds/org/numbers/1.0.0/contract.d.ts";
const kindDtsUrl = "https://registry.test/kinds/org/numbers/1.0.0/kind.d.ts";
const builtDts =
  'import { PlRef } from "@platforma-sdk/model";\n' +
  "/** Numbers to sum. */\n" +
  "type BlockParams = { numbers?: number[]; source?: PlRef };\n" +
  'export declare const kind: import("@platforma-sdk/block-kind").CompiledBlockKind<BlockParams>;\n';

/** An error with the name the registry reader gives its read failures. */
function registryReadError(message: string): Error {
  const e = new Error(message);
  e.name = "RegistryReadError";
  return e;
}

function deps(
  described: () => Promise<DescribedBlockPack>,
  resolve: () => Promise<BlockPackSpecAny> = async () => resolvedSpec,
) {
  const describedSpecs: BlockPackSpecAny[] = [];
  const value: GetBlockContractDeps = {
    resolveKind: async () => await resolve(),
    describeBlockPack: async (spec) => {
      describedSpecs.push(spec);
      return await described();
    },
  };
  return { deps: value, described: describedSpecs };
}

const byKind: GetBlockContractInput = { spec: { type: "kind", kind } };

function resultOf(result: Awaited<ReturnType<typeof getBlockContract>>) {
  return { isError: "isError" in result, text: result.content[0].text };
}

describe("get_block_contract", () => {
  test("returns the contract of the kind the resolved block implements, whole", async () => {
    const { deps: d, described } = deps(async () => ({
      kind,
      declaredKind: kind,
      declaration: { text: builtDts, url: contractUrl },
    }));

    const result = resultOf(await getBlockContract(d, byKind));

    expect(described).toEqual([resolvedSpec]);
    expect(result.isError).toBe(false);
    expect(JSON.parse(result.text)).toEqual({
      kind,
      source: "contract.d.ts",
      declaration: builtDts,
      sdkTypes: SDK_TYPES,
    });
  });

  test("short declarations of id types say which form each takes and which tool gives it", () => {
    const types = SDK_TYPES;
    expect(types.ColumnValueId).toContain("copy from `valueIds` of get_column_values");
    expect(types.ColumnValueId).toContain("never build it");
    expect(types.ColumnValueId).toContain("of a pool column too");
    expect(types.GlobalPObjectId).toContain("list_columns and get_block_outputs");
    expect(types.GlobalPObjectId).toContain("list_pool_columns one with a `ref`");
    expect(types.PObjectId).toContain("A leaf column id only");
    expect(types.PObjectId).toContain("never a filtered, discovered or overridden id");
    expect(types.PlRef).toContain("Object form of a leaf GlobalPObjectId");
    expect(types.PlRef).toContain("or from list_pool_columns");
  });

  test("ColumnUniversalId says block workflows take leaf ids and where to copy one", () => {
    const types = SDK_TYPES;
    expect(types.ColumnUniversalId).toContain("Block workflows resolve leaf ids only today");
    expect(types.ColumnUniversalId).toContain("the id the block offers in its option outputs");
    expect(types.ColumnUniversalId).not.toContain("discovered");
  });

  test("DatasetSelection declares each enrichment's id and label and says where to copy one", () => {
    const types = SDK_TYPES;
    expect(types.DatasetSelection).toContain(
      "readonly enrichments?: readonly { readonly id: ColumnUniversalId; readonly label: string }[]",
    );
    expect(types.DatasetSelection).not.toContain("unknown[]");
    expect(types.DatasetSelection).toContain("copy each from `enrichments`");
    expect(types.DatasetSelection).toContain("never build one");
  });

  test("a declaration over the cap is its size and URL, not its text", async () => {
    const big = builtDts + `/** ${"x".repeat(DECLARATION_CAP_BYTES)} */\n`;
    const { deps: d } = deps(async () => ({
      kind,
      declaredKind: kind,
      declaration: { text: big, url: contractUrl },
    }));

    const result = JSON.parse(resultOf(await getBlockContract(d, byKind)).text);

    expect(result).toEqual({
      kind,
      source: "contract.d.ts",
      declarationBytes: Buffer.byteLength(big),
      declarationUrl: contractUrl,
      notes: [
        `The declaration is ${Buffer.byteLength(big)} bytes, over the ${DECLARATION_CAP_BYTES} ` +
          "this tool returns. Read it at `declarationUrl`.",
      ],
    });
  });

  test("a kind published before declarations is a note pointing to its file and the block", async () => {
    const { deps: d } = deps(async () => ({
      kind,
      declaredKind: kind,
      legacyDeclarationUrl: kindDtsUrl,
      homepage: "https://github.com/org/numbers",
    }));

    const result = JSON.parse(resultOf(await getBlockContract(d, byKind)).text);

    expect(result).toEqual({
      kind,
      declarationUrl: kindDtsUrl,
      homepage: "https://github.com/org/numbers",
      notes: [
        `Kind ${kind} has no contract.d.ts: it was built before kinds carried a declaration ` +
          "agents can read. One comes with the next release of the block. `declarationUrl` is " +
          "its kind.d.ts, with every dependency inlined (tens of KB); the params are the type " +
          "argument of `kind`. The block's homepage is `homepage`.",
      ],
    });
    expect(result).not.toHaveProperty("declaration");
  });

  test("a dev block reads the kind package it depends on", async () => {
    const newer = "@platforma-open/org.numbers.kind@1.1.0" as BlockKindReference;
    const fileUrl = "file:///blocks/numbers/node_modules/kind/dist/contract.d.ts";
    const legacyUrl = "file:///blocks/numbers/node_modules/kind/dist/kind.d.ts";
    const built = deps(async () => ({
      kind,
      declaredKind: newer,
      declaration: { text: builtDts, url: fileUrl },
    }));
    const dev: GetBlockContractInput = { spec: { type: "dev-v2", folder: "/blocks/numbers" } };

    const result = JSON.parse(resultOf(await getBlockContract(built.deps, dev)).text);

    expect(built.described).toEqual([dev.spec]);
    expect(result).toMatchObject({
      kind,
      declaredKind: newer,
      source: "contract.d.ts",
      declaration: builtDts,
    });

    // A dev kind package built before declarations is rebuilt, not released.
    const legacy = JSON.parse(
      resultOf(
        await getBlockContract(
          deps(async () => ({
            kind,
            declaredKind: kind,
            legacyDeclarationUrl: legacyUrl,
          })).deps,
          dev,
        ),
      ).text,
    );
    expect(legacy).toMatchObject({ kind, declarationUrl: legacyUrl });
    expect(legacy).not.toHaveProperty("homepage");
    expect(legacy.notes[0]).toContain(
      "Rebuilding the kind package with a current @milaboratories/ts-builder adds one.",
    );
  });

  test("an unknown kind and an unreadable registry are told apart", async () => {
    const missing = resultOf(
      await getBlockContract(
        deps(
          async () => {
            throw new Error("unreachable");
          },
          async () => {
            throw new Error("no-matching-kind-version");
          },
        ).deps,
        byKind,
      ),
    );
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain(`Kind "${kind}" was not resolved to a block`);
    expect(missing.text).toContain("Check the kind name and version.");

    const outage = resultOf(
      await getBlockContract(
        deps(
          async () => {
            throw new Error("unreachable");
          },
          async () => {
            throw registryReadError("Reading the overview failed: HTTP 503");
          },
        ).deps,
        byKind,
      ),
    );
    expect(outage.isError).toBe(true);
    expect(outage.text).toContain("Reading the overview failed: HTTP 503");
    expect(outage.text).toContain("The registry could not be read");
    expect(outage.text).not.toContain("Check the kind name");
  });

  test("a kind file that cannot be read is an error naming the registry", async () => {
    const result = resultOf(
      await getBlockContract(
        deps(async () => {
          throw registryReadError("Reading contract.d.ts failed: HTTP 500");
        }).deps,
        byKind,
      ),
    );
    expect(result.isError).toBe(true);
    expect(result.text).toContain("The block was not read: Reading contract.d.ts failed: HTTP 500");
    expect(result.text).toContain("The registry could not be read");
  });

  test("a block without a kind, or a kind without declarations, is a note", async () => {
    const noKind = JSON.parse(
      resultOf(await getBlockContract(deps(async () => ({})).deps, byKind)).text,
    );
    expect(noKind).toEqual({
      notes: ["This block declares no kind, so add_block takes no params for it."],
    });

    const noFiles = JSON.parse(
      resultOf(
        await getBlockContract(deps(async () => ({ kind, declaredKind: kind })).deps, byKind),
      ).text,
    );
    expect(noFiles).toEqual({
      kind,
      notes: [
        `Kind ${kind} has no contract.d.ts: it was built before kinds carried a declaration ` +
          "agents can read. One comes with the next release of the block.",
      ],
    });
  });
});

describe("get_block_params", () => {
  const initialization = { kind, params: { numbers: [1, 2, 3], title: "Sum" } };

  test("without transform, returns the kind and the params", async () => {
    const result = await blockParamsResult(initialization, undefined, 5000);
    expect("isError" in result).toBe(false);
    expect(JSON.parse(result.content[0].text)).toEqual(initialization);
  });

  test("transform reads part of the params, and the kind", async () => {
    const part = await blockParamsResult(initialization, "params.numbers", 5000);
    expect(JSON.parse(part.content[0].text)).toEqual([1, 2, 3]);

    const both = await blockParamsResult(initialization, "({ kind, title: params.title })", 5000);
    expect(JSON.parse(both.content[0].text)).toEqual({ kind, title: "Sum" });
  });

  test("a failed transform is an error result with a hint", async () => {
    const result = await blockParamsResult(initialization, "params.numbers.foo.bar", 5000);
    expect("isError" in result && result.isError).toBe(true);
    expect(result.content[0].text).toContain("Transform failed: TypeError");
    expect(result.content[0].text).toContain("Available variables: kind, params.");
  });
});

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

const testModel: BlockParamsModel = {
  givesParams: true,
  appliesParams: false,
  applyParams: () => ({ error: new Error("this block does not apply params") }),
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
    mutate?: (payload: Payload) => void;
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
    mutateBlockStorage: async (_blockId, payload) => {
      options.mutate?.(payload);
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

/** Whether a written outcome left the data unchanged; throws for a refused one. */
function unchanged(outcome: WriteOutcome): boolean {
  if (outcome.kind !== "written") throw new Error(outcome.result.content[0].text);
  return outcome.unchanged;
}

/** The error text of a refused write. */
function errorText(outcome: WriteOutcome): string {
  if (outcome.kind !== "refused") throw new Error("The write was not refused");
  return outcome.result.content[0].text;
}

/** The current params of the test block over `d`. */
function paramsOf(d: Data) {
  const p = templateParams(d);
  if (!isPlainObject(p)) throw new Error("params are an object");
  return p;
}

/**
 * `applyParams` of the test block: the params onto live data, the rest kept. A list element keeps
 * its colour by `id`, a file preset stays when the params name none.
 */
function applyParamsOf(d: Data, p: unknown): Data {
  const fresh = dataOfTest(init(p).data);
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
  calls: { dataOf: number; applyParams: number };
} {
  const calls = { dataOf: 0, applyParams: 0 };
  const model: BlockParamsModel = {
    givesParams: true,
    appliesParams: true,
    paramsOf: testModel.paramsOf,
    dataOf: (p) => {
      calls.dataOf++;
      return attempt(() => ({ dataVersion: "v2", data: apply(defaultData(), p) }));
    },
    applyParams: ({ dataVersion, data: d }, p) => {
      calls.applyParams++;
      if (dataVersion !== "v2") return { error: new Error("the data waits for a migration") };
      return attempt(() => ({ dataVersion: "v2", data: apply(dataOfTest(d), p) }));
    },
  };
  return { model, calls };
}

/** `init` of the test block without params, as data. */
function defaultData(): Data {
  return data({ groups: [], view: { sort: "none" } });
}

/** `d` as the test block's data, or a throw. */
function dataOfTest(d: unknown): Data {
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

describe("set_block_params", () => {
  test("writes what the params changed and keeps the rest", async () => {
    const { project, writes } = stubProject(storage(data()));
    const p1 = {
      ...paramsOf(data()),
      threshold: 2,
      groups: [
        { id: "g2", label: "Second" },
        { id: "g1", label: "Group 1" },
      ],
    };
    const result = await writeBlockParams({ project, author, input: input({ params: p1 }) });
    expect(unchanged(result)).toBe(false);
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
    const result = await writeBlockParams({
      project,
      author,
      input: input({ update: "({ ...params, threshold: params.threshold * 2 })" }),
    });
    expect(unchanged(result)).toBe(false);
    expect(writes[0].value).toEqual(data({ threshold: 6 }));
  });

  test("an update expression that changes `params` in place writes the change", async () => {
    const { project, writes } = stubProject(storage(data({ threshold: 3 })));
    const result = await writeBlockParams({
      project,
      author,
      input: input({ update: "(() => { params.threshold = 6; return params; })()" }),
    });
    expect(unchanged(result)).toBe(false);
    expect(writes[0].value).toEqual(data({ threshold: 6 }));
  });

  test("params equal to the current ones write nothing", async () => {
    const { project, writes } = stubProject(storage(data()));
    const result = await writeBlockParams({
      project,
      author,
      input: input({ params: paramsOf(data()) }),
    });
    expect(unchanged(result)).toBe(true);
    expect(writes).toEqual([]);
  });

  test("a key the kind accepts and the params leave out is written, and not reported", async () => {
    const { project, writes } = stubProject(storage(data()));
    const result = await writeBlockParams({
      project,
      author,
      input: input({ params: { ...paramsOf(data()), memGB: 8 } }),
    });
    expect(unchanged(result)).toBe(false);
    expect(writes[0].value).toEqual(data({ memGB: 8 }));
  });

  test("params and update together, or neither, are refused", async () => {
    const { project, writes } = stubProject(storage(data()));
    expect(errorText(await writeBlockParams({ project, author, input: input({}) }))).toContain(
      "Give either `params` or `update`",
    );
    expect(
      errorText(
        await writeBlockParams({ project, author, input: input({ params: {}, update: "params" }) }),
      ),
    ).toContain("Give either `params` or `update`");
    expect(writes).toEqual([]);
  });

  test("params the block rejects are refused in the block's words", async () => {
    const { project, writes } = stubProject(storage(data()));
    const text = errorText(
      await writeBlockParams({
        project,
        author,
        input: input({ params: { ...paramsOf(data()), threshold: "high" } }),
      }),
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
      await writeBlockParams({
        project,
        author,
        input: input({ params: { ...paramsOf(ours), preset: { type: "name", name: "other" } } }),
      }),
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
      await writeBlockParams({
        project,
        author,
        input: input({ params: { ...paramsOf(ours), preset: { type: "name", name: "default" } } }),
      }),
    );
    expect(text).toContain("would not give these params back");
    expect(text).toContain("preset");
    expect(text).toContain("set_block_data");
    expect(writes).toEqual([]);
  });

  test("data at another version than the model builds is refused", async () => {
    const { project, writes } = stubProject(storage(data(), "v1"));
    const text = errorText(
      await writeBlockParams({ project, author, input: input({ params: paramsOf(data()) }) }),
    );
    expect(text).toContain("waits for a migration");
    expect(text).toContain("set_block_data");
    expect(writes).toEqual([]);
  });

  test("a block that gives no params is refused", async () => {
    const { project, writes } = stubProject(storage(data()), {
      model: async () => ({ ...testModel, givesParams: false }),
    });
    const text = errorText(
      await writeBlockParams({ project, author, input: input({ params: {} }) }),
    );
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
    const result = await writeBlockParams({ project, author, input: input({ params: {} }) });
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
    const result = await writeBlockParams({
      project,
      author,
      input: input({ params: paramsOf(data()) }),
    });
    expect(errorText(result)).toBe(UNSUPPORTED_BLOCK_API_TEXT);
    expect(writes).toEqual([]);
  });

  test("an unknown block is refused", async () => {
    const { project } = stubProject(storage(data()));
    const result = await writeBlockParams({
      project,
      author,
      input: input({ blockId: asBlockId("nope"), params: {} }),
    });
    expect(errorText(result)).toContain("Block nope not found");
  });
});

describe("set_block_params with a block that declares applyParams", () => {
  test("the block puts the params onto its data and keeps the rest", async () => {
    const ours = data({ memGB: 4, view: { sort: "desc" } });
    const { model, calls } = applyingModel();
    const { project, writes } = stubProject(storage(ours), { model: async () => model });
    const p1 = { ...paramsOf(ours), threshold: 2, groups: [{ id: "g2", label: "Second" }] };
    const result = await writeBlockParams({ project, author, input: input({ params: p1 }) });
    expect(unchanged(result)).toBe(false);
    expect(calls.applyParams).toBe(1);
    expect(writes).toEqual([
      {
        operation: "update-block-data",
        value: { ...ours, threshold: 2, groups: [{ id: "g2", label: "Second", color: "blue" }] },
      },
    ]);
  });

  test("an update expression runs over the current params", async () => {
    const { model } = applyingModel();
    const { project, writes } = stubProject(storage(data({ threshold: 3 })), {
      model: async () => model,
    });
    const result = await writeBlockParams({
      project,
      author,
      input: input({ update: "({ ...params, threshold: params.threshold * 2 })" }),
    });
    expect(unchanged(result)).toBe(false);
    expect(writes[0].value).toEqual(data({ threshold: 6 }));
  });

  test("a block's own params write nothing", async () => {
    const { model } = applyingModel();
    const { project, writes } = stubProject(storage(data()), { model: async () => model });
    const result = await writeBlockParams({
      project,
      author,
      input: input({ params: paramsOf(data()) }),
    });
    expect(unchanged(result)).toBe(true);
    expect(writes).toEqual([]);
  });

  test("an applyParams that does not give its params back is refused", async () => {
    // This block keeps the old threshold when the data is sorted descending.
    const { model } = applyingModel((d, p) => {
      const next = applyParamsOf(d, p);
      return d.view.sort === "desc" ? { ...next, threshold: d.threshold } : next;
    });
    const ours = data({ view: { sort: "desc" } });
    const { project, writes } = stubProject(storage(ours), { model: async () => model });
    const text = errorText(
      await writeBlockParams({
        project,
        author,
        input: input({ params: { ...paramsOf(ours), threshold: 9 } }),
      }),
    );
    expect(text).toContain("applyParams does not give its params back");
    expect(text).toContain("threshold");
    expect(text).toContain("Nothing was changed");
    expect(writes).toEqual([]);
  });

  test("params the block rejects are refused in the block's words", async () => {
    const { model } = applyingModel();
    const { project, writes } = stubProject(storage(data()), { model: async () => model });
    const text = errorText(
      await writeBlockParams({
        project,
        author,
        input: input({ params: { ...paramsOf(data()), threshold: "high" } }),
      }),
    );
    expect(text).toContain("threshold must be a number");
    expect(writes).toEqual([]);
  });

  test("an applyParams that fails on the current data is refused", async () => {
    const { model } = applyingModel((d, p) => {
      if (d.view.sort === "desc") throw new Error("cannot read this view");
      return applyParamsOf(d, p);
    });
    const { project, writes } = stubProject(storage(data({ view: { sort: "desc" } })), {
      model: async () => model,
    });
    const text = errorText(
      await writeBlockParams({ project, author, input: input({ params: paramsOf(data()) }) }),
    );
    expect(text).toContain("applyParams could not put these params onto its data");
    expect(text).toContain("cannot read this view");
    expect(writes).toEqual([]);
  });

  test("the merge path still serves a block without applyParams", async () => {
    // The same write conflicts in the merge and is served by a block that applies params.
    const ours = data({ preset: { type: "file", file: "preset.json" } });
    const { project, writes } = stubProject(storage(ours));
    const text = errorText(
      await writeBlockParams({
        project,
        author,
        input: input({ params: { ...paramsOf(ours), preset: { type: "name", name: "other" } } }),
      }),
    );
    expect(text).toContain("preset.name");
    expect(writes).toEqual([]);

    const { model } = applyingModel();
    const applied = stubProject(storage(ours), { model: async () => model });
    const result = await writeBlockParams({
      project: applied.project,
      author,
      input: input({ params: { ...paramsOf(ours), preset: { type: "name", name: "other" } } }),
    });
    expect(unchanged(result)).toBe(false);
    expect(applied.writes[0].value).toEqual(data({ preset: { type: "name", name: "other" } }));
  });
});

describe("set_block_params and import handles", () => {
  const handle = (p: string) =>
    `upload://upload/${encodeURIComponent(JSON.stringify({ localPath: p }))}`;
  const good = handle("/data/good.json");
  const changed = handle("/data/changed.json");
  /** An ls driver for which only `good` names an unchanged file. */
  const ls = {
    getLocalFileSize: async (h: string) => {
      if (h !== good) throw new Error("File has changed since the handle was created.");
      return 1;
    },
  };
  const withPreset = (file: string) => ({
    ...paramsOf(data()),
    preset: { type: "file", file },
  });

  test("a new handle that checks out is written", async () => {
    const { project, writes } = stubProject(storage(data()));
    const result = await writeBlockParams({
      project,
      author,
      input: input({ params: withPreset(good) }),
      importHandles: ls,
    });
    expect(unchanged(result)).toBe(false);
    expect(writes[0].value).toEqual(data({ preset: { type: "file", file: good } }));
  });

  test("a new handle whose file changed is refused by its path; nothing is written", async () => {
    const { project, writes } = stubProject(storage(data()));
    const text = errorText(
      await writeBlockParams({
        project,
        author,
        input: input({ params: withPreset(changed) }),
        importHandles: ls,
      }),
    );
    expect(text).toMatch(/preset\.file: File has changed.*Nothing was changed/s);
    expect(writes).toEqual([]);
  });

  test("a block that applies params gets the same check", async () => {
    const { model } = applyingModel();
    const { project, writes } = stubProject(storage(data()), { model: async () => model });
    const text = errorText(
      await writeBlockParams({
        project,
        author,
        input: input({ params: withPreset(changed) }),
        importHandles: ls,
      }),
    );
    expect(text).toContain("preset.file: File has changed");
    expect(writes).toEqual([]);
  });

  test("a foreign handle is refused with the message set_block_data gives", async () => {
    const foreign = `upload://upload/${encodeURIComponent(
      JSON.stringify({ localPath: "/data/other.json", pathSignature: "elsewhere" }),
    )}`;
    const foreignLs = {
      getLocalFileSize: async () => {
        throw new Error("The handle was signed on another computer.");
      },
    };
    const byParams = stubProject(storage(data()));
    const paramsText = errorText(
      await writeBlockParams({
        project: byParams.project,
        author,
        input: input({ params: withPreset(foreign) }),
        importHandles: foreignLs,
      }),
    );
    const byData = stubProject(storage(data()));
    const dataText = errorText(
      await writeBlockData({
        project: byData.project,
        author,
        input: {
          blockId: asBlockId("b1"),
          data: data({ preset: { type: "file", file: foreign } }),
        },
        importHandles: foreignLs,
      }),
    );
    expect(paramsText).toBe(dataText);
    expect(paramsText).toContain("preset.file: The handle was signed on another computer.");
    expect(byParams.writes).toEqual([]);
    expect(byData.writes).toEqual([]);
  });

  test("a handle the current data holds is not checked again", async () => {
    const current = data({ preset: { type: "file", file: changed } });
    const { project, writes } = stubProject(storage(current));
    const result = await writeBlockParams({
      project,
      author,
      input: input({ params: { ...withPreset(changed), threshold: 5 } }),
      importHandles: ls,
    });
    expect(unchanged(result)).toBe(false);
    expect(writes[0].value).toEqual({ ...current, threshold: 5 });
  });
});
