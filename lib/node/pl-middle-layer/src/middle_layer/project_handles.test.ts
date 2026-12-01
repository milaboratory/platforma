import path from "node:path";
import { randomUUID } from "node:crypto";
import * as tp from "node:timers/promises";
import { TestHelpers } from "@milaboratories/pl-client";
import { expect, test } from "vitest";
import type { BlockPackSpec } from "@milaboratories/pl-model-middle-layer";
import type { ProjectId } from "../model/project_model";
import { withMl } from "../test/with_ml";
import { countWriteTx, onceAfterWriteTx } from "../test/write_tx_hooks";
import { MiddleLayer } from "./middle_layer";
import { asProjectHolder, ProjectInUseError } from "./project_holds";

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

async function isListedOpened(ml: MiddleLayer, id: ProjectId): Promise<boolean | undefined> {
  const list = await ml.projectList.awaitStableValue();
  return list.find((p) => p.id === id)?.opened;
}

test("T-ML1: a project stays loaded until its last holder releases it", async () => {
  await withMl(async (ml) => {
    const id = await ml.createProject({ label: "two holders" });
    const a = await ml.acquireProject(id, asProjectHolder("a"));
    const b = await ml.acquireProject(id, asProjectHolder("b"));
    expect(b.project).toBe(a.project);
    expect(ml.projectHolders(id).sort()).toEqual(["a", "b"]);
    expect(await isListedOpened(ml, id)).toBe(true);

    await a.release();
    expect(ml.isProjectOpened(id)).toBe(true);
    expect((await b.project.overview.awaitStableValue()).meta.label).toBe("two holders");

    await b.release();
    expect(ml.isProjectOpened(id)).toBe(false);
    expect(ml.projectHolders(id)).toEqual([]);
    expect(await isListedOpened(ml, id)).toBe(false);
  });
});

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

test("T-ML3: a second release does nothing, and an ended handle has no project", async () => {
  await withMl(async (ml) => {
    const id = await ml.createProject({ label: "release twice" });
    const a = await ml.acquireProject(id, asProjectHolder("a"));
    const b = await ml.acquireProject(id, asProjectHolder("b"));
    await a.release();
    await expect(a.release()).resolves.toBeUndefined();
    expect(ml.projectHolders(id)).toEqual(["b"]);
    expect(ml.isProjectOpened(id)).toBe(true);
    expect(a.ended).toBe(true);
    expect(a.signal.reason).toBe("released");
    expect(() => a.project).toThrow(/has ended/);
    await b.release();
  });
});

test("T-ML4: an acquire right after the last release gets a fresh project, never two at once", async () => {
  await withMl(async (ml) => {
    const id = await ml.createProject({ label: "release then acquire" });
    const a = await ml.acquireProject(id, asProjectHolder("a"));
    const first = a.project;
    await first.overview.awaitStableValue();

    let destroyed = false;
    const released = a.release().then(() => {
      destroyed = true;
    });
    const b = await ml.acquireProject(id, asProjectHolder("b"));
    expect(destroyed).toBe(true);
    expect(b.project).not.toBe(first);
    expect((await b.project.overview.awaitStableValue()).meta.label).toBe("release then acquire");
    await released;
    await b.release();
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

test("T-ML7: a project deleted while it loads is not left loaded", async () => {
  await withMl(async (ml) => {
    const id = await ml.createProject({ label: "deleted while loading" });
    // The delete lands between the load's first transaction and the end of the load.
    const deleteDuringLoad = onceAfterWriteTx(ml.pl, "ProjectAction: init", () =>
      ml.deleteProject(id),
    );
    try {
      await expect(ml.acquireProject(id, asProjectHolder("a"))).rejects.toThrow(/not found/);
    } finally {
      deleteDuringLoad.restore();
    }
    expect(deleteDuringLoad.fired()).toBe(true);
    expect(ml.isProjectOpened(id)).toBe(false);
    expect(ml.projectHolders(id)).toEqual([]);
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

test("T-ML9: closing the middle layer ends every hold and refuses later acquires", async () => {
  await TestHelpers.withTempRoot(async (pl) => {
    const ml = await MiddleLayer.init(pl, path.resolve(`work/${randomUUID()}`), {
      defaultTreeOptions: { pollingInterval: 250, stopPollingDelay: 500 },
      devBlockUpdateRecheckInterval: 300,
      localSecret: MiddleLayer.generateLocalSecret(),
      openFileDialogCallback: () => {
        throw new Error("Not implemented.");
      },
    });
    const id = await ml.createProject({ label: "closing" });
    const a = await ml.acquireProject(id, asProjectHolder("a"));
    await ml.openProject(id);

    await ml.close();
    expect(a.signal.reason).toBe("closed");
    expect(ml.isProjectOpened(id)).toBe(false);
    await expect(ml.acquireProject(id, asProjectHolder("b"))).rejects.toThrow(
      "Middle layer is closed",
    );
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

test("T-ML11: a delete that refuses other holders is refused by an acquire still loading", async () => {
  await withMl(async (ml) => {
    const id = await ml.createProject({ label: "loading elsewhere" });
    const loading = ml.acquireProject(id, asProjectHolder("desktop"));
    // The acquire has not finished loading; it is a holder already.
    expect(ml.isProjectOpened(id)).toBe(false);
    expect(ml.projectHolders(id)).toEqual(["desktop"]);

    const refused = ml.deleteProject(id, { refuseIfHeldBy: (holder) => holder !== "mcp:me" });
    await expect(refused).rejects.toBeInstanceOf(ProjectInUseError);
    await expect(refused).rejects.toMatchObject({ projectId: id, holders: ["desktop"] });

    const tab = await loading;
    expect(tab.ended).toBe(false);
    expect((await tab.project.overview.awaitStableValue()).meta.label).toBe("loading elsewhere");
    const listed = await ml.projectList.awaitStableValue();
    expect(listed.map((p) => p.id)).toContain(id);

    // The holds it allows do not refuse it: they end with the delete.
    await tab.release();
    const mine = await ml.acquireProject(id, asProjectHolder("mcp:me"));
    await ml.deleteProject(id, { refuseIfHeldBy: (holder) => holder !== "mcp:me" });
    expect(mine.signal.reason).toBe("deleted");
    expect(ml.isProjectOpened(id)).toBe(false);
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
