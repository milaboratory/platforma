import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterEach, describe, expect, test } from "vitest";
import { z } from "zod";
import type { McpSecret, PlMcpServerCallbacks, PlMcpServerOptions } from "./server";
import { PlMcpServer } from "./server";
import type { RecordingLogger } from "./test/recording-logger";
import { recordingLogger } from "./test/recording-logger";

const secret = "5ec7e75ec7e75ec7e75ec7e75ec7e7aa" as McpSecret;

/** The two ways a client talks to the server; see `server.test.ts`. */
const eras = [
  { era: "modern", mode: { pin: "2026-07-28" } },
  { era: "legacy", mode: "legacy" },
] as const;

type Era = (typeof eras)[number];
type CallToolResult = Awaited<ReturnType<Client["callTool"]>>;

const started: { server: PlMcpServer; clients: Client[] }[] = [];

afterEach(async () => {
  for (const { server, clients } of started.splice(0)) {
    for (const client of clients) await client.close();
    await server.stop();
  }
});

/** A running server with no backend behind it. Stopped after the test, unless it stops it itself. */
async function start(options: Partial<PlMcpServerOptions> = {}) {
  const server = new PlMcpServer({ port: 0, secret, ...options });
  const entry: (typeof started)[number] = { server, clients: [] };
  started.push(entry);
  await server.start();
  const connect = async ({ mode }: Era = eras[0]): Promise<Client> => {
    const client = new Client(
      { name: "test-client", version: "1.0.0" },
      { versionNegotiation: { mode } },
    );
    entry.clients.push(client);
    await client.connect(new StreamableHTTPClientTransport(new URL(server.url)));
    return client;
  };
  return { server, connect };
}

/** A running server that writes to a recording logger. */
async function startLogged(callbacks?: PlMcpServerCallbacks) {
  const recorded: RecordingLogger = recordingLogger();
  return { ...(await start({ logger: recorded.logger, callbacks })), ...recorded };
}

/** The lines about tool calls, without the server's own. */
function callLines(recorded: Pick<RecordingLogger, "lines">) {
  return recorded.lines.filter((line) => line.text.startsWith("mcp-call"));
}

const port = (server: PlMcpServer): string => new URL(server.url).port;

/** The content of a result, as JSON. */
const text = (result: CallToolResult): string => JSON.stringify(result.content);

/** The text of the one text item of a result. */
function onlyText(result: CallToolResult): string {
  const [item, ...rest] = result.content;
  if (item?.type !== "text" || rest.length > 0) throw new Error(`Not one text: ${text(result)}`);
  return item.text;
}

/** Headers of a request the MCP handler refuses and reports: its body is not JSON. */
const notJson = { "Content-Type": "text/plain" };

describe.each(eras)("a tool call of a $era client", (era) => {
  test("that succeeds is written as one info line", async () => {
    const { connect, lines } = await startLogged();
    const client = await connect(era);

    const result = await client.callTool({ name: "ping", arguments: {} });

    await client.close();

    expect(result.isError).not.toBe(true);
    // Nothing but the start of the server and the call: an ordinary session of a client of either
    // era, from connecting to closing, makes the MCP handler report no error.
    expect(lines.slice(1)).toEqual([
      {
        level: "info",
        text: expect.stringMatching(
          /^mcp-call call=mcp-[0-9a-f]{8}#1 tool=ping argsBytes=2 ms=\d+ outcome=ok resultBytes=\d+ inflight=0$/,
        ),
      },
    ]);
  });

  test("that throws is written with the error the client was not shown", async () => {
    const { connect, lines } = await startLogged({
      readAppLog: async () => {
        throw new Error("The log file is locked.");
      },
    });
    const client = await connect(era);

    const result = await client.callTool({ name: "get_app_log", arguments: {} });

    // The client gets the message only.
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: "text", text: "The log file is locked." }]);
    const [info, error, ...rest] = callLines({ lines });
    expect(rest).toEqual([]);
    expect(info).toEqual({
      level: "info",
      text: expect.stringMatching(
        /^mcp-call call=mcp-[0-9a-f]{8}#1 tool=get_app_log argsBytes=\d+ ms=\d+ outcome=thrown resultBytes=0 inflight=0$/,
      ),
    });
    expect(error?.level).toBe("error");
    expect(error?.text).toMatch(
      /^mcp-call-failed call=mcp-[0-9a-f]{8}#1 tool=get_app_log outcome=thrown argKeys="" error="The log file is locked\."\nError: The log file is locked\.\n\s+at /,
    );
  });

  test("that returns a refusal is written as one, with the code and the text of the refusal", async () => {
    const { connect, lines } = await startLogged({ getBlockInfo: async () => ({}) });
    const client = await connect(era);

    // Without `registryId` the tool refuses the call.
    const result = await client.callTool({
      name: "get_block_info",
      arguments: { organization: "o", name: "n", version: "1.0.0" },
    });

    expect(result.isError).toBe(true);
    const { code, message } = z
      .object({ code: z.string(), message: z.string() })
      .parse(result.structuredContent);
    expect(onlyText(result)).toMatch(new RegExp(`^\\[${code}\\] `));
    const [info, warn, ...rest] = callLines({ lines });
    expect(rest).toEqual([]);
    expect(info?.text).toMatch(/ tool=get_block_info argsBytes=\d+ ms=\d+ outcome=refused /);
    expect(warn?.level).toBe("warn");
    const [head, ...details] = (warn?.text ?? "").split("\n");
    expect(head).toMatch(
      new RegExp(
        `^mcp-call-failed call=\\S+ tool=get_block_info outcome=refused code=${code} argKeys=`,
      ),
    );
    expect(details[0]).toBe(message);
  });
});

