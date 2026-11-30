import type { PlClient } from "@milaboratories/pl-client";
import { MiddleLayer, TestHelpers } from "@milaboratories/pl-middle-layer";
import { PlMcpServer } from "@milaboratories/pl-mcp-server";
import type { McpSecret } from "@milaboratories/pl-mcp-server";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { randomUUID } from "node:crypto";
import path from "node:path";

/** The protocol revision the tests talk to the server in. */
const PROTOCOL_VERSION = "2026-07-28";

/** One message the server wrote to its logger. */
export type LoggedLine = { level: "info" | "warn" | "error"; text: string };

export interface McpTestContext {
  /** A client of the {@link PROTOCOL_VERSION} revision, connected to the server. */
  client: Client;
  ml: MiddleLayer;
  /** The server under test; stopped by the harness at the end, also when the test stopped it. */
  server: PlMcpServer;
  serverUrl: string;
  /** What the server has written to its logger so far, in order. */
  log: LoggedLine[];
}

/** How the server under test is set up. */
export interface McpTestOptions {
  /** Passed to the server; its default (minutes) otherwise. */
  projectIdleReleaseMs?: number;
}

export async function withMcpServer(
  cb: (ctx: McpTestContext) => Promise<void>,
  options: McpTestOptions = {},
): Promise<void> {
  const workFolder = path.resolve(import.meta.dirname, "..", "work", randomUUID());
  const secret = randomUUID().replace(/-/g, "") as McpSecret;

  await TestHelpers.withTempRoot(async (pl: PlClient) => {
    const ml = await MiddleLayer.init(pl, workFolder, {
      defaultTreeOptions: { pollingInterval: 250, stopPollingDelay: 500 },
      devBlockUpdateRecheckInterval: 300,
      localSecret: MiddleLayer.generateLocalSecret(),
      openFileDialogCallback: () => {
        throw new Error("Not implemented.");
      },
    });
    ml.addRuntimeCapability("requiresUIAPIVersion", 1);
    ml.addRuntimeCapability("requiresUIAPIVersion", 2);
    ml.addRuntimeCapability("requiresUIAPIVersion", 3);
    ml.addRuntimeCapability("requiresCreatePTable", 2);

    const log: LoggedLine[] = [];
    const record = (level: LoggedLine["level"]) => (msg: unknown) => {
      log.push({ level, text: String(msg) });
    };
    const mcpServer = new PlMcpServer({
      middleLayer: ml,
      port: 0,
      secret,
      logger: { info: record("info"), warn: record("warn"), error: record("error") },
      projectIdleReleaseMs: options.projectIdleReleaseMs,
    });
    await mcpServer.start();

    // Pinned: by default the client would start with the 2025 handshake, and the suite would not
    // touch the way the server answers the current revision.
    const client = new Client(
      { name: "test-client", version: "1.0.0" },
      { versionNegotiation: { mode: { pin: PROTOCOL_VERSION } } },
    );

    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(mcpServer.url)));
      if (client.getProtocolEra() !== "modern")
        throw new Error(
          `Expected the test client to speak ${PROTOCOL_VERSION}, ` +
            `got ${client.getNegotiatedProtocolVersion()}`,
        );
      await cb({ client, ml, server: mcpServer, serverUrl: mcpServer.url, log });
    } finally {
      await client.close();
      await mcpServer.stop();
      await ml.close();
    }
  });
}
