import { expect, test, vi } from "vitest";
import type { McpSecret } from "./server";
import { PlMcpServer } from "./server";
import { recordingLogger } from "./test/recording-logger";

// The part of the server that turns an HTTP request into an MCP exchange, made to fail the way
// nothing in the server's own code does: outside the MCP handler, which reports its own failures.
vi.mock("@modelcontextprotocol/node", () => ({
  toNodeHandler: () => async () => {
    throw new Error("Cannot read the request", { cause: new Error("socket closed") });
  },
}));

const secret = "5ec7e75ec7e75ec7e75ec7e75ec7e7aa" as McpSecret;

test("a request that fails outside the MCP handler is answered 500 and written to the log", async () => {
  const { logger, lines, everything } = recordingLogger();
  const server = new PlMcpServer({ port: 0, secret, logger });
  await server.start();
  try {
    const answer = await fetch(server.url, { method: "POST", body: "{}" });

    expect(answer.status).toBe(500);
    expect(await answer.json()).toEqual({ error: "Internal Server Error" });
    expect(lines.filter((line) => line.level === "error")).toEqual([
      {
        level: "error",
        text: expect.stringMatching(
          /^mcp-request-failed id=mcp-[0-9a-f]{8} method=POST status=500 error="Cannot read the request: socket closed"\nError: Cannot read the request\n\s+at [^]*\n\s+\[cause\]: Error: socket closed\n\s+at /,
        ),
      },
    ]);
    expect(everything()).not.toContain(secret);
  } finally {
    await server.stop();
  }
});

test("without a logger the same request is answered 500 all the same", async () => {
  const server = new PlMcpServer({ port: 0, secret });
  await server.start();
  try {
    const answer = await fetch(server.url, { method: "POST", body: "{}" });

    expect(answer.status).toBe(500);
  } finally {
    await server.stop();
  }
});
