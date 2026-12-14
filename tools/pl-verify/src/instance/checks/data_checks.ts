import { asProjectHolder, MiddleLayer } from "@milaboratories/pl-middle-layer";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { InstanceCheck } from "../instance_check";
import { failed, passed } from "../check_result";

/**
 * projectLifecycleCheck (INS-DATA-02): create, save, open and delete a project, with the middle
 * layer of the Desktop App. The project list is in an alternative root of the run, so the check
 * touches no project of the account.
 */
export const projectLifecycleCheck: InstanceCheck = {
  id: "INS-DATA-02",
  needs: "session",
  retryOnFail: true,
  async run(ctx, signal) {
    const client = await ctx.newClient("projects");
    const workdir = await fs.mkdtemp(path.join(os.tmpdir(), "pl-verify-ml-"));
    let ml: MiddleLayer;
    try {
      ml = await MiddleLayer.init(client, workdir, {
        localSecret: MiddleLayer.generateLocalSecret(),
        openFileDialogCallback: () => {
          throw new Error("verify opens no file dialog");
        },
      });
    } catch (e: unknown) {
      // The middle layer closes the client it is given, but only once it is made.
      await client.close();
      await fs.rm(workdir, { recursive: true, force: true });
      throw e;
    }
    try {
      const holder = asProjectHolder("pl-verify");
      const label = `verify ${randomUUID()}`;
      const id = await ml.createProject({ label });

      const created = await ml.acquireProject(id, holder);
      try {
        await created.project.overview.awaitStableValue(signal);
      } finally {
        await created.release();
      }

      const savedLabel = `${label} saved`;
      await ml.setProjectMeta(id, { label: savedLabel });

      const reopened = await ml.acquireProject(id, holder);
      let reopenedLabel: string;
      try {
        reopenedLabel = (await reopened.project.overview.awaitStableValue(signal)).meta.label;
      } finally {
        await reopened.release();
      }
      if (reopenedLabel !== savedLabel) {
        return failed(
          `a saved project opened with the label ${JSON.stringify(reopenedLabel)}, not ${JSON.stringify(savedLabel)}`,
          "read the backend log for the write of the project",
        );
      }

      await ml.deleteProject(id);
      const listed = (await ml.projectList.awaitStableValue(signal)).some(
        (entry) => entry.id === id,
      );
      if (listed) {
        return failed(
          "a deleted project is still in the project list",
          "read the backend log for the removal of the project",
        );
      }

      return passed("created, saved, opened again and deleted a project");
    } finally {
      await ml.close();
      await fs.rm(workdir, { recursive: true, force: true });
    }
  },
};
