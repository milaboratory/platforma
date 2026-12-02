import {
  PlClient,
  UnauthenticatedPlClient,
  inferAuthRefreshTime,
  isPermissionDenied,
  isUnauthenticated,
  plAddressToConfig,
  type AuthInformation,
  type PlClientConfig,
} from "@milaboratories/pl-client";
import { parsePlToken } from "./jwt";
import { SessionStore, type StoredSession } from "./session_store";

export interface PlConnectionOptions {
  address: string;
  user?: string;
  password?: string;
  /** Store to read stored sessions from. Default: the store at the default path. */
  sessionStore?: SessionStore;
}

export interface AdminConnectionOptions {
  address: string;
  adminUser: string;
  adminPassword: string;
}

/** The stored session that a connection uses. */
export interface UsedSession {
  instanceId: string;
  login: string;
}

/** Thrown when a stored session cannot be used. The message tells the user what to do. */
export class SessionRequiredError extends Error {
  name = "SessionRequiredError";
}

const authLogins = new WeakMap<PlClient, string>();

/** The login that the client is signed in as, if it is known. */
export function authenticatedLogin(pl: PlClient): string | undefined {
  return authLogins.get(pl);
}

let lastUsedSession: UsedSession | undefined;

/** The stored session that the last connection of this process used, if any. */
export function usedSession(): UsedSession | undefined {
  return lastUsedSession;
}

/** Forgets the stored session that the last connection used. Call it before a new command. */
export function resetUsedSession(): void {
  lastUsedSession = undefined;
}

/** Opens an unauthenticated client and returns it with the instance ID from the ping answer.
 * The caller must close the client: `await unauth.ll.close()`. */
export async function probeInstance(
  config: PlClientConfig | string,
): Promise<{ unauth: UnauthenticatedPlClient; instanceId: string }> {
  const unauth = await UnauthenticatedPlClient.build(config);
  const instanceId = unauth.ll.serverInfo.instanceId;
  if (instanceId === "") {
    await unauth.ll.close();
    throw new Error("The Backend did not return an instance ID in its ping answer.");
  }
  return { unauth, instanceId };
}

/**
 * Creates an authenticated PlClient.
 *
 * Credential precedence:
 * 1. The Backend requires no authentication: anonymous access.
 * 2. `user` and `password` are both given: sign in with them. Stored sessions are not used.
 * 3. Only `user` is given: the stored session of that login on this Backend instance.
 * 4. Nothing is given: the current stored session of this Backend instance.
 *
 * The instance comes from the ping answer of the Backend at `address`, so a session follows
 * its Backend, not its address.
 */
export async function createPlConnection(opts: PlConnectionOptions): Promise<PlClient> {
  const config: PlClientConfig = plAddressToConfig(opts.address);
  const { unauth, instanceId } = await probeInstance(config);

  let authInformation: AuthInformation;
  let login: string | undefined;
  let session: UsedSession | undefined;
  try {
    if (!(await unauth.requireAuth())) {
      authInformation = {};
    } else if (opts.user !== undefined && opts.password !== undefined) {
      authInformation = await unauth.login(opts.user, opts.password);
      login = opts.user;
    } else if (opts.password !== undefined) {
      throw new Error("--password needs --user (or PL_USER).");
    } else {
      const store = opts.sessionStore ?? new SessionStore();
      const stored = pickSession(store, instanceId, opts.address, opts.user);
      authInformation = { jwtToken: await renewIfDue(unauth, store, instanceId, stored, config) };
      login = stored.login;
      session = { instanceId, login };
    }
  } finally {
    await unauth.ll.close();
  }

  const pl = await initClient(config, authInformation, session, opts.sessionStore);
  if (login !== undefined) authLogins.set(pl, login);
  return pl;
}

