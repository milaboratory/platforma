import { describe, expect, test } from "vitest";
import type { BlockPackSpecAny, DescribedBlockPack } from "@milaboratories/pl-middle-layer";
import type { BlockKindReference } from "@platforma-sdk/model";
import type { GetBlockContractDeps, GetBlockContractInput } from "./block-params";
import { getBlockContract } from "./block-params";

const kind = "@platforma-open/org.numbers.kind@1.0.0" as BlockKindReference;
const resolvedSpec: BlockPackSpecAny = {
  type: "from-registry-v2",
  registryUrl: "https://registry.test/",
  id: { organization: "org", name: "numbers", version: "1.2.3" },
};
const kindDts = `
type CompiledBlockKind<P> = { parse: (value: unknown) => P };
/** Numbers to sum. */
export type BlockParams = { numbers?: number[]; source?: PlRef };
export declare const kind: CompiledBlockKind<BlockParams>;
`;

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
  test("returns the params declaration of the kind the resolved block implements", async () => {
    const { deps: d, described } = deps(async () => ({
      kind,
      modelAPIVersion: 2,
      declaredKind: kind,
      declaration: { fileName: "kind.d.ts", text: kindDts },
    }));

    const result = resultOf(await getBlockContract(d, byKind));

    expect(described).toEqual([resolvedSpec]);
    expect(result.isError).toBe(false);
    expect(JSON.parse(result.text)).toEqual({
      kind,
      source: "kind.d.ts",
      typeName: "BlockParams",
      complete: true,
      declaration:
        "/** Reference to an output of another block of this project. Copy it from a tool result. */\n" +
        "type PlRef = { __isRef: true; blockId: string; name: string; requireEnrichments?: true };\n" +
        "/** Numbers to sum. */\n" +
        "type BlockParams = { numbers?: number[]; source?: PlRef };",
      sdkTypes: ["PlRef"],
      omittedTypes: [],
    });
  });

  test("a published params.d.ts gives the contract kind.d.ts gives", async () => {
    // The file block-tools publishes beside kind.d.ts for the kind of the test above.
    const paramsDts =
      `// The init params of block kind ${kind}: \`BlockParams\` and the types it uses.\n` +
      "// Generated from kind.d.ts by @platforma-sdk/block-tools at publish. SDK types are declared\n" +
      "// in short form; doc comments are those written as /** */ in the kind's source.\n" +
      "/** Reference to an output of another block of this project. Copy it from a tool result. */\n" +
      "type PlRef = { __isRef: true; blockId: string; name: string; requireEnrichments?: true };\n" +
      "/** Numbers to sum. */\n" +
      "type BlockParams = { numbers?: number[]; source?: PlRef };\n" +
      "export type { BlockParams };\n";
    const contractOf = async (fileName: string, text: string) =>
      JSON.parse(
        resultOf(
          await getBlockContract(
            deps(async () => ({
              kind,
              modelAPIVersion: 2,
              declaredKind: kind,
              declaration: { fileName, text },
            })).deps,
            byKind,
          ),
        ).text,
      );

    const fromParams = await contractOf("params.d.ts", paramsDts);
    const fromKind = await contractOf("kind.d.ts", kindDts);

    expect(fromParams).toEqual({ ...fromKind, source: "params.d.ts" });
  });

  test("a dev block whose kind package differs from its built model says so", async () => {
    const newer = "@platforma-open/org.numbers.kind@1.1.0" as BlockKindReference;
    const { deps: d, described } = deps(async () => ({
      kind,
      modelAPIVersion: 2,
      declaredKind: newer,
      declaration: { fileName: "params.d.ts", text: "export type BlockParams = { a: 1 };" },
    }));
    const dev: GetBlockContractInput = { spec: { type: "dev-v2", folder: "/blocks/numbers" } };

    const result = JSON.parse(resultOf(await getBlockContract(d, dev)).text);

    expect(described).toEqual([dev.spec]);
    expect(result).toMatchObject({ kind, declaredKind: newer, source: "params.d.ts" });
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

  test("a declaration with no params type is an error", async () => {
    const result = resultOf(
      await getBlockContract(
        deps(async () => ({
          kind,
          modelAPIVersion: 2,
          declaredKind: kind,
          declaration: { fileName: "kind.d.ts", text: "type Other = 1;" },
        })).deps,
        byKind,
      ),
    );
    expect(result.isError).toBe(true);
    expect(result.text).toContain(`The kind.d.ts of kind ${kind} was not understood: No params`);
  });
});
