import { Command, Option } from "commander";
import type { OutputFormat } from "./output";

/** Add one or more groups of options to a command, preserving group order. */
export function addOptions(cmd: Command, ...optionGroups: Option[][]): Command {
  for (const group of optionGroups) {
    for (const opt of group) cmd.addOption(opt);
  }
  return cmd;
}

/** Server address. Optional by default: without it, commands use the address of the default
 * stored session (see `pl-cli session select`). */
export const AddressOptions = (opts: { required?: boolean } = {}): Option[] => {
  const option = opts.required
    ? new Option("-a, --address <url>", "Platforma server address").env("PL_ADDRESS")
    : new Option(
        "-a, --address <url>",
        "Platforma server address. Default: the address of the default stored session",
      ).env("PL_ADDRESS");
  return [opts.required ? option.makeOptionMandatory() : option];
};

export const GlobalOptions = (
  formatDefault: OutputFormat = "text",
  allowedFormats: OutputFormat[] = ["text", "json"],
): Option[] => [
  ...AddressOptions(),
  new Option("-f, --format <format>", "Output format")
    .choices(allowedFormats)
    .default(formatDefault),
];

export const UserAuthOptions = (): Option[] => [
  new Option(
    "-u, --user <user>",
    "Username for authentication. Without --password, selects the stored session of this login",
  ).env("PL_USER"),
  new Option("-p, --password <password>", "Password for authentication").env("PL_PASSWORD"),
];

/** Admin credentials only (for purely admin commands like copy-project).
 * Without them, the command uses the stored session (see `pl-cli login`); the Backend checks
 * that its user has the admin role. */
export const AdminAuthOptions = (): Option[] => [
  new Option(
    "--admin-user <user>",
    "Admin/controller username. Without --admin-password, selects the stored session of this login",
  ).env("PL_ADMIN_USER"),
  new Option("--admin-password <password>", "Admin/controller password").env("PL_ADMIN_PASSWORD"),
];

/** Admin credentials + target user (for regular commands that can optionally operate on another user). */
export const AdminTargetOptions = (): Option[] => [
  new Option("--admin-user <user>", "Admin/controller username (enables admin mode)").env(
    "PL_ADMIN_USER",
  ),
  new Option("--admin-password <password>", "Admin/controller password").env("PL_ADMIN_PASSWORD"),
  new Option(
    "--target-user <user>",
    "Operate on this user's data (requires admin credentials or an admin's stored session)",
  ).env("PL_TARGET_USER"),
];
