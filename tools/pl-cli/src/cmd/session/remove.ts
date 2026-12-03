import { Command } from "commander";
import { resolveInstance } from "../../instance";
import { outputText } from "../../output";
import { SessionStore } from "../../session_store";
import { InstanceOptions } from "./select";

export default function sessionRemoveCommand(): Command {
  const cmd = new Command("remove").description(
    "Remove the stored session of <login>. With --instance, works when the Backend is not reachable.",
  );
  cmd.argument("<login>", "Login of a stored session");
  for (const opt of InstanceOptions()) cmd.addOption(opt);
  cmd.action(async (login: string, flags: { instance?: string; address?: string }) => {
    await sessionRemove(login, flags);
  });
  return cmd;
}

export async function sessionRemove(
  login: string,
  flags: { instance?: string; address?: string },
  store: SessionStore = new SessionStore(),
): Promise<void> {
  const instanceId = await resolveInstance(flags);
  const removed = store.remove(instanceId, login);
  if (removed === undefined)
    throw new Error(`No stored session for login "${login}" on instance ${instanceId}.`);
  outputText(`Removed the session of "${login}" on instance ${instanceId}.`);
}
