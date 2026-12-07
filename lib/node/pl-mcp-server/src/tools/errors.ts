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
 * How many messages of a `cause` chain {@link errorMessage} writes at most. A longer chain keeps its
 * outermost messages and its root cause, and says how many it skipped between them.
 */
const MAX_CAUSES = 6;

/**
 * What an error says, for an agent or a log line: its message, then the message of each error of
 * its `cause` chain, joined with `: `. A cause whose text the message already holds adds nothing
 * and is left out; the chain is read to its end or to where it loops, and cut to
 * {@link MAX_CAUSES} messages. A thrown string is its own message; another thrown value is written
 * as JSON, and so is such a value as a cause.
 *
 * A `ComputableError` whose cause is a string stands for that string: a computable wraps what its
 * body threw, taking the thrown value's message, and the engine throws plain strings, which have
 * none. A string cause of any other error is one more link of the chain.
 */
export function errorMessage(error: unknown): string {
  const parts: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (!seen.has(current)) {
    seen.add(current);
    if (current instanceof Error) {
      if (isComputableErrorOfString(current)) {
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
  return cutChain(parts).join(": ");
}

/**
 * Whether `e` is a computable's error over a thrown string. Known by its name, as the guards above
 * know the errors of the middle layer.
 */
function isComputableErrorOfString(e: Error): e is Error & { cause: string } {
  return e.name === "ComputableError" && typeof e.cause === "string";
}

/**
 * `parts` cut to {@link MAX_CAUSES}: the outermost ones and the root cause, with a note of how
 * many were skipped between them.
 */
function cutChain(parts: string[]): string[] {
  if (parts.length <= MAX_CAUSES) return parts;
  const skipped = parts.length - MAX_CAUSES;
  return [
    ...parts.slice(0, MAX_CAUSES - 1),
    `[${skipped} more cause${skipped === 1 ? "" : "s"}]`,
    ...parts.slice(-1),
  ];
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
