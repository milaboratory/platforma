// Test support: a fake Backend behind the pl-client classes that pl-cli uses.
// Not part of the build: only test files import it.
import type { PlClient } from "@milaboratories/pl-client";
import { vi } from "vitest";

export interface FakeLoginMethod {
  kind: "basic" | "token" | "sso";
  id: string;
  title: string;
  description: string;
  /** SSO methods only. */
  issuer?: string;
}

/** State of the fake Backend at one address. */
export interface FakeBackend {
  instanceId: string;
  requireAuth: boolean;
  authV2: boolean;
  methods: FakeLoginMethod[];
  /** Accepted passwords by login. */
  passwords: Record<string, string>;
  /** Tokens that the Backend refuses. */
  refused: Set<string>;
  /** Calls, for assertions. */
  calls: string[];
  /** Instance ID that the full connection reports, when it differs from the ping answer. */
  instanceIdAfterInit?: string;
  /** Issuer to write into the tokens that this Backend issues. Default: its instance ID.
   * `null`: no issuer (a Backend older than v3.6.0). */
  tokenIssuer?: string | null;
  /** Members of the connected client, on top of `close` and `serverInfo`. */
  clientMembers: Partial<PlClient>;
}

/** Makes an unsigned JWT with the claims that the Backend writes. */
export function fakeToken(
  login: string,
  /** `undefined`: no `iss` claim, as Backends older than v3.6.0 issue. */
  iss: string | undefined,
  opts: { iat?: number; exp?: number } = {},
): string {
  const now = Math.floor(Date.now() / 1000);
  const iat = opts.iat ?? now;
  const exp = opts.exp ?? now + 3600;
  const enc = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
  return `${enc({ alg: "none" })}.${enc({ sub: login, iss, iat, exp, user: { login } })}.sig`;
}

export function newFakeBackend(instanceId: string, over: Partial<FakeBackend> = {}): FakeBackend {
  return {
    instanceId,
    requireAuth: true,
    authV2: true,
    methods: [{ kind: "basic", id: "htpasswd", title: "Password", description: "" }],
    passwords: { alice: "secret" },
    refused: new Set(),
    calls: [],
    clientMembers: {},
    ...over,
  };
}

/** Fake Backends by address. Tests fill it; the mocked pl-client reads it. */
export const backends = new Map<string, FakeBackend>();

/** Auth information that `PlClient.init` received, by call. */
export const initCalls: {
  address: string;
  jwtToken?: string;
  onUpdate?: (info: { jwtToken?: string }) => void;
}[] = [];

function backendAt(address: string): FakeBackend {
  const b = backends.get(address);
  if (b === undefined) throw new Error(`no fake Backend at ${address}`);
  return b;
}

function issue(b: FakeBackend, login: string): { jwtToken: string } {
  const iss = b.tokenIssuer === null ? undefined : (b.tokenIssuer ?? b.instanceId);
  return { jwtToken: fakeToken(login, iss) };
}

/** Module factory for `vi.mock("@milaboratories/pl-client", ...)`. */
export async function mockPlClient(
  importOriginal: () => Promise<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  const actual = await importOriginal();
  // The real error class, so that `isUnauthenticated` of pl-client recognizes the errors.
  const RealUnauthenticatedError = actual.UnauthenticatedError;
  if (typeof RealUnauthenticatedError !== "function")
    throw new Error("pl-client exports no UnauthenticatedError");
  const unauthenticated = (message: string): Error =>
    Reflect.construct(RealUnauthenticatedError, [message]);
  // Tests use addresses without a scheme, so the config keeps them as `hostAndPort`.
  const build = async (config: { hostAndPort?: string } | string) => {
    const address = typeof config === "string" ? config : (config.hostAndPort ?? "");
    const b = backendAt(address);
    b.calls.push("ping");
    return {
      ll: { serverInfo: { instanceId: b.instanceId }, close: vi.fn(async () => {}) },
      requireAuth: async () => b.requireAuth,
      hasCapability: (c: string) => c === "auth:v2" && b.authV2,
      loginMethods: () => b.methods,
      get supportedAuthSchemes() {
        return {
          basic: b.methods.some((m) => m.kind === "basic"),
          token: b.methods.some((m) => m.kind === "token"),
        };
      },
      login: async (user: string, password: string, idP?: string) => {
        b.calls.push(`login:${user}:${idP ?? ""}`);
        if (b.passwords[user] !== password) throw unauthenticated("bad password");
        return issue(b, user);
      },
      refreshToken: async (token: string) => {
        b.calls.push("refresh");
        if (b.refused.has(token)) throw unauthenticated("refused");
        const login = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).sub;
        return issue(b, login);
      },
      beginSSOLogin: async (idP?: string) => {
        b.calls.push(`beginSSO:${idP ?? ""}`);
        return { flow: "public_pkce", nonce: "n-1", expiresAt: new Date(), clientSecret: "cs" };
      },
      loginSSO: async (p: { tokenResponse: Uint8Array; idP?: string }) => {
        b.calls.push(`loginSSO:${Buffer.from(p.tokenResponse).toString()}:${p.idP ?? ""}`);
        return issue(b, "sso-user");
      },
    };
  };
  return {
    ...actual,
    UnauthenticatedPlClient: { build },
    PlClient: {
      init: async (
        config: { hostAndPort?: string },
        auth: {
          authInformation: { jwtToken?: string };
          onUpdate?: (info: { jwtToken?: string }) => void;
        },
      ) => {
        const address = config.hostAndPort ?? "";
        const b = backendAt(address);
        const jwtToken = auth.authInformation.jwtToken;
        initCalls.push({ address, jwtToken, onUpdate: auth.onUpdate });
        if (jwtToken !== undefined && b.refused.has(jwtToken)) throw unauthenticated("refused");
        // `instanceIdAfterInit` simulates another Backend that answers between probe and init.
        const instanceId = b.instanceIdAfterInit ?? b.instanceId;
        return {
          close: async () => void b.calls.push("close"),
          serverInfo: { instanceId },
          ...b.clientMembers,
        };
      },
    },
  };
}
