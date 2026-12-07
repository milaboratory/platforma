import { describe, expect, test } from "vitest";
import { asBlockId, type BlockCodeFeatureFlags } from "@milaboratories/pl-model-common";
import { ModelAPIVersionMismatchError } from "@milaboratories/pl-errors";
import type {
  BlockPackSpecAny,
  BlockParamsRefusal,
  DescribedBlockPack,
  NewBlockParams,
  SetBlockParamsOps,
  SetBlockParamsResult,
} from "@milaboratories/pl-middle-layer";
import type {
  BlockParamsProject,
  GetBlockContractDeps,
  GetBlockContractInput,
  ParamsWriteOutcome,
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
import type { Refusal } from "./errors";
import { refusalCodeOf } from "./refusal-code.testing";
import { DEFAULT_EXPRESSION_TIMEOUT_MS } from "./sandbox";
import { refusalResult } from "./types";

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
  return {
    isError: "isError" in result,
    code: refusalCodeOf(result),
    text: result.content[0].text,
  };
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
    expect(missing.code).toBe("kind-not-resolved");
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
    expect(outage.code).toBe("registry-unreadable");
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
    expect(result.code).toBe("registry-unreadable");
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
    expect(refusalCodeOf(result)).toBe("expression-failed");
    expect(result.content[0].text).toContain("Transform failed: TypeError");
    expect(result.content[0].text).toContain("Available variables: kind, params.");
  });
});

type Payload = { operation: string; value: unknown };

/** Raw block storage of a BlockModelV3 block, in the format the SDK writes. */
function storage(value: unknown) {
  return {
    __pl_a7f3e2b9__: "v1",
    __dataVersion: "v2",
    __data: value,
    __pluginRegistry: {},
    __plugins: {},
  };
}

const V3_FLAGS: BlockCodeFeatureFlags = { requiresModelAPIVersion: 2 };

/** How the stub middle layer answers one `setBlockParams` call. */
type Answer = (params: NewBlockParams, ops: SetBlockParamsOps) => Promise<SetBlockParamsResult>;

const WRITTEN: SetBlockParamsResult = { kind: "written", unchanged: false };

/**
 * A project with one block `b1` whose middle layer answers `setBlockParams` with `answer`. It
 * records the calls.
 */
function stubProject(
  answer: Answer = async () => WRITTEN,
  options: { featureFlags?: BlockCodeFeatureFlags } = {},
) {
  const calls: { blockId: string; params: NewBlockParams; ops: SetBlockParamsOps }[] = [];
  const project: BlockParamsProject = {
    overview: {
      getValue: async () => ({
        blocks: [{ id: "b1", featureFlags: options.featureFlags ?? V3_FLAGS }],
      }),
    },
    setBlockParams: async (blockId, params, ops = {}) => {
      calls.push({ blockId, params, ops });
      return await answer(params, ops);
    },
  };
  return { project, calls };
}

/** A middle layer that computes the new params with `update` from `current` and records them. */
function updating(current: unknown, computed: unknown[]): Answer {
  return async (params) => {
    if (!("update" in params)) throw new Error("expected an update");
    computed.push(await params.update(current));
    return WRITTEN;
  };
}

/** A middle layer that checks `current` → `next` with the caller's check, then writes. */
function checking(current: unknown, next: unknown): Answer {
  return async (_params, ops) => {
    await ops.check?.(current, next);
    return WRITTEN;
  };
}

const author = { authorId: "test", localVersion: 1 };

function input(
  overrides: Partial<SetBlockParamsInput>,
): Omit<SetBlockParamsInput, "projectId" | "wait" | "timeout"> {
  return { blockId: asBlockId("b1"), updateTimeout: DEFAULT_EXPRESSION_TIMEOUT_MS, ...overrides };
}

/** Whether a written outcome left the data unchanged; throws for a refused one. */
function unchanged(outcome: ParamsWriteOutcome): boolean {
  if (outcome.kind !== "written") throw new Error(outcome.refusal.message);
  return outcome.unchanged;
}