describe("the arguments of a call", () => {
  const password = "correct-horse-battery-staple";

  test("are written as names and sizes; a password never reaches the log", async () => {
    const seen: (string | undefined)[] = [];
    const { connect, lines, everything } = await startLogged({
      connectToServer: async (_addr, login, given) => {
        seen.push(given);
        throw new Error(`login ${login} with ${given} refused`);
      },
    });
    const client = await connect();

    const result = await client.callTool({
      name: "connect_to_server",
      arguments: { addr: "https://pl.example.org:6345", login: "someone@example.org", password },
    });

    // The handler did get the password; the log did not.
    expect(result.isError).toBe(true);
    expect(seen).toEqual([password]);
    expect(callLines({ lines }).map((line) => line.level)).toEqual(["info", "error"]);
    const written = everything();
    expect(written).not.toContain(password);
    expect(written).toContain("argKeys=addr,login,password");
    expect(written).toContain("login someone@example.org with <secret> refused");
  });
});

describe("the tools of the server", () => {
  /** Arguments that pass a tool's schema where plain values are enough for it. */
  function sampleArguments(schema: {
    properties?: Record<string, unknown>;
    required?: string[];
  }): Record<string, unknown> {
    const samples: Record<string, unknown> = { string: "x", number: 1, integer: 1, boolean: false };
    const typeOf = (property: unknown): unknown =>
      typeof property === "object" && property !== null && "type" in property
        ? property.type
        : undefined;
    /** A plain sample of the property, or of the first plain option of an `anyOf`. */
    const sampleOf = (property: unknown): unknown => {
      const type = typeOf(property);
      if (typeof type === "string" && type in samples) return samples[type];
      const options =
        typeof property === "object" && property !== null && "anyOf" in property
          ? property.anyOf
          : undefined;
      if (!Array.isArray(options)) return {};
      for (const option of options) {
        const optionType = typeOf(option);
        if (typeof optionType === "string" && optionType in samples) return samples[optionType];
      }
      return {};
    };
    const args: Record<string, unknown> = {};
    for (const name of schema.required ?? []) args[name] = sampleOf(schema.properties?.[name]);
    return args;
  }

  test("are all logged: every call that reaches a handler writes its line", async () => {
    const { connect, lines } = await startLogged();
    const client = await connect();
    const { tools } = await client.listTools();

    const reached: string[] = [];
    const refused: string[] = [];
    for (const tool of tools) {
      const result = await client.callTool({
        name: tool.name,
        arguments: sampleArguments(tool.inputSchema),
      });
      if (text(result).includes("Input validation error")) refused.push(tool.name);
      else reached.push(tool.name);
    }

    const logged = callLines({ lines })
      .filter((line) => line.level === "info")
      .map((line) => / tool=(\S+) /.exec(line.text)?.[1]);
    expect(logged).toEqual(reached);
    // Only the tools whose arguments are more than plain values are not reached this way; a pool
    // column id is parsed, and "x" is not one.
    expect(refused).toEqual([
      "add_block",
      "update_block",
      "reorder_blocks",
      "get_block_contract",
      "get_file_handles",
      "get_pool_column",
      "create_table",
    ]);
    expect(reached).toHaveLength(tools.length - 7);
  });

  test("a call refused before its handler writes what did not fit, without the values", async () => {
    const { connect, lines } = await startLogged();
    const client = await connect();

    const result = await client.callTool({
      name: "get_project_overview",
      arguments: { projectId: 5, offset: "secret-offset" },
    });

    expect(text(result)).toContain("Input validation error");
    expect(callLines({ lines })).toEqual([
      {
        level: "warn",
        text: expect.stringMatching(
          /^mcp-call-refused id=mcp-[0-9a-f]{8} tool=get_project_overview argKeys=projectId,offset error="projectId: Invalid input: expected string, received number, offset: [^"]+"$/,
        ),
      },
    ]);
    expect(callLines({ lines })[0]?.text).not.toContain("secret-offset");
  });
});

