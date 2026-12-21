import path from "node:path";
import * as tp from "node:timers/promises";
import { expect, test } from "vitest";
import type { BlockPackSpec } from "@milaboratories/pl-model-middle-layer";
import { withMl } from "../test/with_ml";
import { countWriteTx, onceAfterWriteTx } from "../test/write_tx_hooks";
import { asProjectHolder } from "./project_holds";

/**
 * Shared project handles against a live backend: a project stays loaded while anyone holds it,
 * one load serves every holder, a release never takes the project from another holder, and a
 * deleted project is taken from all of them.
 */

const EnterNumbers: BlockPackSpec = {
  type: "dev-v2",
  folder: path.resolve(__dirname, "../../../../../etc/blocks/enter-numbers/block"),
};

/** Longer than two refresh intervals of the project maintenance loop (2 s by default). */
const QUIET_WINDOW_MS = 5_000;

test("T-ML2: concurrent acquires load the project once, and the last release stops its loop", async () => {
  await withMl(async (ml) => {
    const id = await ml.createProject({ label: "concurrent" });
    const txs = countWriteTx(ml.pl);
    try {
      const handles = await Promise.all(
        [1, 2, 3, 4, 5].map((n) => ml.acquireProject(id, asProjectHolder(`holder-${n}`))),
      );
      expect(txs.count("ProjectAction: init")).toBe(1);
      expect(new Set(handles.map((h) => h.project)).size).toBe(1);
      expect(ml.projectHolders(id)).toHaveLength(5);

      await Promise.all(handles.map((h) => h.release()));
      expect(ml.isProjectOpened(id)).toBe(false);
      const refreshes = txs.count("ProjectAction: doRefresh");
      await tp.setTimeout(QUIET_WINDOW_MS);
      expect(txs.count("ProjectAction: doRefresh")).toBe(refreshes);
    } finally {
      txs.restore();
    }
  });
});

test("T-ML5: a write resolves when another holder, or the last one, releases during it", async () => {
  await withMl(async (ml) => {
    const id = await ml.createProject({ label: "release during write" });

    // Another holder goes away right after the commit: the writer still holds the project.
    const a = await ml.acquireProject(id, asProjectHolder("a"));
    const b = await ml.acquireProject(id, asProjectHolder("b"));
    const otherGoes = onceAfterWriteTx(ml.pl, "ProjectAction: addBlock", () => b.release());
    let first: string;
    try {
      first = await a.project.addBlock("First", EnterNumbers);
    } finally {
      otherGoes.restore();
    }
    expect(otherGoes.fired()).toBe(true);
    expect(ml.isProjectOpened(id)).toBe(true);
    expect((await a.project.overview.awaitStableValue()).blocks.map((x) => x.id)).toEqual([first]);

    // The writer's own hold is the last one and goes away right after the commit.
    const writerGoes = onceAfterWriteTx(ml.pl, "ProjectAction: addBlock", () => a.release());
    const project = a.project;
    let second: string;
    try {
      second = await project.addBlock("Second", EnterNumbers);
    } finally {
      writerGoes.restore();
    }
    expect(writerGoes.fired()).toBe(true);
    expect(ml.isProjectOpened(id)).toBe(false);

    const c = await ml.acquireProject(id, asProjectHolder("c"));
    const blocks = (await c.project.overview.awaitStableValue()).blocks.map((x) => x.id);
    expect(blocks).toEqual([first, second]);
    await c.release();
  });
});

test("T-ML6: deleting a held project ends every hold and stops the project", async () => {
  await withMl(async (ml) => {
    const id = await ml.createProject({ label: "deleted while held" });
    const a = await ml.acquireProject(id, asProjectHolder("a"));
    const b = await ml.acquireProject(id, asProjectHolder("b"));
    await a.project.overview.awaitStableValue();

    await ml.deleteProject(id);
    expect(a.signal.reason).toBe("deleted");
    expect(b.signal.reason).toBe("deleted");
    expect(ml.isProjectOpened(id)).toBe(false);
    expect(ml.projectHolders(id)).toEqual([]);
    await expect(a.release()).resolves.toBeUndefined();

    const txs = countWriteTx(ml.pl);
    try {
      await tp.setTimeout(QUIET_WINDOW_MS);
      expect(txs.count("ProjectAction: doRefresh")).toBe(0);
    } finally {
      txs.restore();
    }
    await expect(ml.acquireProject(id, asProjectHolder("c"))).rejects.toThrow(/not found/);
  });
});

test("T-ML6: deleting the folder of a held project ends every hold", async () => {
  await withMl(async (ml) => {
    const folder = await ml.createFolder("Doomed");
    const id = await ml.createProject({ label: "in a folder" }, folder);
    const a = await ml.acquireProject(id, asProjectHolder("a"));

    const planned = await ml.previewFolderDeletion(folder);
    expect(planned.ok).toBe(true);
    if (!planned.ok) return;
    expect(planned.removal.projects).toContain(id);
    expect((await ml.deleteFolder(folder, planned.removal)).ok).toBe(true);

    expect(a.signal.reason).toBe("deleted");
    expect(ml.isProjectOpened(id)).toBe(false);
  });
});

test("T-ML8: the legacy open and close are a hold of their own", async () => {
  await withMl(async (ml) => {
    const id = await ml.createProject({ label: "legacy" });
    await ml.openProject(id);
    // A second open is a no-op, not an error.
    await ml.openProject(id);
    expect(ml.projectHolders(id)).toEqual(["legacy"]);

    const agent = await ml.acquireProject(id, asProjectHolder("mcp:test"));
    await ml.closeProject(id);
    expect(ml.isProjectOpened(id)).toBe(true);
    expect(ml.projectHolders(id)).toEqual(["mcp:test"]);
    expect(ml.getOpenedProject(id)).toBe(agent.project);

    // Nothing of the legacy API holds it any more; closing again changes nothing.
    await ml.closeProject(id);
    expect(ml.isProjectOpened(id)).toBe(true);

    await agent.release();
    expect(ml.isProjectOpened(id)).toBe(false);
    expect(() => ml.getOpenedProject(id)).toThrow(/not found among opened projects/);
  });
});

test("T-ML10: two concurrent legacy opens take one hold, and one close lets the project go", async () => {
  await withMl(async (ml) => {
    const id = await ml.createProject({ label: "opened twice at once" });
    await Promise.all([ml.openProject(id), ml.openProject(id)]);
    expect(ml.projectHolders(id)).toEqual(["legacy"]);
    await ml.closeProject(id);
    expect(ml.isProjectOpened(id)).toBe(false);
    expect(ml.projectHolders(id)).toEqual([]);
  });
});

test("T-ML12: a legacy hold taken by a delete is forgotten", async () => {
  await withMl(async (ml) => {
    const id = await ml.createProject({ label: "legacy deleted" });
    await ml.openProject(id);
    expect(ml["legacyHolds"].has(id)).toBe(true);
    await ml.deleteProject(id);
    expect(ml["legacyHolds"].has(id)).toBe(false);
  });
});
