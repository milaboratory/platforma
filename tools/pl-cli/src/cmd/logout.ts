import { Command, Option } from "commander";
import { redactAddress } from "../address";
import { addOptions, AddressOptions } from "../cmd-opts";
import { instanceIdOf } from "../instance";
import { outputText } from "../output";
import { SessionStore } from "../session_store";

export default function logoutCommand(): Command {
  const cmd = new Command("logout").description(
    "Remove the stored session of the Backend at the address (found by its instance ID). " +
      "Removes the current session, or the session of --login. The Backend keeps the session " +
      "until its token expires.",
  );
  addOptions(cmd, AddressOptions());
  cmd.addOption(new Option("--login <login>", "Remove the session of this login"));

  cmd.action(async (flags: { address: string; login?: string }) => {
    await logout(flags);
  });
  return cmd;
}

export async function logout(
  flags: { address: string; login?: string },
  store: SessionStore = new SessionStore(),
): Promise<void> {
  const instanceId = await instanceIdOf(flags.address);
  const removed = store.remove(instanceId, flags.login);
  if (removed === undefined) {
    const which =
      flags.login === undefined ? "No current session" : `No session of "${flags.login}"`;
    outputText(
      `${which} is stored for the Backend at ${redactAddress(flags.address)} (instance ${instanceId}).`,
    );
    return;
  }
  outputText(`Removed the session of "${removed.login}" on instance ${instanceId}.`);
}
