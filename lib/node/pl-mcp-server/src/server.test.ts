import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { version } from "../package.json";
import type { McpSecret } from "./server";
import { PlMcpServer } from "./server";

/** The server with no backend behind it: enough to read what it tells a client about itself. */
const server = new PlMcpServer({ port: 0, secret: "0".repeat(32) as McpSecret });
const client = new Client({ name: "test-client", version: "1.0.0" });

type ListedTool = Awaited<ReturnType<Client["listTools"]>>["tools"][number];
let tools: ListedTool[];

beforeAll(async () => {
  await server.start();
  await client.connect(new StreamableHTTPClientTransport(new URL(server.url)));
  tools = (await client.listTools()).tools;
});

afterAll(async () => {
  await client.close();
  await server.stop();
});

function namesWhere(predicate: (tool: ListedTool) => boolean | undefined): string[] {
  return tools
    .filter((tool) => predicate(tool) === true)
    .map((tool) => tool.name)
    .toSorted();
}

describe("what the server says about itself", () => {
  test("reports the package version", () => {
    expect(client.getServerVersion()).toMatchObject({ name: "pl", version });
  });

  test("sends instructions that fit the length clients keep", () => {
    const instructions = client.getInstructions() ?? "";
    expect(instructions).toContain("open_project");
    expect(instructions.length).toBeGreaterThan(0);
    expect(instructions.length).toBeLessThanOrEqual(4096);
  });

  test("names in the instructions are tools the server has", () => {
    const instructions = client.getInstructions() ?? "";
    const mentioned = instructions.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? [];
    const known = new Set(tools.map((tool) => tool.name));
    expect(mentioned.filter((name) => !known.has(name))).toEqual([]);
  });
});

describe("every tool", () => {
  test("has a title and a description that says what it is for", () => {
    const lacking = tools
      .filter((tool) => !tool.title || (tool.description ?? "").length < 40)
      .map((tool) => tool.name);
    expect(lacking).toEqual([]);
  });

  test("states all four behaviour hints", () => {
    const lacking = tools
      .filter((tool) => {
        const a = tool.annotations;
        return (
          typeof a?.readOnlyHint !== "boolean" ||
          typeof a.destructiveHint !== "boolean" ||
          typeof a.idempotentHint !== "boolean" ||
          typeof a.openWorldHint !== "boolean"
        );
      })
      .map((tool) => tool.name);
    expect(lacking).toEqual([]);
  });

  test("that is read-only is neither destructive nor open-world", () => {
    expect(
      namesWhere(
        (tool) =>
          tool.annotations?.readOnlyHint &&
          (tool.annotations.destructiveHint || tool.annotations.openWorldHint),
      ),
    ).toEqual([]);
  });
});

// The lists below are written out on purpose: moving a tool into or out of one changes how clients
// treat it (parallel calls and retries for read-only tools, confirmation for destructive ones), so
// it has to be a visible edit here and not a side effect of touching a registration.
describe("tool classes", () => {
  test("read-only tools", () => {
    expect(namesWhere((tool) => tool.annotations?.readOnlyHint)).toEqual([
      "await_block_done",
      "get_app_log",
      "get_block_action_context",
      "get_block_info",
      "get_block_logs",
      "get_block_outputs",
      "get_block_state",
      "get_connection_status",
      "get_project_overview",
      "list_available_blocks",
      "list_columns",
      "list_connections",
      "list_projects",
      "ping",
      "query_table",
    ]);
  });

  test("destructive tools", () => {
    expect(namesWhere((tool) => tool.annotations?.destructiveHint)).toEqual([
      "click",
      "delete_project",
      "execute_js",
      "press_key",
      "remove_block",
      "reorder_blocks",
      "set_block_data",
      "stop_block",
      "type_text",
      "update_block",
    ]);
  });

  test("open-world tools", () => {
    expect(namesWhere((tool) => tool.annotations?.openWorldHint)).toEqual([
      "connect_to_server",
      "execute_js",
    ]);
  });
});
