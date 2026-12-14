import { describe, expect, it } from "vitest";
import type { PlClientConfig } from "@milaboratories/pl-client";
import { backendRoute, httpRoute } from "./network_route";

const conf = (extra: Partial<PlClientConfig> = {}) => ({ ...extra }) as PlClientConfig;

describe("backendRoute", () => {
  it("takes-the-grpc-proxy-of-the-client", () => {
    expect(
      backendRoute(conf({ grpcProxy: "http://proxy:3128" }), "grpc", "pl.example", {}),
    ).toEqual({
      proxy: "http://proxy:3128",
    });
  });

  it("over-grpc-falls-back-to-https-proxy-then-http-proxy", () => {
    expect(backendRoute(conf(), "grpc", "pl.example", { http_proxy: "http://b:1" })).toEqual({
      proxy: "http://b:1",
    });
    expect(
      backendRoute(conf(), "grpc", "pl.example", {
        https_proxy: "http://a:1",
        http_proxy: "http://b:1",
      }),
    ).toEqual({ proxy: "http://a:1" });
  });

  it("over-grpc-ignores-an-https-proxy", () => {
    expect(
      backendRoute(conf({ grpcProxy: "https://proxy:3128" }), "grpc", "pl.example", {}),
    ).toEqual({});
  });

  it("over-rest-takes-an-https-proxy-and-no-environment", () => {
    expect(
      backendRoute(conf({ grpcProxy: "https://proxy:3128" }), "rest", "pl.example", {}),
    ).toEqual({ proxy: "https://proxy:3128" });
    expect(backendRoute(conf(), "rest", "pl.example", { https_proxy: "http://a:1" })).toEqual({});
  });

  it("goes-direct-to-a-host-of-no-proxy", () => {
    const env = { https_proxy: "http://a:1", no_proxy: "other.org,.example" };
    expect(backendRoute(conf(), "grpc", "pl.example", env)).toEqual({});
    expect(backendRoute(conf(), "grpc", "10.1.2.3", { ...env, no_proxy: "10.0.0.0/8" })).toEqual(
      {},
    );
    expect(backendRoute(conf(), "grpc", "11.1.2.3", { ...env, no_proxy: "10.0.0.0/8" })).toEqual({
      proxy: "http://a:1",
    });
  });
  it("an-empty-https-proxy-falls-back-to-http-proxy-as-in-grpc-js", () => {
    const env = { https_proxy: "", http_proxy: "http://proxy:3128" };
    expect(backendRoute(conf(), "grpc", "pl.example.com", env)).toEqual({
      proxy: "http://proxy:3128",
    });
  });

  it("a-slash-0-block-matches-only-its-own-address-as-in-grpc-js", () => {
    const env = { http_proxy: "http://proxy:3128", no_proxy: "10.0.0.0/0" };
    expect(backendRoute(conf(), "grpc", "10.1.2.3", env)).toEqual({ proxy: "http://proxy:3128" });
    expect(backendRoute(conf(), "grpc", "10.0.0.0", env)).toEqual({});
  });
});

describe("httpRoute", () => {
  it("takes-the-http-proxy-of-the-client-only", () => {
    expect(httpRoute(conf({ httpProxy: { url: "http://user:pw@proxy:3128" } }))).toEqual({
      proxy: "http://proxy:3128",
      authorization: `Basic ${Buffer.from("user:pw").toString("base64")}`,
    });
    expect(httpRoute(conf())).toEqual({});
  });
});
