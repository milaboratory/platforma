import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { SSOAuthMethod } from "@milaboratories/pl-client";
import { openInBrowser, requireSecureUrl, runOidcLogin } from "./sso";

let idp: Server;
let base: string;
/** With a trailing slash, as some issuers have: the flow must trim it. */
let issuer: string;
let tokenRequests: URLSearchParams[];
let challenge: string | null;
/** What the fake discovery document returns. */
let discovery: { status: number; authorization?: string; token?: string };

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr: AddressInfo | string | null = server.address();
  if (addr === null || typeof addr === "string") throw new Error("no port");
  return addr.port;
}

async function freePort(): Promise<number> {
  const s = createServer();
  const port = await listen(s);
  await new Promise((r) => s.close(r));
  return port;
}

beforeEach(async () => {
  tokenRequests = [];
  challenge = null;
  discovery = { status: 200 };
  idp = createServer((req, res) => {
    if (req.url === "/.well-known/openid-configuration") {
      res.statusCode = discovery.status;
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          authorization_endpoint: discovery.authorization ?? `${base}/authorize`,
          token_endpoint: discovery.token ?? `${base}/token`,
        }),
      );
      return;
    }
    if (req.url === "/token" && req.method === "POST") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const params = new URLSearchParams(body);
        tokenRequests.push(params);
        const verifier = params.get("code_verifier") ?? "";
        const ok =
          createHash("sha256").update(verifier).digest("base64url") === challenge &&
          params.get("code") === "the-code";
        res.statusCode = ok ? 200 : 400;
        res.end(ok ? '{"id_token":"x","access_token":"y"}' : '{"error":"invalid_grant"}');
      });
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  base = `http://127.0.0.1:${await listen(idp)}`;
  issuer = `${base}/`;
});

afterEach(async () => {
  await new Promise((r) => idp.close(r));
});

function method(redirectPorts: number[]): SSOAuthMethod {
  return {
    id: "corp-sso",
    title: "SSO",
    description: "",
    issuer,
    clientId: "pl-client-id",
    scopes: "openid email",
    resource: "",
    prompt: "",
    redirectPorts,
    subjectTokenSource: "",
    userIdClaim: "",
    groupsClaim: "",
    flowType: "public_pkce",
  };
}

/** Acts as the browser: reads the auth request and calls the redirect URI. */
function browser(opts: { state?: string } = {}) {
  const seen: URL[] = [];
  return {
    seen,
    openUrl: async (url: string) => {
      const u = new URL(url);
      seen.push(u);
      challenge = u.searchParams.get("code_challenge");
      const redirect = new URL(u.searchParams.get("redirect_uri") ?? "");
      redirect.searchParams.set("code", "the-code");
      redirect.searchParams.set("state", opts.state ?? u.searchParams.get("state") ?? "");
      // Do not wait: the flow awaits the callback after openUrl returns.
      void fetch(redirect).catch(() => {});
    },
  };
}

test("runs PKCE S256 on the loopback and returns the raw token response", async () => {
  // The first advertised port is busy: the flow uses the next one.
  const busy = createServer();
  const busyPort = await listen(busy);
  const freeOne = await freePort();
  try {
    const b = browser();
    const raw = await runOidcLogin({
      method: method([busyPort, freeOne]),
      nonce: "nonce-1",
      clientSecret: "secret-from-backend",
      openUrl: b.openUrl,
    });
    expect(Buffer.from(raw).toString()).toBe('{"id_token":"x","access_token":"y"}');

    const auth = b.seen[0];
    expect(auth.pathname).toBe("/authorize");
    expect(auth.searchParams.get("code_challenge_method")).toBe("S256");
    expect(auth.searchParams.get("nonce")).toBe("nonce-1");
    expect(auth.searchParams.get("client_id")).toBe("pl-client-id");
    expect(auth.searchParams.get("redirect_uri")).toBe(`http://127.0.0.1:${freeOne}/callback`);

    expect(tokenRequests).toHaveLength(1);
    expect(tokenRequests[0].get("grant_type")).toBe("authorization_code");
    expect(tokenRequests[0].get("client_secret")).toBe("secret-from-backend");
  } finally {
    await new Promise((r) => busy.close(r));
  }
});

test("public client: no client secret is sent", async () => {
  const b = browser();
  await runOidcLogin({ method: method([await freePort()]), nonce: "n", openUrl: b.openUrl });
  expect(tokenRequests[0].has("client_secret")).toBe(false);
});

