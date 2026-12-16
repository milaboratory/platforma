import type { ServerUnaryCall, ServerWritableStream, sendUnaryData } from "@grpc/grpc-js";
import { Server, ServerCredentials } from "@grpc/grpc-js";
import type { IMessageType } from "@protobuf-ts/runtime";
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, expect, test } from "vitest";
import { LLPlClient } from "./ll_client";
import {
  AuthAPI_ListMethods_Request,
  AuthAPI_ListMethods_Response,
  MaintenanceAPI_Ping_Request,
  MaintenanceAPI_Ping_Response,
  SnapshotAPI_CreateSnapshot_Request,
  SnapshotAPI_CreateSnapshot_Response,
  SnapshotAPI_WatchSnapshotCreate_Request,
  SnapshotAPI_WatchSnapshotCreate_Response,
} from "../proto-grpc/github.com/milaboratory/pl/plapi/plapiproto/api";

const REQUEST_TIMEOUT_MS = 100;

type WatchCall = ServerWritableStream<
  SnapshotAPI_WatchSnapshotCreate_Request,
  SnapshotAPI_WatchSnapshotCreate_Response
>;

let server: Server;
let client: LLPlClient;
let serveWatch: (call: WatchCall) => void;

beforeEach(async () => {
  server = new Server();
  server.addService(
    {
      ping: method("Ping", false, MaintenanceAPI_Ping_Request, MaintenanceAPI_Ping_Response),
      authMethods: method(
        "AuthMethods",
        false,
        AuthAPI_ListMethods_Request,
        AuthAPI_ListMethods_Response,
      ),
      createSnapshot: method(
        "CreateSnapshot",
        false,
        SnapshotAPI_CreateSnapshot_Request,
        SnapshotAPI_CreateSnapshot_Response,
      ),
      watchSnapshotCreate: method(
        "WatchSnapshotCreate",
        true,
        SnapshotAPI_WatchSnapshotCreate_Request,
        SnapshotAPI_WatchSnapshotCreate_Response,
      ),
    },
    {
      ping: (_call: unknown, reply: sendUnaryData<MaintenanceAPI_Ping_Response>) =>
        reply(null, MaintenanceAPI_Ping_Response.create({ coreVersion: "9.9.9" })),
      authMethods: (_call: unknown, reply: sendUnaryData<AuthAPI_ListMethods_Response>) =>
        reply(null, AuthAPI_ListMethods_Response.create()),
      createSnapshot: (
        call: ServerUnaryCall<
          SnapshotAPI_CreateSnapshot_Request,
          SnapshotAPI_CreateSnapshot_Response
        >,
        reply: sendUnaryData<SnapshotAPI_CreateSnapshot_Response>,
      ) => {
        void sleep(REQUEST_TIMEOUT_MS * 3).then(() =>
          reply(null, { snapshotId: `S-${call.request.description}` }),
        );
      },
      watchSnapshotCreate: (call: WatchCall) => serveWatch(call),
    },
  );
  const port = await new Promise<number>((resolve, reject) => {
    server.bindAsync("127.0.0.1:0", ServerCredentials.createInsecure(), (error, boundPort) =>
      error ? reject(error) : resolve(boundPort),
    );
  });

  client = await LLPlClient.build(`http://127.0.0.1:${port}?request-timeout=${REQUEST_TIMEOUT_MS}`);
});

afterEach(async () => {
  await client.close();
  server.forceShutdown();
});

test("createSnapshot returns the snapshot ID of a create that answers after the unary deadline", async () => {
  const response = await client.createSnapshot("before-upgrade");

  expect(response.snapshotId).toBe("S-before-upgrade");
});

test("watchSnapshotCreate outlives the unary deadline", async () => {
  serveWatch = (call) => {
    call.write({ tree: [], finished: false });
    void sleep(REQUEST_TIMEOUT_MS * 5).then(() => {
      call.write({ tree: [], finished: true });
      call.end();
    });
  };

  const frames = await Array.fromAsync(client.watchSnapshotCreate("S1"));

  expect(frames.map((frame) => frame.finished)).toEqual([false, true]);
});

test("watchSnapshotCreate cancels the call when the reader stops", async () => {
  const cancelled = new Promise<void>((resolve) => {
    serveWatch = (call) => {
      call.on("cancelled", resolve);
      call.write({ tree: [], finished: false });
    };
  });

  for await (const _frame of client.watchSnapshotCreate("S1")) break;

  await cancelled;
});

function method<Req extends object, Res extends object>(
  name: string,
  responseStream: boolean,
  request: IMessageType<Req>,
  response: IMessageType<Res>,
) {
  return {
    path: `/MiLaboratories.PL.API.Platform/${name}`,
    requestStream: false,
    responseStream,
    requestSerialize: (message: Req) => Buffer.from(request.toBinary(message)),
    requestDeserialize: (bytes: Buffer) => request.fromBinary(bytes),
    responseSerialize: (message: Res) => Buffer.from(response.toBinary(message)),
    responseDeserialize: (bytes: Buffer) => response.fromBinary(bytes),
  };
}
