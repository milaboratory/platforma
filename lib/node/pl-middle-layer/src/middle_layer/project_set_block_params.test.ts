import path from "node:path";
import { expect, test } from "vitest";
import { isPlainObject } from "@milaboratories/helpers";
import { asBlockId, type BlockId } from "@milaboratories/pl-model-common";
import type { BlockPackSpec } from "@milaboratories/pl-model-middle-layer";
import { storedBlockData, type StoredBlockData } from "../model/block_params_model";
import { withMl } from "../test/with_ml";
import type { MiddleLayer } from "./middle_layer";
import type { Project } from "./project";

/**
 * `Project.setBlockParams` against a live backend: the read of the block from the project tree,
 * the write transaction that checks the stored data version and writes, and the refresh of the
 * tree after it. The computation of the new data is `model/set_block_params.test.ts`.
 *
 * The block is the test block enter-numbers: its params are `{ numbers }`, its data
 * `{ numbers, labels, description }` at data version `v3`, and it declares no `applyParams`, so
 * the params are merged into its data.
 */

const EnterNumbers: BlockPackSpec = {
  type: "dev-v2",
  folder: path.resolve(__dirname, "../../../../../etc/blocks/enter-numbers/block"),
};

/** A project with one enter-numbers block created from params `{ numbers: [1, 2] }`. */
async function withNumbersBlock(
  cb: (project: Project, blockId: BlockId) => Promise<void>,
): Promise<void> {
  await withMl(async (ml: MiddleLayer) => {
    const id = await ml.createProject({ label: "set block params" });
    await ml.openProject(id);
    const project = ml.getOpenedProject(id);
    const blockId = await project.addBlock(
      "Numbers",
      EnterNumbers,
      undefined,
      undefined,
      undefined,
      {
        init: { params: { numbers: [1, 2] } },
      },
    );
    await cb(project, asBlockId(blockId));
  });
}

/** The block's data and data version, as the project tree holds them now. */
async function storedData(project: Project, blockId: BlockId): Promise<StoredBlockData> {
  const { storageJson } = await project["readBlock"](blockId);
  return storedBlockData(storageJson);
}

/**
 * What `run` gives, and how many times it refreshed the project tree; a refresh inside
 * {@link withoutTreeRefresh} does not count. The tree also polls the backend on its own, which is
 * no call of `refreshState`.
 */
async function countingTreeRefreshes<T>(
  project: Project,
  run: () => Promise<T>,
): Promise<{ value: T; refreshes: number }> {
  const tree = project["projectTree"];
  const refresh = tree.refreshState;
  let refreshes = 0;
  tree.refreshState = async () => {
    refreshes++;
    await refresh.call(tree);
  };
  try {
    const value = await run();
    return { value, refreshes };
  } finally {
    tree.refreshState = refresh;
  }
}

/** Runs `write` with the project tree not refreshed after it; puts the refresh back after. */
async function withoutTreeRefresh(project: Project, write: () => Promise<void>): Promise<void> {
  const tree = project["projectTree"];
  const refresh = tree.refreshState;
  tree.refreshState = async () => {};
  try {
    await write();
  } finally {
    tree.refreshState = refresh;
  }
}

test("params are written into the block's data, and equal params write nothing", async () => {
  await withNumbersBlock(async (project, blockId) => {
    expect(await storedData(project, blockId)).toEqual({
      dataVersion: "v3",
      data: { numbers: [1, 2], labels: [], description: "" },
    });

    const written = await project.setBlockParams(blockId, { params: { numbers: [3, 4, 5] } });
    expect(written).toEqual({ kind: "written", unchanged: false });
    expect(await storedData(project, blockId)).toEqual({
      dataVersion: "v3",
      data: { numbers: [3, 4, 5], labels: [], description: "" },
    });
    expect((await project.getBlockInitializationParams(blockId)).params).toEqual({
      numbers: [3, 4, 5],
    });

    const again = await project.setBlockParams(blockId, { params: { numbers: [3, 4, 5] } });
    expect(again).toEqual({ kind: "written", unchanged: true });
    expect(await storedData(project, blockId)).toEqual({
      dataVersion: "v3",
      data: { numbers: [3, 4, 5], labels: [], description: "" },
    });
  });
});

test("a block the project does not have is an error; nothing is written", async () => {
  await withNumbersBlock(async (project, blockId) => {
    await expect(
      project.setBlockParams(asBlockId("no-such-block"), { params: { numbers: [9] } }),
    ).rejects.toThrow("No such block: no-such-block");
    expect(await storedData(project, blockId)).toEqual({
      dataVersion: "v3",
      data: { numbers: [1, 2], labels: [], description: "" },
    });
  });
});

test("data whose version moved between the read and the write is refused; nothing is written", async () => {
  await withNumbersBlock(async (project, blockId) => {
    const { storageJson } = await project["readBlock"](blockId);
    const storage: unknown = storageJson === undefined ? undefined : JSON.parse(storageJson);
    if (!isPlainObject(storage)) throw new Error("The block has no storage");
    // The storage of the block as a pack migration would leave it: the same data, another
    // version. Written by the check, which runs after the new data is computed and before the
    // write transaction, with the tree left as it was, so only the transaction sees it.
    const moved = JSON.stringify({ ...storage, __dataVersion: "v4" });

    const { value: result, refreshes } = await countingTreeRefreshes(project, () =>
      project.setBlockParams(
        blockId,
        { params: { numbers: [7] } },
        {
          check: () =>
            withoutTreeRefresh(project, () => project.setBlockStorageRaw(blockId, moved)),
        },
      ),
    );

    expect(result).toMatchObject({ kind: "refused", code: "data-version-changed" });
    if (result.kind !== "refused") throw new Error("The write was not refused");
    expect(result.message).toContain("from version v3 to v4");
    // The refusal refreshed the tree, so a retry reads the new version.
    expect(refreshes).toBe(1);
    // Nothing was written over the moved storage.
    expect(await storedData(project, blockId)).toEqual({
      dataVersion: "v4",
      data: { numbers: [1, 2], labels: [], description: "" },
    });
  });
});
