import type { MiLogger } from "@milaboratories/helpers";
import type { ToolRegistrar } from "./tools/types";
import { isTimedOutResult } from "./tools/types";

/**
 * A call taking longer than this many milliseconds is reported as slow, unless its tool is one of
 * {@link WAITING_TOOLS}.
 */
export const SLOW_CALL_MS = 5000;

/** Tools whose job is to wait: a long call of one of these is not reported as slow. */
const WAITING_TOOLS: ReadonlySet<string> = new Set(["await_block_done"]);

/** Longest id written to a line; a longer one is cut, so that a line stays a line. */
const MAX_ID_LENGTH = 200;

/** Longest error summary written to the first line of a failure; the whole text follows it. */
const MAX_SUMMARY_LENGTH = 300;

/** How many errors of a `cause` chain are written. */
const MAX_CAUSE_DEPTH = 10;

/** A value that needs no quotes to stay one `key=value` token. */
const BARE_VALUE = /^[A-Za-z0-9_.:#+\-/@,]+$/;

/** How a tool call ended. */
export type CallOutcome =
  /** The handler returned a result. */
  | "ok"
  /** The handler returned a result with `isError: true`. */
  | "error"
  /** The handler threw. */
  | "thrown";

/** The counters of one backend client, read at a moment. */
export type TxCounters = {
  /** The client the counters belong to: numbers of two clients are not compared. */
  client: object;
  /** Write transactions that failed to commit because of a conflict and were retried, so far. */
  conflicts: number;
};

/** What a {@link ServerLog} is made of. */
export type ServerLogOptions = {
  /** Where the lines go. */
  logger: MiLogger;
  /** Id of the server instance, the first part of every call id: `mcp-<8 hex>`. */
  instanceId: string;
  /** Reads the counters of the connected backend client; `undefined` when there is none. */
  txCounters?: () => TxCounters | undefined;
  /** Strings that must not reach the log. An occurrence in a line is replaced with `<secret>`. */
  secrets?: readonly string[];
  /** See {@link SLOW_CALL_MS}. */
  slowCallMs?: number;
  /** Clock in milliseconds; only differences are used. */
  now?: () => number;
};

/** What is known about a call when it starts. Holds no argument values but the two ids. */
type StartedCall = {
  id: string;
  tool: string;
  /** Other calls that were being served when this one started. */
  inFlight: number;
  startedAt: number | undefined;
  projectId: string | undefined;
  blockId: string | undefined;
  argsBytes: number | undefined;
  argKeys: string[] | undefined;
  tx: TxCounters | undefined;
};

/** How a handler finished. */
type Finish = { thrown: false; result: unknown } | { thrown: true; error: unknown };

/**
 * Writes what the MCP server does to a logger: one line per tool call, more for a call that
 * failed, was slow or ran out of time, and lines for the server's start, stop and the failures
 * that happen outside tool handlers.
 *
 * Two rules hold for everything here. No argument value is ever written, only sizes, the names of
 * the top-level arguments and the project and block ids. And nothing here throws: a logger that
 * fails, or a value that cannot be measured, costs a line or a field, never the call.
 */
export class ServerLog {
  private readonly logger: MiLogger;
  private readonly instanceId: string;
  private readonly txCounters: () => TxCounters | undefined;
  private readonly secrets: readonly string[];
  private readonly slowCallMs: number;
  private readonly now: () => number;

  /** Calls started so far; the number of the last one. */
  private calls = 0;
  /** Calls being served now. */
  private inFlight = 0;

  constructor(options: ServerLogOptions) {
    this.logger = options.logger;
    this.instanceId = options.instanceId;
    this.txCounters = options.txCounters ?? (() => undefined);
    this.secrets = (options.secrets ?? []).filter((secret) => secret.length > 0);
    this.slowCallMs = options.slowCallMs ?? SLOW_CALL_MS;
    this.now = options.now ?? (() => performance.now());
  }

  /**
   * Returns a registrar that registers tools with `target` and logs every call of them.
   *
   * The handler itself is left as given: the logging goes around the function the SDK calls to run
   * the tool (`RegisteredTool.executor`), which receives the arguments after validation. The SDK
   * makes that function anew when a tool's handler or input schema is replaced with
   * `RegisteredTool.update`, which would drop the logging; no tool of this server does that.
   */
  registrar(target: ToolRegistrar): ToolRegistrar {
    return {
      registerTool: (name, config, cb) => {
        const tool = target.registerTool(name, config, cb);
        const execute = tool.executor;
        tool.executor = (args, ctx) => this.run(name, args, () => execute(args, ctx));
        return tool;
      },
    };
  }

  /**
   * Runs one tool call and logs how it went. Returns what `execute` returns and throws what it
   * throws, whatever happens to the logging.
   */
  async run<T>(tool: string, args: unknown, execute: () => Promise<T>): Promise<T> {
    const call = this.begin(tool, args);
    let result: T;
    try {
      result = await execute();
    } catch (error: unknown) {
      this.finish(call, { thrown: true, error });
      throw error;
    }
    this.finish(call, { thrown: false, result });
    return result;
  }

  /** The server listens on `port`. */
  serverStarted(port: number, version: string): void {
    this.write(
      "info",
      () =>
        `mcp-server-start ${fields({
          id: this.instanceId,
          port,
          url: `http://127.0.0.1:${port}/<secret>/mcp`,
          version,
        })}`,
    );
  }

  /** The server no longer listens on `port`. */
  serverStopped(port: number): void {
    this.write(
      "info",
      () =>
        `mcp-server-stop ${fields({
          id: this.instanceId,
          port,
          calls: this.calls,
          inflight: this.inFlight,
        })}`,
    );
  }

  /**
   * An HTTP request failed outside the MCP handler. `status` is what it is answered with, absent
   * when the answer had already begun.
   */
  requestFailed(method: string | undefined, status: number | undefined, error: unknown): void {
    this.write(
      "error",
      () =>
        `mcp-request-failed ${fields({
          id: this.instanceId,
          method,
          status,
          error: summary(errorMessage(error)),
        })}\n${describeError(error)}`,
    );
  }

  /** The MCP handler reported an error that no tool call accounts for. */
  sdkError(error: unknown): void {
    this.write(
      "error",
      () =>
        `mcp-sdk-error ${fields({
          id: this.instanceId,
          error: summary(errorMessage(error)),
        })}\n${describeError(error)}`,
    );
  }

  private begin(tool: string, args: unknown): StartedCall {
    const call: StartedCall = {
      id: `${this.instanceId}#${++this.calls}`,
      tool,
      inFlight: this.inFlight++,
      startedAt: undefined,
      projectId: undefined,
      blockId: undefined,
      argsBytes: undefined,
      argKeys: undefined,
      tx: undefined,
    };
    attempt(() => {
      call.projectId = stringProperty(args, "projectId");
      call.blockId = stringProperty(args, "blockId");
      call.argKeys = isRecord(args) ? Object.keys(args) : [];
      call.argsBytes = jsonBytes(args);
    });
    attempt(() => {
      call.tx = this.txCounters();
    });
    attempt(() => {
      call.startedAt = this.now();
    });
    return call;
  }

  private finish(call: StartedCall, finish: Finish): void {
    this.inFlight--;

    const ms = attempt(() =>
      call.startedAt === undefined ? undefined : Math.round(this.now() - call.startedAt),
    );
    const failure = attempt(() => failureOf(finish));
    const outcome: CallOutcome = finish.thrown ? "thrown" : failure === undefined ? "ok" : "error";
    const subject = {
      call: call.id,
      tool: call.tool,
      project: cut(call.projectId),
      block: cut(call.blockId),
    };

    this.write("info", () => {
      const before = call.tx;
      const after = before === undefined ? undefined : attempt(() => this.txCounters());
      return `mcp-call ${fields({
        ...subject,
        argsBytes: call.argsBytes,
        ms,
        outcome,
        // Nothing was returned by a handler that threw.
        resultBytes: finish.thrown ? 0 : attempt(() => jsonBytes(finish.result)),
        inflight: call.inFlight,
        // Counted on the backend client, so every call in flight at the time gets the same number.
        txConflictsDuring:
          before !== undefined && after !== undefined && before.client === after.client
            ? after.conflicts - before.conflicts
            : undefined,
      })}`;
    });

    if (outcome !== "ok")
      this.write("error", () => {
        const text = failure ?? "";
        return `mcp-call-failed ${fields({
          ...subject,
          outcome,
          argKeys: (call.argKeys ?? []).join(","),
          error: summary(finish.thrown ? errorMessage(finish.error) : text),
        })}\n${text}`;
      });

    if (!finish.thrown && attempt(() => isTimedOutResult(finish.result)) === true)
      this.write("warn", () => `mcp-call-timeout ${fields({ ...subject, ms })}`);

    if (ms !== undefined && ms > this.slowCallMs && !WAITING_TOOLS.has(call.tool))
      this.write(
        "warn",
        () => `mcp-call-slow ${fields({ ...subject, ms, thresholdMs: this.slowCallMs })}`,
      );
  }

  /** Writes one line, built by `line`. Neither building it nor the logger can make this throw. */
  private write(level: "info" | "warn" | "error", line: () => string): void {
    try {
      let text = line();
      for (const secret of this.secrets) text = text.replaceAll(secret, "<secret>");
      this.logger[level](text);
    } catch {
      // A line is lost. The call it describes must not be.
    }
  }
}

