// Ported from the Desktop App (packages/main/src/sso.ts). Keep the two flows the same.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { SSOAuthMethod } from "@milaboratories/pl-client";

export interface RunOidcLoginArgs {
  method: SSOAuthMethod;
  /** One-time nonce from the Backend's BeginSSOLogin. */
  nonce: string;
  /** Client secret from the Backend's BeginSSOLogin. Sent to the identity provider token
   * endpoint when set (confidential clients, for example Google); absent for public clients. */
  clientSecret?: string;
  /** Called with the identity provider URL that the user must open. */
  openUrl: (url: string) => void | Promise<void>;
  /** Stops the flow: closes the loopback listener and cancels the token request. */
  signal?: AbortSignal;
}

/**
 * Runs the authorization code flow with PKCE (RFC 7636, S256) for a public client, as the
 * Desktop App does: listens on 127.0.0.1 on the first free redirect port that the Backend
 * advertises, sends the user to the identity provider, receives the code and exchanges it for
 * tokens. Returns the raw token response body. The caller gives this body to the Backend
 * (Login with SSO credentials) and must not keep it: only the Backend reads these tokens.
 */
export async function runOidcLogin(args: RunOidcLoginArgs): Promise<Uint8Array> {
  const { method, nonce } = args;
  // Check before the listener starts, so that a refused issuer leaves nothing open.
  requireSecureUrl(method.issuer, "SSO issuer");

  const pkce = generatePkcePair();
  const state = randomBytes(32).toString("base64url");

  // Bind the listener first: the redirect URI must contain the port that is really bound.
  const listener = await listenForCallback(method.redirectPorts, state, args.signal);
  try {
    const redirectUri = `http://127.0.0.1:${listener.port}/callback`;

    const { authorizationEndpoint, tokenEndpoint } = await discoverEndpoints(
      method.issuer,
      args.signal,
    );

    const authUrl = new URL(authorizationEndpoint);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("client_id", method.clientId);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("scope", method.scopes);
    authUrl.searchParams.set("state", state);
    authUrl.searchParams.set("nonce", nonce);
    authUrl.searchParams.set("code_challenge", pkce.codeChallenge);
    authUrl.searchParams.set("code_challenge_method", pkce.codeChallengeMethod);
    if (method.resource) authUrl.searchParams.set("resource", method.resource);
    if (method.prompt) authUrl.searchParams.set("prompt", method.prompt);
    // Google issues a refresh token only with access_type=offline. The Backend keeps that refresh
    // token and uses it to renew the Platforma session; pl-cli never sees it.
    if (method.accessType) authUrl.searchParams.set("access_type", method.accessType);

    await args.openUrl(authUrl.toString());
    const code = await listener.code;

    return await exchangeAuthCode({
      tokenEndpoint,
      code,
      redirectUri,
      clientId: method.clientId,
      codeVerifier: pkce.codeVerifier,
      clientSecret: args.clientSecret,
      resource: method.resource || undefined,
      signal: args.signal,
    });
  } finally {
    // Also on a failure before the callback (discovery, openUrl): an open listener keeps the
    // process alive until the timeout.
    listener.close();
  }
}

/** Accepts only `https:` URLs, and `http:` URLs to a loopback host (local test identity
 * providers). Other schemes (`file:`, application schemes) must not reach the browser launcher,
 * and plain HTTP to a remote host would send the code and the PKCE verifier in clear text. */
