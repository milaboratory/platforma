import type { TLSSocket } from "node:tls";
import { connect as tlsConnect } from "node:tls";
import { isIP } from "node:net";
import type { Socket } from "node:net";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type { InstanceCheck } from "../instance_check";
import type { VerifyContext } from "../verify_context";
import { errorText, failed, passed, skipped, warned } from "../check_result";
import type { NetworkRoute } from "../network_route";
import { backendRoute, describeRoute, httpRoute, sameRoute } from "../network_route";

/** tlsCheckTimeoutMs is the limit of the TLS connection of INS-USR-03, the proxy included. */
const tlsCheckTimeoutMs = 15_000;

/** chainErrorCodes are the TLS errors of a server that does not send its intermediate certificates. */
const chainErrorCodes = new Set([
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
]);

/**
 * certificateChainCheck (INS-USR-03): the TLS certificate of the backend is trusted with the chain the
 * server sends, and HTTP/2 is offered, on the route the client takes, the proxy included. Node fetches
 * no missing intermediate certificate, as a browser does, so a chain that works in a browser can still
 * fail here.
 */
export const certificateChainCheck: InstanceCheck = {
  id: "INS-USR-03",
  needs: "backend",
  retryOnFail: true,
  async run(ctx, signal) {
    const url = backendUrl(ctx);
    if (url.protocol !== "https:") return skipped("the address is not https (see INS-USR-02)");

    const wire = await wireOf(ctx);
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const port = Number(url.port || 443);
    const route = backendRoute(ctx.plConfig, wire, host);
    const on = `${url.host} (${describeRoute(route)})`;

    let socket: TLSSocket;
    try {
      socket = await openTls(route, host, port, signal);
    } catch (e: unknown) {
      return failed(`no TLS connection to ${on}: ${errorText(e)}`);
    }
    try {
      if (!socket.authorized) {
        const code = String(socket.authorizationError);
        if (chainErrorCodes.has(code)) {
          return failed(
            `the certificate chain of ${on} is incomplete (${code}): the server does not send the intermediate certificates`,
            "configure the server, ingress or proxy to send the full chain: the certificate and all intermediates",
          );
        }
        return failed(
          `the certificate of ${on} is not trusted: ${code}`,
          "use a certificate of a trusted authority, or add the authority to the trusted certificates of this machine (NODE_EXTRA_CA_CERTS)",
        );
      }
      if (socket.alpnProtocol !== "h2") {
        const outcome = `${on} does not offer HTTP/2 (it chose ${socket.alpnProtocol || "no protocol"})`;
        if (wire === "rest") {
          return warned(`${outcome}; the client works over REST, which is slower`);
        }
        return failed(outcome, "let the proxy and the load balancer pass HTTP/2 to the backend");
      }
      return passed(`the certificate chain of ${on} is complete, and HTTP/2 works`);
    } finally {
      socket.destroy();
    }
  },
};

/**
 * sameRouteCheck (INS-USR-04): the calls to the backend and the HTTP calls to the storage and the block
 * registry leave this machine by the same route. The client gives storage and block registry the same
 * route, so the check compares the route of the backend with that one. gRPC ignores an https:// proxy
 * that HTTP uses, so the two can differ.
 */
export const sameRouteCheck: InstanceCheck = {
  id: "INS-USR-04",
  needs: "backend",
  retryOnFail: false,
  async run(ctx) {
    const url = backendUrl(ctx);
    const wire = await wireOf(ctx);
    const backend = backendRoute(ctx.plConfig, wire, url.hostname.replace(/^\[|\]$/g, ""));
    const http = httpRoute(ctx.plConfig);
    if (!sameRoute(backend, http)) {
      return failed(
        `the backend goes ${describeRoute(backend)} (${wire}), storage and block registry go ${describeRoute(http)}`,
        "give the backend and HTTP the same proxy, with an http:// address: gRPC ignores an https:// proxy",
      );
    }
    return passed(`backend, storage and block registry go ${describeRoute(http)}`);
  },
};

/** backendUrl is the address of the backend, as INS-USR-02 reads it. */
function backendUrl(ctx: VerifyContext): URL {
  const raw = ctx.options.url.includes("://") ? ctx.options.url : `https://${ctx.options.url}`;
  return new URL(raw);
}

/** wireOf is the wire protocol the client found for this backend. */
async function wireOf(ctx: VerifyContext): Promise<"grpc" | "rest"> {
  const unauth = await ctx.unauthenticated();
  return unauth.ll.wireProtocol === "rest" ? "rest" : "grpc";
}

/** openTls opens a TLS connection to host:port, through the proxy of route when it has one. */
async function openTls(
  route: NetworkRoute,
  host: string,
  port: number,
  signal: AbortSignal,
): Promise<TLSSocket> {
  const limit = AbortSignal.any([signal, AbortSignal.timeout(tlsCheckTimeoutMs)]);
  const tunnel = route.proxy === undefined ? undefined : await openTunnel(route, host, port, limit);
  return await new Promise<TLSSocket>((resolve, reject) => {
    const socket = tlsConnect({
      socket: tunnel,
      host,
      port,
      servername: isIP(host) === 0 ? host : undefined,
      ALPNProtocols: ["h2", "http/1.1"],
      rejectUnauthorized: false,
    });
    const abort = () => {
      socket.destroy();
      reject(limit.reason);
    };
    limit.addEventListener("abort", abort, { once: true });
    socket.once("secureConnect", () => {
      limit.removeEventListener("abort", abort);
      resolve(socket);
    });
    socket.once("error", (e) => {
      limit.removeEventListener("abort", abort);
      reject(e);
    });
  });
}

/** openTunnel asks the proxy of route for a tunnel to host:port (HTTP CONNECT). */
async function openTunnel(
  route: NetworkRoute,
  host: string,
  port: number,
  signal: AbortSignal,
): Promise<Socket> {
  const proxy = new URL(route.proxy!);
  const target = `${isIP(host) === 6 ? `[${host}]` : host}:${port}`;
  const request = proxy.protocol === "https:" ? httpsRequest : httpRequest;
  return await new Promise<Socket>((resolve, reject) => {
    const req = request({
      host: proxy.hostname,
      port: proxy.port || (proxy.protocol === "https:" ? 443 : 80),
      method: "CONNECT",
      path: target,
      headers: {
        host: target,
        ...(route.authorization === undefined
          ? {}
          : { "proxy-authorization": route.authorization }),
      },
      signal,
    });
    req.once("connect", (response, socket) => {
      if (response.statusCode === 200) {
        resolve(socket);
        return;
      }
      socket.destroy();
      reject(new Error(`the proxy refused the tunnel to ${target}: ${response.statusCode}`));
    });
    req.once("error", reject);
    req.end();
  });
}
