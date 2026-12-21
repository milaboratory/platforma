import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { backends, fakeToken, initCalls, mockPlClient, newFakeBackend } from "./test_backend";

vi.mock("@milaboratories/pl-client", (importOriginal) => mockPlClient(importOriginal));

const sso = vi.hoisted(() => ({ runs: [] as { nonce: string; clientSecret?: string }[] }));
vi.mock("./sso", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  openInBrowser: async () => true,
  runOidcLogin: async (args: {
    nonce: string;
    clientSecret?: string;
    openUrl: (u: string) => Promise<void> | void;
  }) => {
    sso.runs.push({ nonce: args.nonce, clientSecret: args.clientSecret });
    return new TextEncoder().encode("idp-token-response");
  },
}));

const nav = vi.hoisted(() => ({ targets: [] as string[] }));
vi.mock("./project_ops", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getProjectListRid: async () => "own-list",
  navigateToUserRoot: async (_pl: unknown, user: string) => {
    nav.targets.push(user);
    return { projectListRid: `list-of-${user}` };
  },
}));

const { buildProgram, run } = await import("./cli");
const { connect } = await import("./base_command");
const { createPlConnection } = await import("./connection");
const { connectClient } = await import("./base_command");
const { SessionStore } = await import("./session_store");

// Two Backends behind the same kind of local address, as with two SSH tunnels used in turn.
const ADDR = "127.0.0.1:16345";

let dir: string;
let store: InstanceType<typeof SessionStore>;
let out: string[];

