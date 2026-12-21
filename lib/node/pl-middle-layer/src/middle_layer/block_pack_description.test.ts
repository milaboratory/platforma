import { createHash, randomUUID } from "node:crypto";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { defaultHttpDispatcher } from "@milaboratories/pl-http";
import type { BlockConfigContainer, BlockKindReference } from "@milaboratories/pl-model-common";
import { BlockPackManifest } from "@milaboratories/pl-model-middle-layer";
import {
  BlockRegistryV2,
  KindContractFileName,
  KindDeclarationFileName,
  storageByUrl,
} from "@platforma-sdk/block-tools";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { V2RegistryProvider } from "../block_registry/registry-v2-provider";
import type { BlockPackSpecAny } from "../model";
import { describeBlockPack } from "./block_pack_description";

const kindName = "@platforma-open/testorg.numbers.kind";
const kind = `${kindName}@1.0.0` as BlockKindReference;
const blockId = { organization: "testorg", name: "numbers", version: "1.0.0" };

/** A `contract.d.ts` as kind builds now write it. */
const contractDts = Buffer.from(
  `import { PlRef } from "@platforma-sdk/model";\n` +
    `/** Numbers to sum. */\n` +
    `type BlockParams = { numbers?: number[]; source?: PlRef };\n` +
    `export declare const kind: import("@platforma-sdk/block-kind").CompiledBlockKind<BlockParams>;\n`,
);
/** A `kind.d.ts` of a kind built before contracts, with its dependencies inlined. */
const legacyDts = Buffer.from(
  `type CompiledBlockKind<P> = { parse: (value: unknown) => P };\n` +
    `type BlockParams = { numbers?: number[] };\n` +
    `export declare const kind: CompiledBlockKind<BlockParams>;\n`,
);

/** The config of a BlockModelV3 block compiled against {@link kind}. */
const container: BlockConfigContainer = {
  v4: {
    configVersion: 4,
    modelAPIVersion: 2,
    sdkVersion: "1.0.0",
    renderingMode: "Heavy",
    sections: undefined,
    outputs: {},
    blockLifecycleCallbacks: {},
  },
  kind,
};

/** Reads every block as {@link container}. */
const preparer = { getBlockConfigContainer: async () => container };

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex").toUpperCase();
}

let root: string;
beforeEach(async () => {
  // The real path: a dev kind package is resolved to one.
  root = await fsp.realpath(
    await fsp.mkdtemp(path.join(os.tmpdir(), `ml-describe-${randomUUID()}`)),
  );
});
afterEach(async () => {
  await fsp.rm(root, { recursive: true, force: true });
});

