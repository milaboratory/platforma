import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SessionStore, type StoredSession } from "./session_store";

const posix = process.platform !== "win32";

function session(login: string, address = "http://127.0.0.1:6345"): StoredSession {
  return {
    login,
    address,
    token: `token-of-${login}`,
    loginMethod: { id: "sso", kind: "sso" },
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
}

describe("SessionStore", () => {
  let dir: string;
  let path: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "pl-cli-sessions-"));
    path = join(dir, "nested", "pl-cli.sessions");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("missing file reads as empty", () => {
    const store = new SessionStore(path);
    expect(store.list()).toEqual([]);
    expect(store.get("i1")).toBeUndefined();
  });

  test.runIf(posix)("creates the directory with mode 0700 and the file with mode 0600", () => {
    const store = new SessionStore(path);
    store.put("i1", session("alice"));
    expect(statSync(join(dir, "nested")).mode & 0o777).toBe(0o700);
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  test.runIf(posix)("tightens a file that others can read", () => {
    const store = new SessionStore(path);
    store.put("i1", session("alice"));
    chmodSync(path, 0o644);
    const warn = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(store.get("i1")?.login).toBe("alice");
    } finally {
      warn.mockRestore();
    }
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  test("keeps sessions of several instances apart", () => {
    const store = new SessionStore(path);
    // The same address for both: as through an SSH tunnel to two Backends.
    store.put("i1", session("alice"));
    store.put("i2", session("bob"));
    expect(store.get("i1")?.login).toBe("alice");
    expect(store.get("i2")?.login).toBe("bob");
    expect(store.get("i1", "bob")).toBeUndefined();
    expect(store.list().map((r) => [r.instanceId, r.session.login, r.current])).toEqual([
      ["i1", "alice", true],
      ["i2", "bob", true],
    ]);
  });

  test("a new sign-in becomes current; select changes current", () => {
    const store = new SessionStore(path);
    store.put("i1", session("alice"));
    store.put("i1", session("bob"));
    expect(store.get("i1")?.login).toBe("bob");
    expect(store.logins("i1")).toEqual(["alice", "bob"]);

    store.select("i1", "alice");
    expect(store.get("i1")?.login).toBe("alice");
    expect(store.get("i1", "bob")?.login).toBe("bob");
    expect(() => store.select("i1", "carol")).toThrow(/No stored session/);
    expect(() => store.select("i9", "alice")).toThrow(/No stored session/);
  });

  test("a sign-in of the same login replaces its session", () => {
    const store = new SessionStore(path);
    store.put("i1", session("alice"));
    store.put("i1", { ...session("alice"), token: "new" });
    expect(store.logins("i1")).toEqual(["alice"]);
    expect(store.get("i1")?.token).toBe("new");
  });

  test("remove: current, by login, and the last one of an instance", () => {
    const store = new SessionStore(path);
    store.put("i1", session("alice"));
    store.put("i1", session("bob"));

    expect(store.remove("i1")?.login).toBe("bob");
    // No silent switch to another login after the current one is removed.
    expect(store.get("i1")).toBeUndefined();
    expect(store.get("i1", "alice")?.login).toBe("alice");

    expect(store.remove("i1", "nobody")).toBeUndefined();
    expect(store.remove("i1", "alice")?.login).toBe("alice");
    expect(store.list()).toEqual([]);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ version: 1, instances: {} });
  });

  test("updateToken changes only the token and the update time", () => {
    const store = new SessionStore(path);
    store.put("i1", session("alice"));
    store.updateToken("i1", "alice", "renewed");
    store.updateToken("i1", "gone", "ignored");
    const s = store.get("i1");
    expect(s?.token).toBe("renewed");
    expect(s?.createdAt).toBe("2026-12-01T00:00:00.000Z");
    expect(s?.updatedAt).not.toBe("2026-12-01T00:00:00.000Z");
    expect(store.logins("i1")).toEqual(["alice"]);
  });

  test("rejects a file that is not a sessions file", () => {
    const store = new SessionStore(join(dir, "bad"));
    writeFileSync(join(dir, "bad"), "{not json", { mode: 0o600 });
    expect(() => store.list()).toThrow(/not valid JSON/);
    writeFileSync(join(dir, "bad"), '{"version":7}', { mode: 0o600 });
    expect(() => store.list()).toThrow(/unknown format/);
  });

  test("keys such as __proto__ and constructor are ordinary keys", () => {
    const store = new SessionStore(path);
    expect(store.get("constructor")).toBeUndefined();
    expect(store.get("i1", "constructor")).toBeUndefined();
    store.put("__proto__", session("__proto__"));
    store.put("i1", session("constructor"));
    expect(store.get("__proto__")?.login).toBe("__proto__");
    expect(store.get("i1", "toString")).toBeUndefined();
    expect(store.list().map((r) => [r.instanceId, r.session.login])).toEqual([
      ["__proto__", "__proto__"],
      ["i1", "constructor"],
    ]);
    // Reading the file again gives the same keys, and Object.prototype stays clean.
    expect(new SessionStore(path).get("__proto__")?.login).toBe("__proto__");
    expect(Object.prototype).not.toHaveProperty("sessions");
    expect(store.remove("__proto__")?.login).toBe("__proto__");
  });

  test("writes leave no lock or temporary files", () => {
    const store = new SessionStore(path);
    store.put("i1", session("alice"));
    store.put("i1", session("bob"));
    expect(readdirSync(join(dir, "nested"))).toEqual(["pl-cli.sessions"]);
  });

  test("waits for a lock; removes a stale lock", () => {
    const store = new SessionStore(path);
    store.put("i1", session("alice"));
    const lock = `${path}.lock`;
    writeFileSync(lock, "");
    const old = (Date.now() - 60_000) / 1000;
    utimesSync(lock, old, old);
    store.put("i1", session("bob"));
    expect(store.logins("i1")).toEqual(["alice", "bob"]);
    expect(existsSync(lock)).toBe(false);
  });

  test.runIf(posix)("warns when the directory is writable by others", () => {
    const shared = join(dir, "shared");
    mkdirSync(shared, { mode: 0o777 });
    chmodSync(shared, 0o777);
    const warn = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      new SessionStore(join(shared, "s")).put("i1", session("alice"));
      expect(warn.mock.calls.flat().join("")).toMatch(/writable by other users/);
    } finally {
      warn.mockRestore();
    }
  });

  test("default session: set by put and select, cleared by remove, ignored when stale", () => {
    const store = new SessionStore(path);
    expect(store.getDefault()).toBeUndefined();
    store.put("i1", session("alice"));
    store.put("i2", session("bob"));
    expect(store.getDefault()).toEqual({ instanceId: "i2", session: session("bob") });
    store.select("i1", "alice");
    expect(store.getDefault()?.instanceId).toBe("i1");
    expect(store.list().map((r) => [r.session.login, r.default, r.current])).toEqual([
      ["alice", true, true],
      ["bob", false, true],
    ]);
    store.remove("i2", "bob");
    expect(store.getDefault()?.session.login).toBe("alice");
    store.remove("i1", "alice");
    expect(store.getDefault()).toBeUndefined();

    writeFileSync(
      path,
      JSON.stringify({ version: 1, default: { instanceId: "gone", login: "x" }, instances: {} }),
      { mode: 0o600 },
    );
    expect(store.getDefault()).toBeUndefined();

    // null, a string or an incomplete object: no default, no crash.
    for (const bad of [null, "i1", 7, { instanceId: "i1" }]) {
      writeFileSync(
        path,
        JSON.stringify({
          version: 1,
          default: bad,
          instances: { i1: { current: "alice", sessions: { alice: session("alice") } } },
        }),
        { mode: 0o600 },
      );
      expect(store.getDefault()).toBeUndefined();
      expect(store.list().map((r) => r.default)).toEqual([false]);
    }
  });

  test('the file stores the default session under the key "default"', () => {
    const store = new SessionStore(path);
    store.put("i1", session("alice"));
    const raw = JSON.parse(readFileSync(path, "utf8"));
    expect(raw.default).toEqual({ instanceId: "i1", login: "alice" });
    expect(raw).not.toHaveProperty("current");
    expect(raw.instances.i1.current).toBe("alice");
  });
});
