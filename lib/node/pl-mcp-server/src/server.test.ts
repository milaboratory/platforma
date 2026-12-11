import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { request } from "node:http";
import type { IncomingHttpHeaders, OutgoingHttpHeaders } from "node:http";
import { createServer as createListener } from "node:net";
import type { Server as Listener } from "node:net";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { version } from "../package.json";
import type { McpSecret, PlMcpServerCallbacks } from "./server";
import { SERVER_INSTRUCTIONS } from "./instructions";
import { PlMcpServer } from "./server";

const secret = "0".repeat(32) as McpSecret;

/** The server with no backend behind it: enough to read what it tells a client about itself. */
const server = new PlMcpServer({ port: 0, secret });

/**
 * The two ways a client can talk to the server: the 2026-07-28 revision, where every request
 * stands alone, and the 2025 revisions, which start with an `initialize` handshake.
 */
const eras = [
  { era: "modern", mode: { pin: "2026-07-28" } },
  { era: "legacy", mode: "legacy" },
] as const;

type Era = (typeof eras)[number];
type ListedTool = Awaited<ReturnType<Client["listTools"]>>["tools"][number];

async function connect(to: PlMcpServer, { mode }: Era): Promise<Client> {
  const client = new Client(
    { name: "test-client", version: "1.0.0" },
    { versionNegotiation: { mode } },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(to.url)));
  return client;
}

beforeAll(async () => {
  await server.start();
});

afterAll(async () => {
  await server.stop();
});

