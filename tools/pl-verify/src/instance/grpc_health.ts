import type { GrpcTransport } from "@protobuf-ts/grpc-transport";
import { MessageType } from "@protobuf-ts/runtime";
import { ServiceType, stackIntercept } from "@protobuf-ts/runtime-rpc";

/** GrpcServingStatus is the status of grpc.health.v1.HealthCheckResponse, as its enum numbers it. */
export enum GrpcServingStatus {
  UNKNOWN = 0,
  SERVING = 1,
  NOT_SERVING = 2,
  SERVICE_UNKNOWN = 3,
}

interface HealthCheckRequest {
  service: string;
}

interface HealthCheckResponse {
  status: GrpcServingStatus;
}

const healthCheckRequest = new MessageType<HealthCheckRequest>(
  "grpc.health.v1.HealthCheckRequest",
  [{ no: 1, name: "service", kind: "scalar", T: 9 }],
);

const healthCheckResponse = new MessageType<HealthCheckResponse>(
  "grpc.health.v1.HealthCheckResponse",
  [
    {
      no: 1,
      name: "status",
      kind: "enum",
      T: () => ["grpc.health.v1.HealthCheckResponse.ServingStatus", GrpcServingStatus],
    },
  ],
);

const healthService = new ServiceType("grpc.health.v1.Health", [
  { name: "Check", options: {}, I: healthCheckRequest, O: healthCheckResponse },
]);

/**
 * grpcHealthCheck calls grpc.health.v1.Health/Check on the gRPC connection of the client. The
 * backend serves it on its public gRPC listener without authentication, and the empty service
 * name reports the readiness of every service of the backend. /health over HTTP is on the public
 * HTTP listener, which can have another port, so it is not asked on the gRPC port.
 */
export async function grpcHealthCheck(
  transport: GrpcTransport,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<GrpcServingStatus> {
  const method = healthService.methods[0];
  const options = transport.mergeOptions({ timeout: timeoutMs, abort: signal });
  const call = stackIntercept<HealthCheckRequest, HealthCheckResponse>(
    "unary",
    transport,
    method,
    options,
    { service: "" },
  );
  const response = await call.response;
  return response.status;
}
