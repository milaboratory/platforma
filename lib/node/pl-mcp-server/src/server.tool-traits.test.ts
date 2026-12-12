import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import { asProjectHolder } from "@milaboratories/pl-middle-layer";
import { afterEach, expect, test } from "vitest";
import { AgentTables } from "./agent-table-registry";
import type { McpInstanceId } from "./instance-id";
import { allTools } from "./server";
import type { CallLog } from "./tools/define";
import { registerTools } from "./tools/define";
import { authorMarkerSource } from "./tools/context";

const clients: Client[] = [];

afterEach(async () => {
  for (const client of clients.splice(0)) await client.close();
});

/** Thrown in place of every handler: the test reads what the log is told, not what a call does. */
class NotRun extends Error {}

/**
 * A client of a server with every tool of the server, and what the log was told of each call:
 * whether it waits by design, and the calls refused before their handler. No handler runs.
 */
async function serveAllTools() {
  const notConnected = () => {
    throw new NotRun("No backend in this test.");
  };
  const tools = allTools({
    getMl: () => null,
    requireMl: notConnected,
    resolveProject: async () => notConnected(),
    withProject: async () => notConnected(),
    agentTables: new AgentTables({ idleMs: 60_000, maxTables: 1 }),
    projectHolder: asProjectHolder("mcp:test"),
    callsInFlight: () => 0,
    callbacks: {},
    getAuthorMarker: authorMarkerSource("mcp-1a2b3c4d" as McpInstanceId),
  });
  const waits = new Map<string, boolean>();
  const refused: string[] = [];
  const log: CallLog = {
    run: async (tool, _args, _execute, traits) => {
      waits.set(tool, traits?.waits?.() === true);
      throw new NotRun(tool);
    },
    refused: (tool, _args, message) => refused.push(`${tool}: ${message}`),
  };
  const server = new McpServer({ name: "test", version: "1.0.0" });
  registerTools(server, tools, log);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test-client", version: "1.0.0" });
  clients.push(client);
  await client.connect(clientSide);
  return { client, waits, refused };
}

const block = { projectId: "p-1", blockId: "b-1" };

test("the seven tools that wait by design say so for a normal call; two that do not, do not", async () => {
  const { client, waits, refused } = await serveAllTools();
  const calls = {
    await_block_done: block,
    set_block_data: { ...block, data: {} },
    set_block_params: { ...block, params: {} },
    add_block: {
      projectId: "p-1",
      label: "Samples",
      spec: { type: "kind", kind: "@platforma-open/milaboratories.samples-and-data.kind@1.2.0" },
      wait: true,
    },
    update_blocks: { projectId: "p-1", all: "recommended" },
    list_block_updates: { projectId: "p-1" },
    create_table: { projectId: "p-1", columns: [{ __isRef: true, blockId: "b-1", name: "n" }] },
  };
  const notWaiting = {
    get_project_overview: { projectId: "p-1" },
    run_block: block,
  };

  for (const [name, args] of Object.entries({ ...calls, ...notWaiting }))
    await client.callTool({ name, arguments: args });

  expect(refused).toEqual([]);
  expect(Object.fromEntries(waits)).toEqual({
    await_block_done: true,
    set_block_data: true,
    set_block_params: true,
    add_block: true,
    update_blocks: true,
    list_block_updates: true,
    create_table: true,
    get_project_overview: false,
    run_block: false,
  });
});

test("the tools that wait only when asked do not wait when asked not to", async () => {
  const { client, waits, refused } = await serveAllTools();

  await client.callTool({
    name: "add_block",
    arguments: { projectId: "p-1", label: "Samples", spec: { type: "dev-v2", folder: "/b" } },
  });
  await client.callTool({ name: "set_block_data", arguments: { ...block, data: {}, wait: false } });
  await client.callTool({
    name: "set_block_params",
    arguments: { ...block, params: {}, wait: false },
  });

  expect(refused).toEqual([]);
  expect(Object.fromEntries(waits)).toEqual({
    add_block: false,
    set_block_data: false,
    set_block_params: false,
  });
});
