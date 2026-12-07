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
 * its `cause` chain, joined with `: `. A cause whose text the message already holds adds nothing
 * and is left out; the chain is read to its end, to where it loops or to {@link MAX_LINKS} errors,
 * and cut to {@link MAX_CAUSES} messages. A thrown string is its own message; another thrown value
 * is written as JSON, and so is such a value as a cause.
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

/** Adds `text` to the parts of a message, unless it is empty or the parts already say it. */
function add(parts: string[], text: string): void {
  if (text === "" || parts.some((part) => part.includes(text))) return;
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
 * An error a tool throws to end its call with a message for the agent and a hint of what to do.
 * The registrar turns any thrown error into an error result (see `thrownResult`); this one is the
 * error whose hint it gives.
 */
export class ToolError extends Error {
  override name = "ToolError";

  constructor(
    message: string,
    readonly hint?: string,
  ) {
    super(message);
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
      `${feature} is not available in this host: the application running this MCP server ` +
        "does not provide it.",
      hint,
    );
  return callback;
}
