import type { BlockParamsRefusalCode } from "@milaboratories/pl-middle-layer";
import type { PlMcpServerCallbacks } from "../server";

/**
 * Guards for the errors of the middle layer the tools answer in their own words. They go by the
 * error's name, as the middle layer's `isProjectInUseError` does, not by `instanceof`: the server
 * and the application can each load their own copy of the package that defines an error class.
 */

/** Whether `e` is a `ModelAPIVersionMismatchError` (pl-errors): a block on another block API. */
export function isModelApiVersionMismatchError(e: unknown): e is Error {
  return e instanceof Error && e.name === "ModelAPIVersionMismatchError";
}

/**
 * Whether `e` is a `BlockInitParamsRejectedError` (pl-errors): the block declined its
 * initialization params; `reason` says why, in the block's own words.
 */
export function isBlockInitParamsRejectedError(e: unknown): e is Error & { reason: string } {
  return (
    e instanceof Error &&
    e.name === "BlockInitParamsRejectedError" &&
    "reason" in e &&
    typeof e.reason === "string"
  );
}

/**
 * Whether `e` is an error of the file system (a Node system error, with a string `code`), with one
 * of `codes` when they are given.
 */
export function isFsError(e: unknown, ...codes: string[]): boolean {
  return (
    e instanceof Error &&
    "code" in e &&
    typeof e.code === "string" &&
    (codes.length === 0 || codes.includes(e.code))
  );
}

/**
 * How many messages of a `cause` chain {@link errorMessage} writes at most. A chain longer by two
 * or more keeps its outermost messages and its root cause, and says how many it skipped between
 * them; a chain longer by one is written whole, since its one skipped message would take the place
 * of the note.
 */
const MAX_CAUSES = 6;

/** How many errors of a `cause` chain {@link errorMessage} reads at most. */
const MAX_LINKS = 100;

/**
 * What an error says, for an agent or a log line: its message, then the message of each error of
 * its `cause` chain, joined with `: `. A cause the message before it already says (the same text,
 * or the message ends with `: ` and the cause) adds nothing and is left out; the chain is read to
 * its end, to where it loops or to {@link MAX_LINKS} errors, and cut to {@link MAX_CAUSES}
 * messages. A thrown string is its own message; another thrown value is written as JSON, and so is
 * such a value as a cause.
 *
 * A `ComputableError` whose cause is a string stands for that string: a computable wraps what its
 * body threw, taking the thrown value's message, and the engine throws plain strings, which have
 * none. Such an error is known by its name, as the guards above know the errors of the middle
 * layer. A string cause of any other error is one more link of the chain.
 */
export function errorMessage(error: unknown): string {
  const parts: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (!seen.has(current) && seen.size < MAX_LINKS) {
    seen.add(current);
    if (current instanceof Error) {
      if (current.name === "ComputableError" && typeof current.cause === "string") {
        add(parts, current.cause);
        break;
      }
      add(parts, current.message);
      if (current.cause === undefined || current.cause === null) break;
      current = current.cause;
    } else {
      add(parts, typeof current === "string" ? current : describeValue(current));
      break;
    }
  }
  const skipped = parts.length - MAX_CAUSES;
  if (skipped < 2) return parts.join(": ");
  return [...parts.slice(0, MAX_CAUSES - 1), `[${skipped} more causes]`, ...parts.slice(-1)].join(
    ": ",
  );
}

/**
 * Adds `text` to the parts of a message, unless it is empty or the part before already says it:
 * is the same text, or wraps it as `"<message>: <text>"`.
 */
function add(parts: string[], text: string): void {
  const before = parts.at(-1);
  if (text === "" || before === text || before?.endsWith(`: ${text}`) === true) return;
  parts.push(text);
}

/** A thrown value that is neither an error nor a string, as JSON where it has a JSON form. */
function describeValue(value: unknown): string {
  try {
    const json: string | undefined = JSON.stringify(value);
    if (json !== undefined) return json;
  } catch (error: unknown) {
    // A value JSON cannot write (a cycle, a BigInt) is written as `String` writes it.
    if (!(error instanceof TypeError)) throw error;
  }
  return String(value);
}

/**
 * The kinds of refusal a tool answers with: the stable code an agent (and a test) tells refusals
 * apart by, whatever their words. The codes of the middle layer's refusals of new params
 * (set_block_params) are passed on as they are.
 *
 * Most codes say what in the request cannot be done. A few say only that an operation failed:
 * `read-failed`, `table-build-failed` and `block-pack-unreadable` are given to whatever error a
 * driver, the engine or the block pack reader throws, whose kinds no list closes; the cause is in
 * the message, and it may be no fault of the agent's request. `write-failed` and a template file
 * that cannot be read (`invalid-template`) are given to errors of the file system only.
 */
