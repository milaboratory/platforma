import { isPlainObject, type MiLogger } from "@milaboratories/helpers";
import type { ProjectId } from "@milaboratories/pl-model-common";
import { inspect } from "node:util";
import { isPromise } from "es-toolkit";
import type { McpInstanceId } from "./instance-id";
import type { CallLog } from "./tools/define";
import { errorMessage, ToolError } from "./tools/errors";
import { refusalResult } from "./tools/results";

/**
 * A call taking longer than this many milliseconds is reported as slow, unless it waits by design
 * (the `waits` trait of its tool).
 */
export const SLOW_CALL_MS = 5000;

/** Longest id written to a line; a longer one is cut, so that a line stays a line. */
const MAX_ID_LENGTH = 200;

/** Longest error summary written to the first line of a failure; the whole text follows it. */
const MAX_SUMMARY_LENGTH = 300;

/**
 * How deep an error is written: each error of a `cause` chain is one level, and so is each nested
 * object in a property of an error. What lies deeper is written as its class only (`[Error]`).
 */
const MAX_ERROR_DEPTH = 6;

/**
 * Top-level arguments whose values are secrets, by key name: their values are removed from the
 * text of a failure like the secret of the server. `password` (of `connect_to_server`) is the one
 * such argument a tool has now; the others are the names a credential would get. Block data is not
 * searched: like the rest of the application's log, this one may quote it.
 */
const SECRET_ARGUMENTS: ReadonlySet<string> = new Set(["password", "token", "secret", "apiKey"]);

/** What replaces a secret in a line. */
const SECRET_MARK = "<secret>";

/** A value that needs no quotes to stay one `key=value` token. */
const BARE_VALUE = /^[A-Za-z0-9_.:#+\-/@,]+$/;

/** How a tool call ended. */
export type CallOutcome =
  /** The handler returned a result. */
  | "ok"
  /** The handler returned a result with `isError: true` that is no refusal. */
  | "error"
  /**
   * The handler refused the call: it threw a `ToolError`, or returned a refusal (see
   * `refusalResult`). An expected refusal, with a code, a message and a hint for the agent.
   */
  | "refused"
  /** The handler threw anything else. */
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
  instanceId: McpInstanceId;
  /** Reads the counters of the connected backend client; `undefined` when there is none. */
  txCounters?: () => TxCounters | undefined;
  /** Strings that must not reach the log. An occurrence in a line is replaced with `<secret>`. */
  secrets?: readonly string[];
  /** See {@link SLOW_CALL_MS}. */
  slowCallMs?: number;
  /** Clock in milliseconds; only differences are used. */
  now?: () => number;
};