/** Runs `fn`; a failure gives `undefined`. For the measurements a line can do without. */
function attempt<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringProperty(value: unknown, key: string): string | undefined {
  if (!isRecord(value)) return undefined;
  const property = value[key];
  return typeof property === "string" ? property : undefined;
}

/** Size of `value` written as JSON, in bytes of UTF-8; 0 for a value JSON has no form for. */
function jsonBytes(value: unknown): number {
  const json: string | undefined = JSON.stringify(value);
  return json === undefined ? 0 : Buffer.byteLength(json);
}

function cut(id: string | undefined): string | undefined {
  if (id === undefined || id.length <= MAX_ID_LENGTH) return id;
  return `${id.slice(0, MAX_ID_LENGTH)}…`;
}

/** The first line of `text`, cut to a length that fits the first line of a log entry. */
function summary(text: string): string {
  const firstLine = text.split("\n", 1)[0] ?? "";
  return firstLine.length <= MAX_SUMMARY_LENGTH
    ? firstLine
    : `${firstLine.slice(0, MAX_SUMMARY_LENGTH)}…`;
}

/**
 * Writes fields as `key=value` separated by spaces, in the order given, leaving out the undefined
 * ones. A value with a space, a quote or anything else outside {@link BARE_VALUE} is written as a
 * JSON string, so a line never breaks and a field never runs into the next one.
 */
