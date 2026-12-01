import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import type { ToolContext, ToolRegistrar } from "./types";
import { errorResult, hints } from "./types";

export function registerScreenshotTool(server: ToolRegistrar, ctx: ToolContext): void {
  server.registerTool(
    "capture_screenshot",
    {
      title: "Capture Screenshot",
      annotations: hints.additive,
      description:
        "Capture a screenshot of the current application window. Optionally save to a file.",
      inputSchema: z.object({
        savePath: z
          .string()
          .optional()
          .describe(
            "Absolute file path to save the screenshot as PNG. If omitted, returns the image inline only.",
          ),
      }),
    },
    async ({ savePath }) => {
      if (!ctx.callbacks.captureScreenshot) {
        return errorResult(
          "Screenshot capture is not available.",
          "Make sure the MCP server is running inside Platforma Desktop and MCP connected properly. If everything is fine check Electron logs with get_app_log",
        );
      }
      const base64Png = await ctx.callbacks.captureScreenshot();

      if (savePath) {
        const absPath = resolve(savePath);
        try {
          await writeFile(absPath, Buffer.from(base64Png, "base64"), { flag: "wx" });
        } catch (e: unknown) {
          return saveFailedResult(e);
        }
        return {
          content: [
            { type: "image" as const, data: base64Png, mimeType: "image/png" },
            { type: "text" as const, text: `Screenshot saved to ${absPath}` },
          ],
        };
      }

      return {
        content: [{ type: "image" as const, data: base64Png, mimeType: "image/png" }],
      };
    },
  );
}

/**
 * The result of a screenshot that could not be saved. It names the error code of the file system
 * only: the message of the error quotes the path, which may name private data, and the result of a
 * failed call reaches the server's log.
 */
function saveFailedResult(error: unknown) {
  const code = errorCode(error);
  return errorResult(
    `Could not save the screenshot${code === undefined ? "" : ` (${code})`}.`,
    "Check that the folder exists and is writable and that no file exists at the path; the screenshot is not overwritten.",
  );
}

/** What the code of a system error looks like; any other text is not written. */
const ERROR_CODE = /^[A-Z][A-Z0-9_]{0,31}$/;

/** The `code` of a Node.js system error, such as `ENOENT`; `undefined` for any other value. */
function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  return typeof error.code === "string" && ERROR_CODE.test(error.code) ? error.code : undefined;
}
