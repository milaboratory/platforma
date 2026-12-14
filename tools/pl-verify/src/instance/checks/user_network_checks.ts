import { UnauthenticatedPlClient } from "@milaboratories/pl-client";
import { request } from "undici";
import type { InstanceCheck } from "../instance_check";
import { errorText, failed, passed, warned } from "../check_result";

/** blockRegistryOverviewUrl is the overview of the central block registry (INS-USR-01). */
export const blockRegistryOverviewUrl = "https://blocks.pl-open.science/v2/overview.json";

/** desktopUpdatesUrl is the update feed of the Desktop App (INS-USR-10). */
export const desktopUpdatesUrl =
  "https://cdn.platforma.bio/software/platforma-desktop-v2/windows/amd64/latest.yml";

/** sameInstanceConnections is how many connections INS-USR-09 opens. */
export const sameInstanceConnections = 5;

/** externalRequestTimeoutMs is the limit of a call to a service outside the instance. */
const externalRequestTimeoutMs = 10_000;

/** blockRegistryCheck (INS-USR-01): the block registry answers from this machine. */
export const blockRegistryCheck: InstanceCheck = {
  id: "INS-USR-01",
  needs: "backend",
  retryOnFail: true,
  async run(ctx) {
    const unauth = await ctx.unauthenticated();
    try {
      const response = await request(blockRegistryOverviewUrl, {
        dispatcher: unauth.ll.httpDispatcher,
        headersTimeout: externalRequestTimeoutMs,
        bodyTimeout: externalRequestTimeoutMs,
      });
      const body = await response.body.text();
      if (response.statusCode !== 200) {
        return failed(
          `the block registry answered ${response.statusCode}`,
          `allow ${new URL(blockRegistryOverviewUrl).host} through the proxy of this network`,
        );
      }
      JSON.parse(body);
      return passed("the block registry answers");
    } catch (e: unknown) {
      return failed(
        `the block registry does not answer from this machine: ${errorText(e)}`,
        `allow ${new URL(blockRegistryOverviewUrl).host} through the proxy of this network`,
      );
    }
  },
};

/** addressCheck (INS-USR-02): the address is `https`, with no path. */
export const addressCheck: InstanceCheck = {
  id: "INS-USR-02",
  needs: "nothing",
  retryOnFail: false,
  async run(ctx) {
    if (!ctx.options.url.includes("://")) {
      return failed(
        `the address ${ctx.options.url} has no scheme, so the client connects without TLS`,
        "give the address of the backend with https://",
      );
    }
    let url: URL;
    try {
      url = new URL(ctx.options.url);
    } catch (e: unknown) {
      return failed(`the address ${ctx.options.url} is not an address: ${errorText(e)}`);
    }
    if (url.protocol !== "https:") {
      return failed(
        `the address uses ${url.protocol.replace(":", "")}, not https`,
        "give the address of the backend with https://",
      );
    }
    if (url.pathname !== "/" && url.pathname !== "") {
      return failed(
        `the address has the path ${url.pathname}; the backend is served at the root only`,
        "give the address without a path",
      );
    }
    return passed(`the address ${url.origin} is right`);
  },
};

/**
 * callTimeLimitsCheck (INS-USR-07): a call stays within the time limit of the Desktop App.
 * Warning above half of the limit.
 */
export const callTimeLimitsCheck: InstanceCheck = {
  id: "INS-USR-07",
  needs: "session",
  retryOnFail: true,
  async run(ctx) {
    const client = await ctx.client();
    const limitMs = ctx.plConfig.defaultRequestTimeout;
    const started = performance.now();
    await client.ping();
    const pingMs = performance.now() - started;
    const txStarted = performance.now();
    await client.withReadTx(
      "verify-call-time",
      async (tx) => await tx.getResourceData(client.clientRoot, false),
    );
    const txMs = performance.now() - txStarted;
    const slowest = Math.max(pingMs, txMs);
    const summary = `ping ${Math.round(pingMs)} ms, read ${Math.round(txMs)} ms, limit ${limitMs} ms`;
    if (slowest > limitMs) {
      return failed(
        `a call took longer than the limit of the Desktop App: ${summary}`,
        "check the proxy and the network between this machine and the backend",
      );
    }
    if (slowest > limitMs / 2) {
      return warned(`a call took more than half of the limit: ${summary}`);
    }
    return passed(`calls are fast: ${summary}`);
  },
};

/** sameInstanceCheck (INS-USR-09): one backend is behind the address, over 5 connections. */
export const sameInstanceCheck: InstanceCheck = {
  id: "INS-USR-09",
  needs: "backend",
  retryOnFail: true,
  async run(ctx) {
    const instanceIds = new Set<string>();
    for (let i = 0; i < sameInstanceConnections; i++) {
      const unauth = await UnauthenticatedPlClient.build(ctx.plConfig);
      try {
        instanceIds.add((await unauth.ping()).instanceId);
      } finally {
        await unauth.ll.close();
      }
    }
    if (instanceIds.size > 1) {
      return failed(
        `${instanceIds.size} different instances answer at the same address: ` +
          [...instanceIds].join(", "),
        "the load balancer sends the connections to more than one backend; " +
          "point the address to one backend only",
      );
    }
    return passed(`the same instance answered ${sameInstanceConnections} connections`);
  },
};

/** externalServicesCheck (INS-USR-10): the update feed of the Desktop App answers. Warning only. */
export const externalServicesCheck: InstanceCheck = {
  id: "INS-USR-10",
  needs: "nothing",
  retryOnFail: true,
  async run(ctx) {
    const unauth = await ctx.unauthenticated();
    try {
      const response = await request(desktopUpdatesUrl, {
        dispatcher: unauth.ll.httpDispatcher,
        headersTimeout: externalRequestTimeoutMs,
        bodyTimeout: externalRequestTimeoutMs,
      });
      await response.body.dump();
      if (response.statusCode !== 200) {
        return warned(`the update feed answered ${response.statusCode}`);
      }
      return passed("the update feed answers");
    } catch (e: unknown) {
      return warned(
        `the update feed does not answer from this machine: ${errorText(e)}`,
        `allow ${new URL(desktopUpdatesUrl).host} through the proxy, or update the Desktop App by hand`,
      );
    }
  },
};