describe("a call whose handler throws", () => {
  test("ends with an error result that carries the causes of the error", async () => {
    const { connect } = await startLogged({
      connectToServer: async () => {
        throw new Error("login refused", { cause: new Error("certificate expired") });
      },
    });
    const client = await connect();

    const result = await client.callTool({
      name: "connect_to_server",
      arguments: { addr: "https://pl.example.org:6345", login: "someone" },
    });

    expect(result.isError).toBe(true);
    expect(onlyText(result)).toBe("login refused: certificate expired");
  });
});

describe("a tool that needs what the application did not give", () => {
  test.each([
    { name: "list_connections", arguments: {}, feature: "Listing saved connections" },
    {
      name: "connect_to_server",
      arguments: { addr: "https://pl.example.org:6345", login: "someone" },
      feature: "Connecting to a server",
    },
    { name: "disconnect", arguments: {}, feature: "Disconnecting" },
    { name: "get_app_log", arguments: {}, feature: "Reading the application log" },
    { name: "list_available_blocks", arguments: {}, feature: "Block listing" },
    {
      name: "get_block_info",
      arguments: { registryId: "r", organization: "o", name: "n", version: "1.0.0" },
      feature: "Block info",
    },
    {
      name: "select_block",
      arguments: { projectId: "p-1", blockId: "b-1" },
      feature: "Showing a block",
    },
    {
      name: "create_project_from_template",
      arguments: { templateId: "t-1" },
      feature: "Creating a project from a template",
    },
  ])("$name says it is not available in this host", async (call) => {
    const { connect } = await start();
    const client = await connect();

    const result = await client.callTool(call);

    expect(result.isError).toBe(true);
    expect(onlyText(result)).toMatch(/^\[not-available\] /);
    expect(onlyText(result)).toContain(
      `${call.feature} is not available in this host: the application running this MCP ` +
        "server does not provide it.",
    );
  });

  test("is logged as a refusal, not as a crash", async () => {
    const { connect, lines } = await startLogged();
    const client = await connect();

    await client.callTool({ name: "get_app_log", arguments: {} });

    expect(callLines({ lines })).toEqual([
      {
        level: "info",
        text: expect.stringMatching(/^mcp-call call=\S+ tool=get_app_log .* outcome=refused /),
      },
      {
        level: "warn",
        text: expect.stringMatching(
          /^mcp-call-failed call=\S+ tool=get_app_log outcome=refused code=not-available argKeys=\S* error="Reading the application log is not available in this host: [^"]+"\nReading the application log is not available in this host: [^\n]+$/,
        ),
      },
    ]);
  });

  test("get_connection_status says what the server itself knows", async () => {
    const { connect } = await start();
    const client = await connect();

    const result = await client.callTool({ name: "get_connection_status", arguments: {} });

    expect(result.isError).not.toBe(true);
    expect(JSON.parse(onlyText(result))).toEqual({
      connected: false,
      note: expect.stringContaining("the address and user are not known"),
    });
  });
});

