import { Command, Option } from "commander";
import { redactAddress } from "../address";
import { addOptions, AddressOptions } from "../cmd-opts";
import { instanceIdOf } from "../instance";
import { outputText } from "../output";
import { SessionStore } from "../session_store";

export default function logoutCommand(): Command {
  const cmd = new Command("logout").description(
    "Remove a stored session. With --address: the current session of that Backend (found by its " +
      "instance ID), or the session of --login there. Without --address: the default session, " +
      "or with --login, the session of that login on the default session's instance. The " +
      "Backend keeps the session until its token expires.",
  );
  addOptions(cmd, AddressOptions());
  cmd.addOption(
    new Option(
      "--login <login>",
      "Remove the session of this login (without --address: on the default session's instance)",
    ),
  );

  cmd.action(async (flags: { address?: string; login?: string }) => {
    await logout(flags);
  });
  return cmd;
}

export async function logout(
  flags: { address?: string; login?: string },
  store: SessionStore = new SessionStore(),
): Promise<void> {
  let instanceId: string;
  let where: string;
  if (flags.address !== undefined) {
    instanceId = await instanceIdOf(flags.address);
    where = `the Backend at ${redactAddress(flags.address)} (instance ${instanceId})`;
  } else {
    // No Backend call: the default session names its instance.
    const def = store.getDefault();
    if (def === undefined)
      throw new Error("No default session. Give --address (or PL_ADDRESS) of the Backend.");
    instanceId = def.instanceId;
    where = `instance ${instanceId}`;
  }
  const login =
    flags.login ?? (flags.address === undefined ? store.getDefault()?.session.login : undefined);
  const removed = store.remove(instanceId, login);
  if (removed === undefined) {
    const which = login === undefined ? "No current session" : `No session of "${login}"`;
    outputText(`${which} is stored for ${where}.`);
    return;
  }
  outputText(`Removed the session of "${removed.login}" on instance ${instanceId}.`);
}
