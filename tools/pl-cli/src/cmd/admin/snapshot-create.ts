import { Command, Option } from "commander";
import { connectClient } from "../../base_command";
import { addOptions, GlobalOptions, AdminAuthOptions } from "../../cmd-opts";
import { outputJsonLine, outputText } from "../../output";
import { assertSnapshotCreateSupported, followSnapshotCreate } from "../../snapshot_create_watch";

export default function adminSnapshotCreateCommand(): Command {
  const cmd = new Command("create").description(
    "Start a snapshot create and print the snapshot ID. The create runs on the Backend.",
  );
  addOptions(cmd, GlobalOptions(), AdminAuthOptions(), [
    new Option("-d, --description <text>", "Free text to keep in the snapshot record").default(""),
    new Option("-w, --watch", "Print the progress until the create ends; fail if it fails"),
  ]);

  cmd.action(async (flags) => {
    const pl = await connectClient(flags);
    try {
      assertSnapshotCreateSupported(pl);
      const snapshotId = await pl.createSnapshot(flags.description).catch((cause: unknown) => {
        const reason = cause instanceof Error ? cause.message : String(cause);
        throw new Error(
          `Cannot start a snapshot create with the description "${flags.description}": ${reason}`,
          { cause },
        );
      });

      if (flags.format === "json") outputJsonLine({ snapshotId });
      else outputText(snapshotId);

      if (flags.watch) await followSnapshotCreate(pl, snapshotId, flags.format);
    } finally {
      await pl.close();
    }
  });

  return cmd;
}