/** The refusal of a refused write. */
function refusalOf(outcome: ParamsWriteOutcome | WriteOutcome): Refusal {
  if (outcome.kind !== "refused") throw new Error("The write was not refused");
  return outcome.refusal;
}

/** The text an agent reads for a refused write. */
function errorText(outcome: ParamsWriteOutcome | WriteOutcome): string {
  return refusalResult(refusalOf(outcome)).content[0].text;
}

describe("set_block_params", () => {
  test("the params go to the middle layer whole, with the author", async () => {
    const { project, calls } = stubProject();
    const result = await writeBlockParams({
      project,
      author,
      input: input({ params: { threshold: 2 } }),
    });
    expect(unchanged(result)).toBe(false);
    expect(calls).toEqual([
      { blockId: "b1", params: { params: { threshold: 2 } }, ops: { author, check: undefined } },
    ]);
  });

  test("a write the middle layer skips is unchanged", async () => {
    const { project } = stubProject(async () => ({ kind: "written", unchanged: true }));
    const result = await writeBlockParams({ project, author, input: input({ params: {} }) });
    expect(unchanged(result)).toBe(true);
  });

  test("an update expression computes the new params from the current ones", async () => {
    const computed: unknown[] = [];
    const { project } = stubProject(updating({ threshold: 3 }, computed));
    const result = await writeBlockParams({
      project,
      author,
      input: input({ update: "({ ...params, threshold: params.threshold * 2 })" }),
    });
    expect(unchanged(result)).toBe(false);
    expect(computed).toEqual([{ threshold: 6 }]);
  });

  test("an update expression that fails or returns nothing is refused", async () => {
    const failing = stubProject(updating({ threshold: 3 }, []));
    const failed = refusalOf(
      await writeBlockParams({
        project: failing.project,
        author,
        input: input({ update: "params.nope.deeper" }),
      }),
    );
    expect(failed.code).toBe("expression-failed");
    expect(failed.hint).toContain("Nothing was changed");

    const empty = stubProject(updating({ threshold: 3 }, []));
    expect(
      refusalOf(
        await writeBlockParams({
          project: empty.project,
          author,
          input: input({ update: "undefined" }),
        }),
      ).code,
    ).toBe("expression-no-value");
  });

  test("params and update together, or neither, are refused", async () => {
    const { project, calls } = stubProject();
    expect(refusalOf(await writeBlockParams({ project, author, input: input({}) })).code).toBe(
      "invalid-arguments",
    );
    expect(
      refusalOf(
        await writeBlockParams({ project, author, input: input({ params: {}, update: "params" }) }),
      ).code,
    ).toBe("invalid-arguments");
    expect(calls).toEqual([]);
  });

  test("a refusal of the middle layer is its message and where to go next", async () => {
    const refusedWith = async (refusal: BlockParamsRefusal) => {
      const { project } = stubProject(async () => refusal);
      const outcome = await writeBlockParams({ project, author, input: input({ params: {} }) });
      // The middle layer's code is the agent's code.
      expect(refusalOf(outcome).code).toBe(refusal.code);
      return errorText(outcome);
    };

    const conflict = await refusedWith({
      kind: "refused",
      code: "merge-conflict",
      message: "The new params change parts of the block's data …: preset.name.",
    });
    expect(conflict).toContain("preset.name. Nothing was changed.");
    expect(conflict).toContain("set_block_data");

    const rejected = await refusedWith({
      kind: "refused",
      code: "params-rejected",
      message: "The block does not accept these params: threshold must be a number.",
    });
    expect(rejected).toContain("threshold must be a number. Nothing was changed.");
    expect(rejected).toContain("get_block_params gives the current params");

    const moved = await refusedWith({
      kind: "refused",
      code: "data-version-changed",
      message: "The block's data moved from version v2 to v3 while the params were put onto it.",
    });
    expect(moved).toContain("from version v2 to v3");
    expect(moved).toContain("read the params again with get_block_params");

    const notObject = await refusedWith({
      kind: "refused",
      code: "data-not-object",
      message:
        "The block's model built data that is not an object from these params; the current " +
        "data is one.",
    });
    expect(notObject).toContain(
      "The block's model built data that is not an object from these params; the current data " +
        "is one. Nothing was changed.",
    );
    expect(notObject).toContain("Hint: Write the block's data with set_block_data instead");
  });

  test("a block on block API 1 gets the shared error before the middle layer is asked", async () => {
    const { project, calls } = stubProject(undefined, { featureFlags: {} });
    const result = await writeBlockParams({ project, author, input: input({ params: {} }) });
    expect(refusalOf(result)).toEqual({
      code: "unsupported-block-api",
      message: UNSUPPORTED_BLOCK_API_TEXT,
    });
    expect(calls).toEqual([]);
  });

  test("a block on block API 1, refused by the middle layer, gets the shared error", async () => {
    const { project } = stubProject(async () => {
      throw new ModelAPIVersionMismatchError("b1", 2, 1);
    });
    const result = await writeBlockParams({ project, author, input: input({ params: {} }) });
    expect(refusalOf(result).code).toBe("unsupported-block-api");
  });

  test("an unknown block is refused", async () => {
    const { project, calls } = stubProject();
    const result = await writeBlockParams({
      project,
      author,
      input: input({ blockId: asBlockId("nope"), params: {} }),
    });
    expect(refusalOf(result).code).toBe("block-not-found");
    expect(calls).toEqual([]);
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
  const current = { threshold: 1, preset: { type: "name", name: "default" } };
  const withPreset = (file: string) => ({ ...current, preset: { type: "file", file } });

  test("a new handle that checks out is written", async () => {
    const { project } = stubProject(checking(current, withPreset(good)));
    const result = await writeBlockParams({
      project,
      author,
      input: input({ params: {} }),
      importHandles: ls,
    });
    expect(unchanged(result)).toBe(false);
  });

  test("a new handle whose file changed is refused by its path; nothing is written", async () => {
    let written = false;
    const { project } = stubProject(async (params, ops) => {
      await checking(current, withPreset(changed))(params, ops);
      written = true;
      return WRITTEN;
    });
    const refused = refusalOf(
      await writeBlockParams({ project, author, input: input({ params: {} }), importHandles: ls }),
    );
    expect(refused.code).toBe("invalid-import-handles");
    expect(refused.message).toMatch(/preset\.file: File has changed.*Nothing was changed/s);
    expect(written).toBe(false);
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
    const byParams = stubProject(checking(current, withPreset(foreign)));
    const paramsText = errorText(
      await writeBlockParams({
        project: byParams.project,
        author,
        input: input({ params: {} }),
        importHandles: foreignLs,
      }),
    );
    const writes: Payload[] = [];
    const dataText = errorText(
      await writeBlockData({
        project: {
          overview: byParams.project.overview,
          getBlockState: () => ({ getValue: async () => ({ blockStorage: storage(current) }) }),
          mutateBlockStorage: async (_blockId, payload) => {
            writes.push(payload);
          },
        },
        author,
        input: {
          blockId: asBlockId("b1"),
          data: withPreset(foreign),
          updateTimeout: DEFAULT_EXPRESSION_TIMEOUT_MS,
        },
        importHandles: foreignLs,
      }),
    );
    expect(paramsText).toBe(dataText);
    expect(paramsText).toContain("preset.file: The handle was signed on another computer.");
    expect(writes).toEqual([]);
  });

  test("a handle the current data holds is not checked again", async () => {
    const held = withPreset(changed);
    const { project } = stubProject(checking(held, { ...held, threshold: 5 }));
    const result = await writeBlockParams({
      project,
      author,
      input: input({ params: {} }),
      importHandles: ls,
    });
    expect(unchanged(result)).toBe(false);
  });
});
