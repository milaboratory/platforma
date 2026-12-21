import path from "node:path";
import { expect, test } from "vitest";
import type { BlockPackSpec } from "@milaboratories/pl-model-middle-layer";
import type { ProjectId } from "../model/project_model";
import { withMl } from "../test/with_ml";
import { onceAfterWriteTx } from "../test/write_tx_hooks";
import type { MiddleLayer } from "./middle_layer";
import type { Project } from "./project";
import { asProjectHolder } from "./project_holds";

/**
 * A write whose transaction has committed resolves even when the project is closed before the
 * write's own refresh of the project tree: the close terminates that tree, and the change is
 * already on the backend. Before, the write failed with `tree synchronization is terminated`
 * although it had been applied, and a caller retrying it applied it twice.
 *
 * The close is made deterministic: it runs inside the transaction wrapper, after the commit and
 * before the write returns.
 */

const EnterNumbers: BlockPackSpec = {
  type: "dev-v2",
  folder: path.resolve(__dirname, "../../../../../etc/blocks/enter-numbers/block"),
};

/** Opens the project, runs `write` on it, and closes the project once `txName` has committed. */
async function closingAfterCommit<T>(
  ml: MiddleLayer,
  id: ProjectId,
  txName: string,
  write: (project: Project) => Promise<T>,
): Promise<T> {
  await ml.openProject(id);
  const project = ml.getOpenedProject(id);
  const hook = onceAfterWriteTx(ml.pl, `ProjectAction: ${txName}`, () => ml.closeProject(id));
  try {
    const result = await write(project);
    expect(hook.fired()).toBe(true);
    expect(ml.isProjectOpened(id)).toBe(false);
    return result;
  } finally {
    hook.restore();
  }
}

/** The ids of the project's blocks, read from a fresh load. */
async function blockIds(ml: MiddleLayer, id: ProjectId): Promise<string[]> {
  await ml.openProject(id);
  try {
    const overview = await ml.getOpenedProject(id).overview.awaitStableValue();
    return overview.blocks.map((b) => b.id);
  } finally {
    await ml.closeProject(id);
  }
}

test("a committed write resolves when the project is closed before its refresh", async () => {
  await withMl(async (ml) => {
    const id = await ml.createProject({ label: "close during write" });

    const blockId = await closingAfterCommit(ml, id, "addBlock", (p) =>
      p.addBlock("Numbers", EnterNumbers),
    );
    expect(await blockIds(ml, id)).toEqual([blockId]);

    await closingAfterCommit(ml, id, "mutateBlockStorage", (p) =>
      p.mutateBlockStorage(blockId, { operation: "update-block-data", value: { numbers: [1, 2] } }),
    );
    await closingAfterCommit(ml, id, "runBlock", (p) => p.runBlock(blockId));
    expect(await blockIds(ml, id)).toEqual([blockId]);

    await closingAfterCommit(ml, id, "deleteBlock", (p) => p.deleteBlock(blockId));
    expect(await blockIds(ml, id)).toEqual([]);
  });
});

/**
 * Replaces, once, the refresh of the project tree that a write runs after its commit. Returns the
 * function that puts the original back.
 */
function onceInWriteRefresh(
  project: Project,
  refresh: (original: () => Promise<void>) => Promise<void>,
) {
  const tree = project["projectTree"];
  const unwrapped = tree.refreshState;
  const original = unwrapped.bind(tree);
  let fired = false;
  tree.refreshState = async () => {
    if (fired) return await original();
    fired = true;
    return await refresh(original);
  };
  return {
    fired: () => fired,
    restore: () => {
      tree.refreshState = unwrapped;
    },
  };
}

test("a committed write resolves when the project is destroyed while its refresh runs", async () => {
  await withMl(async (ml) => {
    const id = await ml.createProject({ label: "destroyed during refresh" });
    const handle = await ml.acquireProject(id, asProjectHolder("writer"));
    const project = handle.project;
    // The refresh has started when the last hold goes: it then finds the tree terminated.
    const hook = onceInWriteRefresh(project, async (original) => {
      await handle.release();
      await original();
    });
    let blockId: string;
    try {
      blockId = await project.addBlock("Numbers", EnterNumbers);
    } finally {
      hook.restore();
    }
    expect(hook.fired()).toBe(true);
    expect(ml.isProjectOpened(id)).toBe(false);
    expect(await blockIds(ml, id)).toEqual([blockId]);
  });
});

test("a refresh that fails on a project still loaded fails the write", async () => {
  await withMl(async (ml) => {
    const id = await ml.createProject({ label: "refresh fails" });
    const handle = await ml.acquireProject(id, asProjectHolder("writer"));
    const hook = onceInWriteRefresh(handle.project, async () => {
      throw new Error("refresh failed");
    });
    try {
      await expect(handle.project.addBlock("Numbers", EnterNumbers)).rejects.toThrow(
        "refresh failed",
      );
    } finally {
      hook.restore();
    }
    expect(hook.fired()).toBe(true);
    expect(handle.ended).toBe(false);
    await handle.release();
  });
});