export function requireSecureUrl(raw: string, what: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${what} is not a valid URL: ${sanitizeForTerminal(raw)}`);
  }
  if (url.protocol === "https:") return url;
  if (url.protocol === "http:" && isLoopbackHost(url.hostname)) return url;
  throw new Error(
    `${what} must use https (http is accepted only for localhost): ${sanitizeForTerminal(raw)}`,
  );
}

function isLoopbackHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "[::1]" ||
    hostname === "::1" ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)
  );
}

/** Removes control characters (terminal escape sequences included) from text that comes from
 * the identity provider, before pl-cli prints it. Keeps line feeds and tabs. */
export function sanitizeForTerminal(text: string): string {
  // oxlint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
}

/** Opens the URL in the default browser. Returns false if no browser command could start. */
export async function openInBrowser(url: string): Promise<boolean> {
  // The launchers start any registered handler, so allow web URLs only.
  requireSecureUrl(url, "Sign-in URL");
  const [command, cmdArgs] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? // rundll32 takes the URL as one argument; "cmd /c start" would split it at "&".
          ["rundll32", ["url.dll,FileProtocolHandler", url]]
        : ["xdg-open", [url]];
  return await new Promise<boolean>((resolve) => {
    try {
      const child = spawn(command, cmdArgs, { stdio: "ignore", detached: true });
      child.once("error", () => resolve(false));
      child.once("spawn", () => {
        child.unref();
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}

interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: "S256";
}

function generatePkcePair(): PkcePair {
  const codeVerifier = randomBytes(64).toString("base64url");
  const codeChallenge = createHash("sha256").update(codeVerifier).digest().toString("base64url");
  return { codeVerifier, codeChallenge, codeChallengeMethod: "S256" };
}

function callbackPage(message: string): string {
  return (
    "<!doctype html><meta charset=utf-8><title>Platforma</title>" +
    `<p>${message}</p><script>window.close()</script>`
  );
}

interface CallbackListener {
  port: number;
  /** The authorization code. Rejects on an identity provider error or on abort. */
  code: Promise<string>;
  /** Stops the listener. Safe to call more than once. */
  close: () => void;
}

/** Binds a loopback HTTP server to the first free port of `ports`. Waits for a callback with the
 * expected state: a callback without it gets status 400 and the server keeps listening, so that
 * another web page cannot stop the sign-in. */
async function listenForCallback(
  ports: number[],
  expectedState: string,
  signal: AbortSignal | undefined,
): Promise<CallbackListener> {
  if (signal?.aborted) throw abortError();

  const { promise, resolve, reject } = Promise.withResolvers<string>();
  // The caller may not await the code promise yet (for example, while discovery runs).
  promise.catch(() => {});

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    server.close();
    server.closeAllConnections();
    reject(abortError());
  };

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/callback") {
      response.statusCode = 404;
      response.end();
      return;
    }
    response.setHeader("content-type", "text/html; charset=utf-8");
    const params = url.searchParams;
    if (params.get("state") !== expectedState) {
      response.statusCode = 400;
      response.end(callbackPage("This sign-in request is not valid. Go back to the terminal."));
      return;
    }

    const error = params.get("error");
    const code = params.get("code");
    if (error) {
      response.end(callbackPage("Sign-in failed. Go back to the terminal for the details."));
      reject(
        new Error(
          sanitizeForTerminal(
            `Identity provider error: ${error}: ${params.get("error_description") ?? ""}`,
          ),
        ),
      );
    } else if (!code) {
      response.end(callbackPage("Sign-in failed. Go back to the terminal for the details."));
      reject(new Error("The SSO callback has no code."));
    } else {
      response.end(callbackPage("Sign-in is complete. You can close this tab."));
      resolve(code);
    }
    close();
  });

  signal?.addEventListener("abort", close, { once: true });

  const port = await bindToFirstAvailablePort(server, ports);
  server.on("error", (err) => reject(new Error(`SSO loopback server error: ${err.message}`)));
  return { port, code: promise, close };
}

function bindToFirstAvailablePort(server: Server, ports: number[]): Promise<number> {
  const { promise, resolve, reject } = Promise.withResolvers<number>();
  if (ports.length === 0) {
    reject(new Error("The Backend advertises no SSO redirect ports."));
    return promise;
  }

  let portIndex = -1;
  const onListening = () => {
    cleanup();
    resolve(ports[portIndex]);
  };
  const onError = (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") {
      tryNextPort();
    } else {
      cleanup();
      reject(new Error(`SSO loopback cannot bind port ${ports[portIndex]}: ${err.message}`));
    }
  };
  const cleanup = () => {
    server.removeListener("error", onError);
    server.removeListener("listening", onListening);
  };
  const tryNextPort = () => {
    portIndex += 1;
    if (portIndex >= ports.length) {
      cleanup();
      reject(new Error(`All SSO redirect ports are in use: ${ports.join(", ")}`));
      return;
    }
    server.listen(ports[portIndex], "127.0.0.1");
  };

  server.on("listening", onListening);
  server.on("error", onError);
  tryNextPort();
  return promise;
}

function abortError(): Error {
  const error = new Error("SSO sign-in was cancelled.");
  error.name = "AbortError";
  return error;
}

/** Reads the authorization and token endpoints from the OpenID Connect discovery document. */
async function discoverEndpoints(
  issuer: string,
  signal: AbortSignal | undefined,
): Promise<{ authorizationEndpoint: string; tokenEndpoint: string }> {
  const url = `${issuer.replace(/\/+$/, "")}/.well-known/openid-configuration`;
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`OIDC discovery ${url} failed: ${response.status}`);
  const doc: unknown = await response.json();
  if (
    typeof doc !== "object" ||
    doc === null ||
    !("authorization_endpoint" in doc) ||
    !("token_endpoint" in doc) ||
    typeof doc.authorization_endpoint !== "string" ||
    typeof doc.token_endpoint !== "string"
  )
    throw new Error(`OIDC discovery ${url} has no authorization_endpoint or token_endpoint.`);
  requireSecureUrl(doc.authorization_endpoint, "SSO authorization endpoint");
  requireSecureUrl(doc.token_endpoint, "SSO token endpoint");
  return {
    authorizationEndpoint: doc.authorization_endpoint,
    tokenEndpoint: doc.token_endpoint,
  };
}

async function exchangeAuthCode(args: {
  tokenEndpoint: string;
  code: string;
  redirectUri: string;
  clientId: string;
  codeVerifier: string;
  clientSecret?: string;
  resource?: string;
  signal?: AbortSignal;
}): Promise<Uint8Array> {
  const body: Record<string, string> = {
    grant_type: "authorization_code",
    code: args.code,
    redirect_uri: args.redirectUri,
    client_id: args.clientId,
    code_verifier: args.codeVerifier,
  };
  if (args.resource) body.resource = args.resource;
  if (args.clientSecret) body.client_secret = args.clientSecret;

  const response = await fetch(args.tokenEndpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
    signal: args.signal,
  });
  const raw = new Uint8Array(await response.arrayBuffer());
  if (!response.ok)
    throw new Error(
      `Identity provider token endpoint returned ${response.status}: ` +
        sanitizeForTerminal(Buffer.from(raw).toString("utf8")),
    );
  return raw;
}
