import { UnauthenticatedPlClient } from "@milaboratories/pl-client";
import type { MiddleLayer, SingleBlockPackOverview } from "@milaboratories/pl-middle-layer";
import { asProjectHolder, StableChannel } from "@milaboratories/pl-middle-layer";
import { randomUUID } from "node:crypto";
import type { Dispatcher } from "undici";
import { request } from "undici";
import type { InstanceCheck } from "../instance_check";
import { errorText, failed, passed, warned, failedFrom } from "../check_result";
import { withMiddleLayer } from "./middle_layer_session";
import { licenceTokenFromBody } from "./sign_in_checks";

/** blockRegistryUrl is the central block registry the Desktop App reads (INS-USR-01). */
export const blockRegistryUrl = "https://blocks.pl-open.science";

/** blockManifestReadsAtOnce is how many block manifests INS-USR-01 reads at the same time. */
const blockManifestReadsAtOnce = 8;

/** licensingApiUrl is the licensing service the Desktop App tests its proxy with (INS-USR-10). */
export const licensingApiUrl = "https://licensing-api.milaboratories.com";

/** supportChatApiUrl is the service that gives the Desktop App its support chat token (INS-USR-10). */
export const supportChatApiUrl = "https://intercom-api.platforma.bio";

/** desktopUpdatesUrl is the update feed of the Desktop App (INS-USR-10). */
export const desktopUpdatesUrl =
  "https://cdn.platforma.bio/software/platforma-desktop-v2/windows/amd64/latest.yml";

/** sameInstanceConnections is how many connections INS-USR-09 opens. */
export const sameInstanceConnections = 5;

/** externalRequestTimeoutMs is the limit of a call to a service outside the instance. */
const externalRequestTimeoutMs = 10_000;

/**
 * blockRegistryCheck (INS-USR-01): fetch one block from the block registry, and it fits this backend.
 * The check takes the smallest stable block, so it is quick, and adds it to a project of its own
 * with the middle layer of the Desktop App: that fetches the block and applies the same gates as the
 * Desktop App, the runtime flags of the block and the capabilities it needs from the backend.
 */
export const blockRegistryCheck: InstanceCheck = {
  id: "INS-USR-01",
  needs: "session",
  retry: "transient",
  async run(ctx, signal) {
    return await withMiddleLayer(ctx, "block", async (ml) => {
      const registry = ml.blockRegistryProvider.getRegistry(blockRegistryUrl);
      let block: SmallestBlock | undefined;
      try {
        block = await smallestStableBlock(
          registry,
          (overview) => ml.checkBlockCompatibility(overview.featureFlags),
          signal,
        );
      } catch (e: unknown) {
        return failedFrom(
          e,
          `the block registry does not answer from this machine: ${errorText(e)}`,
          `allow ${new URL(blockRegistryUrl).host} through the proxy of this network`,
        );
      }
      if (block === undefined)
        return failed("the block registry lists no stable block that verify can run");

      const name = `${block.overview.id.organization}/${block.overview.id.name} ${block.overview.id.version}`;
      const projectId = await ml.createProject({ label: `verify ${randomUUID()}` });
      try {
        const opened = await ml.acquireProject(projectId, asProjectHolder("pl-verify"));
        try {
          await opened.project.addBlock(block.overview.meta.title, block.overview.spec);
        } catch (e: unknown) {
          return failedFrom(
            e,
            `the block ${name} does not fit this backend or cannot be fetched: ${errorText(e)}`,
            "update the backend, or allow the block registry through the proxy of this network",
          );
        } finally {
          await opened.release();
        }
      } finally {
        await ml.deleteProject(projectId);
      }
      return passed(
        `fetched the block ${name} (${Math.round(block.bytes / 1024)} KiB) and added it to a project`,
      );
    });
  },
};

/** SmallestBlock is the stable block INS-USR-01 fetches, with the size of its published files. */
interface SmallestBlock {
  overview: SingleBlockPackOverview;
  bytes: number;
}

/**
 * smallestStableBlock returns the latest stable block with the fewest bytes in its manifest, among
 * the blocks that runsHere says this client can run. verify has no user interface, so it cannot run
 * a block that needs one of the interface versions of the Desktop App. The backend still checks the
 * block when it is added.
 */