describe("calls of one server", () => {
  test("share one counter and one instance id, across clients and requests", async () => {
    const { connect, lines } = await startLogged();
    const [modern, legacy] = await Promise.all(eras.map((era) => connect(era)));

    await modern?.callTool({ name: "ping", arguments: {} });
    await legacy?.callTool({ name: "ping", arguments: {} });
    await modern?.callTool({ name: "ping", arguments: {} });

    const ids = callLines({ lines }).map((line) => /call=(mcp-[0-9a-f]{8})#(\d+) /.exec(line.text));
    expect(ids.map((id) => id?.[2])).toEqual(["1", "2", "3"]);
    expect(new Set(ids.map((id) => id?.[1])).size).toBe(1);
  });

  test("served at the same time say how many were in flight", async () => {
    const release: (() => void)[] = [];
    const { promise: held, resolve: allHeld } = Promise.withResolvers<void>();
    const { connect, lines } = await startLogged({
      // Holds every call of `get_connection_status` until the test lets it go; the third one
      // to arrive tells the test that all are held.
      getConnectionStatus: () =>
        new Promise((resolve) => {
          release.push(() => resolve({ connected: false }));
          if (release.length === 3) allHeld();
        }),
    });
    const client = await connect();

    const calls = [1, 2, 3].map(() =>
      client.callTool({ name: "get_connection_status", arguments: {} }),
    );
    await held;
    for (const letGo of release) letGo();
    await Promise.all(calls);

    const inFlight = callLines({ lines }).map((line) => / inflight=(\d+)/.exec(line.text)?.[1]);
    expect(inFlight.toSorted()).toEqual(["0", "1", "2"]);
  });
});

describe("a logger that throws", () => {
  test("changes no answer of the server", async () => {
    const fail = () => {
      throw new Error("the log file is gone");
    };
    const { connect: connectBroken } = await start({
      logger: { info: fail, warn: fail, error: fail },
    });
    const { connect: connectSilent } = await start();
    const broken = await connectBroken();
    const silent = await connectSilent();

    for (const call of [
      { name: "ping", arguments: {} },
      { name: "get_app_log", arguments: {} },
      { name: "get_project_overview", arguments: { projectId: "p-1" } },
      { name: "get_project_overview", arguments: { projectId: 5 } },
    ]) {
      const answer = await broken.callTool(call);
      expect(answer).toEqual(await silent.callTool(call));
      expect(answer.content).not.toEqual([]);
    }
    expect((await broken.listTools()).tools).toEqual((await silent.listTools()).tools);
  });
});

describe("a server given no logger", () => {
  test("answers the same as one that logs", async () => {
    const logged = await startLogged();
    const { connect } = await start();
    const withLog = await logged.connect();
    const without = await connect();

    for (const call of [
      { name: "ping", arguments: {} },
      { name: "get_app_log", arguments: {} },
      { name: "get_project_overview", arguments: { projectId: "p-1" } },
    ])
      expect(await without.callTool(call)).toEqual(await withLog.callTool(call));
    expect(callLines(logged)).toHaveLength(5);
  });
});

describe("the server's own lines", () => {
  test("say when it started and stopped, with the port and without the secret", async () => {
    const { server, connect, lines } = await startLogged();
    const listeningOn = port(server);
    const client = await connect();
    await client.callTool({ name: "ping", arguments: {} });
    await client.close();
    await server.stop();

    expect(lines[0]).toEqual({
      level: "info",
      text: expect.stringMatching(
        new RegExp(
          `^mcp-server-start id=mcp-[0-9a-f]{8} port=${listeningOn} ` +
            `url="http://127\\.0\\.0\\.1:${listeningOn}/<secret>/mcp" version=\\d+\\.\\d+\\.\\d+$`,
        ),
      ),
    });
    expect(lines.at(-1)).toEqual({
      level: "info",
      text: expect.stringMatching(
        new RegExp(`^mcp-server-stop id=mcp-[0-9a-f]{8} port=${listeningOn} calls=1 inflight=0$`),
      ),
    });
  });

  test("never hold the secret, whatever was asked of the server", async () => {
    const { server, connect, lines, everything } = await startLogged();
    const client = await connect();

    await client.callTool({ name: "ping", arguments: {} });
    await client.callTool({ name: "get_project_overview", arguments: { projectId: secret } });
    await client.callTool({ name: "get_app_log", arguments: {} });
    await fetch(server.url, { method: "POST", headers: notJson, body: "ping" });
    await fetch(server.url, { method: "GET" });
    await client.close();
    await server.stop();

    expect(lines.length).toBeGreaterThanOrEqual(7);
    expect(server.url).toContain(secret);
    expect(everything()).not.toContain(secret);
  });
});

describe("a failure outside a tool handler", () => {
  test("that the MCP handler reports reaches the logger", async () => {
    const { server, at } = await startLogged();

    const answer = await fetch(server.url, { method: "POST", headers: notJson, body: "ping" });

    expect(answer.status).toBe(415);
    expect(at("error")).toEqual([
      expect.stringMatching(
        /^mcp-sdk-error id=mcp-[0-9a-f]{8} error="Unsupported Media Type: [^"]+"\nError: Unsupported Media Type: .*\n\s+at /,
      ),
    ]);
  });
});
