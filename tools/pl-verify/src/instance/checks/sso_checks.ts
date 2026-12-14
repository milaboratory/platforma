import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:net";
import type { Dispatcher } from "undici";
import { request } from "undici";
import type { InstanceCheck } from "../instance_check";
import { errorText, failed, passed, skipped } from "../check_result";

/** ssoRequestTimeoutMs is the limit of one call of INS-USR-08 to the identity provider. */
const ssoRequestTimeoutMs = 10_000;

/**
 * ssoCallbackCheck (INS-USR-08): for each SSO sign-in of the backend, as the Desktop App does it: a
 * callback port can be opened on this machine, the provider answers from this machine with its
 * discovery document, and it does not refuse the sign-in request with the callback address
 * http://127.0.0.1:<port>/callback. Nobody signs in; INS-USR-11 does that. A provider that refuses an
 * unregistered callback address answers 4xx; one that accepts it shows its sign-in page.
 */
export const ssoCallbackCheck: InstanceCheck = {
  id: "INS-USR-08",
  needs: "backend",
  retryOnFail: true,
  async run(ctx, signal) {
    const unauth = await ctx.unauthenticated();
    await unauth.authMethods();
    const methods = unauth
      .loginMethods()
      .flatMap((method) => (method.kind === "sso" ? [method] : []));
    if (methods.length === 0) return skipped("the backend has no SSO sign-in");

    const problems: string[] = [];
    const notes: string[] = [];
    for (const method of methods) {
      const name = `SSO ${method.id}`;

      const port = await firstFreePort(method.redirectPorts);
      if (port === undefined) {
        problems.push(
          `${name}: every callback port is taken on this machine (${method.redirectPorts.join(", ")})`,
        );
        continue;
      }

      let authorizationEndpoint: string;
      try {
        authorizationEndpoint = await discoverAuthorizationEndpoint(
          method.issuer,
          unauth.ll.httpDispatcher,
          signal,
        );
      } catch (e: unknown) {
        problems.push(`${name}: the provider does not answer from this machine: ${errorText(e)}`);
        continue;
      }

      const attempt = await unauth.beginSSOLogin(method.id);
      const authUrl = new URL(authorizationEndpoint);
      const verifier = randomBytes(32).toString("base64url");
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("client_id", method.clientId);
      authUrl.searchParams.set("redirect_uri", `http://127.0.0.1:${port}/callback`);
      authUrl.searchParams.set("scope", method.scopes);
      authUrl.searchParams.set("state", randomBytes(32).toString("base64url"));
      authUrl.searchParams.set("nonce", attempt.nonce);
      authUrl.searchParams.set(
        "code_challenge",
        createHash("sha256").update(verifier).digest("base64url"),
      );
      authUrl.searchParams.set("code_challenge_method", "S256");
      if (method.resource) authUrl.searchParams.set("resource", method.resource);
      if (method.prompt) authUrl.searchParams.set("prompt", method.prompt);
      if (method.accessType) authUrl.searchParams.set("access_type", method.accessType);

      const callback = `http://127.0.0.1:${port}/callback`;
      try {
        const response = await requestFollowingRedirects(
          authUrl,
          callback,
          unauth.ll.httpDispatcher,
          signal,
        );
        if (response.callbackError !== undefined) {
          problems.push(
            `${name}: the provider sent the sign-in back to ${callback} with the error ` +
              `${response.callbackError}`,
          );
          continue;
        }
        if (response.statusCode >= 400 && response.statusCode < 500) {
          problems.push(
            `${name}: the provider refused the sign-in request with the callback address ` +
              `${callback} (${response.statusCode})`,
          );
          continue;
        }
        if (response.statusCode >= 500) {
          problems.push(
            `${name}: the provider failed the sign-in request (${response.statusCode})`,
          );
          continue;
        }
      } catch (e: unknown) {
        problems.push(`${name}: the sign-in request got no answer: ${errorText(e)}`);
        continue;
      }
      notes.push(`${name} on port ${port}`);
    }

    if (problems.length > 0) {
      return failed(
        problems.join("; "),
        "register http://127.0.0.1:<port>/callback for every --sso-idp-redirect-port at the provider, " +
          "keep one of the ports free on the machines of the users, and let them reach the provider",
      );
    }
    return passed(`the provider answers and takes the callback address: ${notes.join(", ")}`);
  },
};

/** discoverAuthorizationEndpoint reads the authorization endpoint from the discovery document of issuer. */
async function discoverAuthorizationEndpoint(
  issuer: string,
  dispatcher: Dispatcher,
  signal: AbortSignal,
): Promise<string> {
  const url = `${issuer.replace(/\/+$/, "")}/.well-known/openid-configuration`;
  const response = await request(url, {
    dispatcher,
    signal,
    headersTimeout: ssoRequestTimeoutMs,
    bodyTimeout: ssoRequestTimeoutMs,
  });
  const body = await response.body.text();
  if (response.statusCode !== 200) {
    throw new Error(`${url} answered ${response.statusCode}`);
  }
  const document = JSON.parse(body) as { authorization_endpoint?: string; token_endpoint?: string };
  if (!document.authorization_endpoint || !document.token_endpoint) {
    throw new Error(`${url} names no authorization endpoint or token endpoint`);
  }
  return document.authorization_endpoint;
}

/** firstFreePort is the first of ports that can be opened on 127.0.0.1, as the Desktop App picks it. */
async function firstFreePort(ports: number[]): Promise<number | undefined> {
  for (const port of ports) {
    const free = await new Promise<boolean>((resolve) => {
      const server = createServer();
      server.once("error", () => resolve(false));
      server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
    });
    if (free) return port;
  }
  return undefined;
}

/** maxSignInRedirects is how many redirects of the provider INS-USR-08 follows. */
const maxSignInRedirects = 5;

/**
 * requestFollowingRedirects sends the sign-in request as a browser does, following the redirects of the
 * provider to its login page. A redirect to the callback ends it: the provider sends a refused request
 * back to the callback with an error parameter.
 */
export async function requestFollowingRedirects(
  url: URL,
  callback: string,
  dispatcher: Dispatcher,
  signal: AbortSignal,
): Promise<{ statusCode: number; callbackError?: string }> {
  let next = url;
  for (let redirects = 0; ; redirects++) {
    const response = await request(next, {
      dispatcher,
      signal,
      headersTimeout: ssoRequestTimeoutMs,
      bodyTimeout: ssoRequestTimeoutMs,
    });
    await response.body.dump();
    const location = response.headers.location;
    if (response.statusCode < 300 || response.statusCode >= 400 || typeof location !== "string") {
      return { statusCode: response.statusCode };
    }
    next = new URL(location, next);
    if (next.href.startsWith(callback)) {
      const error = next.searchParams.get("error");
      return { statusCode: response.statusCode, callbackError: error ?? undefined };
    }
    if (redirects >= maxSignInRedirects) return { statusCode: response.statusCode };
  }
}
