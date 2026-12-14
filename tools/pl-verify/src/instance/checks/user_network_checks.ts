import { UnauthenticatedPlClient } from "@milaboratories/pl-client";
import type { MiddleLayer, SingleBlockPackOverview } from "@milaboratories/pl-middle-layer";
import { asProjectHolder, StableChannel } from "@milaboratories/pl-middle-layer";
import { randomUUID } from "node:crypto";
import { request } from "undici";
import type { InstanceCheck } from "../instance_check";
import { errorText, failed, passed, warned } from "../check_result";
import { withMiddleLayer } from "./middle_layer_session";

/** blockRegistryUrl is the central block registry the Desktop App reads (INS-USR-01). */
export const blockRegistryUrl = "https://blocks.pl-open.science";

/** blockManifestReadsAtOnce is how many block manifests INS-USR-01 reads at the same time. */
const blockManifestReadsAtOnce = 8;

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
  retryOnFail: true,
  async run(ctx, signal) {
    return await withMiddleLayer(ctx, "block", async (ml) => {
      const registry = ml.blockRegistryProvider.getRegistry(blockRegistryUrl);
      let block: SmallestBlock | undefined;
      try {
        block = await smallestStableBlock(registry, signal);
      } catch (e: unknown) {
        return failed(
          `the block registry does not answer from this machine: ${errorText(e)}`,
          `allow ${new URL(blockRegistryUrl).host} through the proxy of this network`,
        );
      }
      if (block === undefined) return failed("the block registry lists no stable block");

      const name = `${block.overview.id.organization}/${block.overview.id.name} ${block.overview.id.version}`;
      const projectId = await ml.createProject({ label: `verify ${randomUUID()}` });
      try {
        const opened = await ml.acquireProject(projectId, asProjectHolder("pl-verify"));
        try {
          await opened.project.addBlock(block.overview.meta.title, block.overview.spec);
        } catch (e: unknown) {
          return failed(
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

/** smallestStableBlock returns the latest stable block with the fewest bytes in its manifest. */
async function smallestStableBlock(
  registry: ReturnType<MiddleLayer["blockRegistryProvider"]["getRegistry"]>,
  signal: AbortSignal,
): Promise<SmallestBlock | undefined> {
  const stable = (await registry.listBlockPacks({ signal })).flatMap((entry) => {
    const latest = entry.latestByChannel[StableChannel];
    return latest === undefined ? [] : [latest];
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