/** Creates a PlClient with admin/controller credentials. */
export async function createAdminPlConnection(opts: AdminConnectionOptions): Promise<PlClient> {
  const config: PlClientConfig = plAddressToConfig(opts.address);

  const unauth = await UnauthenticatedPlClient.build(config);
  let authInformation: AuthInformation;
  try {
    authInformation = await unauth.login(opts.adminUser, opts.adminPassword);
  } finally {
    await unauth.ll.close();
  }

  const pl = await PlClient.init(config, { authInformation });
  authLogins.set(pl, opts.adminUser);
  return pl;
}

/** Message for a Backend that refused or expired a stored session. */
export function sessionRefusedMessage(s: UsedSession, reason: "expired" | "refused"): string {
  const what =
    reason === "expired"
      ? `The stored session of "${s.login}" on instance ${s.instanceId} has expired.`
      : `The Backend refused the stored session of "${s.login}" on instance ${s.instanceId}.`;
  return `${what} Run "pl-cli login" to sign in again.`;
}

function pickSession(
  store: SessionStore,
  instanceId: string,
  address: string,
  login: string | undefined,
): StoredSession {
  const stored = store.get(instanceId, login);
  if (stored !== undefined) return stored;

  const logins = store.logins(instanceId);
  if (login !== undefined)
    throw new SessionRequiredError(
      `No stored session for "${login}" on the Backend at ${address} (instance ${instanceId}). ` +
        `Run "pl-cli login --user ${login}", or give a password with --password or PL_PASSWORD.`,
    );
  if (logins.length > 0)
    throw new SessionRequiredError(
      `The Backend at ${address} (instance ${instanceId}) has no current session. ` +
        `Stored logins: ${logins.join(", ")}. Run "pl-cli session select <login>" or "pl-cli login".`,
    );
  throw new SessionRequiredError(
    `The Backend at ${address} requires authentication and there is no stored session for ` +
      `its instance ${instanceId}. Run "pl-cli login", or give credentials with ` +
      `--user/--password (PL_USER/PL_PASSWORD).`,
  );
}

/** Returns the token of the session. Renews it first when it is past the renewal time, as the
 * Desktop App does, and saves the new token. */
async function renewIfDue(
  unauth: UnauthenticatedPlClient,
  store: SessionStore,
  instanceId: string,
  stored: StoredSession,
  config: PlClientConfig,
): Promise<string> {
  const used = { instanceId, login: stored.login };
  const { expiresAt } = parsePlToken(stored.token);
  if (expiresAt !== undefined && expiresAt <= Date.now())
    throw new SessionRequiredError(sessionRefusedMessage(used, "expired"));

  const refreshAt = inferAuthRefreshTime({ jwtToken: stored.token }, config.authMaxRefreshSeconds);
  if (refreshAt === undefined || Date.now() < refreshAt || !unauth.hasCapability("auth:v2"))
    return stored.token;

  try {
    const { jwtToken } = await unauth.refreshToken(stored.token);
    if (jwtToken === undefined) return stored.token;
    store.updateToken(instanceId, stored.login, jwtToken);
    return jwtToken;
  } catch (err) {
    if (isUnauthenticated(err))
      throw new SessionRequiredError(sessionRefusedMessage(used, "refused"), { cause: err });
    // The role of the session cannot renew tokens, or the call failed: the token is still valid.
    if (!isPermissionDenied(err))
      console.error(`warning: cannot renew the stored session: ${String(err)}`);
    return stored.token;
  }
}

async function initClient(
  config: PlClientConfig,
  authInformation: AuthInformation,
  session: UsedSession | undefined,
  sessionStore: SessionStore | undefined,
): Promise<PlClient> {
  lastUsedSession = session;
  const onUpdate =
    session === undefined
      ? undefined
      : (info: AuthInformation) => {
          // A long command can pass the renewal time; keep the token that the client renewed.
          if (info.jwtToken === undefined) return;
          (sessionStore ?? new SessionStore()).updateToken(
            session.instanceId,
            session.login,
            info.jwtToken,
          );
        };
  try {
    return await PlClient.init(config, { authInformation, onUpdate });
  } catch (err) {
    if (session !== undefined && isUnauthenticated(err))
      throw new SessionRequiredError(sessionRefusedMessage(session, "refused"), { cause: err });
    throw err;
  }
}
