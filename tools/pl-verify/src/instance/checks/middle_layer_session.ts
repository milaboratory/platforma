import { MiddleLayer } from "@milaboratories/pl-middle-layer";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { VerifyContext } from "../verify_context";

/**
 * withMiddleLayer runs use on a middle layer of the Desktop App, on a client of its own with an
 * alternative root named after label, and closes it after. The work folder is removed too.
 */
export async function withMiddleLayer<T>(
  ctx: VerifyContext,
  label: string,
  use: (ml: MiddleLayer) => Promise<T>,
): Promise<T> {
  const client = await ctx.newClient(label);
  const workdir = await fs.mkdtemp(path.join(os.tmpdir(), "pl-verify-ml-"));
  let ml: MiddleLayer;
  try {
    ml = await MiddleLayer.init(client, workdir, {
      localSecret: MiddleLayer.generateLocalSecret(),
      // The default logger writes to stdout, which holds the result of verify only.
      logger: ctx.options.logger,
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
    return await use(ml);
  } finally {
    await ml.close();
    await fs.rm(workdir, { recursive: true, force: true });
  }
}
