import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Agent } from "undici";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { requestFollowingRedirects } from "./sso_checks";

const callback = "http://127.0.0.1:18001/callback";

describe("requestFollowingRedirects", () => {
  const server = createServer((req, res) => {
    if (req.url === "/authorize") {
      res.writeHead(302, { location: "/login" }).end();
    } else if (req.url === "/login") {
      res.writeHead(200).end("login");
    } else if (req.url === "/refuse") {
      res.writeHead(302, { location: `${callback}?error=invalid_scope` }).end();
    } else {
      res.writeHead(404).end();
    }
  });
  let base = "";
  const dispatcher = new Agent();
  const signal = new AbortController().signal;

  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    server.close();
    await dispatcher.close();
  });

  it("follows-the-provider-to-its-login-page", async () => {
    const got = await requestFollowingRedirects(
      new URL(`${base}/authorize`),
      callback,
      dispatcher,
      signal,
    );
    expect(got).toEqual({ statusCode: 200 });
  });

  it("reports-the-error-of-a-redirect-to-the-callback", async () => {
    const got = await requestFollowingRedirects(
      new URL(`${base}/refuse`),
      callback,
      dispatcher,
      signal,
    );
    expect(got.callbackError).toBe("invalid_scope");
  });
});
