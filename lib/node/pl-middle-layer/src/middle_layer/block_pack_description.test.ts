import { createHash, randomUUID } from "node:crypto";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { defaultHttpDispatcher } from "@milaboratories/pl-http";
import type { BlockConfigContainer, BlockKindReference } from "@milaboratories/pl-model-common";
import { BlockRegistryV2, storageByUrl } from "@platforma-sdk/block-tools";
import { describe, expect, test } from "vitest";
import { V2RegistryProvider } from "../block_registry/registry-v2-provider";
import type { BlockPackSpecAny } from "../model";
import { extractParamsContract } from "../index";
import { describeBlockPack } from "./block_pack_description";

const kindName = "@platforma-open/testorg.numbers.kind";
const kind = `${kindName}@1.0.0` as BlockKindReference;
const kindDts = Buffer.from(`
type CompiledBlockKind<P> = { parse: (value: unknown) => P };
/** Numbers to sum. */
export type BlockParams = { numbers?: number[]; source?: PlRef };
export declare const kind: CompiledBlockKind<BlockParams>;
`);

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

describe("describeBlockPack", () => {
  test("reads the params declaration a registry publishes beside kind.d.ts", async () => {
    const root = path.join(os.tmpdir(), `ml-describe-${randomUUID()}`);
    const registryUrl = `file://${root}`;
    try {
      await new BlockRegistryV2(storageByUrl(registryUrl)).publishKind(
        {
          schema: "v1",
          kind: { name: kindName, version: "1.0.0" },
          sourceHash: "0".repeat(64),
          files: [
            {
              name: "kind.d.ts",
              size: kindDts.length,
              sha256: createHash("sha256").update(kindDts).digest("hex").toUpperCase(),
            },
          ],
        },
        async () => kindDts,
      );
      const spec: BlockPackSpecAny = {
        type: "from-registry-v2",
        registryUrl,
        id: { organization: "testorg", name: "numbers", version: "1.0.0" },
      };

      const described = await describeBlockPack(
        preparer,
        new V2RegistryProvider(defaultHttpDispatcher()),
        spec,
      );

      expect(described).toMatchObject({ kind, declaredKind: kind, modelAPIVersion: 2 });
      expect(described.declaration?.fileName).toBe("params.d.ts");
      // The published file reads as the cut of kind.d.ts.
      expect(extractParamsContract(described.declaration!.text)).toEqual(
        extractParamsContract(kindDts.toString()),
      );
    } finally {
      await fsp.rm(root, { recursive: true, force: true });
    }
  });
});