describe("describeBlockPack of a registry block", () => {
  async function publish(
    fileName: string,
    kindDts: Buffer,
    homepage?: string,
  ): Promise<BlockPackSpecAny> {
    const registry = new BlockRegistryV2(storageByUrl(`file://${root}`));
    await registry.publishKind(
      {
        schema: "v1",
        kind: { name: kindName, version: "1.0.0" },
        sourceHash: "0".repeat(64),
        files: [{ name: fileName, size: kindDts.length, sha256: sha256(kindDts) }],
      },
      async () => kindDts,
    );
    const model = Buffer.from("{}");
    await registry.publishPackage(
      BlockPackManifest.parse({
        schema: "v2",
        description: {
          id: blockId,
          title: "Numbers",
          summary: "Test block",
          kind,
          components: {
            workflow: { type: "workflow-v1", main: { type: "relative", path: "model.json" } },
            model: { type: "relative", path: "model.json" },
            ui: { type: "relative", path: "model.json" },
          },
          meta: {
            title: "Numbers",
            description: "Test block",
            organization: { name: "Test", url: "https://test.com" },
            ...(homepage !== undefined ? { url: homepage } : {}),
          },
        },
        files: [{ name: "model.json", size: model.length, sha256: sha256(model) }],
      }),
      async () => model,
    );
    return { type: "from-registry-v2", registryUrl: `file://${root}`, id: blockId };
  }

  test("reads the contract.d.ts whole, with its registry URL", async () => {
    const spec = await publish(KindContractFileName, contractDts, "https://example.com/numbers");

    const described = await describeBlockPack(
      preparer,
      new V2RegistryProvider(defaultHttpDispatcher()),
      spec,
    );

    expect(described).toEqual({
      kind,
      declaredKind: kind,
      declaration: {
        text: contractDts.toString(),
        url: `file://${root}/kinds/testorg/numbers/1.0.0/contract.d.ts`,
      },
    });
  });

  test("a kind built before contracts gives the URL of its kind.d.ts and the block's homepage", async () => {
    const spec = await publish(KindDeclarationFileName, legacyDts, "https://example.com/numbers");

    const described = await describeBlockPack(
      preparer,
      new V2RegistryProvider(defaultHttpDispatcher()),
      spec,
    );

    expect(described).toEqual({
      kind,
      declaredKind: kind,
      legacyDeclarationUrl: `file://${root}/kinds/testorg/numbers/1.0.0/kind.d.ts`,
      homepage: "https://example.com/numbers",
    });
  });

  test("a kind version without declarations has none", async () => {
    const spec: BlockPackSpecAny = {
      type: "from-registry-v2",
      registryUrl: `file://${root}`,
      id: blockId,
    };

    const described = await describeBlockPack(
      preparer,
      new V2RegistryProvider(defaultHttpDispatcher()),
      spec,
    );

    expect(described).toEqual({ kind, declaredKind: kind });
  });
});

describe("describeBlockPack of a dev block", () => {
  /** A block folder depending on a built kind package installed in its node_modules. */
  async function devBlock(
    fileName: string,
    kindDts: Buffer,
  ): Promise<{ spec: BlockPackSpecAny; distDir: string }> {
    const folder = path.join(root, "block");
    const kindDir = path.join(folder, "node_modules", ...kindName.split("/"));
    const distDir = path.join(kindDir, "dist");
    await fsp.mkdir(distDir, { recursive: true });
    await fsp.writeFile(
      path.join(folder, "package.json"),
      JSON.stringify({
        name: "@platforma-open/testorg.numbers",
        dependencies: { [kindName]: "*" },
      }),
    );
    await fsp.writeFile(
      path.join(kindDir, "package.json"),
      JSON.stringify({ name: kindName, version: "1.1.0" }),
    );
    await fsp.writeFile(
      path.join(distDir, "manifest.json"),
      JSON.stringify({
        schema: "v1",
        kind: { name: kindName, version: "1.1.0" },
        sourceHash: "0".repeat(64),
        files: [{ name: fileName, size: kindDts.length, sha256: sha256(kindDts) }],
      }),
    );
    await fsp.writeFile(path.join(distDir, fileName), kindDts);
    return { spec: { type: "dev-v2", folder }, distDir };
  }

  test("reads the contract.d.ts of the kind package the folder depends on", async () => {
    const { spec, distDir } = await devBlock(KindContractFileName, contractDts);

    const described = await describeBlockPack(
      preparer,
      new V2RegistryProvider(defaultHttpDispatcher()),
      spec,
    );

    expect(described).toEqual({
      kind,
      declaredKind: `${kindName}@1.1.0`,
      declaration: {
        text: contractDts.toString(),
        url: pathToFileURL(path.join(distDir, KindContractFileName)).toString(),
      },
    });
  });

  test("a kind package built before contracts, in a folder without block meta: no homepage", async () => {
    const { spec, distDir } = await devBlock(KindDeclarationFileName, legacyDts);

    const described = await describeBlockPack(
      preparer,
      new V2RegistryProvider(defaultHttpDispatcher()),
      spec,
    );

    expect(described).toEqual({
      kind,
      declaredKind: `${kindName}@1.1.0`,
      legacyDeclarationUrl: pathToFileURL(path.join(distDir, KindDeclarationFileName)).toString(),
    });
  });
});
