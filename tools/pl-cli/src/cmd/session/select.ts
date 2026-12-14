import { Command, Option } from "commander";
import { resolveInstance } from "../../instance";
import { outputText } from "../../output";
import { SessionStore } from "../../session_store";

/** Options that name the instance: an explicit ID, or the address of a running Backend. */
export const InstanceOptions = (): Option[] => [
  new Option("--instance <id>", "Instance ID of the Backend (see 'pl-cli session list')"),
  new Option(
    "-a, --address <url>",
    "Address of the Backend; its ping answer gives the instance ID",
  ).env("PL_ADDRESS"),
];

export default function sessionSelectCommand(): Command {
  const cmd = new Command("select").description(
    "Make the stored session of <login> the current session of its Backend instance. " +
      "Commands without credentials use the current session.",
  );
  cmd.argument("<login>", "Login of a stored session");
  for (const opt of InstanceOptions()) cmd.addOption(opt);
  cmd.action(async (login: string, flags: { instance?: string; address?: string }) => {
    await sessionSelect(login, flags);
  });
  return cmd;
}

export async function sessionSelect(
  login: string,
  flags: { instance?: string; address?: string },
  store: SessionStore = new SessionStore(),
): Promise<void> {
  const instanceId = await resolveInstance(flags);
  store.select(instanceId, login);
  outputText(`The session of "${login}" is now current on instance ${instanceId}.`);
}