async function cli(...args: string[]): Promise<void> {
  await run(["node", "pl-cli", ...args]);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pl-cli-cmd-"));
  vi.stubEnv("PL_CLI_SESSIONS_FILE", join(dir, "pl-cli.sessions"));
  for (const v of ["PL_USER", "PL_PASSWORD", "PL_ADMIN_USER", "PL_ADMIN_PASSWORD", "PL_ADDRESS"])
    vi.stubEnv(v, undefined);
  store = new SessionStore();
  backends.clear();
  initCalls.length = 0;
  sso.runs.length = 0;
  nav.targets.length = 0;
  out = [];
  vi.spyOn(console, "log").mockImplementation((m: string) => void out.push(m));
  vi.spyOn(process.stderr, "write").mockImplementation(() => true);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const twoSso = [
  {
    kind: "sso" as const,
    id: "corp-sso",
    title: "Corporate SSO",
    description: "",
    issuer: "https://corp.example.com",
  },
  { kind: "basic" as const, id: "ldap", title: "LDAP", description: "" },
  {
    kind: "sso" as const,
    id: "partner-sso",
    title: "Partner SSO",
    description: "",
    issuer: "https://partner.example.com",
  },
];

describe("login", () => {
  test("password login stores only the Backend token, keyed by instance ID", async () => {
    backends.set(ADDR, newFakeBackend("inst-A"));
    await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "alice", "-p", "secret");

    const s = store.get("inst-A");
    expect(s?.login).toBe("alice");
    expect(s?.address).toBe(ADDR);
    expect(s?.loginMethod).toEqual({ id: "htpasswd", kind: "basic" });
    expect(JSON.stringify(store.read())).not.toContain("secret");
    expect(out.join("\n")).toMatch(/Signed in .* as "alice"/);
  });

  test("SSO with --method: passes the client secret; stores no IdP tokens", async () => {
    backends.set(ADDR, newFakeBackend("inst-A", { methods: twoSso }));
    await cli("login", "-a", ADDR, "--method", "partner-sso", "--no-browser");

    expect(sso.runs).toEqual([{ nonce: "n-1", clientSecret: "cs" }]);
    expect(backends.get(ADDR)?.calls).toContain("beginSSO:partner-sso");
    expect(backends.get(ADDR)?.calls).toContain("loginSSO:idp-token-response:partner-sso");
    expect(store.get("inst-A")?.login).toBe("sso-user");
    expect(store.get("inst-A")?.loginMethod).toEqual({ id: "partner-sso", kind: "sso" });
    expect(JSON.stringify(store.read())).not.toContain("idp-token-response");
  });

  test("--method is required: no implicit choice, the error shows the methods", async () => {
    backends.set(ADDR, newFakeBackend("inst-A", { methods: twoSso }));
    // Credentials do not select a method either.
    for (const args of [[], ["-u", "alice", "-p", "secret"]])
      await expect(cli("login", "-a", ADDR, ...args)).rejects.toThrow(
        /Select a login method with --method <id>[\s\S]*corp-sso\s+sso\s+Corporate SSO\s+https:\/\/corp\.example\.com[\s\S]*ldap\s+basic\s+LDAP[\s\S]*Run: pl-cli login -a 127\.0\.0\.1:16345 --method <id>/,
      );
    expect(sso.runs).toHaveLength(0);
    expect(backends.get(ADDR)?.calls.filter((c) => c.startsWith("login"))).toEqual([]);

    await expect(cli("login", "-a", ADDR, "--method", "nope")).rejects.toThrow(
      /no login method "nope"[\s\S]*partner-sso/,
    );
    const loginOptions = buildProgram()
      .commands.find((c) => c.name() === "login")
      ?.options.map((o) => o.long);
    expect(loginOptions).toContain("--method");
    expect(loginOptions).not.toContain("--sso");
  });

  test("--user/--password fill in the credentials of the selected password method", async () => {
    backends.set(ADDR, newFakeBackend("inst-A", { methods: twoSso }));
    await cli("login", "-a", ADDR, "--method", "ldap", "-u", "alice", "-p", "secret");
    expect(sso.runs).toHaveLength(0);
    expect(backends.get(ADDR)?.calls).toContain("login:alice:ldap");
    expect(store.get("inst-A")?.loginMethod).toEqual({ id: "ldap", kind: "basic" });
  });

  test("--list-methods prints the methods and does not sign in", async () => {
    backends.set(ADDR, newFakeBackend("inst-A", { methods: twoSso }));
    await cli("login", "-a", ADDR, "--list-methods");
    const text = out.join("\n");
    expect(text).toMatch(/ID\s+KIND\s+TITLE\s+ISSUER/);
    expect(text).toMatch(/partner-sso\s+sso\s+Partner SSO\s+https:\/\/partner\.example\.com/);
    expect(text).toMatch(/ldap\s+basic\s+LDAP/);

    out.length = 0;
    await cli("login", "-a", ADDR, "--list-methods", "-f", "json");
    expect(JSON.parse(out.join("\n"))).toEqual([
      { id: "corp-sso", kind: "sso", title: "Corporate SSO", issuer: "https://corp.example.com" },
      { id: "ldap", kind: "basic", title: "LDAP" },
      {
        id: "partner-sso",
        kind: "sso",
        title: "Partner SSO",
        issuer: "https://partner.example.com",
      },
    ]);
    expect(store.list()).toEqual([]);
    expect(backends.get(ADDR)?.calls.filter((c) => c !== "ping")).toEqual([]);
  });

  test("Backend without auth:v2 (older than v3.6.0): login stops at once", async () => {
    backends.set(ADDR, newFakeBackend("inst-A", { authV2: false, methods: [] }));
    for (const args of [[], ["-u", "alice", "-p", "secret"], ["--method", "htpasswd"]])
      await expect(cli("login", "-a", ADDR, ...args)).rejects.toThrow(/older than v3\.6\.0/);
    expect(backends.get(ADDR)?.calls.filter((c) => c.startsWith("login"))).toEqual([]);
    expect(store.list()).toEqual([]);
  });

  test("auth:v2 Backend with no usable method: clear error, no login call", async () => {
    backends.set(ADDR, newFakeBackend("inst-A", { methods: [] }));
    await expect(cli("login", "-a", ADDR, "-u", "alice", "-p", "secret")).rejects.toThrow(
      /advertises no login method that pl-cli can use/,
    );
    expect(backends.get(ADDR)?.calls.filter((c) => c.startsWith("login"))).toEqual([]);
  });

  test("credentials in the address URL are used but never stored or printed", async () => {
    backends.set(ADDR, newFakeBackend("inst-A"));
    await cli("login", "-a", `http://alice:secret@${ADDR}`, "--method", "htpasswd");
    expect(backends.get(ADDR)?.calls).toContain("login:alice:htpasswd");
    expect(store.get("inst-A")?.address).toBe(`http://${ADDR}`);
    expect(readFileSync(store.path, "utf8")).not.toContain("secret");

    await cli("session", "list", "-f", "json");
    await cli("session", "list");
    await cli("logout", "-a", `http://alice:secret@${ADDR}`, "--login", "nobody");
    expect(out.join("\n")).not.toContain("secret");
    expect(out.join("\n")).toContain(`http://${ADDR}`);
  });

  test("proxy credentials in the address query are never stored or printed", async () => {
    backends.set(ADDR, newFakeBackend("inst-A"));
    const address = `http://${ADDR}/?http-proxy=http://u:pw@proxy:3128&grpc-proxy=http://u:pw@proxy:3129`;
    await cli("login", "-a", address, "--method", "htpasswd", "-u", "alice", "-p", "secret");
    expect(store.get("inst-A")?.address).toBe(`http://${ADDR}`);
    expect(readFileSync(store.path, "utf8")).not.toContain("pw");

    await cli("session", "list", "-f", "json");
    await cli("session", "list");
    await cli("logout", "-a", address, "--login", "nobody");
    await expect(cli("project", "list", "-a", address, "-u", "nobody")).rejects.toThrow(
      /No stored session for "nobody" on the Backend at http:\/\/127\.0\.0\.1:16345 \(/,
    );
    expect(out.join("\n")).not.toContain("pw");
    expect(out.join("\n")).toContain(`http://${ADDR}`);
  });

  test("session list hides credentials in addresses of older files", async () => {
    const now = new Date().toISOString();
    store.put("inst-A", {
      login: "alice",
      address: `https://alice:secret@${ADDR}`,
      token: fakeToken("alice", "inst-A"),
      createdAt: now,
      updatedAt: now,
    });
    await cli("session", "list", "-f", "json");
    expect(out.join("\n")).not.toContain("secret");
  });

  test("wrong password stores nothing", async () => {
    backends.set(ADDR, newFakeBackend("inst-A"));
    await expect(
      cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "alice", "-p", "bad"),
    ).rejects.toThrow();
    expect(store.list()).toEqual([]);
  });
});

