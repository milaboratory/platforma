import { Command } from "commander";
import { isUnauthenticated } from "@milaboratories/pl-client";
import {
  SessionRequiredError,
  resetUsedSession,
  sessionRefusedMessage,
  usedSession,
} from "./connection";
import loginCommand from "./cmd/login";
import logoutCommand from "./cmd/logout";
import sessionListCommand from "./cmd/session/list";
import sessionSelectCommand from "./cmd/session/select";
import sessionRemoveCommand from "./cmd/session/remove";
import projectListCommand from "./cmd/project/list";
import projectInfoCommand from "./cmd/project/info";
import projectDuplicateCommand from "./cmd/project/duplicate";
import projectRenameCommand from "./cmd/project/rename";
import projectDeleteCommand from "./cmd/project/delete";
import adminCopyProjectCommand from "./cmd/admin/copy-project";
import adminUserListCommand from "./cmd/admin/user-list";
import adminDeleteUserCommand from "./cmd/admin/delete-user";
import adminInstanceStatsCommand from "./cmd/admin/instance-stats";
import adminSnapshotCreateCommand from "./cmd/admin/snapshot-create";
import adminSnapshotWatchCommand from "./cmd/admin/snapshot-watch";
import maintenanceListResourcesCommand from "./cmd/maintenance/list-resources";
import maintenanceSetResourceErrorCommand from "./cmd/maintenance/set-resource-error";

export function buildProgram(): Command {
  const program = new Command();
  program.name("pl-cli").description("Platforma command-line client");
  program.addHelpText(
    "after",
    `
Authentication, in order of precedence:
  1. --admin-user with --admin-password (admin commands), or --user with --password
     (PL_ADMIN_USER/PL_ADMIN_PASSWORD, PL_USER/PL_PASSWORD): sign in with them.
  2. --admin-user or --user without a password: the stored session of that login.
  3. No credentials: the current stored session of the Backend instance.
Without --address (and PL_ADDRESS), commands use the default session: its stored
address, if the Backend there still has the same instance ID. "pl-cli login" and
"pl-cli session select" set the default session.
Credentials in the address URL (http://user:password@host) count as --user/--password.
Environment variables count as the flags: a PL_USER or PL_ADMIN_USER in your shell
selects that login's stored session, and PL_USER with PL_PASSWORD bypasses the
stored sessions. pl-cli prints a note when it takes credentials from the environment.
Sign in once with "pl-cli login" (needs Backend v3.6.0 or newer; on older Backends
give --user/--password with each command). Sessions are keyed by the instance ID from the
ping answer of the Backend, not by its address. They are stored in
~/.platforma/pl-cli.sessions (override with PL_CLI_SESSIONS_FILE).`,
  );
  program.hook("preAction", (_program, actionCommand) => noteCredentialsFromEnv(actionCommand));

  program.addCommand(loginCommand());
  program.addCommand(logoutCommand());

  const session = new Command("session").description(
    "Manage stored sessions (one file, sessions keyed by Backend instance ID)",
  );
  session.addCommand(sessionListCommand());
  session.addCommand(sessionSelectCommand());
  session.addCommand(sessionRemoveCommand());
  program.addCommand(session);

  const project = new Command("project").description("Manage projects");
  project.addCommand(projectListCommand());
  project.addCommand(projectInfoCommand());
  project.addCommand(projectDuplicateCommand());
  project.addCommand(projectRenameCommand());
  project.addCommand(projectDeleteCommand());
  program.addCommand(project);

  const admin = new Command("admin").description(
    "Admin operations (requires controller credentials or an admin's stored session)",
  );
  admin.addCommand(adminCopyProjectCommand());
  admin.addCommand(adminUserListCommand());
  admin.addCommand(adminDeleteUserCommand());
  admin.addCommand(adminInstanceStatsCommand());
  const snapshot = new Command("snapshot").description("Snapshots of the Backend instance");
  snapshot.addCommand(adminSnapshotCreateCommand());
  snapshot.addCommand(adminSnapshotWatchCommand());
  admin.addCommand(snapshot);
  program.addCommand(admin);

  const maintenance = new Command("maintenance").description(
    "Low-level server state repair (requires admin/controller credentials or an admin's stored session)",
  );
  maintenance.addCommand(maintenanceListResourcesCommand());
  maintenance.addCommand(maintenanceSetResourceErrorCommand());
  program.addCommand(maintenance);

  return program;
}

const credentialEnv: Record<string, string> = {
  user: "PL_USER",
  password: "PL_PASSWORD",
  adminUser: "PL_ADMIN_USER",
  adminPassword: "PL_ADMIN_PASSWORD",
};

/** Prints one line when credentials come from environment variables: they change which login
 * a command uses, and the user can forget that they are set. */
function noteCredentialsFromEnv(cmd: Command): void {
  const fromEnv = Object.entries(credentialEnv)
    .filter(([option]) => cmd.getOptionValueSource(option) === "env")
    .map(([, env]) => env);
  if (fromEnv.length > 0)
    process.stderr.write(`note: using credentials from the environment: ${fromEnv.join(", ")}\n`);
}

export async function run(argv: string[] = process.argv): Promise<void> {
  resetUsedSession();
  try {
    await buildProgram().parseAsync(argv);
  } catch (err) {
    // A stored token can pass the local expiry check and still be refused later, for example
    // when the session was closed on the Backend. Tell the user to sign in again.
    const session = usedSession();
    if (session !== undefined && !(err instanceof SessionRequiredError) && isUnauthenticated(err))
      throw new Error(sessionRefusedMessage(session, "refused"), { cause: err });
    throw err;
  }
}
