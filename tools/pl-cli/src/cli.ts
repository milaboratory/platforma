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
Sign in once with "pl-cli login". Sessions are keyed by the instance ID from the
ping answer of the Backend, not by its address. They are stored in
~/.platforma/pl-cli.sessions (override with PL_CLI_SESSIONS_FILE).`,
  );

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
  program.addCommand(admin);

  const maintenance = new Command("maintenance").description(
    "Low-level server state repair (requires admin/controller credentials or an admin's stored session)",
  );
  maintenance.addCommand(maintenanceListResourcesCommand());
  maintenance.addCommand(maintenanceSetResourceErrorCommand());
  program.addCommand(maintenance);

  return program;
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