describe("commands use the stored session of the instance at the address", () => {
  test("picks the session by the instance ID from the ping answer, not by address", async () => {
    backends.set(ADDR, newFakeBackend("inst-A"));
    await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "alice", "-p", "secret");
    const tokenA = store.get("inst-A")?.token;

    // Another Backend answers at the same address now.
    backends.set(ADDR, newFakeBackend("inst-B", { passwords: { bob: "pw" } }));
    await expect(createPlConnection({ address: ADDR, sessionStore: store })).rejects.toThrow(
      /no stored session for its instance inst-B/,
    );
    await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "bob", "-p", "pw");
    const tokenB = store.get("inst-B")?.token;

    await createPlConnection({ address: ADDR, sessionStore: store });
    backends.set(ADDR, newFakeBackend("inst-A"));
    await createPlConnection({ address: ADDR, sessionStore: store });
    expect(initCalls.map((c) => c.jwtToken)).toEqual([tokenB, tokenA]);
  });

  test("precedence: user+password over session; --user alone selects that login's session", async () => {
    backends.set(ADDR, newFakeBackend("inst-A", { passwords: { alice: "secret", bob: "pw" } }));
    await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "alice", "-p", "secret");
    await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "bob", "-p", "pw");
    const calls = backends.get(ADDR)?.calls ?? [];

    calls.length = 0;
    await createPlConnection({ address: ADDR, user: "alice", password: "secret" });
    expect(calls).toContain("login:alice:");

    await createPlConnection({ address: ADDR, user: "alice" });
    await createPlConnection({ address: ADDR });
    expect(initCalls.slice(-2).map((c) => c.jwtToken)).toEqual([
      store.get("inst-A", "alice")?.token,
      store.get("inst-A", "bob")?.token,
    ]);

    await expect(createPlConnection({ address: ADDR, user: "carol" })).rejects.toThrow(
      /No stored session for "carol"/,
    );
  });

  test("admin commands: --admin-user alone selects a session; no flags use the current one", async () => {
    backends.set(ADDR, newFakeBackend("inst-A", { passwords: { alice: "secret", root: "r" } }));
    await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "root", "-p", "r");
    await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "alice", "-p", "secret");

    await connectClient({ address: ADDR, adminUser: "root" });
    await connectClient({ address: ADDR });
    expect(initCalls.slice(-2).map((c) => c.jwtToken)).toEqual([
      store.get("inst-A", "root")?.token,
      store.get("inst-A", "alice")?.token,
    ]);
    await expect(connectClient({ address: ADDR, adminPassword: "x" })).rejects.toThrow(
      /--admin-password needs --admin-user/,
    );
  });

  test("anonymous Backend needs no session", async () => {
    backends.set(ADDR, newFakeBackend("inst-A", { requireAuth: false }));
    await createPlConnection({ address: ADDR });
    expect(initCalls).toEqual([{ address: ADDR, jwtToken: undefined }]);
  });
});