async function smallestStableBlock(
  registry: ReturnType<MiddleLayer["blockRegistryProvider"]["getRegistry"]>,
  runsHere: (overview: SingleBlockPackOverview) => boolean,
  signal: AbortSignal,
): Promise<SmallestBlock | undefined> {
  const stable = (await registry.listBlockPacks({ signal })).flatMap((entry) => {
    const latest = entry.latestByChannel[StableChannel];
    return latest === undefined || !runsHere(latest) ? [] : [latest];
  });
  let smallest: SmallestBlock | undefined;
  for (let i = 0; i < stable.length; i += blockManifestReadsAtOnce) {
    signal.throwIfAborted();
    const sized = await Promise.all(
      stable.slice(i, i + blockManifestReadsAtOnce).map(async (overview) => {
        const manifest = await registry.getManifest(overview.id);
        return { overview, bytes: manifest.files.reduce((sum, file) => sum + file.size, 0) };
      }),
    );
    for (const block of sized) {
      if (smallest === undefined || block.bytes < smallest.bytes) smallest = block;
    }
  }
  return smallest;
}

/** addressCheck (INS-USR-02): the address is `https`, with no path. */
export const addressCheck: InstanceCheck = {
  id: "INS-USR-02",
  needs: "nothing",
  retry: "never",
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
      return failedFrom(e, `the address ${ctx.options.url} is not an address: ${errorText(e)}`);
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
  retry: "transient",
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
  retry: "transient",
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

/**
 * externalServicesCheck (INS-USR-10): licensing, support chat and updates answer, with the calls the
 * Desktop App makes, on its HTTP route. Warning only: the Desktop App works without them.
 *   - licensing: the Desktop App tries the licensing address to pick its proxy; any answer counts.
 *   - support chat: the Desktop App trades the licence of the backend for a support chat token.
 *   - updates: the Desktop App reads its update feed.
 */
export const externalServicesCheck: InstanceCheck = {
  id: "INS-USR-10",
  needs: "session",
  retry: "transient",
  async run(ctx, signal) {
    const dispatcher = (await ctx.unauthenticated()).ll.httpDispatcher;
    const licence = await (await ctx.client()).license();
    const calls: [string, () => Promise<void>][] = [
      ["licensing", async () => await answers(licensingApiUrl, dispatcher, signal)],
      [
        "support chat",
        async () => {
          if (!licence.isOk) throw new Error("the backend has no valid licence to send");
          await supportChatToken(licenceTokenFromBody(licence.responseBody), dispatcher, signal);
        },
      ],
      ["updates", async () => await answersOk(desktopUpdatesUrl, dispatcher, signal)],
    ];
    const results = await Promise.allSettled(calls.map(async ([, call]) => await call()));
    const silent = results.flatMap((result, i) =>
      result.status === "rejected" ? [`${calls[i][0]}: ${errorText(result.reason)}`] : [],
    );
    if (silent.length > 0) {
      return warned(
        `not every service of the Desktop App answers from this machine: ${silent.join("; ")}`,
        `allow ${new URL(licensingApiUrl).host}, ${new URL(supportChatApiUrl).host} and ` +
          `${new URL(desktopUpdatesUrl).host} through the proxy of this network`,
      );
    }
    return passed("licensing, support chat and updates answer");
  },
};

/** answers sends a GET and accepts any HTTP answer, as the proxy test of the Desktop App does. */
async function answers(url: string, dispatcher: Dispatcher, signal: AbortSignal): Promise<void> {
  const response = await request(url, {
    dispatcher,
    signal,
    headersTimeout: externalRequestTimeoutMs,
    bodyTimeout: externalRequestTimeoutMs,
  });
  await response.body.dump();
}

/** answersOk sends a GET and accepts a 200 only. */
async function answersOk(url: string, dispatcher: Dispatcher, signal: AbortSignal): Promise<void> {
  const response = await request(url, {
    dispatcher,
    signal,
    headersTimeout: externalRequestTimeoutMs,
    bodyTimeout: externalRequestTimeoutMs,
  });
  await response.body.dump();
  if (response.statusCode !== 200) throw new Error(`${url} answered ${response.statusCode}`);
}

/** supportChatToken trades the licence for a support chat token, as the Desktop App does. */
async function supportChatToken(
  licence: string,
  dispatcher: Dispatcher,
  signal: AbortSignal,
): Promise<void> {
  const response = await request(new URL("verify-license", supportChatApiUrl), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ license: licence }),
    dispatcher,
    signal,
    headersTimeout: externalRequestTimeoutMs,
    bodyTimeout: externalRequestTimeoutMs,
  });
  const body = await response.body.text();
  if (response.statusCode < 200 || response.statusCode >= 300) {
    throw new Error(`the support chat answered ${response.statusCode} ${body.slice(0, 200)}`);
  }
  const token = (JSON.parse(body) as { intercomToken?: unknown }).intercomToken;
  if (typeof token !== "string" || token === "") {
    throw new Error("the support chat answered with no token");
  }
}
