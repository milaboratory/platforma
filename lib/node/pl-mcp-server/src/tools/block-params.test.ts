import { describe, expect, test } from "vitest";
import type { BlockPackSpecAny, DescribedBlockPack } from "@milaboratories/pl-middle-layer";
import type { BlockKindReference } from "@platforma-sdk/model";
import type { GetBlockContractDeps, GetBlockContractInput } from "./block-params";
import { blockParamsResult, DECLARATION_CAP_BYTES, getBlockContract } from "./block-params";
import { transformFailureClass } from "./types";

const kind = "@platforma-open/org.numbers.kind@1.0.0" as BlockKindReference;
const resolvedSpec: BlockPackSpecAny = {
  type: "from-registry-v2",
  registryUrl: "https://registry.test/",
  id: { organization: "org", name: "numbers", version: "1.2.3" },
};
const kindDtsUrl = "https://registry.test/kinds/org/numbers/1.0.0/kind.d.ts";
const builtDts =
  "// @platforma-kind-declaration v1\n" +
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
  test("returns the built declaration of the kind the resolved block implements, whole", async () => {
    const { deps: d, described } = deps(async () => ({
      kind,
      modelAPIVersion: 2,
      declaredKind: kind,
      declaration: { format: "built", text: builtDts, url: kindDtsUrl },
    }));

    const result = resultOf(await getBlockContract(d, byKind));

    expect(described).toEqual([resolvedSpec]);
    expect(result.isError).toBe(false);
    expect(JSON.parse(result.text)).toEqual({
      kind,
      source: "kind.d.ts",
      declaration: builtDts,
      sdkTypes: {
        PlRef:
          "/** Reference to an output of another block of this project. Copy it from a tool result. */\n" +
          "type PlRef = { __isRef: true; blockId: string; name: string; requireEnrichments?: true };",
      },
    });
  });

  test("a declaration over the cap is its size and URL, not its text", async () => {
    const big = builtDts + `/** ${"x".repeat(DECLARATION_CAP_BYTES)} */\n`;
    const { deps: d } = deps(async () => ({
      kind,
      modelAPIVersion: 2,
      declaredKind: kind,
      declaration: { format: "built", text: big, url: kindDtsUrl },
    }));

    const result = JSON.parse(resultOf(await getBlockContract(d, byKind)).text);

    expect(result).toEqual({
      kind,
      source: "kind.d.ts",
      declarationBytes: Buffer.byteLength(big),
      declarationUrl: kindDtsUrl,
      notes: [
        `The declaration is ${Buffer.byteLength(big)} bytes, over the ${DECLARATION_CAP_BYTES} ` +
          "this tool returns. Read it at `declarationUrl`.",
      ],
    });
  });

  test("a kind published before declarations is a note pointing to its file and the block", async () => {
    const { deps: d } = deps(async () => ({
      kind,
      modelAPIVersion: 2,
      declaredKind: kind,
      declaration: { format: "legacy", text: "type Inlined = 1;", url: kindDtsUrl },
      homepage: "https://github.com/org/numbers",
    }));

    const result = JSON.parse(resultOf(await getBlockContract(d, byKind)).text);

    expect(result).toEqual({
      kind,
      declarationUrl: kindDtsUrl,
      homepage: "https://github.com/org/numbers",
      notes: [
        `Kind ${kind} was built before kinds carried a declaration agents can read, so no ` +
          "declaration is returned. One comes with the next release of the block. " +
          "`declarationUrl` is its kind.d.ts, with every dependency inlined (tens of KB); the " +
          "params are the type argument of `kind`. The block's homepage is `homepage`.",
      ],
    });
    expect(result).not.toHaveProperty("declaration");
  });

  test("a dev block reads the kind package it depends on", async () => {
    const newer = "@platforma-open/org.numbers.kind@1.1.0" as BlockKindReference;
    const fileUrl = "file:///blocks/numbers/node_modules/kind/dist/kind.d.ts";
    const built = deps(async () => ({
      kind,
      modelAPIVersion: 2,
      declaredKind: newer,
      declaration: { format: "built", text: builtDts, url: fileUrl },
    }));
    const dev: GetBlockContractInput = { spec: { type: "dev-v2", folder: "/blocks/numbers" } };

    const result = JSON.parse(resultOf(await getBlockContract(built.deps, dev)).text);

    expect(built.described).toEqual([dev.spec]);
    expect(result).toMatchObject({
      kind,
      declaredKind: newer,
      source: "kind.d.ts",
      declaration: builtDts,
    });

    // A dev kind package built before declarations is rebuilt, not released.
    const legacy = JSON.parse(
      resultOf(
        await getBlockContract(
          deps(async () => ({
            kind,
            modelAPIVersion: 2,
            declaredKind: kind,
            declaration: { format: "legacy", text: "type Inlined = 1;", url: fileUrl },
          })).deps,
          dev,
        ),
      ).text,
    );
    expect(legacy).toMatchObject({ kind, declarationUrl: fileUrl });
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
          throw registryReadError("Reading kind.d.ts failed: HTTP 500");
        }).deps,
        byKind,
      ),
    );
    expect(result.isError).toBe(true);
    expect(result.text).toContain("The block was not read: Reading kind.d.ts failed: HTTP 500");
    expect(result.text).toContain("The registry could not be read");
  });

  test("a block without a kind, or a kind without declarations, is a note", async () => {
    const noKind = JSON.parse(
      resultOf(await getBlockContract(deps(async () => ({ modelAPIVersion: 1 })).deps, byKind))
        .text,
    );
    expect(noKind).toEqual({
      notes: [
        "This block is built on the legacy block API: add_block does not accept it.",
        "This block declares no kind, so add_block takes no params for it.",
      ],
    });

    const noFiles = JSON.parse(
      resultOf(
        await getBlockContract(
          deps(async () => ({ kind, modelAPIVersion: 2, declaredKind: kind })).deps,
          byKind,
        ),
      ).text,
    );
    expect(noFiles).toEqual({ kind, notes: [`No declaration is published with kind ${kind}.`] });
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
    expect(transformFailureClass(result)).toBe("TypeError");
  });
});
