import type {
  CallToolResult,
  McpServer,
  ServerContext,
  StandardSchemaV1,
  StandardSchemaWithJSON,
} from "@modelcontextprotocol/server";
import { isPromise } from "es-toolkit";
import { errorMessage, ToolError } from "./errors";
import type { ToolHints } from "./hints";
import { errorResult, refusalResult } from "./results";

/** The schema of a tool's arguments; the SDK checks a call against it before the handler runs. */
export type ToolInput<Args> = StandardSchemaWithJSON<unknown, Args>;

/** The JSON schema of a tool that takes no arguments: the one the SDK lists for such a tool. */
const NO_ARGUMENTS_JSON_SCHEMA = { type: "object", properties: {} };

/** The input of a tool that takes no arguments: whatever it is called with, its handler gets `{}`. */
export const noInput: ToolInput<Record<string, never>> = {
  "~standard": {
    version: 1,
    vendor: "pl-mcp-server",
    validate: () => ({ value: {} }),
    jsonSchema: {
      input: () => NO_ARGUMENTS_JSON_SCHEMA,
      output: () => NO_ARGUMENTS_JSON_SCHEMA,
    },
  },
};

/**
 * What a handler returns: a tool result, which a wait that ran out of time marks `timedOut` (see
 * `timedOutResult`). The mark is for the server's log; the registrar takes it off before the
 * result is sent, the agent reads `timedOut` in the result's text.
 */
export type ToolResult = CallToolResult & { timedOut?: true };

/** What the server knows about a tool besides its schema; the log reads it. */
export type ToolTraits<Args> = {
  /**
   * Whether a call waits for something by design (a block's run, a check of the registries), so
   * that taking long is its job and the log does not report it as slow: always, or for the
   * calls whose arguments ask to wait.
   */
  waits?: boolean | ((args: Args) => boolean);
};

/** Everything a tool is: what the agent sees of it, what the server knows of it, and its handler. */
export type ToolSpec<Args> = {
  name: string;
  title: string;
  description: string;
  hints: ToolHints;
  input: ToolInput<Args>;
  traits?: ToolTraits<Args>;
  /**
   * Runs one call, given its arguments as the input schema made them. A thrown error ends the
   * call with an error result (see {@link thrownResult}).
   */
  handler: (args: Args, call: ServerContext) => Promise<ToolResult>;
};

/** What the registrar reports of the calls of the tools; the server's log. */
export interface CallLog {
  /**
   * Runs one call of `tool` and reports how it went. Returns what `execute` returns and throws
   * what it throws. `waits` says whether the call waits by design ({@link ToolTraits.waits}).
   */
  run<T>(
    tool: string,
    args: unknown,
    execute: () => Promise<T>,
    traits?: { waits?: () => boolean },
  ): Promise<T>;
  /** A call of `tool` was refused before its handler: its arguments did not fit; `message` says how. */
  refused(tool: string, args: unknown, message: string): void;
}

/** A tool ready to be registered with a server. */
export type Tool = {
  readonly name: string;
  /** Registers the tool with `server`; `log`, when given, is told of every call of it. */
  readonly register: (server: McpServer, log?: CallLog) => void;
};

/**
 * Makes a tool. Every tool of the server is made here, so every call of every tool goes the same
 * way: the SDK checks the arguments against `input`; the handler runs inside the log, when there
 * is one; and whatever the handler throws ends the call with an error result built as
 * {@link errorResult} builds one, never with the SDK's bare message.
 */
export function defineTool<Args>(spec: ToolSpec<Args>): Tool {
  const waits = spec.traits?.waits;
  const waitsFor = (args: Args): boolean =>
    typeof waits === "function" ? waits(args) : waits === true;
  // The arguments each call was sent, by the arguments its handler gets.
  const sent = new WeakMap<object, unknown>();
  return {
    name: spec.name,
    register: (server, log) => {
      server.registerTool(
        spec.name,
        {
          title: spec.title,
          description: spec.description,
          annotations: spec.hints,
          inputSchema:
            log === undefined
              ? spec.input
              : reportingArguments(spec.input, sent, (args, message) =>
                  log.refused(spec.name, args, message),
                ),
        },
        async (args, call) => {
          const execute = () => spec.handler(args, call);
          try {
            const result =
              log === undefined
                ? await execute()
                : await log.run(spec.name, sentArguments(sent, args), execute, {
                    waits: () => waitsFor(args),
                  });
            return withoutMarks(result);
          } catch (error: unknown) {
            return thrownResult(error);
          }
        },
      );
    },
  };
}

/** Registers `tools` with `server`; `log`, when given, is told of every call. */
export function registerTools(server: McpServer, tools: readonly Tool[], log?: CallLog): void {
  for (const tool of tools) tool.register(server, log);
}

/**
 * The result a call ends with when its handler threw: of a {@link ToolError}, its refusal, with
 * its code and hint (see `refusalResult`); of any other error, its message with its causes (see
 * {@link errorMessage}) and no code: a failure nobody expected.
 */
function thrownResult(error: unknown) {
  return error instanceof ToolError
    ? refusalResult(error.refusal)
    : errorResult(errorMessage(error));
}

/** `result` as it is sent: without the marks that are for the log. */
function withoutMarks(result: ToolResult): CallToolResult {
  if (result.timedOut === undefined) return result;
  const sent: ToolResult = { ...result };
  delete sent.timedOut;
  return sent;
}

/**
 * `input` as it is, but telling `refused` of every value that does not fit it, with the text the
 * SDK answers such a call with, and keeping in `sent` the value each call was sent, by the value
 * its handler gets (see {@link sentArguments}). The SDK refuses such a call before any handler
 * runs; this is how the registrar learns of it.
 */
function reportingArguments<Args>(
  input: ToolInput<Args>,
  sent: WeakMap<object, unknown>,
  refused: (args: unknown, message: string) => void,
): ToolInput<Args> {
  const standard = input["~standard"];
  const noted = (value: unknown, result: StandardSchemaV1.Result<Args>) => {
    if (result.issues !== undefined) {
      if (result.issues.length > 0) refused(value, result.issues.map(issueText).join(", "));
    } else if (typeof result.value === "object" && result.value !== null)
      sent.set(result.value, value);
    return result;
  };
  return {
    "~standard": {
      ...standard,
      validate: (value, options) => {
        const result = standard.validate(value, options);
        return isPromise(result) ? result.then((r) => noted(value, r)) : noted(value, result);
      },
    },
  };
}

/**
 * The arguments a call was sent, before the input schema filled in its defaults: what the log
 * writes of a call is what the agent asked for. `args` itself when they were not kept.
 */
function sentArguments(sent: WeakMap<object, unknown>, args: unknown): unknown {
  return typeof args === "object" && args !== null && sent.has(args) ? sent.get(args) : args;
}

/** One issue of a refused value, as the SDK writes it: the path to the value, then the message. */
function issueText(issue: StandardSchemaV1.Issue): string {
  const path = (issue.path ?? []).map((key) => String(typeof key === "object" ? key.key : key));
  return path.length === 0 ? issue.message : `${path.join(".")}: ${issue.message}`;
}
