import type { Tool } from "./define";
import { defineTool, noInput } from "./define";
import type { ToolContext } from "./context";
import { hints } from "./hints";
import { textResult } from "./results";

export function pingTools(ctx: ToolContext): Tool[] {
  return [
    defineTool({
      name: "ping",
      title: "Ping",
      hints: hints.read,
      description:
        "Check that the MCP server responds. Returns `connected`: whether the application is connected to a backend server. Needs no connection.",
      input: noInput,
      handler: async () => {
        return textResult({ status: "ok", connected: !!ctx.getMl() });
      },
    }),
  ];
}