describe.each(eras)("to a $era client", (era) => {
  let client: Client;
  let tools: ListedTool[];

  beforeAll(async () => {
    client = await connect(server, era);
    tools = (await client.listTools()).tools;
  });

  afterAll(async () => {
    await client.close();
  });

  function namesWhere(predicate: (tool: ListedTool) => boolean | undefined): string[] {
    return tools
      .filter((tool) => predicate(tool) === true)
      .map((tool) => tool.name)
      .toSorted();
  }

  test("the client speaks the protocol of its era", () => {
    expect(client.getProtocolEra()).toBe(era.era);
    if (era.era === "modern") expect(client.getNegotiatedProtocolVersion()).toBe(era.mode.pin);
    else expect(client.getNegotiatedProtocolVersion()).toMatch(/^2025-/);
  });

  describe("what the server says about itself", () => {
    test("reports the package version", () => {
      expect(client.getServerVersion()).toMatchObject({ name: "pl", version });
    });

    // Claude Code cuts instructions at 4096 characters. The text is kept under 3600 so that new
    // tools fit; the test guards the cut and that headroom.
    test("sends instructions that fit the length clients keep", () => {
      const instructions = client.getInstructions() ?? "";
      expect(instructions).toContain("list_projects");
      expect(instructions.length).toBeGreaterThan(0);
      expect(instructions.length).toBeLessThanOrEqual(4096);
      expect(SERVER_INSTRUCTIONS.length).toBeLessThan(3600);
    });

    test("say a block param takes its declared form and column tools take a columnId", () => {
      expect(SERVER_INSTRUCTIONS).toContain(
        "A block param takes the form get_block_contract declares: a column's `ref` for a PlRef " +
          "object, its `columnId` for an id string, `valueIds` for picked values.",
      );
      expect(SERVER_INSTRUCTIONS).toContain(
        "Tools that take a column (create_table, get_pool_column, get_column_values) take its " +
          "`columnId`.",
      );
      expect(SERVER_INSTRUCTIONS).not.toMatch(/wherever a column is taken/);
      expect(SERVER_INSTRUCTIONS).toMatch(
        /\{__isRef: true, blockId, name\}, may be written by hand/,
      );
    });

    test("names in the instructions are tools the server has", () => {
      const instructions = client.getInstructions() ?? "";
      const mentioned = instructions.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? [];
      const known = new Set(tools.map((tool) => tool.name));
      expect(mentioned.filter((name) => !known.has(name))).toEqual([]);
    });

    // A project is loaded by whatever tool needs it; an agent is never asked to open one.
    test("nothing it says asks for a project to be opened", () => {
      const said = [
        client.getInstructions() ?? "",
        ...tools.map((tool) => JSON.stringify(tool)),
      ].join("\n");
      expect(said).not.toMatch(/open_project|close_project|\bopened\b|must be open/i);
    });

    // A pool column's leaf id fits a block field of that form; a discovered id is not offered.
    test("the result pool is not ruled out for configuring a block", () => {
      const pool = tools.find((tool) => tool.name === "list_pool_columns")?.description ?? "";
      for (const said of [client.getInstructions() ?? "", pool]) {
        expect(said).not.toMatch(/not to configure a block|To configure a block/);
        expect(said).toContain("own option outputs");
        expect(said).toMatch(
          /`?ref`?, or its `?columnId`? when it has a `?ref`?, fits a block field/,
        );
      }
    });

    test("says its set of tools does not change", () => {
      expect(client.getServerCapabilities()?.tools).toEqual({ listChanged: false });
    });
  });

  describe("every tool", () => {
    // Claude Code cuts tool descriptions it shows upfront at 4096 characters.
    test("has a description that fits the length clients keep", () => {
      const tooLong = tools
        .filter((tool) => (tool.description ?? "").length > 4096)
        .map((tool) => tool.name);
      expect(tooLong).toEqual([]);
    });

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

  // The lists below are written out on purpose: moving a tool into or out of one changes how
  // clients treat it (parallel calls and retries for read-only tools, confirmation for destructive
  // ones), so it has to be a visible edit here and not a side effect of touching a registration.
  describe("tool classes", () => {
    test("read-only tools", () => {
      expect(namesWhere((tool) => tool.annotations?.readOnlyHint)).toEqual([
        "await_block_done",
        "get_app_log",
        "get_block_action_context",
        "get_block_contract",
        "get_block_info",
        "get_block_logs",
        "get_block_outputs",
        "get_block_params",
        "get_block_state",
        "get_column_values",
        "get_connection_status",
        "get_file_handles",
        "get_pool_column",
        "get_project_overview",
        "list_available_blocks",
        "list_block_updates",
        "list_columns",
        "list_connections",
        "list_files",
        "list_pool_columns",
        "list_projects",
        "list_templates",
        "ping",
        "query_table",
        "read_file",
      ]);
    });

    test("destructive tools", () => {
      expect(namesWhere((tool) => tool.annotations?.destructiveHint)).toEqual([
        "delete_project",
        "remove_block",
        "reorder_blocks",
        "run_block",
        "set_block_data",
        "set_block_params",
        "stop_block",
        "update_block",
        "update_blocks",
      ]);
    });

    test("open-world tools", () => {
      expect(namesWhere((tool) => tool.annotations?.openWorldHint)).toEqual(["connect_to_server"]);
    });
  });

  // Written out for the same reason: adding or removing a tool changes what every client can do,
  // so it has to be a visible edit here and not a side effect of touching a registration.
  test("the tools the server has", () => {
    expect(tools.map((tool) => tool.name).toSorted()).toEqual([
      "add_block",
      "await_block_done",
      "connect_to_server",
      "create_project",
      "create_project_from_template",
      "create_table",
      "delete_project",
      "disconnect",
      "drop_table",
      "export_project_template",
      "get_app_log",
      "get_block_action_context",
      "get_block_contract",
      "get_block_info",
      "get_block_logs",
      "get_block_outputs",
      "get_block_params",
      "get_block_state",
      "get_column_values",
      "get_connection_status",
      "get_file_handles",
      "get_pool_column",
      "get_project_overview",
      "list_available_blocks",
      "list_block_updates",
      "list_columns",
      "list_connections",
      "list_files",
      "list_pool_columns",
      "list_projects",
      "list_templates",
      "ping",
      "query_table",
      "read_file",
      "remove_block",
      "reorder_blocks",
      "run_block",
      "select_block",
      "set_block_data",
      "set_block_params",
      "stop_block",
      "update_block",
      "update_blocks",
    ]);
  });

  // What a client is told about the arguments comes from converting the zod schemas, so these pin
  // the parts of the conversion that clients act on.
  describe("the advertised arguments", () => {
    function inputSchemaOf(name: string): ListedTool["inputSchema"] {
      const tool = tools.find((t) => t.name === name);
      if (tool === undefined) throw new Error(`No tool ${name}`);
      return tool.inputSchema;
    }

    test("required arguments are the ones without `optional` or a default", () => {
      expect(inputSchemaOf("add_block").required).toEqual(["projectId", "label", "spec"]);
      expect(inputSchemaOf("get_project_overview").required).toEqual(["projectId"]);
    });

    test("an optional argument keeps its description", () => {
      expect(inputSchemaOf("add_block").properties?.params).toMatchObject({
        description: "Initialization params of the block's kind. Omit for the default state.",
      });
    });

    test("a default is advertised", () => {
      expect(inputSchemaOf("await_block_done").properties?.timeout).toMatchObject({
        type: "number",
        default: 50000,
      });
    });

    test("a tool without arguments takes an empty object", () => {
      expect(inputSchemaOf("ping")).toEqual({ type: "object", properties: {} });
    });

    // Every schema is sent to the agent at the start of each session. A sub-schema used at several
    // places is inlined at each of them unless it has an id, which once made list_pool_columns
    // 40,817 characters and create_table 12,757. The largest schemas are create_table at about
    // 6,300 characters and list_pool_columns at about 4,500; 8,000 leaves them room to grow by a few
    // arguments, while an inlined selector or filter tree (several times larger) does not fit.
    test("no argument schema is larger than 8,000 characters", () => {
      const large = tools
        .map((tool) => ({ name: tool.name, size: JSON.stringify(tool.inputSchema).length }))
        .filter(({ size }) => size > 8000);
      expect(large).toEqual([]);
    });

    test("a shared sub-schema is sent once, under `$defs`, and every reference resolves", () => {
      const defs = inputSchemaOf("list_pool_columns").$defs;
      expect(Object.keys(defs ?? {})).toEqual(
        expect.arrayContaining(["ColumnSelector", "RelaxedColumnSelector"]),
      );
      expect(Object.keys(inputSchemaOf("create_table").$defs ?? {})).toEqual(
        expect.arrayContaining(["TableFilter", "TableColumnRef", "ColumnId"]),
      );
      for (const tool of tools) {
        const json = JSON.stringify(tool.inputSchema);
        const refs = [...json.matchAll(/"\$ref":"#\/\$defs\/([^"]+)"/g)].map((m) => m[1]);
        const known = Object.keys(tool.inputSchema.$defs ?? {});
        expect({ tool: tool.name, missing: refs.filter((r) => !known.includes(r)) }).toEqual({
          tool: tool.name,
          missing: [],
        });
      }
    });
  });

  test("arguments of the wrong type are refused before the tool runs", async () => {
    const result = await client.callTool({
      name: "get_project_overview",
      arguments: { projectId: 5 },
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("Input validation error");
  });

  test("a call to a tool the server does not have is a protocol error", async () => {
    await expect(client.callTool({ name: "no_such_tool", arguments: {} })).rejects.toMatchObject({
      code: -32602,
    });
  });

  test("a tool answers", async () => {
    const result = await client.callTool({ name: "ping", arguments: {} });
    expect(result.isError).not.toBe(true);
    expect(result.content).toEqual([
      { type: "text", text: JSON.stringify({ status: "ok", connected: false }) },
    ]);
  });
});

test("clients of both eras are told about the same tools", async () => {
  const [modern, legacy] = await Promise.all(eras.map((era) => connect(server, era)));
  try {
    const modernTools = (await modern.listTools()).tools;
    const legacyTools = (await legacy.listTools()).tools;
    expect(modernTools.length).toBeGreaterThan(0);
    // Names, order, titles, descriptions, hints and argument schemas.
    expect(modernTools).toEqual(legacyTools);
  } finally {
    await modern.close();
    await legacy.close();
  }
});

/** The answer to one HTTP request, read to its end. */
type HttpAnswer = { status: number | undefined; headers: IncomingHttpHeaders; body: string };

/** Sends one HTTP request to the server, with full control over its headers. */
function send(
  to: PlMcpServer,
  options: { method: string; path?: string; headers?: OutgoingHttpHeaders; body?: unknown },
): Promise<HttpAnswer> {
  const url = new URL(to.url);
  const body = options.body === undefined ? undefined : JSON.stringify(options.body);
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: url.hostname,
        port: url.port,
        path: options.path ?? url.pathname,
        method: options.method,
        headers: {
          ...(body !== undefined && {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
          }),
          ...options.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

/** The first request of a client of the 2025 protocol revisions. */
const legacyInitialize = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "raw-client", version: "1.0.0" },
  },
};

/** What a client of the 2026-07-28 revision says about itself in every request. */
const modernMeta = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "raw-client", version: "1.0.0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

/**
 * One request as a client of the era sends it, with no request before it. The 2026-07-28 revision
 * names itself and the method in headers and in `_meta`; a request of the 2025 revisions is served
 * without the `initialize` handshake.
 */
function rawRequest(
  { era }: Era,
  method: string,
  params: Record<string, unknown> = {},
): { method: "POST"; headers: OutgoingHttpHeaders; body: unknown } {
  if (era === "legacy") {
    return {
      method: "POST",
      headers: { "MCP-Protocol-Version": "2025-06-18" },
      body: { jsonrpc: "2.0", id: 1, method, params },
    };
  }
  const { name } = params;
  return {
    method: "POST",
    headers: {
      "MCP-Protocol-Version": "2026-07-28",
      "Mcp-Method": method,
      ...(typeof name === "string" && { "Mcp-Name": name }),
    },
    body: { jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: modernMeta } },
  };
}

/** Checks that the server answers a request of each era. */
async function expectServing(to: PlMcpServer): Promise<void> {
  for (const era of eras) {
    const answer = await send(to, rawRequest(era, "tools/list"));
    expect(answer.status).toBe(200);
    expect(answer.body).toContain('"tools"');
  }
}

describe("which requests are served", () => {
  test("a request to another path is not found", async () => {
    const answer = await send(server, {
      method: "POST",
      path: `/${"1".repeat(32)}/mcp`,
      body: legacyInitialize,
    });
    expect(answer.status).toBe(404);
  });

  test("a request from a page of another site is forbidden", async () => {
    const answer = await send(server, {
      method: "POST",
      headers: { Origin: "http://evil.example" },
      body: legacyInitialize,
    });
    expect(answer.status).toBe(403);
    expect(JSON.parse(answer.body)).toEqual({ error: "Forbidden" });
  });

  test("a request from a page served on this machine is served", async () => {
    const answer = await send(server, {
      method: "POST",
      headers: { Origin: "http://localhost:5173" },
      body: legacyInitialize,
    });
    expect(answer.status).toBe(200);
    expect(answer.body).toContain('"serverInfo"');
  });

  // The secret in the path is what protects the server; the Host header is not checked, so a
  // request that reaches the port under another name (a forwarded port, a tunnel) is served.
  test.each(eras)("a $era request naming another host is served", async (era) => {
    const asked = rawRequest(era, "tools/list");
    const answer = await send(server, {
      ...asked,
      headers: { ...asked.headers, Host: "forwarded.example" },
    });
    expect(answer.status).toBe(200);
    expect(answer.body).toContain('"tools"');
  });

  test("there is no stream to open with GET", async () => {
    const answer = await send(server, {
      method: "GET",
      headers: { Accept: "text/event-stream" },
    });
    expect(answer.status).toBe(405);
  });

  test("a client of the 2025 revisions gets no session", async () => {
    const answer = await send(server, { method: "POST", body: legacyInitialize });
    expect(answer.status).toBe(200);
    expect(answer.headers["mcp-session-id"]).toBeUndefined();
  });

  test("a session id left from an earlier run of the server is ignored", async () => {
    const answer = await send(server, {
      method: "POST",
      headers: { "Mcp-Session-Id": "5f0c2b0e-6f3a-4c56-9c5e-0d8a7b1c2d3e" },
      body: { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
    });
    expect(answer.status).toBe(200);
    expect(answer.body).toContain('"tools"');
  });

  // A tool can hold a request for minutes. Only a stream lets the server send keep-alives while
  // the tool runs, and a client that gets no bytes gives up waiting for the headers.
  test.each(eras)("the answer to a $era tool call is an event stream", async (era) => {
    const answer = await send(
      server,
      rawRequest(era, "tools/call", { name: "ping", arguments: {} }),
    );
    expect(answer.status).toBe(200);
    expect(answer.headers["content-type"]).toMatch(/^text\/event-stream\b/);
    expect(answer.body).toContain("event: message");
    expect(answer.body).toContain('"result"');
  });
});

/** Ports of this machine taken in a row, the way the ports a starting server tries are. */
type BusyPorts = {
  /** The lowest of the ports. */
  first: number;
  /** Frees the port `first + offset`. */
  free: (offset: number) => Promise<void>;
  /** Frees the ports that are still taken. */
  freeAll: () => Promise<void>;
};

/** Takes a port of this machine; `0` takes any free one. */
function listenOn(port: number): Promise<Listener> {
  return new Promise((resolve, reject) => {
    const listener = createListener();
    listener.once("error", reject);
    listener.listen(port, "127.0.0.1", () => resolve(listener));
  });
}

function portOf(listener: Listener): number {
  const address = listener.address();
  if (address === null || typeof address === "string") throw new Error("Not listening on a port");
  return address.port;
}

function closeListener(listener: Listener): Promise<void> {
  return new Promise((resolve, reject) => {
    listener.close((err) => (err ? reject(err) : resolve()));
  });
}

/** Takes `count` free ports in a row. */
async function occupyPortsInARow(count: number): Promise<BusyPorts> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const anchor = await listenOn(0);
    const first = portOf(anchor);
    const taken = new Map<number, Listener>([[0, anchor]]);
    const freeAll = async (): Promise<void> => {
      const listeners = [...taken.values()];
      taken.clear();
      await Promise.all(listeners.map(closeListener));
    };
    try {
      for (let offset = 1; offset < count; offset++) {
        taken.set(offset, await listenOn(first + offset));
      }
    } catch {
      // One of the ports after the first is taken by someone else: try at another place.
      await freeAll();
      continue;
    }
    return {
      first,
      free: async (offset) => {
        const listener = taken.get(offset);
        if (listener === undefined) throw new Error(`Port ${first + offset} is not taken`);
        taken.delete(offset);
        await closeListener(listener);
      },
      freeAll,
    };
  }
  throw new Error(`Found no ${count} free ports in a row`);
}

/** How many ports a starting server tries, beginning with the one it was given. */
const portsTried = 10;

describe("starting the server", () => {
  test("a second start is refused and the server keeps serving", async () => {
    await expect(server.start()).rejects.toThrow("already running");
    await expectServing(server);
  });

  test("a stopped server serves again at the same address once started", async () => {
    const restarted = new PlMcpServer({ port: 0, secret });
    try {
      await restarted.start();
      const url = restarted.url;
      await restarted.stop();
      await expect(send(restarted, rawRequest(eras[0], "tools/list"))).rejects.toThrow();

      await restarted.start();
      expect(restarted.url).toBe(url);
      await expectServing(restarted);
    } finally {
      await restarted.stop();
    }
  });

  test("a busy port moves the server to the next one", async () => {
    const ports = await occupyPortsInARow(2);
    const moved = new PlMcpServer({ port: ports.first, secret });
    try {
      await ports.free(1);
      await moved.start();
      expect(new URL(moved.url).port).toBe(String(ports.first + 1));
      await expectServing(moved);
    } finally {
      await moved.stop();
      await ports.freeAll();
    }
  });

  test("a start that found every port busy can be repeated", async () => {
    const ports = await occupyPortsInARow(portsTried);
    const late = new PlMcpServer({ port: ports.first, secret });
    try {
      await expect(late.start()).rejects.toMatchObject({ code: "EADDRINUSE" });

      await ports.free(portsTried - 1);
      await late.start();
      await expectServing(late);
      await expect(late.stop()).resolves.toBeUndefined();
    } finally {
      await ports.freeAll();
      await late.stop();
    }
  });

  test("a start that found every port busy leaves nothing to stop", async () => {
    const ports = await occupyPortsInARow(portsTried);
    const unstarted = new PlMcpServer({ port: ports.first, secret });
    try {
      await expect(unstarted.start()).rejects.toMatchObject({ code: "EADDRINUSE" });
      await expect(unstarted.stop()).resolves.toBeUndefined();
    } finally {
      await ports.freeAll();
    }
  });
});

describe("stopping the server", () => {
  test.each(eras)("does not wait for a $era request still being answered", async (era) => {
    let reached = (): void => {};
    const toolReached = new Promise<void>((resolve) => {
      reached = resolve;
    });
    const callbacks: PlMcpServerCallbacks = {
      // A tool that never answers, as a wait for a block that never finishes would.
      readAppLog: () => {
        reached();
        return new Promise<string>(() => {});
      },
    };
    const busy = new PlMcpServer({ port: 0, secret, callbacks });
    let client: Client | undefined;
    try {
      await busy.start();
      client = await connect(busy, era);

      const call = client.callTool({ name: "get_app_log", arguments: {} });
      const callFailed = call.then(
        () => false,
        () => true,
      );
      await toolReached;

      await busy.stop();
      expect(await callFailed).toBe(true);
    } finally {
      await client?.close();
      await busy.stop();
    }
  });
});

describe("get_block_info", () => {
  async function callWith(args: Record<string, unknown>): Promise<{
    registries: string[];
    isError: boolean | undefined;
  }> {
    const registries: string[] = [];
    const callbacks: PlMcpServerCallbacks = {
      getBlockInfo: async (registry) => {
        registries.push(registry);
        return { ok: true };
      },
    };
    const withInfo = new PlMcpServer({ port: 0, secret, callbacks });
    let client: Client | undefined;
    try {
      await withInfo.start();
      client = await connect(withInfo, eras[0]);
      const result = await client.callTool({
        name: "get_block_info",
        arguments: { organization: "org", name: "block", version: "1.0.0", ...args },
      });
      return { registries, isError: result.isError as boolean | undefined };
    } finally {
      await client?.close();
      await withInfo.stop();
    }
  }

  test("passes `registryId` to the application as it is", async () => {
    expect(await callWith({ registryId: "central" })).toEqual({
      registries: ["central"],
      isError: undefined,
    });
  });

  test("still takes the deprecated `registryUrl`", async () => {
    expect(await callWith({ registryUrl: "https://registry.test/" })).toEqual({
      registries: ["https://registry.test/"],
      isError: undefined,
    });
  });

  test("`registryId` wins when both are given", async () => {
    expect(await callWith({ registryId: "central", registryUrl: "other" })).toEqual({
      registries: ["central"],
      isError: undefined,
    });
  });

  test("without either it is an error and the application is not asked", async () => {
    expect(await callWith({})).toEqual({ registries: [], isError: true });
  });
});
