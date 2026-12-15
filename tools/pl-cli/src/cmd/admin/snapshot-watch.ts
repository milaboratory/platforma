import { Command } from "commander";
import { connectClient } from "../../base_command";
import { addOptions, GlobalOptions, AdminAuthOptions } from "../../cmd-opts";
import { assertSnapshotCreateSupported, followSnapshotCreate } from "../../snapshot_create_watch";

export default function adminSnapshotWatchCommand(): Command {
  const cmd = new Command("watch")
    .description("Print the progress of a snapshot create until it ends; fail if it fails.")
    .argument("<snapshot-id>", "Snapshot ID that `admin snapshot create` printed");
  addOptions(cmd, GlobalOptions(), AdminAuthOptions());

  cmd.action(async (snapshotId: string, flags) => {
    const pl = await connectClient(flags);
    try {
      assertSnapshotCreateSupported(pl);
      await followSnapshotCreate(pl, snapshotId, flags.format);
    } finally {
      await pl.close();
    }
  });

  return cmd;
}
