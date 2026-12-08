import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import { asProjectHolder } from "@milaboratories/pl-middle-layer";
import { asProjectId } from "@milaboratories/pl-model-common";
import { afterEach, expect, test } from "vitest";
import { AgentTables } from "./agent-table-registry";
import type { McpInstanceId } from "./instance-id";
import { allTools } from "./server";
import { registerTools } from "./tools/define";
import type { ProjectMiddleLayer, ToolProject } from "./tools/context";
import { authorMarkerSource } from "./tools/context";

const clients: Client[] = [];

afterEach(async () => {
  for (const client of clients.splice(0)) await client.close();
});

const CALL_ML = "the middle layer of the call";

/** A project none of the calls below reads: every read of it fails. */
function unreadProject(): ToolProject {
  const unread = (): never => {
    throw new Error("the project was read");
  };
  return {
    id: asProjectId("p-1"),
    get overview(): never {
      return unread();
    },
    getBlockState: unread,
    getBlockReadiness: unread,
    getBlockInitializationParams: unread,
    getBlockActionContext: unread,
    mutateBlockStorage: unread,
    setBlockParams: unread,
    addBlock: unread,
    updateBlockPack: unread,
    deleteBlock: unread,
    runBlock: unread,
    stopBlock: unread,
    reorderBlocks: unread,
    getPoolColumns: unread,
    getPoolColumnsById: unread,
    createPoolTable: unread,
    createPoolFrame: unread,
  };
}

/**
 * A client of a server whose `withProject` runs the call on a project with a middle layer of its
 * own, while the middle layer the server has now is not there: `requireMl` fails. Whatever a call
 * takes of the middle layer of its project fails with {@link CALL_ML}.
 */
async function serveWithCallMl() {
  let requireMlCalls = 0;
  const taken: string[] = [];
  const take = (part: string): never => {
    taken.push(part);
    throw new Error(CALL_ML);
  };
  const ml: ProjectMiddleLayer = {
    get driverKit(): never {
      return take("driverKit");
    },
    get internalDriverKit(): never {
      return take("internalDriverKit");
    },
    get blockRegistryProvider(): never {
      return take("blockRegistryProvider");
    },
  };
  const tools = allTools({
    getMl: () => null,
    requireMl: () => {
      requireMlCalls++;
      throw new Error("the server's middle layer was taken");
    },
    resolveProject: async () => {
      throw new Error("the project was resolved apart from its call");
    },
    withProject: async (_projectId, fn) => await fn(unreadProject(), ml),
    agentTables: new AgentTables({ idleMs: 60_000, maxTables: 1 }),
    projectHolder: asProjectHolder("mcp:test"),
    callsInFlight: () => 0,
    callbacks: {},
    getAuthorMarker: authorMarkerSource("mcp-1a2b3c4d" as McpInstanceId),
  });
  const server = new McpServer({ name: "test", version: "1.0.0" });
  registerTools(server, tools);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test-client", version: "1.0.0" });
  clients.push(client);
  await client.connect(clientSide);
  return { client, taken, requireMlCalls: () => requireMlCalls };
}

const block = { projectId: "p-1", blockId: "b-1" };
const handle = "f".repeat(64);

test("tools working on a project use the middle layer of their call, not the server's", async () => {
  const { client, taken, requireMlCalls } = await serveWithCallMl();
  const calls: Record<string, Record<string, unknown>> = {
    list_columns: { projectId: "p-1", pFrameHandle: handle },
    get_column_values: { projectId: "p-1", pFrameHandle: handle, columnId: "c" },
    query_table: { projectId: "p-1", pTableHandle: handle },
    create_table: { projectId: "p-1", columns: [{ __isRef: true, blockId: "b-1", name: "n" }] },
    set_block_data: { ...block, data: {} },
    set_block_params: { ...block, params: {} },
    add_block: {
      projectId: "p-1",
      label: "Samples",
      spec: { type: "kind", kind: "@platforma-open/milaboratories.samples-and-data.kind@1.2.0" },
    },
    read_file: { projectId: "p-1", handle: "blob+local://download/x#sig" },
  };

  const results: Record<string, string> = {};
  for (const [name, args] of Object.entries(calls)) {
    const result = await client.callTool({ name, arguments: args });
    const content = Array.isArray(result.content) ? result.content : [];
    results[name] = content.map((c) => ("text" in c ? String(c.text) : "")).join("");
  }

  for (const [name, text] of Object.entries(results)) expect(text, name).toContain(CALL_ML);
  expect(taken).toHaveLength(Object.keys(calls).length);
  expect(requireMlCalls()).toBe(0);
});
