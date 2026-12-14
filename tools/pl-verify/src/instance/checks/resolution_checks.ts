import { lookup } from "node:dns/promises";
import { connect, isIP } from "node:net";
import type { InstanceCheck } from "../instance_check";
import { errorText, failed, passed, skipped, warned } from "../check_result";

/** connectTimeoutMs is the limit of one TCP connection of INS-USR-05. */
const connectTimeoutMs = 5_000;

/**
 * grpcResolutionCheck (INS-USR-05): on Windows, the address resolves the way gRPC resolves it, and the
 * addresses it gives answer. grpc-js asks the system for all addresses of both families, in the order
 * of the system, and connects to them in that order. Windows can put an IPv6 address first that does
 * not answer, which makes each connection wait.
 */
export const grpcResolutionCheck: InstanceCheck = {
  id: "INS-USR-05",
  needs: "nothing",
  retryOnFail: true,
  async run(ctx) {
    if (process.platform !== "win32") return skipped("runs on Windows only");

    const url = new URL(
      ctx.options.url.includes("://") ? ctx.options.url : `https://${ctx.options.url}`,
    );
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host) !== 0) return passed(`the address is the IP address ${host}`);
    const port = Number(url.port || (url.protocol === "http:" ? 80 : 443));

    let addresses: { address: string; family: number }[];
    try {
      addresses = await lookup(host, { all: true });
    } catch (e: unknown) {
      return failed(`${host} does not resolve as gRPC resolves it: ${errorText(e)}`);
    }
    if (addresses.length === 0) return failed(`${host} resolves to no address`);

    const answers = await Promise.all(addresses.map(async (a) => await answersOn(a.address, port)));
    const silent = addresses.filter((_, i) => !answers[i]).map((a) => a.address);
    const all = addresses.map((a) => a.address).join(", ");
    if (silent.length === addresses.length) {
      return failed(`no address of ${host} answers on port ${port}: ${all}`);
    }
    if (!answers[0]) {
      return failed(
        `the first address of ${host}, the one gRPC tries first, does not answer on port ${port}: ${all}`,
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
