import { TEST_TIMEOUT } from "@milaboratories/test-helpers";
import { blockTest } from "./test-block";

blockTest(
  "test",
  { timeout: 12 * TEST_TIMEOUT },
  async ({ expect, rawPrj, helpers, signal: testCancel }) => {
    const testBlockId = await rawPrj.addBlock("Test Block", {
      type: "from-registry-v1",
      registryUrl: "https://block.registry.platforma.bio/releases",
      id: {
        organization: "milaboratory",
        name: "enter-numbers",
        version: "1.1.1",
      },
    });

    await rawPrj.setBlockArgs(testBlockId, { numbers: [1, 2, 3] });
    await rawPrj.runBlock(testBlockId);
    const stateSnapshot = await helpers.awaitBlockDoneAndGetStableBlockState(testBlockId, {
      timeout: testCancel,
    });
    expect(
      (stateSnapshot.outputs!["dependsOnBlocks1"] as Record<string, any>).value.length,
    ).toBeGreaterThan(5);
  },
);
