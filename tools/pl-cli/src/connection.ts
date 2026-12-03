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
import { redactAddress } from "./address";
import { parsePlToken } from "./jwt";
import { SessionStore, type StoredSession } from "./session_store";

export interface PlConnectionOptions {
  /** Backend address. Absent: the stored address of the default session (see `pl-cli session
   * select`), which is used only if the Backend there still has the same instance ID. */
  address?: string;
  user?: string;
  password?: string;
  /** Store of sessions. Default: the store at the default path. `null`: do not use stored
   * sessions; the connection then needs credentials (as before stored sessions existed). */
  sessionStore?: SessionStore | null;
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
 * The instance ID is `undefined` for a Backend that does not return one (older than v3.0.4);
 * call {@link requireInstanceId} where a stored session is read or written.
 * The caller must close the client: `await unauth.ll.close()`. */
export async function probeInstance(
  config: PlClientConfig | string,
): Promise<{ unauth: UnauthenticatedPlClient; instanceId: string | undefined }> {
  const unauth = await UnauthenticatedPlClient.build(config);
  const instanceId = unauth.ll.serverInfo.instanceId;
  return { unauth, instanceId: instanceId === "" ? undefined : instanceId };
}

/** Stored sessions are keyed by the instance ID; a Backend without one cannot have them. */
export function requireInstanceId(instanceId: string | undefined): string {
  if (instanceId === undefined) throw new SessionRequiredError(OldBackendMessage);
  return instanceId;
}

/**
 * Creates an authenticated PlClient.
 *
 * Credential precedence (`user` and `password` default to the credentials in the address URL):
 * 1. The Backend requires no authentication: anonymous access.
 * 2. `user` and `password` are both given: sign in with them. Stored sessions are not used.
 * 3. Only `user` is given: the stored session of that login on this Backend instance.
 * 4. Nothing is given: the current stored session of this Backend instance.
 *
 * With `sessionStore: null`, rules 3 and 4 do not apply.
 *
 * Without `address`, the connection goes to the stored address of the default session, and
 * rules 3 and 4 use the instance of that session (rule 4: the default session itself). If the
 * Backend at that address has another instance ID (an SSH tunnel now points elsewhere), the
 * connection stops before it sends a token.
 *
 * The instance comes from the ping answer of the Backend at `address`, so a session follows
 * its Backend, not its address.
 */
export async function createPlConnection(opts: PlConnectionOptions): Promise<PlClient> {
  let address = opts.address;
  let defaultSession: { instanceId: string; login: string } | undefined;
  if (address === undefined) {
    if (opts.sessionStore === null)
      throw new Error("Give the Backend address: --address or PL_ADDRESS.");
    const def = (opts.sessionStore ?? new SessionStore()).getDefault();
    if (def === undefined)
      throw new SessionRequiredError(
        "No Backend address and no default session. Give --address (or PL_ADDRESS), sign in with " +
          '"pl-cli login -a <address> --method <id>", or select a stored session with ' +
          '"pl-cli session select <login> -a <address>" (see "pl-cli session list").',
      );
    address = def.session.address;
    defaultSession = { instanceId: def.instanceId, login: def.session.login };
  }

  const config: PlClientConfig = plAddressToConfig(address);
  const { unauth, instanceId: probedId } = await probeInstance(config);
  if (defaultSession !== undefined && probedId !== defaultSession.instanceId) {
    await unauth.ll.close();
    throw new SessionRequiredError(
      `The default session of "${defaultSession.login}" is for instance ` +
        `${defaultSession.instanceId}, but the Backend at ${redactAddress(address)} is instance ` +
        `${probedId ?? "(no instance ID)"}. No token was sent. Give --address of the Backend, ` +
        'or select another session with "pl-cli session select".',
    );
  }

  const password = opts.password ?? config.password;
  // Without an address, a missing login means the login of the default session.
  const user =
    opts.user ?? config.user ?? (password === undefined ? defaultSession?.login : undefined);

  let authInformation: AuthInformation;
  let login: string | undefined;
  let session: UsedSession | undefined;
  let store: SessionStore | undefined;
  try {
    if (!(await unauth.requireAuth())) {
      authInformation = {};
    } else if (user !== undefined && password !== undefined) {
      authInformation = await unauth.login(user, password);
      login = user;
    } else if (password !== undefined) {
      throw new Error("--password needs --user (or PL_USER).");
    } else if (opts.sessionStore === null) {
      throw new Error(
        "Server requires authentication but no credentials provided. " +
          "Use --user/--password flags or PL_USER/PL_PASSWORD env vars.",
      );
    } else {
      const instanceId = requireInstanceId(probedId);
      store = opts.sessionStore ?? new SessionStore();
      const stored = pickSession(store, instanceId, redactAddress(address), user);
      authInformation = { jwtToken: await renewIfDue(unauth, store, instanceId, stored, config) };
      login = stored.login;
      session = { instanceId, login };
    }
  } finally {
    await unauth.ll.close();
  }

  const pl = await initClient(config, authInformation, session, store);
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

/** Minimum Backend version for `pl-cli login` and stored sessions: since this version the
 * Backend writes its instance ID into the `iss` claim of the tokens it issues. */
export const MinSessionBackendVersion = "3.6.0";

/** Message for a token without `iss`: the Backend is too old for stored sessions. */
export const OldBackendMessage =
  `This Backend is older than v${MinSessionBackendVersion}; pl-cli login and stored sessions ` +
  `need v${MinSessionBackendVersion} or newer; use --user/--password per command.`;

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
  if (stored !== undefined) {
    // The Backend accepts only tokens that it issued, but do not send a token of another
    // Backend to this one at all.
    const { issuer } = parsePlToken(stored.token);
    if (issuer === undefined) throw new SessionRequiredError(OldBackendMessage);
    if (issuer !== instanceId)
      throw new SessionRequiredError(
        `The stored session of "${stored.login}" holds a token of instance ${issuer}, ` +
          `not of instance ${instanceId}. It was not sent. Run "pl-cli login" to sign in again.`,
      );
    return stored;
  }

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
  const pl = await initClientOnce(config, authInformation, session, sessionStore);
  // The connection pings again. A different instance ID means that another Backend now answers
  // at the address; the stored token must not be used with it.
  if (session !== undefined && pl.serverInfo.instanceId !== session.instanceId) {
    await pl.close();
    throw new SessionRequiredError(
      `The Backend instance at the address changed from ${session.instanceId} to ` +
        `${pl.serverInfo.instanceId} during the connection. Run the command again.`,
    );
  }
  return pl;
}

async function initClientOnce(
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
          if (info.jwtToken === undefined || sessionStore === undefined) return;
          sessionStore.updateToken(session.instanceId, session.login, info.jwtToken);
        };
  try {
    return await PlClient.init(config, { authInformation, onUpdate });
  } catch (err) {
    if (session !== undefined && isUnauthenticated(err))
      throw new SessionRequiredError(sessionRefusedMessage(session, "refused"), { cause: err });
    throw err;
  }
}
