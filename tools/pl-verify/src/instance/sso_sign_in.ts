import type {
  AuthInformation,
  SSOAuthMethod,
  UnauthenticatedPlClient,
} from "@milaboratories/pl-client";
import { createHash, randomBytes } from "node:crypto";
import type { Server } from "node:http";
import { createServer } from "node:http";
import type { Dispatcher } from "undici";
import { request } from "undici";

/** ssoRequestTimeoutMs is the limit of one call to the identity provider. */
export const ssoRequestTimeoutMs = 10_000;

/** SsoEndpoints are the endpoints of an identity provider, from its discovery document. */
export interface SsoEndpoints {
  authorizationEndpoint: string;
  tokenEndpoint: string;
}

/** SsoRequest is one sign-in request, as the Desktop App sends it (packages/main/src/sso.ts). */
export interface SsoRequest {
  url: URL;
  state: string;
  codeVerifier: string;
  redirectUri: string;
}

/** discoverSsoEndpoints reads the endpoints of issuer from its OpenID Connect discovery document. */
export async function discoverSsoEndpoints(
  issuer: string,
  dispatcher: Dispatcher,
  signal: AbortSignal,
): Promise<SsoEndpoints> {
  const url = `${issuer.replace(/\/+$/, "")}/.well-known/openid-configuration`;
  const response = await request(url, {
    dispatcher,
    signal,
    headersTimeout: ssoRequestTimeoutMs,
    bodyTimeout: ssoRequestTimeoutMs,
  });
  const body = await response.body.text();
  if (response.statusCode !== 200) throw new Error(`${url} answered ${response.statusCode}`);
  const document = JSON.parse(body) as { authorization_endpoint?: string; token_endpoint?: string };
  if (!document.authorization_endpoint || !document.token_endpoint) {
    throw new Error(`${url} names no authorization endpoint or token endpoint`);
  }
  return {
    authorizationEndpoint: document.authorization_endpoint,
    tokenEndpoint: document.token_endpoint,
  };
}

/**
 * newSsoRequest builds the sign-in request of method with the callback on port: authorization code
 * flow with PKCE (S256) and the nonce of the backend, and the prompt and access type of the method.
 */
export function newSsoRequest(
  method: SSOAuthMethod,
  authorizationEndpoint: string,
  port: number,
  nonce: string,
): SsoRequest {
  const state = randomBytes(32).toString("base64url");
  const codeVerifier = randomBytes(64).toString("base64url");
  const redirectUri = `http://127.0.0.1:${port}/callback`;
  const url = new URL(authorizationEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", method.clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", method.scopes);
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  url.searchParams.set(
    "code_challenge",
    createHash("sha256").update(codeVerifier).digest("base64url"),
  );
  url.searchParams.set("code_challenge_method", "S256");
  if (method.resource) url.searchParams.set("resource", method.resource);
  if (method.prompt) url.searchParams.set("prompt", method.prompt);
  if (method.accessType) url.searchParams.set("access_type", method.accessType);
  return { url, state, codeVerifier, redirectUri };
}

/**
 * signInWithSso signs a real user in with the SSO method, as the Desktop App does: the operator signs
 * in at the provider in the browser that openUrl opens, the provider sends the code to a callback
 * on 127.0.0.1, verify trades the code for the token answer of the provider, and the backend trades
 * that for a session. Nothing of the sign-in is kept.
 */
export async function signInWithSso(
  unauth: UnauthenticatedPlClient,
  method: SSOAuthMethod,
  openUrl: (url: string) => void,
  signal: AbortSignal,
): Promise<AuthInformation> {
  const dispatcher = unauth.ll.httpDispatcher;
  const endpoints = await discoverSsoEndpoints(method.issuer, dispatcher, signal);
  const attempt = await unauth.beginSSOLogin(method.id);
  const callback = await listenForSsoCallback(method.redirectPorts, signal);
  try {
    const ssoRequest = newSsoRequest(
      method,
      endpoints.authorizationEndpoint,
      callback.port,
      attempt.nonce,
    );
    openUrl(ssoRequest.url.toString());
    const code = await callback.code(ssoRequest.state);
    const tokenResponse = await exchangeSsoCode(
      endpoints.tokenEndpoint,
      method,
      ssoRequest,
      code,
      attempt.clientSecret,
      dispatcher,
      signal,
    );
    return await unauth.loginSSO({ tokenResponse, idP: method.id });
  } finally {
    callback.close();
  }
}

/** SsoCallback is the callback server of one sign-in, on the first free port of the method. */
interface SsoCallback {
  port: number;
  /** code waits for the callback and returns its code; it checks the state. */
  code(state: string): Promise<string>;
  close(): void;
}

async function listenForSsoCallback(ports: number[], signal: AbortSignal): Promise<SsoCallback> {
  const received = Promise.withResolvers<URLSearchParams>();
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/callback") {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end("<p>verify instance got the sign-in. You can close this tab.</p>");
    received.resolve(url.searchParams);
  });
  const port = await listenOnFirstFreePort(server, ports);
  const onAbort = () => received.reject(new Error("the SSO sign-in was cancelled"));
  signal.addEventListener("abort", onAbort, { once: true });
  return {
    port,
    async code(state: string): Promise<string> {
      const params = await received.promise;
      const error = params.get("error");
      if (error)
        throw new Error(
          `the provider refused the sign-in: ${error} ${params.get("error_description") ?? ""}`,
        );
      if (params.get("state") !== state) throw new Error("the callback came with another state");
      const code = params.get("code");
      if (!code) throw new Error("the callback came with no code");
      return code;
    },
    close(): void {
      signal.removeEventListener("abort", onAbort);
      server.close();
    },
  };
}

async function listenOnFirstFreePort(server: Server, ports: number[]): Promise<number> {
  for (const port of ports) {
    const listening = await new Promise<boolean>((resolve) => {
      const onError = () => resolve(false);
      server.once("error", onError);
      server.listen(port, "127.0.0.1", () => {
        server.removeListener("error", onError);
        resolve(true);
      });
    });
    if (listening) return port;
  }
  throw new Error(`every callback port is taken on this machine (${ports.join(", ")})`);
}

async function exchangeSsoCode(
  tokenEndpoint: string,
  method: SSOAuthMethod,
  ssoRequest: SsoRequest,
  code: string,
  clientSecret: string | undefined,
  dispatcher: Dispatcher,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const form: Record<string, string> = {
    grant_type: "authorization_code",
    code,
    redirect_uri: ssoRequest.redirectUri,
    client_id: method.clientId,
    code_verifier: ssoRequest.codeVerifier,
  };
  if (method.resource) form.resource = method.resource;
  if (clientSecret) form.client_secret = clientSecret;
  const response = await request(tokenEndpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
    dispatcher,
    signal,
    headersTimeout: ssoRequestTimeoutMs,
    bodyTimeout: ssoRequestTimeoutMs,
  });
  const body = new Uint8Array(await response.body.arrayBuffer());
  if (response.statusCode < 200 || response.statusCode >= 300) {
    throw new Error(
      `the token endpoint answered ${response.statusCode}: ${Buffer.from(body).toString("utf8").slice(0, 200)}`,
    );
  }
  return body;
}
