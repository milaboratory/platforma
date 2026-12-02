import type { MiLogger } from "@milaboratories/helpers";
import type { ProjectId } from "@milaboratories/pl-model-common";
import { normalize, resolve } from "node:path";
import type { McpInstanceId } from "./server";
import type { ToolRegistrar } from "./tools/types";
import { isTimedOutResult, transformFailureClass } from "./tools/types";

/**
 * A call taking longer than this many milliseconds is reported as slow, unless it was asked to
 * wait ({@link waitsByDesign}).
 */
export const SLOW_CALL_MS = 5000;

/**
 * Whether a call of `tool` with `args` was asked to wait, so that taking long is its job and not
 * slowness: `await_block_done` always; `set_block_data` and `set_block_params` unless
 * `wait: false` (they wait by default); `add_block` with `wait: true`.
 */
export function waitsByDesign(tool: string, args: unknown): boolean {
  const wait = typeof args === "object" && args !== null && "wait" in args ? args.wait : undefined;
  switch (tool) {
    case "await_block_done":
      return true;
    case "set_block_data":
    case "set_block_params":
      return wait !== false;
    case "add_block":
      return wait === true;
    default:
      return false;
  }
}

/** Longest id written to a line; a longer one is cut, so that a line stays a line. */
const MAX_ID_LENGTH = 200;

/** Longest error summary written to the first line of a failure; the whole text follows it. */
const MAX_SUMMARY_LENGTH = 300;

/** How many errors of a `cause` chain are written. */
const MAX_CAUSE_DEPTH = 10;

/** Top-level arguments that are written as they are, in their own fields: ids the log needs. */
const ID_ARGUMENTS: ReadonlySet<string> = new Set(["projectId", "blockId"]);

/**
 * Top-level arguments that hold code. Besides the whole value, every name and string literal in the
 * code is removed from a line: an error quotes the part of the code that failed, not all of it.
 */
const CODE_ARGUMENTS: ReadonlySet<string> = new Set(["transform", "code"]);

/** Shortest string removed from a line; a shorter one would hit ordinary words and says little. */
const MIN_REDACTED_LENGTH = 3;

/** Words of JavaScript itself, left in a line even when the code of an argument uses them. */
const JS_WORDS: ReadonlySet<string> = new Set(
  (
    "async await break case catch class const continue debugger default delete else export " +
    "extends false finally for function import instanceof let new null return static super " +
    "switch this throw true try typeof undefined var void while with yield"
  ).split(" "),
);

/** What replaces an argument value in a line. */
const ARG_MARK = "<arg>";

/** What replaces a secret in a line. */
const SECRET_MARK = "<secret>";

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
   * The arguments, as the handler got them. They are not written: they are read only to remove
   * their values from the text of a failure, and only when the call failed.
   */
  args: unknown;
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
 * the top-level arguments and the project and block ids: the texts of errors, which quote what they
 * were given, are written with every argument value replaced by `<arg>`, and the error of a
 * `transform` only by its class. And nothing here throws: a logger that fails, or a value that
 * cannot be measured, costs a line or a field, never the call.
 */
