/**
 * The project list counting its projects' blocks statuses against a real backend: the extended tree
 * reaches the blocks' production results, sees them settle, and sees them fail.
 *
 * A real block run proves that a finished run leaves no running mark behind. The running and failed
 * states are then planted in the fields a render writes, so the test does not race a fast block
 * and does not need one that fails: a production result whose input is still empty is one not
 * ready, and one carrying a resource error is one that failed. The failed state also proves the
 * list resolves a resource error, which the backend walk does not send with the resource.
 */

import type { ProjectBlocksStatuses } from "@milaboratories/pl-model-middle-layer";
import type { PlClient, SignedResourceId } from "@milaboratories/pl-client";
import { field } from "@milaboratories/pl-client";
import { test } from "vitest";
import { projectFieldName } from "../model/project_model";
import type { MiddleLayer } from "./middle_layer";
import { withMl } from "../test/with_ml";

const StdMapType = { name: "StdMap", version: "1" };

/**
 * Waits until the project's list entry reports the given blocks statuses in a stable list. The desktop
 * waits for a stable list before showing it, so a running block must not keep the list unstable.
 */
async function awaitBlocksStatuses(
  ml: MiddleLayer,
  projectId: string,
  expected: ProjectBlocksStatuses,
  timeoutMs: number,
): Promise<void> {
  const abortSignal = AbortSignal.timeout(timeoutMs);
  let last: { blocksStatuses?: ProjectBlocksStatuses; stable: boolean } | undefined;
  while (true) {
    const { value, stable } = await ml.projectList.getFullValue();
    const blocksStatuses = (value ?? []).find((e) => e.id === projectId)?.blocksStatuses;
    last = { blocksStatuses, stable };
    if (
      stable &&
      blocksStatuses?.running === expected.running &&
      blocksStatuses?.failed === expected.failed
    ) {
      return;
    }
    try {
      await ml.projectList.awaitChange(abortSignal);
    } catch (e: unknown) {
      throw new Error(
        `blocks statuses never became ${JSON.stringify(expected)} in a stable list; last ${JSON.stringify(last)}`,
        { cause: e },
      );
    }
  }
}

/** Points the block's prodOutput at a new StdMap: left not ready, or failed with an error. */
async function plantOutput(
  pl: PlClient,
  projectRid: SignedResourceId,
  blockId: string,
  state: "running" | "failed",
): Promise<void> {
  await pl.withWriteTx("PlantOutput", async (tx) => {
    const out = tx.createStruct(StdMapType);
    tx.createField(field(out, "data"), "Input");
    if (state === "failed") {
      tx.setResourceError(out, tx.createError("planted failure"));
    }
    tx.setField(field(projectRid, projectFieldName(blockId, "prodOutput")), out);
    await tx.commit();
  });
}

/** Leaves the block's prodUiCtx field with no value, as a run in progress does. */
async function unresolveUiCtx(
  pl: PlClient,
  projectRid: SignedResourceId,
  blockId: string,
): Promise<void> {
  await pl.withWriteTx("UnresolveUiCtx", async (tx) => {
    tx.resetField(field(projectRid, projectFieldName(blockId, "prodUiCtx")));
    await tx.commit();
  });
}

test("the project list follows a block from done to running to failed", async () => {
  await withMl(async (ml) => {
    if (!ml.projectListTracksBlocksStatuses) {
      console.warn("backend lacks treeChangedSince:v2; the list does not count blocks statuses");
      return;
    }

    const projectId = await ml.createProject({ label: "Blocks statuses" });
    await ml.openProject(projectId);
    const prj = ml.getOpenedProject(projectId);
    const projectRid = prj.rid;
    const blockId = await prj.addBlock("Block 1", {
      type: "from-registry-v1",
      registryUrl: "https://block.registry.platforma.bio/releases",
      id: { organization: "milaboratory", name: "enter-numbers", version: "1.1.1" },
    });

    // Never run: in neither count.
    await awaitBlocksStatuses(ml, projectId, { running: 0, failed: 0 }, 30_000);

    await prj.setBlockArgs(blockId, { numbers: [1, 2, 3] });
    await prj.runBlock(blockId);
    const abortSignal = AbortSignal.timeout(60_000);
    while (true) {
      const block = (await prj.overview.getValue())!.blocks.find((b) => b.id === blockId);
      if (block?.calculationStatus === "Done") {
        break;
      }
      await prj.overview.awaitChange(abortSignal);
    }
    // Done: the finished run leaves no running mark.
    await awaitBlocksStatuses(ml, projectId, { running: 0, failed: 0 }, 30_000);
    await ml.closeProject(projectId);

    await plantOutput(ml.pl, projectRid, blockId, "running");
    await awaitBlocksStatuses(ml, projectId, { running: 1, failed: 0 }, 30_000);

    await plantOutput(ml.pl, projectRid, blockId, "failed");
    await awaitBlocksStatuses(ml, projectId, { running: 0, failed: 1 }, 30_000);

    // A run in progress leaves its context field without a value until the render resolves it.
    await unresolveUiCtx(ml.pl, projectRid, blockId);
    await awaitBlocksStatuses(ml, projectId, { running: 1, failed: 0 }, 30_000);
  });
}, 180_000);