export function fields(values: Record<string, string | number | undefined>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue;
    const text = String(value);
    parts.push(`${key}=${BARE_VALUE.test(text) ? text : JSON.stringify(text)}`);
  }
  return parts.join(" ");
}

/**
 * The text of a failed call: of a thrown error, the error with its causes; of a result with
 * `isError: true`, its text as the handler wrote it. `undefined` for a call that succeeded.
 */
function failureOf(finish: Finish): string | undefined {
  if (finish.thrown) return describeError(finish.error);
  const result = finish.result;
  if (!isRecord(result) || result.isError !== true) return undefined;
  const content = Array.isArray(result.content) ? result.content : [];
  return content
    .map((item: unknown) => stringProperty(item, "text"))
    .filter((text) => text !== undefined)
    .join("\n");
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : describeValue(error);
}

function describeValue(value: unknown): string {
  return attempt(() => JSON.stringify(value)) ?? String(value);
}

/**
 * Writes an error with everything a reader needs to find where it came from: the name, the message
 * and the stack of the error and of every error in its `cause` chain.
 */
export function describeError(error: unknown): string {
  const parts: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  for (let depth = 0; current !== undefined && current !== null; depth++) {
    const prefix = depth === 0 ? "" : "Caused by: ";
    if (seen.has(current) || depth >= MAX_CAUSE_DEPTH) {
      parts.push(`${prefix}(the rest of the cause chain is left out)`);
      break;
    }
    seen.add(current);
    parts.push(prefix + describeOne(current));
    current = current instanceof Error ? current.cause : undefined;
  }
  return parts.length > 0 ? parts.join("\n") : String(error);
}

function describeOne(error: unknown): string {
  if (!(error instanceof Error)) return typeof error === "string" ? error : describeValue(error);
  const head = `${error.name}: ${error.message}`;
  const stack = error.stack;
  if (stack === undefined || stack === "") return head;
  // The stack of an error starts with its name and message, unless either was changed later.
  return stack.includes(error.message) ? stack : `${head}\n${stack}`;
}