export class ServerLog {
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
    this.secrets = new Redactor(
      (options.secrets ?? []).map((secret): [string, string] => [secret, SECRET_MARK]),
    );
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
        })}\n${this.secrets.redact(describeError(error))}`,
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
        })}\n${this.secrets.redact(describeError(error))}`,
    );
  }

  private begin(tool: string, args: unknown): StartedCall {
    const call: StartedCall = {
      id: `${this.instanceId}#${++this.calls}`,
      args,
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

    if (outcome !== "ok")
      this.write("error", () => {
        // Values are removed from the whole texts, before any is cut: a value cut in two would no
        // longer be found.
        const transformClass = finish.thrown ? undefined : transformFailureClass(finish.result);
        let text: string;
        let message: string;
        if (transformClass !== undefined) {
          // The rest of the error of a transform can hold the data it ran on, such as a thrown
          // value; the class is a word of a fixed set.
          text = `Transform failed: ${transformClass}`;
          message = text;
        } else {
          const redactor = this.redactorOf(call);
          text = redactor.redact(failure ?? "");
          message = finish.thrown ? redactor.redact(errorMessage(finish.error)) : text;
        }
        return `mcp-call-failed ${fields({
          ...subject,
          outcome,
          argKeys: (call.argKeys ?? []).join(","),
          error: summary(message),
        })}\n${text}`;
      });

    if (!finish.thrown && attempt(() => isTimedOutResult(finish.result)) === true)
      this.write("warn", () => `mcp-call-timeout ${fields({ ...subject, ms })}`);

    if (
      ms !== undefined &&
      ms > this.slowCallMs &&
      attempt(() => waitsByDesign(call.tool, call.args)) !== true
    )
      this.write(
        "warn",
        () => `mcp-call-slow ${fields({ ...subject, ms, thresholdMs: this.slowCallMs })}`,
      );
  }

  /** Removes from a text the values of the arguments of `call`, and the secrets. */
  private redactorOf(call: StartedCall): Redactor {
    // A secret that is also an argument value is written as a secret.
    return new Redactor([
      ...this.secrets.entries(),
      ...[...argumentValues(call.args)].map((value): [string, string] => [value, ARG_MARK]),
    ]);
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
      if (isThenable(returned)) void returned.then(undefined, () => {});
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

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    "then" in value &&
    typeof value.then === "function"
  );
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

/**
 * Size of what a tool result carries to the agent: the UTF-8 bytes of its texts plus the length of
 * its base64 data (images, audio, binary resources) as sent. It is the size of the content, not of
 * the JSON the result is sent as: the envelope, the escaping and `structuredContent` are not
 * counted, and the result is not serialized again to measure it. `undefined` for a value that is
 * not a tool result.
 */
function contentBytes(result: unknown): number | undefined {
  if (!isRecord(result) || !Array.isArray(result.content)) return undefined;
  const textBytes = (text: string | undefined) =>
    text === undefined ? 0 : Buffer.byteLength(text);
  const dataLength = (data: string | undefined) => data?.length ?? 0;
  let bytes = 0;
  for (const item of result.content) {
    const resource = isRecord(item) ? item.resource : undefined;
    bytes +=
      textBytes(stringProperty(item, "text")) +
      dataLength(stringProperty(item, "data")) +
      textBytes(stringProperty(resource, "text")) +
      dataLength(stringProperty(resource, "blob"));
  }
  return bytes;
}

/**
 * The strings of the arguments of a call that must not reach a line: every string in them, as a
 * key of a nested object or as a value, at any depth; for the arguments that hold code also every
 * name and string literal in it (see {@link CODE_ARGUMENTS}). A string that may be a path also
 * gives the forms a tool may turn it into before an error quotes it (see {@link pathForms}). The
 * top-level `projectId` and `blockId` are left out: they are written as ids. Shorter strings than
 * {@link MIN_REDACTED_LENGTH} are left out too.
 */
function argumentValues(args: unknown): Set<string> {
  const values = new Set<string>();
  const add = (text: string) => {
    if (text.length < MIN_REDACTED_LENGTH) return;
    values.add(text);
    for (const form of pathForms(text)) if (form.length >= MIN_REDACTED_LENGTH) values.add(form);
  };
  const seen = new Set<object>();
  const visit = (value: unknown): void => {
    if (typeof value === "string") return add(value);
    if (typeof value !== "object" || value === null || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (!isRecord(value)) return;
    for (const key of Object.keys(value)) {
      add(key);
      visit(value[key]);
    }
  };
  if (!isRecord(args)) {
    visit(args);
    return values;
  }
  seen.add(args);
  for (const [key, value] of Object.entries(args)) {
    if (ID_ARGUMENTS.has(key) && typeof value === "string") continue;
    visit(value);
    if (CODE_ARGUMENTS.has(key) && typeof value === "string")
      for (const token of codeTokens(value)) add(token);
  }
  return values;
}

/** A separator of a path, of POSIX or of Windows: a string without one is not taken for a path. */
const PATH_SEPARATOR = /[\\/]/;

/**
 * The forms a tool may turn a path argument into before using it: normalized (`a//b/../c` is
 * `a/c`) and resolved against the working directory. An error of the file system quotes the path
 * it was given, not the argument, so these are removed from a line too. Empty for a string with no
 * separator in it.
 */
function pathForms(text: string): string[] {
  if (!PATH_SEPARATOR.test(text)) return [];
  return [normalize(text), resolve(text)].filter((form) => form !== text);
}

/** A name in code: an identifier, a property name. */
const CODE_NAME = /[A-Za-z_$][\w$]*/g;

/** A string literal in code, quoted by any of the three quotes; the text is the first group found. */
const CODE_STRING = /"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g;

/** The names and the texts of the string literals in `code`, but the words of JavaScript itself. */
function codeTokens(code: string): string[] {
  const tokens: string[] = [];
  for (const [name] of code.matchAll(CODE_NAME)) if (!JS_WORDS.has(name)) tokens.push(name);
  for (const match of code.matchAll(CODE_STRING)) {
    const text = match[1] ?? match[2] ?? match[3];
    if (text !== undefined) tokens.push(text);
  }
  return tokens;
}

/** How many first characters of a string {@link Redactor} looks its candidates up by. */
const PREFIX_LENGTH = 3;

/** The first {@link PREFIX_LENGTH} characters of `text` from `at`, as one number. */
function prefixKey(text: string, at: number): number {
  return (
    text.charCodeAt(at) * 0x1_0000_0000 +
    text.charCodeAt(at + 1) * 0x1_0000 +
    text.charCodeAt(at + 2)
  );
}

/**
 * Replaces strings in a text with marks: each occurrence of a string with the mark given for it.
 * The text is read once, from the start; at each place the longest string that starts there is
 * replaced. So a string that contains another is replaced whole, and a mark already put in is
 * never matched again.
 *
 * A call can have thousands of strings and its error a stack of some kilobytes, so the strings are
 * not searched for one by one: at each place of the text only the strings that start with its
 * next {@link PREFIX_LENGTH} characters are tried.
 */
class Redactor {
  /** The strings and their marks, in the order given; a string given twice keeps its first mark. */
  private readonly marks = new Map<string, string>();
  /** The strings of {@link PREFIX_LENGTH} characters or more by their first ones, longest first. */
  private readonly byPrefix = new Map<number, string[]>();
  /** The strings shorter than {@link PREFIX_LENGTH}, longest first: tried at every place. */
  private readonly short: string[] = [];

  constructor(entries: Iterable<readonly [string, string]>) {
    for (const [text, mark] of entries)
      if (text.length > 0 && !this.marks.has(text)) this.marks.set(text, mark);
    for (const text of this.marks.keys()) {
      if (text.length < PREFIX_LENGTH) {
        this.short.push(text);
        continue;
      }
      const prefix = prefixKey(text, 0);
      const bucket = this.byPrefix.get(prefix);
      if (bucket === undefined) this.byPrefix.set(prefix, [text]);
      else bucket.push(text);
    }
    const longestFirst = (a: string, b: string) => b.length - a.length;
    for (const bucket of this.byPrefix.values()) bucket.sort(longestFirst);
    this.short.sort(longestFirst);
  }

  /** The strings and their marks. */
  entries(): [string, string][] {
    return [...this.marks];
  }

  redact(text: string): string;
  redact(text: string | undefined): string | undefined;
  redact(text: string | undefined): string | undefined {
    if (text === undefined || this.marks.size === 0) return text;
    const parts: string[] = [];
    const lastPrefix = text.length - PREFIX_LENGTH;
    let copied = 0;
    let at = 0;
    while (at < text.length) {
      let found: string | undefined;
      const bucket = at <= lastPrefix ? this.byPrefix.get(prefixKey(text, at)) : undefined;
      if (bucket !== undefined)
        for (const candidate of bucket)
          if (text.startsWith(candidate, at)) {
            found = candidate;
            break;
          }
      if (found === undefined)
        for (const candidate of this.short)
          if (text.startsWith(candidate, at)) {
            found = candidate;
            break;
          }
      if (found === undefined) {
        at++;
        continue;
      }
      parts.push(text.slice(copied, at), this.marks.get(found) ?? ARG_MARK);
      at += found.length;
      copied = at;
    }
    if (copied === 0) return text;
    parts.push(text.slice(copied));
    return parts.join("");
  }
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
