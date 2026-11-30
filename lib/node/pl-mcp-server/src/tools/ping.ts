import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolContext } from "./types";
import { hints, textResult } from "./types";

export function registerPingTool(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    "ping",
    {
      title: "Ping",
      annotations: hints.read,
      description:
        "Check that the MCP server responds. Returns `connected`: whether the application is connected to a backend server. Needs no connection.",
    },
    async () => {
      return textResult({ status: "ok", connected: !!ctx.getMl() });
    },
  );
}
