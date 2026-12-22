import type { PlClientConfig } from "@milaboratories/pl-client";
import { isIPv4 } from "node:net";

/**
 * NetworkRoute is how a connection of the client leaves this machine: direct, or through the proxy
 * at proxy (an origin, with no credentials). authorization is the Proxy-Authorization header for it.
 */
export type NetworkRoute = { proxy?: string; authorization?: string };

/** describeRoute names a route in plain words. */
export function describeRoute(route: NetworkRoute): string {
  return route.proxy === undefined ? "direct" : `through the proxy ${route.proxy}`;
}

/** sameRoute tells if two routes leave by the same proxy, or both go direct. */
export function sameRoute(a: NetworkRoute, b: NetworkRoute): boolean {
  return a.proxy === b.proxy;
}

/**
 * backendRoute is the route of the calls to the backend at host, as the client takes it. Over gRPC,
 * the client puts its gRPC proxy in grpc_proxy, and grpc-js then takes grpc_proxy, https_proxy or
 * http_proxy, ignores a proxy that is not http://, and goes direct to a host of no_grpc_proxy (or
 * no_proxy). Over REST, the client takes its gRPC proxy only, of any scheme.
 */
export function backendRoute(
  conf: PlClientConfig,
  wire: "grpc" | "rest",
  host: string,
  env: NodeJS.ProcessEnv = process.env,
): NetworkRoute {
  const configured = proxyUrlOf(conf.grpcProxy);
  if (wire === "rest") return routeOf(configured, proxyAuthOf(conf.grpcProxy));

  // grpc-js skips an empty variable, as it skips one that is not set.
  const raw = configured || env.https_proxy || env.http_proxy;
  if (raw === undefined || raw === "") return {};
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return {};
  }
  if (url.protocol !== "http:") return {};
  if (hostMatchesNoProxy(host, env.no_grpc_proxy || env.no_proxy)) return {};
  return routeOf(raw, proxyAuthOf(conf.grpcProxy));
}

/**
 * httpRoute is the route of the HTTP calls of the client: storage, block registry, update feed. They
 * take the HTTP proxy of the client, and no proxy of the environment.
 */
export function httpRoute(conf: PlClientConfig): NetworkRoute {
  return routeOf(proxyUrlOf(conf.httpProxy), proxyAuthOf(conf.httpProxy));
}

function proxyUrlOf(proxy: PlClientConfig["httpProxy"]): string | undefined {
  const url = typeof proxy === "string" ? proxy : proxy?.url;
  return url === "" ? undefined : url;
}

function proxyAuthOf(proxy: PlClientConfig["httpProxy"]): string | undefined {
  return typeof proxy === "string" ? undefined : proxy?.auth;
}

function routeOf(raw: string | undefined, auth: string | undefined): NetworkRoute {
  if (raw === undefined) return {};
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { proxy: raw };
  }
  const user = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  const authorization =
    auth ??
    (user === "" ? undefined : `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`);
  return authorization === undefined ? { proxy: url.origin } : { proxy: url.origin, authorization };
}

/**
 * hostMatchesNoProxy is the no-proxy match of grpc-js: an IPv4 CIDR, else a suffix of the host. As in
 * grpc-js, a /0 block matches its own address only: a shift by 32 bits is a shift by 0 in JavaScript.
 */
function hostMatchesNoProxy(host: string, noProxy: string | undefined): boolean {
  if (noProxy === undefined || noProxy === "") return false;
  return noProxy.split(",").some((entry) => {
    const parts = entry.split("/");
    const length = Number.parseInt(parts[1] ?? "", 10);
    const isCidr =
      parts.length === 2 &&
      isIPv4(parts[0]) &&
      !Number.isNaN(length) &&
      length >= 0 &&
      length <= 32;
    if (isCidr && isIPv4(host)) {
      const mask = -1 << (32 - length);
      if ((ipv4ToInt(host) & mask) === (ipv4ToInt(parts[0]) & mask)) return true;
    }
    return host.endsWith(entry);
  });
}

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, octet) => (acc << 8) + Number.parseInt(octet, 10), 0);
}
