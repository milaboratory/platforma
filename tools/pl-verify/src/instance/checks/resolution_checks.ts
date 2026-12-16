import { lookup } from "node:dns/promises";
import { connect, isIP } from "node:net";
import type { InstanceCheck } from "../instance_check";
import { errorText, failed, passed, skipped, warned, failedFrom } from "../check_result";
import { backendRoute } from "../network_route";
import { wireOf } from "./route_checks";

/** connectTimeoutMs is the limit of one TCP connection of INS-USR-05. */
const connectTimeoutMs = 5_000;

/**
 * grpcResolutionCheck (INS-USR-05): on Windows, the address resolves the way gRPC resolves it, and the
 * addresses it gives answer. grpc-js asks the system for all addresses of both families, in the order
 * of the system, and connects to them in that order, the next one 250 ms after the one before when it
 * does not answer yet. Windows can put an IPv6 address first that does not answer, which makes each
 * connection slower. Through a proxy, the proxy resolves the address, so the check does not run.
 */
export const grpcResolutionCheck: InstanceCheck = {
  id: "INS-USR-05",
  needs: "nothing",
  retry: "transient",
  async run(ctx) {
    if (process.platform !== "win32") return skipped("runs on Windows only");

    const { host, port } = ctx.backend;
    if (isIP(host) !== 0) return passed(`the address is the IP address ${host}`);
    if (backendRoute(ctx.plConfig, await wireOf(ctx), host).proxy !== undefined) {
      return skipped("the client connects through a proxy, which resolves the address");
    }

    let addresses: { address: string; family: number }[];
    try {
      addresses = await lookup(host, { all: true });
    } catch (e: unknown) {
      return failedFrom(e, `${host} does not resolve as gRPC resolves it: ${errorText(e)}`);
    }
    if (addresses.length === 0) return failed(`${host} resolves to no address`);

    const answers = await Promise.all(addresses.map(async (a) => await answersOn(a.address, port)));
    const silent = addresses.filter((_, i) => !answers[i]).map((a) => a.address);
    const all = addresses.map((a) => a.address).join(", ");
    if (silent.length === addresses.length) {
      return failed(`no address of ${host} answers on port ${port}: ${all}`);
    }
    if (!answers[0]) {
      return warned(
        `the first address of ${host}, the one gRPC tries first, does not answer on port ${port}, ` +
          `so each connection waits for the next address: ${all}`,
        "remove the address that does not answer from the DNS or hosts file, or make the backend answer on it",
      );
    }
    if (silent.length > 0) {
      return warned(
        `some addresses of ${host} do not answer on port ${port}: ${silent.join(", ")}`,
      );
    }
    return passed(`${host} resolves as gRPC resolves it, and every address answers: ${all}`);
  },
};

async function answersOn(address: string, port: number): Promise<boolean> {
  return await new Promise<boolean>((resolve) => {
    const socket = connect({ host: address, port, timeout: connectTimeoutMs });
    const done = (answered: boolean) => {
      socket.destroy();
      resolve(answered);
    };
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}