/** What is known about a call when it starts. */
type StartedCall = {
  id: string;
  /**
   * The arguments, as the handler got them. They are not written: they are read only to find the
   * values of secret arguments (see {@link SECRET_ARGUMENTS}) when the call failed.
   */
  args: unknown;
  tool: string;
  /** Whether the call waits by design, so that taking long is not slowness. */
  waits: (() => boolean) | undefined;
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
 * Two rules hold for everything here. No secret is ever written: neither the secret of the server
 * nor the value of a secret argument (see {@link SECRET_ARGUMENTS}); each is replaced with
 * `<secret>`. The line of a call holds of its arguments only sizes, the names of the top-level
 * ones and the project and block ids; the line of a failure holds the error as it is, which can
 * quote other arguments and data, as the rest of the application's log does. And nothing here
 * throws: a logger that fails, or a value that cannot be measured, costs a line or a field, never
 * the call.
 */
export class ServerLog implements CallLog {
  private readonly logger: MiLogger;
  private readonly instanceId: McpInstanceId;
  private readonly txCounters: () => TxCounters | undefined;
  /** Removes the secrets from a text; for the lines and fields that are not about a call's arguments. */
  private readonly secrets: Redactor;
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
    this.secrets = new Redactor(options.secrets ?? []);
    this.slowCallMs = options.slowCallMs ?? SLOW_CALL_MS;
    this.now = options.now ?? (() => performance.now());
  }

  /**
   * Runs one call and logs how it went. Returns what `execute` returns and throws what it throws,
   * whatever happens to the logging. `waits` tells whether the call waits by design: such a call
   * is not reported as slow.
   */
  async run<T>(
    tool: string,
    args: unknown,
    execute: () => Promise<T>,
    traits: { waits?: () => boolean } = {},
  ): Promise<T> {
    const call = this.begin(tool, args, traits.waits);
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

  /**
   * A call the SDK refused before its handler: its arguments do not fit the tool's input. Written
   * with the names of the arguments and what did not fit; the values of secret arguments are
   * removed from that text.
   */
  refused(tool: string, args: unknown, message: string): void {
    this.write("warn", () => {
      const secrets = this.secrets.with(secretArgumentValues(args));
      return `mcp-call-refused ${fields({
        id: this.instanceId,
        tool,
        project: cut(secrets.redact(stringProperty(args, "projectId"))),
        block: cut(secrets.redact(stringProperty(args, "blockId"))),
        argKeys: (isPlainObject(args) ? Object.keys(args) : []).join(","),
        error: summary(secrets.redact(message)),
      })}`;
    });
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

  /** The server gave back its hold on a project it had kept loaded between calls. */
  projectReleased(projectId: ProjectId, reason: string): void {
    this.write(
      "info",
      () => `mcp-project-release ${fields({ id: this.instanceId, project: projectId, reason })}`,
    );
  }

  /**
   * The server kept its hold on a project past the idle time: the project has `pending` pieces of
   * work that need it loaded (`reason`: `imports`, files still uploading).
   */
  projectKept(projectId: ProjectId, reason: string, pending: number): void {
    this.write(
      "info",
      () =>
        `mcp-project-keep ${fields({ id: this.instanceId, project: projectId, reason, pending })}`,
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
          error: summary(this.secrets.redact(errorMessage(error))),
        })}\n${this.secrets.redact(errorText(error))}`,
    );
  }

  /** The MCP handler reported an error that no tool call accounts for. */
  sdkError(error: unknown): void {
    this.write(
      "error",
      () =>
        `mcp-sdk-error ${fields({
          id: this.instanceId,
          error: summary(this.secrets.redact(errorMessage(error))),
        })}\n${this.secrets.redact(errorText(error))}`,
    );
  }

  private begin(tool: string, args: unknown, waits: (() => boolean) | undefined): StartedCall {
    const call: StartedCall = {
      id: `${this.instanceId}#${++this.calls}`,
      args,
      tool,
      waits,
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
      call.argKeys = isPlainObject(args) ? Object.keys(args) : [];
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
    const refusal = attempt(() => refusalOf(finish));
    const failure = refusal === undefined ? attempt(() => failureOf(finish)) : undefined;
    const outcome: CallOutcome =
      refusal !== undefined
        ? "refused"
        : finish.thrown
          ? "thrown"
          : failure === undefined
            ? "ok"
            : "error";
    // A secret is removed before an id is cut, so that no part of it is left.
    const subject = {
      call: call.id,
      tool: call.tool,
      project: attempt(() => cut(this.secrets.redact(call.projectId))),
      block: attempt(() => cut(this.secrets.redact(call.blockId))),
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
        resultBytes: finish.thrown ? 0 : attempt(() => contentBytes(finish.result)),
        inflight: call.inFlight,
        // Counted on the backend client, so every call in flight at the time gets the same number.
        txConflictsDuring:
          before !== undefined && after !== undefined && before.client === after.client
            ? after.conflicts - before.conflicts
            : undefined,
      })}`;
    });

    if (refusal !== undefined)
      // An expected refusal: what the agent was told, without a stack.
      this.write("warn", () => {
        const secrets = this.secrets.with(secretArgumentValues(call.args));
        const message = secrets.redact(refusal.message);
        const hint = secrets.redact(refusal.hint);
        return `mcp-call-failed ${fields({
          ...subject,
          outcome,
          code: refusal.code,
          argKeys: (call.argKeys ?? []).join(","),
          error: summary(message),
        })}\n${message}${hint === undefined ? "" : `\nHint: ${hint}`}`;
      });
    else if (outcome !== "ok")
      this.write("error", () => {
        // Secrets are removed from the whole texts, before any is cut: a secret cut in two would
        // no longer be found.
        const secrets = this.secrets.with(secretArgumentValues(call.args));
        const text = secrets.redact(failure ?? "");
        const message = finish.thrown ? secrets.redact(errorMessage(finish.error)) : text;
        // The summary and the inspected error can both stop before the root cause of a long chain;
        // the whole message of a thrown error holds it, so it goes first unless the text has it.
        const body = finish.thrown && !text.includes(message) ? `${message}\n${text}` : text;
        return `mcp-call-failed ${fields({
          ...subject,
          outcome,
          argKeys: (call.argKeys ?? []).join(","),
          error: summary(message),
        })}\n${body}`;
      });

    if (!finish.thrown && attempt(() => isTimedOut(finish.result)) === true)
      this.write("warn", () => `mcp-call-timeout ${fields({ ...subject, ms })}`);

    if (ms !== undefined && ms > this.slowCallMs && attempt(() => call.waits?.()) !== true)
      this.write(
        "warn",
        () => `mcp-call-slow ${fields({ ...subject, ms, thresholdMs: this.slowCallMs })}`,
      );
  }

  /**
   * Writes one line, built by `line`. Neither building it nor the logger can make this throw, and a
   * logger that returns a promise cannot make it reject unhandled.
   */
  private write(level: "info" | "warn" | "error", line: () => string): void {
    try {
      // The texts in a line were redacted before they were cut; this pass over the whole line is
      // for anything that still holds a secret.
      const returned: unknown = this.logger[level](this.secrets.redact(line()));
      if (isPromise(returned)) void returned.then(undefined, () => {});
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

function stringProperty(value: unknown, key: string): string | undefined {
  if (!isPlainObject(value)) return undefined;
  const property = value[key];
  return typeof property === "string" ? property : undefined;
}

/** Size of `value` written as JSON, in bytes of UTF-8; 0 for a value JSON has no form for. */
function jsonBytes(value: unknown): number {
  const json: string | undefined = JSON.stringify(value);
  return json === undefined ? 0 : Buffer.byteLength(json);
}

/**
 * Size of what a tool result carries to the agent: the UTF-8 bytes of its texts plus the length of
 * its base64 data (images, audio, binary resources) as sent. It is the size of the content, not of
 * the JSON the result is sent as: the envelope, the escaping and `structuredContent` are not
 * counted, and the result is not serialized again to measure it. `undefined` for a value that is
 * not a tool result.
 */
function contentBytes(result: unknown): number | undefined {
  if (!isPlainObject(result) || !Array.isArray(result.content)) return undefined;
  const textBytes = (text: string | undefined) =>
    text === undefined ? 0 : Buffer.byteLength(text);
  const dataLength = (data: string | undefined) => data?.length ?? 0;
  let bytes = 0;
  for (const item of result.content) {
    const resource = isPlainObject(item) ? item.resource : undefined;
    bytes +=
      textBytes(stringProperty(item, "text")) +
      dataLength(stringProperty(item, "data")) +
      textBytes(stringProperty(resource, "text")) +
      dataLength(stringProperty(resource, "blob"));
  }
  return bytes;
}

/** The values of the secret arguments of a call (see {@link SECRET_ARGUMENTS}) that are strings. */
function secretArgumentValues(args: unknown): string[] {
  if (!isPlainObject(args)) return [];
  return Object.entries(args)
    .filter(([key]) => SECRET_ARGUMENTS.has(key))
    .map(([, value]) => value)
    .filter((value) => typeof value === "string");
}

/**
 * Replaces each of a few strings in a text with `<secret>`, the longest first, so a secret that
 * contains another is replaced whole. A secret is also found in the escaped forms it takes in a
 * formatted text: inside a JSON string and inside a string written by `util.inspect` (the
 * properties of an error), where a backslash or a quote is written with a backslash.
 */
class Redactor {
  /** The secrets as given. */
  private readonly given: readonly string[];
  /** Every form of every secret, the longest first. */
  private readonly forms: readonly string[];

  constructor(secrets: Iterable<string>) {
    this.given = [...new Set(secrets)].filter((secret) => secret.length > 0);
    this.forms = [...new Set(this.given.flatMap(escapedForms))].sort((a, b) => b.length - a.length);
  }

  /** A redactor that removes `more` as well. */
  with(more: Iterable<string>): Redactor {
    return new Redactor([...this.given, ...more]);
  }

  redact(text: string): string;
  redact(text: string | undefined): string | undefined;
  redact(text: string | undefined): string | undefined {
    if (text === undefined) return text;
    let redacted = text;
    for (const form of this.forms) redacted = redacted.replaceAll(form, SECRET_MARK);
    return redacted;
  }
}

/** A secret as it is, and as it is written inside a JSON string and by `util.inspect`. */
function escapedForms(secret: string): string[] {
  return [secret, JSON.stringify(secret).slice(1, -1), inspect(secret).slice(1, -1)];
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
 * The text of a failed call: of a thrown error, the error with its causes (see {@link errorText});
 * of a result with `isError: true`, its text as the handler wrote it. `undefined` for a call that
 * succeeded.
 */
function failureOf(finish: Finish): string | undefined {
  if (finish.thrown) return errorText(finish.error);
  const result = finish.result;
  if (!isPlainObject(result) || result.isError !== true) return undefined;
  const content = Array.isArray(result.content) ? result.content : [];
  return content
    .map((item: unknown) => stringProperty(item, "text"))
    .filter((text) => text !== undefined)
    .join("\n");
}

/**
 * The refusal a call ended with, as the agent was told it: of a thrown `ToolError`, the refusal its
 * answer carries (see `refusalResult`: its message and hint, cut at the result limit); of an error
 * result, the refusal it carries in `structuredContent`. `undefined` for any other end.
 */
function refusalOf(finish: Finish): { code: string; message: string; hint?: string } | undefined {
  if (finish.thrown)
    return finish.error instanceof ToolError
      ? refusalResult(finish.error.refusal).structuredContent
      : undefined;
  const result = finish.result;
  if (!isPlainObject(result) || result.isError !== true) return undefined;
  const code = stringProperty(result.structuredContent, "code");
  const message = stringProperty(result.structuredContent, "message");
  if (code === undefined || message === undefined) return undefined;
  return { code, message, hint: stringProperty(result.structuredContent, "hint") };
}

/** Whether a handler's result is marked as a wait that ran out of time (see `ToolResult`). */
function isTimedOut(result: unknown): boolean {
  return isPlainObject(result) && result.timedOut === true;
}

/**
 * Writes an error with everything a reader needs to find where it came from, as Node writes it:
 * the stack of the error, its other properties and every error of its `cause` chain with its
 * stack, up to {@link MAX_ERROR_DEPTH}. A thrown string is written as it is.
 */
function errorText(error: unknown): string {
  if (typeof error === "string") return error;
  return attempt(() => inspect(error, { colors: false, depth: MAX_ERROR_DEPTH })) ?? String(error);
}
