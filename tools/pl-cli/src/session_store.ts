import { randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** Environment variable that overrides the location of the sessions file. */
export const SessionsFileEnv = "PL_CLI_SESSIONS_FILE";

/** Kind of the login method that issued a stored token. */
export type SessionLoginKind = "sso" | "basic" | "token";

/** One stored sign-in: the token that the Backend issued for one login on one Backend instance.
 * The store never holds a password or a token of the identity provider. */
export interface StoredSession {
  /** The login that the token is for. */
  login: string;
  /** The address that was used to sign in. For information only: the instance ID selects the session. */
  address: string;
  /** The Platforma token (JWT) that the Backend issued. */
  token: string;
  /** The login method that issued the token, as the Backend advertises it. */
  loginMethod?: { id: string; kind: SessionLoginKind };
  /** Time of the sign-in, ISO 8601. */
  createdAt: string;
  /** Time of the last token change (sign-in or renewal), ISO 8601. */
  updatedAt: string;
}

interface InstanceEntry {
  /** The login of the session that commands use when no login is given. */
  current?: string;
  /** Sessions of this instance, by login. */
  sessions: Record<string, StoredSession>;
}

/** Content of the sessions file. */
/** The session that commands without an address use. */
export interface DefaultSessionRef {
  instanceId: string;
  login: string;
}

export interface SessionsFileData {
  version: 1;
  /** The default session: commands without `--address` use its stored address. It is also the
   * current session of its instance. Absent when no session is the default. */
  default?: DefaultSessionRef;
  /** Sessions by the instance ID that the Backend returns in its ping answer. */
  instances: Record<string, InstanceEntry>;
}

/** One row of {@link SessionStore.list}. */
export interface SessionListEntry {
  instanceId: string;
  /** The current session of its instance: used when the address selects this instance. */
  current: boolean;
  /** The default session: used when no address is given. */
  default: boolean;
  session: StoredSession;
}

/** Default location of the sessions file: `$PL_CLI_SESSIONS_FILE`, else `~/.platforma/pl-cli.sessions`. */
export function defaultSessionsPath(): string {
  const fromEnv = process.env[SessionsFileEnv];
  if (fromEnv !== undefined && fromEnv !== "") return fromEnv;
  return join(homedir(), ".platforma", "pl-cli.sessions");
}

const isPosix = process.platform !== "win32";

/**
 * Stores Backend sessions of pl-cli in one JSON file.
 *
 * Sessions are keyed by the instance ID of the Backend, not by its address: several Backends
 * can answer on the same local address (for example, through SSH tunnels). Each instance can
 * hold sessions of several logins; one of them is current.
 *
 * File protection: on POSIX systems the file has mode 0600 and a directory that the store
 * creates has mode 0700. On Windows, Node.js cannot set these modes; the file is protected by
 * the access rules of the user profile directory, where only the user and administrators can
 * read it by default.
 *
 * Each change takes a lock file (`<path>.lock`), reads the file, changes it and writes it again
 * through a temporary file and a rename. So a reader never sees a partly written file, and two
 * pl-cli processes that change the file at the same time do not lose a change.
 *
 * Instance IDs and logins are keys of objects without a prototype, so a key such as `__proto__`
 * is an ordinary key.
 */
export class SessionStore {
  constructor(public readonly path: string = defaultSessionsPath()) {}

  /** Reads the file. A missing file gives an empty store. */
  read(): SessionsFileData {
    if (!existsSync(this.path)) return { version: 1, instances: Object.create(null) };
    this.tightenFileMode();
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(this.path, "utf8"));
    } catch (err) {
      throw new Error(
        `The sessions file ${this.path} is not valid JSON. Remove it and sign in again.`,
        { cause: err },
      );
    }
    const data = parsed as Partial<SessionsFileData>;
    if (data?.version !== 1 || typeof data.instances !== "object" || data.instances === null)
      throw new Error(
        `The sessions file ${this.path} has an unknown format. Remove it and sign in again.`,
      );
    // Copy into objects without a prototype: lookups by key then never find inherited members.
    const instances: Record<string, InstanceEntry> = Object.create(null);
    for (const [instanceId, entry] of Object.entries(data.instances)) {
      const sessions: Record<string, StoredSession> = Object.create(null);
      for (const [login, session] of Object.entries(entry.sessions ?? {}))
        sessions[login] = session;
      instances[instanceId] =
        entry.current === undefined ? { sessions } : { current: entry.current, sessions };
    }
    // A missing, null or malformed entry, or one that names a removed session, means no default.
    const cur: unknown = data.default;
    const def =
      cur !== null &&
      typeof cur === "object" &&
      "instanceId" in cur &&
      "login" in cur &&
      typeof cur.instanceId === "string" &&
      typeof cur.login === "string" &&
      Object.hasOwn(instances, cur.instanceId) &&
      Object.hasOwn(instances[cur.instanceId].sessions, cur.login)
        ? { instanceId: cur.instanceId, login: cur.login }
        : undefined;
    return def === undefined ? { version: 1, instances } : { version: 1, default: def, instances };
  }

  /** Returns the default session (for commands without an address), if any. */
  getDefault(): { instanceId: string; session: StoredSession } | undefined {
    const data = this.read();
    if (data.default === undefined) return undefined;
    const { instanceId, login } = data.default;
    return { instanceId, session: data.instances[instanceId].sessions[login] };
  }

  /** Returns the session of `login` on the instance, or the current session when `login` is not given. */
  get(instanceId: string, login?: string): StoredSession | undefined {
    const entry = this.read().instances[instanceId];
    if (entry === undefined) return undefined;
    const key = login ?? entry.current;
    return key === undefined ? undefined : entry.sessions[key];
  }

  /** Returns the logins that have sessions on the instance. */
  logins(instanceId: string): string[] {
    return Object.keys(this.read().instances[instanceId]?.sessions ?? {}).sort();
  }

  /** Returns all sessions, sorted by instance ID and login. */
  list(): SessionListEntry[] {
    const data = this.read();
    const rows: SessionListEntry[] = [];
    for (const instanceId of Object.keys(data.instances).sort()) {
      const entry = data.instances[instanceId];
      for (const login of Object.keys(entry.sessions).sort())
        rows.push({
          instanceId,
          current: entry.current === login,
          default: data.default?.instanceId === instanceId && data.default.login === login,
          session: entry.sessions[login],
        });
    }
    return rows;
  }

  /** Adds the session, or replaces the session of the same login on the instance.
   * The session becomes current on its instance and the default session. */
  put(instanceId: string, session: StoredSession): void {
    this.update((data) => {
      const entry = (data.instances[instanceId] ??= { sessions: Object.create(null) });
      entry.sessions[session.login] = session;
      entry.current = session.login;
      data.default = { instanceId, login: session.login };
    });
  }

  /** Replaces the token of an existing session after a renewal. Does nothing if the session is gone. */
  updateToken(instanceId: string, login: string, token: string): void {
    this.update((data) => {
      const session = data.instances[instanceId]?.sessions[login];
      if (session === undefined) return;
      session.token = token;
      session.updatedAt = new Date().toISOString();
    });
  }

  /** Makes the session of `login` current on the instance and the default session. */
  select(instanceId: string, login: string): void {
    this.update((data) => {
      const entry = data.instances[instanceId];
      if (entry?.sessions[login] === undefined)
        throw new Error(`No stored session for login "${login}" on instance ${instanceId}.`);
      entry.current = login;
      data.default = { instanceId, login };
    });
  }

  /** Removes the session of `login`, or the current session when `login` is not given.
   * Returns the removed session. When the current session is removed, the instance has no
   * current session until the next sign-in or `select`. When the default session is removed,
   * there is no default session until then. */
  remove(instanceId: string, login?: string): StoredSession | undefined {
    let removed: StoredSession | undefined;
    this.update((data) => {
      const entry = data.instances[instanceId];
      if (entry === undefined) return;
      const key = login ?? entry.current;
      if (key === undefined) return;
      removed = entry.sessions[key];
      if (removed === undefined) return;
      delete entry.sessions[key];
      if (entry.current === key) delete entry.current;
      if (data.default?.instanceId === instanceId && data.default.login === key)
        delete data.default;
      if (Object.keys(entry.sessions).length === 0) delete data.instances[instanceId];
    });
    return removed;
  }

  private update(change: (data: SessionsFileData) => void): void {
    this.prepareDir();
    const release = this.lock();
    try {
      const data = this.read();
      change(data);
      this.write(data);
    } finally {
      release();
    }
  }

  /** Creates the directory (mode 0700). Warns when an existing directory is writable by others:
   * they could replace the file. */
  private prepareDir(): void {
    const dir = dirname(this.path);
    if (existsSync(dir)) {
      if (isPosix && (statSync(dir).mode & 0o022) !== 0)
        console.error(
          `warning: the directory ${dir} is writable by other users; they can replace the ` +
            "sessions file. Run: chmod go-w " +
            dir,
        );
      return;
    }
    // `mode` applies only to directories that mkdir creates.
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }

  /** Takes the lock file. Waits up to 5 s; removes a lock older than 30 s (a stopped process). */
  private lock(): () => void {
    const lockPath = `${this.path}.lock`;
    const deadline = Date.now() + 5000;
    for (;;) {
      try {
        closeSync(openSync(lockPath, "wx", 0o600));
        return () => rmSync(lockPath, { force: true });
      } catch (err) {
        if (!(err instanceof Error && "code" in err && err.code === "EEXIST")) throw err;
      }
      try {
        if (Date.now() - statSync(lockPath).mtimeMs > 30_000) rmSync(lockPath, { force: true });
      } catch {
        // The other process removed the lock.
      }
      if (Date.now() > deadline)
        throw new Error(
          `The sessions file is locked by another pl-cli process. If no other pl-cli runs, ` +
            `remove ${lockPath}.`,
        );
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }

  private write(data: SessionsFileData): void {
    const tmp = `${this.path}.${randomBytes(8).toString("hex")}.tmp`;
    try {
      // "wx": never write through a file (or a link) that someone created at this name.
      writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", { mode: 0o600, flag: "wx" });
      renameSync(tmp, this.path);
    } catch (err) {
      rmSync(tmp, { force: true });
      throw err;
    }
  }

  /** On POSIX, removes group and other access from a file that has it, and tells the user. */
  private tightenFileMode(): void {
    if (!isPosix) return;
    const mode = statSync(this.path).mode & 0o777;
    if ((mode & 0o077) === 0) return;
    chmodSync(this.path, 0o600);
    console.error(
      `warning: the sessions file ${this.path} had mode ${mode.toString(8)}; changed it to 600.`,
    );
  }
}