test("a callback with a wrong or missing state gets 400 and does not stop the sign-in", async () => {
  const forged: number[] = [];
  const raw = await runOidcLogin({
    method: method([await freePort()]),
    nonce: "n",
    openUrl: async (url) => {
      const u = new URL(url);
      challenge = u.searchParams.get("code_challenge");
      const redirect = new URL(u.searchParams.get("redirect_uri") ?? "");
      // Another web page calls the callback first.
      for (const state of ["forged", null]) {
        const bad = new URL(redirect);
        bad.searchParams.set("code", "evil");
        if (state !== null) bad.searchParams.set("state", state);
        forged.push((await fetch(bad)).status);
      }
      const good = new URL(redirect);
      good.searchParams.set("code", "the-code");
      good.searchParams.set("state", u.searchParams.get("state") ?? "");
      void fetch(good).catch(() => {});
    },
  });
  expect(forged).toEqual([400, 400]);
  expect(Buffer.from(raw).toString()).toContain("id_token");
  expect(tokenRequests.map((r) => r.get("code"))).toEqual(["the-code"]);
});

test("an identity provider error with the right state stops the sign-in, without escapes", async () => {
  await expect(
    runOidcLogin({
      method: method([await freePort()]),
      nonce: "n",
      openUrl: async (url) => {
        const u = new URL(url);
        const redirect = new URL(u.searchParams.get("redirect_uri") ?? "");
        redirect.searchParams.set("state", u.searchParams.get("state") ?? "");
        redirect.searchParams.set("error", "access_denied");
        redirect.searchParams.set("error_description", "no\u001b[31m red");
        void fetch(redirect).catch(() => {});
      },
    }),
  ).rejects.toThrow(/^Identity provider error: access_denied: no\[31m red$/);
});

/** True when the port can be bound again, that is, the listener was closed. */
async function portIsFree(port: number): Promise<boolean> {
  const s = createServer();
  try {
    await new Promise<void>((resolve, reject) => {
      s.once("error", reject);
      s.listen(port, "127.0.0.1", resolve);
    });
    return true;
  } catch {
    return false;
  } finally {
    s.close();
  }
}

test("a discovery failure closes the loopback listener at once", async () => {
  discovery = { status: 500 };
  const port = await freePort();
  await expect(
    runOidcLogin({ method: method([port]), nonce: "n", openUrl: () => {} }),
  ).rejects.toThrow(/discovery .* failed: 500/);
  expect(await portIsFree(port)).toBe(true);
});

test("an openUrl failure closes the loopback listener", async () => {
  const port = await freePort();
  await expect(
    runOidcLogin({
      method: method([port]),
      nonce: "n",
      openUrl: () => {
        throw new Error("no browser");
      },
    }),
  ).rejects.toThrow(/no browser/);
  expect(await portIsFree(port)).toBe(true);
});

test("endpoints must use https (http only on loopback)", async () => {
  discovery = { status: 200, token: "http://idp.example.com/token" };
  const port = await freePort();
  await expect(
    runOidcLogin({ method: method([port]), nonce: "n", openUrl: () => {} }),
  ).rejects.toThrow(/SSO token endpoint must use https/);
  expect(await portIsFree(port)).toBe(true);

  discovery = { status: 200, authorization: "file:///etc/passwd" };
  await expect(
    runOidcLogin({ method: method([await freePort()]), nonce: "n", openUrl: () => {} }),
  ).rejects.toThrow(/SSO authorization endpoint must use https/);

  await expect(
    runOidcLogin({
      method: { ...method([await freePort()]), issuer: "http://idp.example.com" },
      nonce: "n",
      openUrl: () => {},
    }),
  ).rejects.toThrow(/SSO issuer must use https/);
});

test("requireSecureUrl and openInBrowser accept only web URLs", async () => {
  expect(requireSecureUrl("https://idp.example.com/a", "x").host).toBe("idp.example.com");
  expect(requireSecureUrl("http://localhost:8080/a", "x").port).toBe("8080");
  expect(requireSecureUrl("http://[::1]:8080/a", "x").port).toBe("8080");
  for (const bad of ["http://10.0.0.1/a", "file:///etc/passwd", "javascript:alert(1)", "x-app://y"])
    expect(() => requireSecureUrl(bad, "x")).toThrow(/must use https/);
  await expect(openInBrowser("file:///etc/passwd")).rejects.toThrow(/must use https/);
});

test("abort stops waiting for the callback", async () => {
  const controller = new AbortController();
  await expect(
    runOidcLogin({
      method: method([await freePort()]),
      nonce: "n",
      signal: controller.signal,
      openUrl: () => controller.abort(),
    }),
  ).rejects.toThrow(/cancelled/);
});
