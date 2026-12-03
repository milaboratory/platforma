import type { PlClient, SignedResourceId } from "@milaboratories/pl-client";
import { createPlConnection, createAdminPlConnection } from "./connection";
import { getProjectListRid, navigateToUserRoot } from "./project_ops";

/**
 * Low-level: get an authenticated PlClient without resolving a project list.
 * Use this for commands that navigate to multiple users (e.g. admin copy-project).
 *
 * Credential precedence: `--admin-user` with `--admin-password` first, then `--user` with
 * `--password`. A login without a password (`--admin-user` or `--user` alone) selects the stored
 * session of that login. With no credentials, the current stored session of the Backend instance
 * is used. Without an address, the default stored session gives the address (not with
 * `--admin-password`). See {@link createPlConnection}.
 *
 * Callers own the returned client and must `await pl.close()` when done.
 */
export async function connectClient(flags: {
  address?: string;
  user?: string;
  password?: string;
  adminUser?: string;
  adminPassword?: string;
}): Promise<PlClient> {
  if (flags.adminPassword && !flags.adminUser) {
    throw new Error("--admin-password needs --admin-user (or PL_ADMIN_USER).");
  }
  if (flags.adminUser && flags.adminPassword) {
    if (flags.address === undefined)
      throw new Error("Give the Backend address (--address or PL_ADDRESS) with admin credentials.");
    return createAdminPlConnection({
      address: flags.address,
      adminUser: flags.adminUser,
      adminPassword: flags.adminPassword,
    });
  }
  if (flags.adminUser) {
    return createPlConnection({ address: flags.address, user: flags.adminUser });
  }
  return createPlConnection({
    address: flags.address,
    user: flags.user,
    password: flags.password,
  });
}

/**
 * Connect and resolve the project list for a single user.
 * In admin mode (--target-user with --admin-user + --admin-password, or with the stored session of
 * an admin user), operates on the target user's data.
 * In user mode, operates on the authenticated user's own data.
 *
 * Callers own the returned client and must `await pl.close()` when done.
 */
export async function connect(flags: {
  address?: string;
  user?: string;
  password?: string;
  adminUser?: string;
  adminPassword?: string;
  targetUser?: string;
}): Promise<{ pl: PlClient; projectListRid: SignedResourceId }> {
  const hasAdminUser = !!flags.adminUser;
  const hasAdminPassword = !!flags.adminPassword;
  const hasTarget = !!flags.targetUser;

  // Validate flag combinations. --target-user works with admin credentials or with a stored
  // session of an admin user; the Backend checks the role.
  if (hasTarget && !(hasAdminUser && hasAdminPassword) && flags.password !== undefined) {
    throw new Error(
      "--target-user requires --admin-user and --admin-password, or a stored session of an admin user",
    );
  }
  if ((hasAdminUser || hasAdminPassword) && !hasTarget) {
    throw new Error("--admin-user/--admin-password require --target-user for project commands");
  }

  const pl = await connectClient(flags);

  let projectListRid: SignedResourceId;
  if (hasTarget) {
    const nav = await navigateToUserRoot(pl, flags.targetUser!);
    projectListRid = nav.projectListRid;
  } else {
    projectListRid = await getProjectListRid(pl);
  }

  return { pl, projectListRid };
}