export type RefusalCode =
  | BlockParamsRefusalCode
  /** The server has no connection to a backend. */
  | "not-connected"
  /** The application running the server does not provide what the tool needs. */
  | "not-available"
  | "project-not-found"
  /** The project is used by another agent or the user; it was not deleted. */
  | "project-in-use"
  | "block-not-found"
  /** What the tool reads is not computed yet (the project overview, a block's outputs). */
  | "not-ready"
  /** The arguments do not fit together, or name nothing to do. */
  | "invalid-arguments"
  /** A `transform` or `update` expression failed. */
  | "expression-failed"
  /** An `update` expression gave no value. */
  | "expression-no-value"
  /** The new data leaves out top-level keys of the current data not named in `removeKeys`. */
  | "data-drops-keys"
  | "plugin-not-found"
  /** Import handles the new data adds do not check out. */
  | "invalid-import-handles"
  /** The block is on block API 1. */
  | "unsupported-block-api"
  /** The block cannot run: its readiness has blockers. */
  | "block-cannot-run"
  /** A block kind reference names no block of the registry. */
  | "kind-not-resolved"
  /** A registry did not answer; this says nothing of what was asked for. */
  | "registry-unreadable"
  /** The block pack could not be read, for whatever reason; the message gives the cause. */
  | "block-pack-unreadable"
  /** The application's check of the registries for updates has not finished. */
  | "update-check-pending"
  /** The application's check of the registries for updates failed. */
  | "update-check-failed"
  /** A PFrame or PTable handle the driver does not know (any more). */
  | "stale-handle"
  | "column-not-found"
  | "axis-not-found"
  | "output-not-found"
  /** The block has no outputs, or no log among them. */
  | "no-outputs"
  | "no-logs"
  /** The block has no action context tree. */
  | "no-action-context"
  | "action-context-not-found"
  /**
   * A read of data, files or the result pool failed, for whatever reason the driver gave; the
   * message gives the cause.
   */
  | "read-failed"
  /** A read was stopped: it took too long or the call was cancelled. */
  | "read-stopped"
  | "storage-not-found"
  /** A path that is not absolute, or not a file. */
  | "invalid-path"
  /** A handle the tool does not read. */
  | "invalid-handle"
  | "template-not-found"
  /** A file that is not a template, or that the file system does not let be read. */
  | "invalid-template"
  /** Blocks of a template, or of a project to export, cannot be created or written. */
  | "template-blocks-refused"
  /** The file system did not let a file be written. */
  | "write-failed"
  /** A column selector or anchors the result pool does not accept. */
  | "invalid-selector"
  /** A create_table request that does not describe a table. */
  | "invalid-table-request"
  /** The engine could not build the table, for whatever reason; the message gives the cause. */
  | "table-build-failed"
  /** Columns that cannot be read into a table or a frame. */
  | "columns-unreadable"
  /** The call was cancelled. */
  | "cancelled";

/** A refusal: what a tool answers when it does not do what it was asked, and why. */
export type Refusal = {
  code: RefusalCode;
  /** What was refused and why. */
  message: string;
  /** What the agent can do instead. */
  hint?: string;
};

/** A {@link Refusal}. */
export function refusal(code: RefusalCode, message: string, hint?: string): Refusal {
  return hint === undefined ? { code, message } : { code, message, hint };
}

/**
 * An error a tool throws to end its call with a refusal: a code, a message for the agent and a
 * hint of what to do. The registrar turns any thrown error into an error result (see
 * `thrownResult`); this one is the error it answers as a refusal, with its code.
 */
export class ToolError extends Error {
  override name = "ToolError";

  constructor(
    readonly code: RefusalCode,
    message: string,
    readonly hint?: string,
  ) {
    super(message);
  }

  /** The refusal the error stands for. */
  get refusal(): Refusal {
    return refusal(this.code, this.message, this.hint);
  }
}

/**
 * The callback the application gave the server for `name`. A tool that cannot work without it
 * calls this first: without the callback the call ends with an error saying that `feature` is not
 * available in this host, with `hint` (another way to the same end, when there is one).
 */
export function requireCallback<K extends keyof PlMcpServerCallbacks>(
  callbacks: PlMcpServerCallbacks,
  name: K,
  feature: string,
  hint?: string,
): NonNullable<PlMcpServerCallbacks[K]> {
  const callback = callbacks[name];
  if (callback === undefined || callback === null)
    throw new ToolError(
      "not-available",
      `${feature} is not available in this host: the application running this MCP server ` +
        "does not provide it.",
      hint,
    );
  return callback;
}
