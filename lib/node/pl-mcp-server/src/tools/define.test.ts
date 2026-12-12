import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import { afterEach, describe, expect, test } from "vitest";
import { z } from "zod";
import type { McpInstanceId } from "../instance-id";
import { ServerLog } from "../server-log";
import { recordingLogger } from "../test/recording-logger";
import type { Tool, ToolResult, ToolTraits } from "./define";
import { defineTool, noInput, registerTools } from "./define";
import { ToolError } from "./errors";
import { hints } from "./hints";
import { RESULT_CHAR_LIMIT, textResult, timedOutResult } from "./results";

const instanceId = "mcp-1a2b3c4d" as McpInstanceId;

const clients: Client[] = [];

afterEach(async () => {
  for (const client of clients.splice(0)) await client.close();
});

/** A clock in milliseconds that the test moves by hand. */
type Clock = { ms: number };

/** A client of a server with `tools`, logged on `clock`. */
async function serve(tools: Tool[], clock: Clock = { ms: 0 }) {
  const recorded = recordingLogger();
  const log = new ServerLog({ logger: recorded.logger, instanceId, now: () => clock.ms });
  const server = new McpServer({ name: "test", version: "1.0.0" });
  registerTools(server, tools, log);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test-client", version: "1.0.0" });
  clients.push(client);
  await client.connect(clientSide);
  return { client, ...recorded };
}

/** A tool that takes `{ wait?: boolean }` and answers with what `handler` gives. */
function tool(
  name: string,
  handler: () => Promise<ToolResult>,
  traits?: ToolTraits<{ wait?: boolean }>,
): Tool {
  return defineTool({
    name,
    title: name,
    description: name,
    hints: hints.read,
    input: z.object({ wait: z.boolean().optional() }),
    traits,
    handler,
  });
}

type CallToolResult = Awaited<ReturnType<Client["callTool"]>>;

/** The text of the one text item of a result. */
function onlyText(result: CallToolResult): string {
  const [item, ...rest] = result.content;
  if (item?.type !== "text" || rest.length > 0) throw new Error("Not one text item");
  return item.text;
}

describe("a tool that waits by design", () => {
  test("is not reported as slow; a call that does not wait is", async () => {
    const clock: Clock = { ms: 0 };
    const slow = async () => {
      clock.ms += 60_000;
      return textResult({ ok: true });
    };
    const { client, at } = await serve(
      [
        tool("always_waits", slow, { waits: true }),
        tool("waits_when_asked", slow, { waits: ({ wait }) => wait === true }),
        tool("never_waits", slow),
      ],
      clock,
    );

    await client.callTool({ name: "always_waits", arguments: {} });
    await client.callTool({ name: "waits_when_asked", arguments: { wait: true } });
    await client.callTool({ name: "waits_when_asked", arguments: {} });
    await client.callTool({ name: "never_waits", arguments: {} });

    expect(at("warn")).toEqual([
      expect.stringMatching(/^mcp-call-slow call=mcp-1a2b3c4d#3 tool=waits_when_asked /),
      expect.stringMatching(/^mcp-call-slow call=mcp-1a2b3c4d#4 tool=never_waits /),
    ]);
  });
});

describe("a wait that ran out of time", () => {
  test("reaches the log, and the agent gets the result without the mark", async () => {
    const { client, at } = await serve([
      tool("waits", async () => timedOutResult({ status: "Running" }), { waits: true }),
    ]);

    const result = await client.callTool({ name: "waits", arguments: {} });

    expect(result).not.toHaveProperty("timedOut");
    expect(JSON.parse(onlyText(result))).toEqual({ timedOut: true, status: "Running" });
    expect(at("warn")).toEqual([expect.stringMatching(/^mcp-call-timeout call=\S+ tool=waits /)]);
  });
});

describe("a handler that throws", () => {
  test("ends the call with an error result: the message and its causes", async () => {
    const { client, at } = await serve([
      tool("fails", async () => {
        throw new Error("The block was not added", {
          cause: new Error("transaction failed", { cause: new TypeError("socket hang up") }),
        });
      }),
    ]);

    const result = await client.callTool({ name: "fails", arguments: {} });

    expect(result.isError).toBe(true);
    expect(onlyText(result)).toBe("The block was not added: transaction failed: socket hang up");
    // The log has the error whole, with its stacks.
    expect(at("error")[0]).toMatch(/outcome=thrown [^]*\[cause\]: TypeError: socket hang up/);
  });

  test("with a ToolError gives its hint", async () => {
    const { client } = await serve([
      tool("refuses", async () => {
        throw new ToolError("not-ready", "Nothing to do.", "Call another tool.");
      }),
    ]);

    const result = await client.callTool({ name: "refuses", arguments: {} });

    expect(result.isError).toBe(true);
    expect(onlyText(result)).toBe("[not-ready] Nothing to do.\n\nHint: Call another tool.");
  });

  test("with a long message is cut to the limit of a result", async () => {
    const { client } = await serve([
      tool("fails_long", async () => {
        throw new Error("x".repeat(RESULT_CHAR_LIMIT * 2));
      }),
    ]);

    const result = await client.callTool({ name: "fails_long", arguments: {} });

    expect(onlyText(result).length).toBeLessThanOrEqual(RESULT_CHAR_LIMIT);
    expect(onlyText(result)).toMatch(/… \[cut: \d+ chars in all\]$/);
  });
});

describe("a call whose arguments do not fit", () => {
  test("is refused by the SDK, and the log says so", async () => {
    const { client, lines } = await serve([tool("takes_a_flag", async () => textResult(1))]);

    const result = await client.callTool({ name: "takes_a_flag", arguments: { wait: "yes" } });

    expect(result.isError).toBe(true);
    expect(onlyText(result)).toContain("Input validation error");
    expect(lines).toEqual([
      {
        level: "warn",
        text: 'mcp-call-refused id=mcp-1a2b3c4d tool=takes_a_flag argKeys=wait error="wait: Invalid input: expected boolean, received string"',
      },
    ]);
  });
});

describe("a tool without arguments", () => {
  test("is listed as the SDK lists a tool without a schema, and its handler gets {}", async () => {
    const seen: unknown[] = [];
    const { client } = await serve([
      defineTool({
        name: "no_arguments",
        title: "No arguments",
        description: "Takes nothing.",
        hints: hints.read,
        input: noInput,
        handler: async (args) => {
          seen.push(args);
          return textResult(1);
        },
      }),
    ]);

    const { tools } = await client.listTools();
    await client.callTool({ name: "no_arguments", arguments: { ignored: 1 } });

    expect(tools[0]?.inputSchema).toEqual({ type: "object", properties: {} });
    expect(seen).toEqual([{}]);
  });
});
