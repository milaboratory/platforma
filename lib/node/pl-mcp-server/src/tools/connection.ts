import { z } from "zod";
import type { Tool } from "./define";
import { defineTool, noInput } from "./define";
import type { ToolContext } from "./types";
import { requireCallback } from "./errors";
import { hints, textResult } from "./types";

export function connectionTools(ctx: ToolContext): Tool[] {
  return [
    defineTool({
      name: "get_connection_status",
      title: "Get Connection Status",
      hints: hints.read,
      description:
        "Get the connection status of the application: whether it is connected to a backend server, and to which address and user.",
      input: noInput,
      handler: async () => {
        if (ctx.callbacks.getConnectionStatus === undefined)
          return textResult({
            connected: ctx.getMl() !== null,
            note:
              "The application running this MCP server does not report its connection: " +
              "`connected` says only whether the server has a backend to work with, and the " +
              "address and user are not known.",
          });
        return textResult(await ctx.callbacks.getConnectionStatus());
      },
    }),
    defineTool({
      name: "list_connections",
      title: "List Saved Connections",
      hints: hints.read,
      description:
        "List the server connections saved in the application. Use one of them with connect_to_server.",
      input: noInput,
      handler: async () => {
        const listConnections = requireCallback(
          ctx.callbacks,
          "listConnections",
          "Listing saved connections",
        );
        return textResult(await listConnections());
      },
    }),
    defineTool({
      name: "connect_to_server",
      title: "Connect to Server",
      hints: { ...hints.idempotent, openWorldHint: true },
      description: "Connect to a Platforma server. Use list_connections to see saved servers.",
      input: z.object({
        addr: z.string().describe("Server address (e.g. https://platforma.example.com:6346)"),
        login: z.string().describe("Username"),
        password: z.string().optional().describe("Password (uses saved token if omitted)"),
      }),
      handler: async ({ addr, login, password }) => {
        const connectToServer = requireCallback(
          ctx.callbacks,
          "connectToServer",
          "Connecting to a server",
        );
        return textResult(await connectToServer(addr, login, password));
      },
    }),
    defineTool({
      name: "disconnect",
      title: "Disconnect",
      hints: hints.idempotent,
      description:
        "Disconnect the application from the current backend server. Nothing on the server is deleted.",
      input: noInput,
      handler: async () => {
        const disconnect = requireCallback(ctx.callbacks, "disconnect", "Disconnecting");
        await disconnect();
        return textResult({ ok: true });
      },
    }),
  ];
}