describe("expiry and renewal", () => {
  function storeToken(token: string) {
    const now = new Date().toISOString();
    store.put("inst-A", { login: "alice", address: ADDR, token, createdAt: now, updatedAt: now });
  }

  test("an expired token is not sent; the user is told to log in", async () => {
    backends.set(ADDR, newFakeBackend("inst-A"));
    const past = Math.floor(Date.now() / 1000) - 10;
    storeToken(fakeToken("alice", "inst-A", { iat: past - 100, exp: past }));
    await expect(createPlConnection({ address: ADDR })).rejects.toThrow(
      /session of "alice" on instance inst-A has expired.*pl-cli login/,
    );
    expect(initCalls).toEqual([]);
  });

  test("a token past half of its life is renewed and saved", async () => {
    backends.set(ADDR, newFakeBackend("inst-A"));
    const now = Math.floor(Date.now() / 1000);
    const old = fakeToken("alice", "inst-A", { iat: now - 1000, exp: now + 100 });
    storeToken(old);
    await createPlConnection({ address: ADDR });
    const renewed = store.get("inst-A")?.token;
    expect(renewed).not.toBe(old);
    expect(initCalls[0].jwtToken).toBe(renewed);
  });

  test("a fresh token is not renewed", async () => {
    backends.set(ADDR, newFakeBackend("inst-A"));
    const token = fakeToken("alice", "inst-A");
    storeToken(token);
    await createPlConnection({ address: ADDR });
    expect(backends.get(ADDR)?.calls).not.toContain("refresh");
    expect(initCalls[0].jwtToken).toBe(token);
  });

  test("a refused token gives the login hint", async () => {
    const now = Math.floor(Date.now() / 1000);
    const due = fakeToken("alice", "inst-A", { iat: now - 1000, exp: now + 100 });
    const fresh = fakeToken("alice", "inst-A", { iat: now - 1 });
    backends.set(ADDR, newFakeBackend("inst-A", { refused: new Set([due, fresh]) }));

    storeToken(due);
    await expect(createPlConnection({ address: ADDR })).rejects.toThrow(
      /refused the stored session of "alice".*pl-cli login/,
    );
    storeToken(fresh);
    await expect(createPlConnection({ address: ADDR })).rejects.toThrow(
      /refused the stored session of "alice".*pl-cli login/,
    );
  });
});

