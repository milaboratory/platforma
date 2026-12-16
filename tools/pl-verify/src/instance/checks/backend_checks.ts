import { missingClientCapabilities } from "@milaboratories/pl-client";
import { request } from "undici";
import type { InstanceCheck } from "../instance_check";
import {
  errorText,
  failed,
  failedTransient,
  passed,
  skipped,
  warned,
  failedFrom,
} from "../check_result";
import type { VerifyContext } from "../verify_context";
import { GrpcServingStatus, grpcHealthCheck } from "../grpc_health";

/** healthRequestTimeoutMs is the limit of the health call, over gRPC or HTTP. */
const healthRequestTimeoutMs = 10_000;

/** healthUrlForBackend returns the /health address on the same host and port as the API. */
export function healthUrlForBackend(ctx: VerifyContext): URL {
  const scheme = ctx.plConfig.ssl ? "https" : "http";
  return new URL(`${scheme}://${ctx.plConfig.hostAndPort}/health`);
}

/**
 * backendHealthCheck (INS-BE-01): the backend answers a ping and /health says SERVING.
 * It runs first: when it fails, the checks that need the backend say SKIPPED.
 * The per-service and per-data-library entries of /health come with D21.
 */
export const backendHealthCheck: InstanceCheck = {
  id: "INS-BE-01",
  needs: "nothing",
  retry: "transient",
  async run(ctx) {
    let ping;
    try {
      ping = await ctx.ping();
    } catch (e: unknown) {
      return failedFrom(
        e,
        `the backend at ${ctx.options.url} does not answer: ${errorText(e)}`,
        "check that the backend runs and that this machine reaches its address",
      );
    }

    const unauth = await ctx.unauthenticated();
    const wire = unauth.ll.wireConnection;
    if (wire.type === "grpc") {
      let status: GrpcServingStatus;
      try {
        status = await grpcHealthCheck(wire.Transport, healthRequestTimeoutMs, ctx.options.signal);
      } catch (e: unknown) {
        return warned(
          `backend ${backendVersionText(ping)} answers; its gRPC health service does not ` +
            `(${errorText(e)}), so the readiness of its services is not known`,
          "check the readiness of the services in the backend log",
        );
      }
      if (status === GrpcServingStatus.SERVING) {
        return passed(`backend ${backendVersionText(ping)} is SERVING`);
      }
      return failedTransient(
        `the backend answers, but its health service says ${GrpcServingStatus[status]}: ` +
          `not every service is ready`,
        "read the backend log for the services that did not start, then run verify instance again",
      );
    }

    const url = healthUrlForBackend(ctx);
    let statusCode: number;
    let body: string;
    try {
      const response = await request(url, {
        dispatcher: unauth.ll.httpDispatcher,
        headersTimeout: healthRequestTimeoutMs,
        bodyTimeout: healthRequestTimeoutMs,
      });
      statusCode = response.statusCode;
      body = (await response.body.text()).trim();
    } catch (e: unknown) {
      // The public HTTP listener can be on another port than the gRPC one. The ping answers, but the
      // readiness of the services is not known, so this is not a pass.
      return warned(
        `backend ${backendVersionText(ping)} answers; /health is not served at ${url.host} ` +
          `(${errorText(e)}), so the readiness of its services is not known`,
        "serve /health on the address of the API, or check the readiness of the services in the backend log",
      );
    }

    if (statusCode === 200) {
      return passed(`backend ${backendVersionText(ping)} is SERVING`);
    }
    if (statusCode === 404 && body === "") {
      return warned(
        `backend ${backendVersionText(ping)} answers; /health is not served at ${url.host}, ` +
          `so the readiness of its services is not known`,
        "serve /health on the address of the API, or check the readiness of the services in the backend log",
      );
    }
    return failedTransient(
      `the backend answers, but /health says ${statusCode} ${body}: not every service is ready`,
      "read the backend log for the services that did not start, then run verify instance again",
    );
  },
};

/** backendVersionText returns the full version of the backend, or the short one when it has none. */
function backendVersionText(ping: { coreVersion: string; coreFullVersion: string }): string {
  return ping.coreFullVersion !== "" ? ping.coreFullVersion : ping.coreVersion;
}

/**
 * backendCapabilitiesCheck (INS-BE-03): after an update, the capabilities did not shrink,
 * and this client implements every client capability the backend requires.
 */
export const backendCapabilitiesCheck: InstanceCheck = {
  id: "INS-BE-03",
  needs: "backend",
  retry: "never",
  async run(ctx) {
    const before = ctx.options.before;
    if (before === undefined) return skipped("no snapshot");

    const ping = await ctx.ping();
    const missingClient = missingClientCapabilities(ping.requiredClientCapabilities);
    if (missingClient.length > 0) {
      return failed(
        `the backend requires client capabilities this client does not have: ` +
          missingClient.join(", "),
        "update the Desktop App and verify, then run verify instance again",
      );
    }

    const now = new Set(ping.capabilities);
    const lost = before.capabilities.filter((c) => !now.has(c));
    if (lost.length > 0) {
      return failed(
        `the update removed capabilities of the backend: ${lost.join(", ")} ` +
          `(before ${backendVersionText(before)}, now ${backendVersionText(ping)})`,
        "roll back the update: blocks and clients that use these capabilities stop working",
      );
    }
    if (before.instanceId !== ping.instanceId) {
      return warned(
        `the instance ID changed in the update (${before.instanceId} to ${ping.instanceId})`,
        "check that the address points to the same instance as before the update",
      );
    }
    return passed(
      `no capability lost from ${backendVersionText(before)} to ${backendVersionText(ping)}`,
    );
  },
};