describe("logout and session commands", () => {
  test("logout removes the current session of the instance at the address", async () => {
    backends.set(ADDR, newFakeBackend("inst-A", { passwords: { alice: "secret", bob: "pw" } }));
    await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "alice", "-p", "secret");
    await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "bob", "-p", "pw");

    await cli("logout", "-a", ADDR);
    expect(store.logins("inst-A")).toEqual(["alice"]);
    expect(store.get("inst-A")).toBeUndefined();
    await expect(createPlConnection({ address: ADDR })).rejects.toThrow(
      /no current session.*Stored logins: alice.*session select/,
    );

    await cli("logout", "-a", ADDR, "--login", "alice");
    expect(store.list()).toEqual([]);
  });

  test("session list never prints tokens; select and remove work by instance", async () => {
    backends.set(ADDR, newFakeBackend("inst-A", { passwords: { alice: "secret", bob: "pw" } }));
    await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "alice", "-p", "secret");
    await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "bob", "-p", "pw");
    const tokens = store.list().map((r) => r.session.token);

    out.length = 0;
    await cli("session", "list");
    await cli("session", "list", "-f", "json");
    const printed = out.join("\n");
    for (const t of tokens) expect(printed).not.toContain(t);
    expect(printed).toMatch(/\*\s+inst-A\s+bob/);

    await cli("session", "select", "alice", "-a", ADDR);
    expect(store.get("inst-A")?.login).toBe("alice");

    // --instance works without a reachable Backend.
    backends.clear();
    await cli("session", "remove", "bob", "--instance", "inst-A");
    expect(store.logins("inst-A")).toEqual(["alice"]);
    await expect(cli("session", "remove", "bob", "--instance", "inst-A")).rejects.toThrow(
      /No stored session/,
    );
    await expect(cli("session", "select", "alice")).rejects.toThrow(/Give --instance/);
  });

  test("the program has the new commands", () => {
    const names = buildProgram().commands.map((c) => c.name());
    expect(names).toEqual(expect.arrayContaining(["login", "logout", "session"]));
  });
});

describe("review fixes", () => {
  test("credentials in the address URL are used, as before stored sessions", async () => {
    backends.set(ADDR, newFakeBackend("inst-A"));
    await createPlConnection({ address: `http://alice:secret@${ADDR}` });
    expect(backends.get(ADDR)?.calls).toContain("login:alice:");
    expect(store.list()).toEqual([]);
    // A user in the URL without a password selects that login's stored session.
    await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "alice", "-p", "secret");
    await createPlConnection({ address: `http://alice@${ADDR}` });
    expect(initCalls.at(-1)?.jwtToken).toBe(store.get("inst-A", "alice")?.token);
  });

  test("sessionStore: null does not read stored sessions", async () => {
    backends.set(ADDR, newFakeBackend("inst-A"));
    await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "alice", "-p", "secret");
    await expect(createPlConnection({ address: ADDR, sessionStore: null })).rejects.toThrow(
      /no credentials provided/,
    );
    await createPlConnection({
      address: ADDR,
      user: "alice",
      password: "secret",
      sessionStore: null,
    });
  });

  test("login stores nothing when the token issuer differs from the ping answer", async () => {
    backends.set(ADDR, newFakeBackend("inst-A", { tokenIssuer: "inst-OTHER" }));
    await expect(
      cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "alice", "-p", "secret"),
    ).rejects.toThrow(/token is for instance inst-OTHER.*No session was stored/);
    expect(store.list()).toEqual([]);
  });

  test("a stored token of another instance is not sent", async () => {
    backends.set(ADDR, newFakeBackend("inst-A"));
    const now = new Date().toISOString();
    store.put("inst-A", {
      login: "alice",
      address: ADDR,
      token: fakeToken("alice", "inst-B"),
      createdAt: now,
      updatedAt: now,
    });
    await expect(createPlConnection({ address: ADDR })).rejects.toThrow(
      /token of instance inst-B, not of instance inst-A/,
    );
    expect(initCalls).toEqual([]);
  });

  test("a different instance after init is refused", async () => {
    backends.set(ADDR, newFakeBackend("inst-A", { instanceIdAfterInit: "inst-B" }));
    await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "alice", "-p", "secret");
    await expect(createPlConnection({ address: ADDR })).rejects.toThrow(
      /changed from inst-A to inst-B/,
    );
  });

  test("--target-user works with admin credentials and with an admin's stored session", async () => {
    backends.set(ADDR, newFakeBackend("inst-A", { passwords: { alice: "secret", root: "r" } }));
    const withPassword = await connect({
      address: ADDR,
      adminUser: "root",
      adminPassword: "r",
      targetUser: "alice",
    });
    expect(withPassword.projectListRid).toBe("list-of-alice");
    expect(backends.get(ADDR)?.calls).toContain("login:root:");

    await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "root", "-p", "r");
    const withSession = await connect({ address: ADDR, targetUser: "alice" });
    expect(withSession.projectListRid).toBe("list-of-alice");
    expect(initCalls.at(-1)?.jwtToken).toBe(store.get("inst-A", "root")?.token);

    await expect(
      connect({ address: ADDR, user: "alice", password: "secret", targetUser: "bob" }),
    ).rejects.toThrow(/--target-user requires/);
    expect(nav.targets).toEqual(["alice", "alice"]);
  });

  test("a token that the client renews during a command is saved (onUpdate)", async () => {
    backends.set(ADDR, newFakeBackend("inst-A"));
    await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "alice", "-p", "secret");
    await createPlConnection({ address: ADDR });
    const renewed = fakeToken("alice", "inst-A", { iat: Math.floor(Date.now() / 1000) + 5 });
    initCalls.at(-1)?.onUpdate?.({ jwtToken: renewed });
    expect(store.get("inst-A")?.token).toBe(renewed);
  });

  test("prints a note when credentials come from the environment", async () => {
    backends.set(ADDR, newFakeBackend("inst-A"));
    vi.stubEnv("PL_USER", "alice");
    vi.stubEnv("PL_PASSWORD", "secret");
    const written: string[] = [];
    vi.mocked(process.stderr.write).mockImplementation((chunk: string | Uint8Array) => {
      written.push(String(chunk));
      return true;
    });
    await cli("login", "-a", ADDR, "--method", "htpasswd");
    expect(written.join("")).toContain(
      "note: using credentials from the environment: PL_USER, PL_PASSWORD",
    );
  });

  test("Backend older than v3.6.0 (no iss): login and stored sessions refused, flags work", async () => {
    backends.set(ADDR, newFakeBackend("inst-A", { tokenIssuer: null }));
    await expect(
      cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "alice", "-p", "secret"),
    ).rejects.toThrow(
      "This Backend is older than v3.6.0; pl-cli login and stored sessions need v3.6.0 or " +
        "newer; use --user/--password per command.",
    );
    expect(store.list()).toEqual([]);

    const now = new Date().toISOString();
    store.put("inst-A", {
      login: "alice",
      address: ADDR,
      token: fakeToken("alice", undefined),
      createdAt: now,
      updatedAt: now,
    });
    await expect(createPlConnection({ address: ADDR })).rejects.toThrow(/older than v3\.6\.0/);
    expect(initCalls).toEqual([]);

    await createPlConnection({ address: ADDR, user: "alice", password: "secret" });
    expect(initCalls).toHaveLength(1);
  });

  test("Backend without an instance ID: explicit credentials work, sessions do not", async () => {
    backends.set(ADDR, newFakeBackend("", { methods: [] }));
    await createPlConnection({ address: ADDR, user: "alice", password: "secret" });
    await createPlConnection({ address: `http://alice:secret@${ADDR}`, sessionStore: null });
    expect(initCalls).toHaveLength(2);
    await expect(createPlConnection({ address: ADDR })).rejects.toThrow(/older than v3\.6\.0/);
    await expect(cli("logout", "-a", ADDR)).rejects.toThrow(/older than v3\.6\.0/);
    // --list-methods needs no instance ID.
    await cli("login", "-a", ADDR, "--list-methods");
    expect(out.join("\n")).toContain("advertises no login methods");
  });

  describe("default session: commands without --address", () => {
    const OTHER = "127.0.0.1:16346";

    test("use the stored address and the default session; select changes it", async () => {
      backends.set(ADDR, newFakeBackend("inst-A", { passwords: { alice: "secret", bob: "pw" } }));
      backends.set(OTHER, newFakeBackend("inst-B", { passwords: { carol: "c" } }));
      await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "alice", "-p", "secret");
      await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "bob", "-p", "pw");
      await cli("login", "-a", OTHER, "--method", "htpasswd", "-u", "carol", "-p", "c");

      await connect({});
      expect(initCalls.at(-1)).toEqual(
        expect.objectContaining({ address: OTHER, jwtToken: store.get("inst-B", "carol")?.token }),
      );

      await cli("session", "select", "alice", "-a", ADDR);
      await connectClient({});
      expect(initCalls.at(-1)).toEqual(
        expect.objectContaining({ address: ADDR, jwtToken: store.get("inst-A", "alice")?.token }),
      );
      // --user without an address: that login on the default session's instance.
      await createPlConnection({ user: "bob" });
      expect(initCalls.at(-1)?.jwtToken).toBe(store.get("inst-A", "bob")?.token);

      // --address still selects by the instance there.
      await createPlConnection({ address: OTHER });
      expect(initCalls.at(-1)?.jwtToken).toBe(store.get("inst-B", "carol")?.token);

      out.length = 0;
      await cli("session", "list", "-f", "json");
      const rows: { login: string; default: boolean; current: boolean }[] = JSON.parse(
        out.join("\n"),
      );
      expect(rows.map((r) => [r.login, r.default, r.current])).toEqual([
        ["alice", true, true],
        ["bob", false, false],
        ["carol", false, true],
      ]);
    });

    test("another instance at the stored address: refuse and send no token", async () => {
      backends.set(ADDR, newFakeBackend("inst-A"));
      await cli("login", "-a", `http://alice:secret@${ADDR}`, "--method", "htpasswd");
      // The tunnel now points to another Backend.
      backends.set(ADDR, newFakeBackend("inst-B"));
      initCalls.length = 0;
      await expect(createPlConnection({})).rejects.toThrow(
        /default session of "alice" is for instance inst-A, but the Backend at http:\/\/127\.0\.0\.1:16345 is instance inst-B\. No token was sent/,
      );
      expect(initCalls).toEqual([]);
      expect(backends.get(ADDR)?.calls).toEqual(["ping"]);
    });

    test("no default session and no address: hint", async () => {
      await expect(createPlConnection({})).rejects.toThrow(
        /No Backend address and no default session[\s\S]*pl-cli login -a <address> --method <id>[\s\S]*pl-cli session select/,
      );
      await expect(createPlConnection({ sessionStore: null })).rejects.toThrow(/--address/);
      await expect(connectClient({ adminUser: "root", adminPassword: "r" })).rejects.toThrow(
        /address/,
      );
    });

    test("logout without --address and session remove clear the default", async () => {
      backends.set(ADDR, newFakeBackend("inst-A", { passwords: { alice: "secret", bob: "pw" } }));
      await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "alice", "-p", "secret");
      await cli("login", "-a", ADDR, "--method", "htpasswd", "-u", "bob", "-p", "pw");
      backends.clear(); // logout without an address needs no Backend.
      await cli("logout");
      expect(store.getDefault()).toBeUndefined();
      expect(store.logins("inst-A")).toEqual(["alice"]);

      store.select("inst-A", "alice");
      await cli("session", "remove", "alice", "--instance", "inst-A");
      expect(store.getDefault()).toBeUndefined();
      await expect(cli("logout")).rejects.toThrow(/No default session/);
    });

    test("--address is optional for commands, required for login", () => {
      const program = buildProgram();
      const find = (path: string[]) =>
        path.reduce(
          (cmd, name) => cmd?.commands.find((c) => c.name() === name),
          program as typeof program | undefined,
        );
      const mandatory = (path: string[]) =>
        find(path)?.options.find((o) => o.long === "--address")?.mandatory;
      expect(mandatory(["project", "list"])).toBe(false);
      expect(mandatory(["admin", "user-list"])).toBe(false);
      expect(mandatory(["maintenance", "list-resources"])).toBe(false);
      expect(mandatory(["logout"])).toBe(false);
      expect(mandatory(["login"])).toBe(true);
    });
  });
});
