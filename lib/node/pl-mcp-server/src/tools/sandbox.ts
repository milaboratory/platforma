import { getQuickJS, type QuickJSHandle, type QuickJSRuntime } from "quickjs-emscripten";

/** The size of the sandbox's memory, in bytes. */
const MEMORY_LIMIT = 1024 * 1024 * 16;

/** Lazily initialized QuickJS runtime shared across evaluations. */
let sharedRuntime: QuickJSRuntime | undefined;

async function getRuntime(): Promise<QuickJSRuntime> {
  if (!sharedRuntime) {
    const quickjs = await getQuickJS();
    sharedRuntime = quickjs.newRuntime();
    sharedRuntime.setMemoryLimit(MEMORY_LIMIT);
    sharedRuntime.setMaxStackSize(1024 * 320);
  }
  return sharedRuntime;
}

/** File name the expression is evaluated under. QuickJS puts it into the syntax errors of the expression's own text. */
const EXPRESSION_FILE = "transform.js";

const SINGLE_EXPRESSION_HINT =
  "A transform is a single expression; to run several statements, wrap them in an immediately invoked function: (() => { ...; return value; })()";

/**
 * The classes of the errors built into the JavaScript of the sandbox. Only these names are used as
 * the class of a failure: code can give an error any name, data included.
 */
const BUILT_IN_ERRORS: ReadonlySet<string> = new Set([
  "Error",
  "AggregateError",
  "EvalError",
  "InternalError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "TypeError",
  "URIError",
]);

/**
 * What kind of failure an error is, in words that hold nothing of the code or its data: the name of
 * a built-in error class, or `Error` for any other name.
 */
export function errorClassOf(name: string): string {
  return BUILT_IN_ERRORS.has(name) ? name : "Error";
}

/** The class of the failure of an evaluation that threw a value that is not an error. */
export const THROWN_VALUE = "Thrown value";

/** The class of the failure of an evaluation that ran out of time. */
export const TIMEOUT = "timeout";

/**
 * Thrown by {@link safeEval} when the evaluation fails. The message is the whole error, for the
 * agent; `errorClass` says only what kind of failure it was, for code that treats one kind apart.
 */
export class SandboxError extends Error {
  /** See {@link errorClassOf}, {@link THROWN_VALUE} and {@link TIMEOUT}. */
  readonly errorClass: string;

  constructor(message: string, errorClass: string) {
    super(message);
    this.name = "SandboxError";
    this.errorClass = errorClass;
  }
}

/** A value thrown inside the sandbox. */
type Thrown = {
  /** `Name: message` of an error, or the thrown value itself when it is not an error. */
  text: string;
  /** See {@link SandboxError.errorClass}. */
  errorClass: string;
  /** For a syntax error: the file whose text failed to parse, as QuickJS names it. */
  syntaxErrorFile?: string;
};

/**
 * Reads a thrown value from what `QuickJSContext.dump` returns for it. An error comes as a plain object
 * `{ name, message, stack }`, a syntax error also carries `fileName` and `lineNumber`: the name of the evaluated file
 * when the code did not parse, `<input>` when `JSON.parse` or `eval` failed at run time. Any other thrown value comes
 * as itself: a primitive, or an object that went through JSON.
 */
function parseThrown(dumped: unknown): Thrown {
  if (typeof dumped === "object" && dumped !== null && "name" in dumped && "message" in dumped) {
    const { name, message } = dumped;
    if (typeof name === "string" && typeof message === "string") {
      // An error with neither a name nor a message still reads as an error.
      const label = name === "" ? "Error" : name;
      const text = message === "" ? label : `${label}: ${message}`;
      const errorClass = errorClassOf(name);
      if (name === "SyntaxError" && "fileName" in dumped && typeof dumped.fileName === "string")
        return { text, errorClass, syntaxErrorFile: dumped.fileName };
      return { text, errorClass };
    }
  }
  const errorClass = THROWN_VALUE;
  if (typeof dumped === "string") return { text: `${THROWN_VALUE}: ${dumped}`, errorClass };
  if (typeof dumped === "object" && dumped !== null) {
    // A thrown promise is dumped as its state, and the settled value can be a bigint.
    const json = JSON.stringify(dumped, (_key, value: unknown) =>
      typeof value === "bigint" ? `${value}n` : value,
    );
    return { text: `${THROWN_VALUE}: ${json}`, errorClass };
  }
  return { text: `${THROWN_VALUE}: ${String(dumped)}`, errorClass };
}

/** The longest an expression may run, in milliseconds, whatever the caller asks for. */
export const MAX_EXPRESSION_TIMEOUT_MS = 10_000;

/**
 * The timeout an evaluation runs under: `requested`, at most {@link MAX_EXPRESSION_TIMEOUT_MS}.
 * The sandbox runs on the server's thread, so a long evaluation holds every other call up.
 */
export function clampExpressionTimeout(requested: number): number {
  if (Number.isNaN(requested)) return MAX_EXPRESSION_TIMEOUT_MS;
  return Math.min(requested, MAX_EXPRESSION_TIMEOUT_MS);
}

/** The words a timeout argument is described with, for every tool that takes one. */
export function expressionTimeoutText(subject: string, defaultMs: number): string {
  return `Timeout in ms for ${subject} (default ${defaultMs}, at most ${MAX_EXPRESSION_TIMEOUT_MS}).`;
}

const OUT_OF_MEMORY_HINT =
  "The values the expression reads do not fit in the sandbox's 16 MB. Read less: name the " +
  "parts you need, e.g. `outputs.<key>?.value` or `data.<key>`, instead of whole values.";

/**
 * A character that can continue a JavaScript identifier (ECMAScript `IdentifierPartChar`): one
 * with the Unicode property ID_Continue, `$`, ZWNJ or ZWJ. `_` is ID_Continue.
 */
const IDENTIFIER_CHAR = /^[\p{ID_Continue}$\u200C\u200D]$/u;

/** A whole JavaScript identifier written without escapes (ECMAScript `IdentifierName`). */
const IDENTIFIER = String.raw`[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*`;

/** The character (a whole code point) that starts at `at` in `text`; `""` at the end. */
function charAt(text: string, at: number): string {
  const code = text.codePointAt(at);
  return code === undefined ? "" : String.fromCodePoint(code);
}

/** The character (a whole code point) that ends right before `at` in `text`; `""` at the start. */
function charBefore(text: string, at: number): string {
  if (at <= 0) return "";
  const low = text.charCodeAt(at - 1);
  const high = at >= 2 ? text.charCodeAt(at - 2) : 0;
  const pair = low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff;
  return text.slice(pair ? at - 2 : at - 1, at);
}

/** Where `name` occurs in `expression` as a whole word. */
function occurrences(expression: string, name: string): number[] {
  const found: number[] = [];
  for (let i = expression.indexOf(name); i !== -1; i = expression.indexOf(name, i + 1)) {
    const before = charBefore(expression, i);
    const after = charAt(expression, i + name.length);
    if (!IDENTIFIER_CHAR.test(before) && !IDENTIFIER_CHAR.test(after)) found.push(i);
  }
  return found;
}

/** `.key`, `?.key`, `["key"]` or `?.["key"]` (with single quotes too), right after a name. */
const STATIC_MEMBER = new RegExp(
  String.raw`^\s*(?:\?\.\s*(${IDENTIFIER})|\.\s*(${IDENTIFIER})|(?:\?\.)?\s*\[\s*(?:"([^"\\]*)"|'([^'\\]*)')\s*\])`,
  "u",
);

/**
 * The keys of `name` the expression reads, when every place it uses `name` reads one key given
 * as it is (`name.key`, `name?.key`, `name["key"]`); `undefined` when any place uses it otherwise
 * (`name`, `name[k]`, `{...name}`, `Object.keys(name)`) or reads a key this cannot be sure of
 * (`name.caf\u00e9`, a key with escapes). A `.name` that is the property of something else is not
 * a use of the variable.
 */
export function staticKeysOf(expression: string, name: string): Set<string> | undefined {
  const keys = new Set<string>();
  for (const at of occurrences(expression, name)) {
    // `x.name` is a property of x; `...name` is a spread of the variable.
    if (expression[at - 1] === "." && expression[at - 2] !== ".") continue;
    const rest = expression.slice(at + name.length);
    const member = STATIC_MEMBER.exec(rest);
    if (member === null) return undefined;
    // A key the pattern ends inside of, such as one with a `\u` escape, is not the key read.
    const next = charAt(rest, member[0].length);
    if (IDENTIFIER_CHAR.test(next) || next === "\\") return undefined;
    keys.add(member[1] ?? member[2] ?? member[3] ?? member[4]);
  }
  return keys;
}

/**
 * What of `context` an evaluation of `expression` needs: the variables whose names occur in it,
 * found by their text, and of the record variables named in `narrow`, only the keys the expression
 * reads when it reads them by name (see {@link staticKeysOf}). A name that occurs only in a string
 * or a comment is still given; it costs memory, not correctness.
 */
export function contextFor(
  expression: string,
  context: Record<string, unknown>,
  narrow: readonly string[] = [],
): Record<string, unknown> {
  const needed: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(context)) {
    if (occurrences(expression, name).length === 0) continue;
    const keys =
      narrow.includes(name) && isPlainRecord(value) ? staticKeysOf(expression, name) : undefined;
    needed[name] =
      keys === undefined || !isPlainRecord(value)
        ? value
        : Object.fromEntries(
            [...keys].filter((k) => Object.hasOwn(value, k)).map((k) => [k, value[k]]),
          );
  }
  return needed;
}

function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Options of {@link safeEval}. */
export type SafeEvalOptions = {
  /**
   * Record variables of the context the expression may get only some keys of: those it reads by
   * name, when it reads them only that way (`outputs.qc?.value`). See {@link contextFor}.
   */
  narrow?: readonly string[];
};

/**
 * Evaluate a JS expression in a QuickJS sandbox.
 * Variables from `context` are injected as globals: only those the expression names (see
 * {@link contextFor}), so a large variable it does not read costs nothing.
 * Data is marshaled via JSON — no access to Node APIs, filesystem, or process.
 *
 * A failed evaluation throws a {@link SandboxError} whose message is the error as QuickJS reports it (`Name: message`),
 * with a hint on writing several statements when the expression does not parse, and one on reading less when the
 * sandbox runs out of memory. An evaluation that runs longer than `timeout` milliseconds (at most
 * {@link MAX_EXPRESSION_TIMEOUT_MS}) throws a {@link SandboxError} saying that it timed out. An expression whose value
 * is `undefined` (or anything else JSON has no form for, such as a function) gives `null`.
 */
export async function safeEval(
  expression: string,
  context: Record<string, unknown>,
  timeout: number,
  options: SafeEvalOptions = {},
): Promise<unknown> {
  const runtime = await getRuntime();
  const limit = clampExpressionTimeout(timeout);

  // Set interrupt handler for timeout. QuickJS reports an interrupted evaluation as `InternalError: interrupted`,
  // so the flag is what tells a timeout from an error of the code itself.
  const deadline = Date.now() + limit;
  let timedOut = false;
  runtime.setInterruptHandler(() => {
    if (Date.now() > deadline) timedOut = true;
    return timedOut;
  });
  const timeoutMessage = `Evaluation timed out after ${limit} ms`;

  const vm = runtime.newContext();

  /** Reads the error of a failed evaluation and releases its handle. `undefined` when the timeout stopped the code. */
  const takeThrown = (error: QuickJSHandle): Thrown | undefined => {
    const dumped: unknown = vm.dump(error);
    // `dump` releases the handle itself when the thrown value is a promise.
    if (error.alive) error.dispose();
    return timedOut ? undefined : parseThrown(dumped);
  };

  try {
    // Inject context variables via JSON
    const needed = contextFor(expression, context, options.narrow);
    const contextJson = JSON.stringify(needed);
    const setup = `const __ctx = JSON.parse(${JSON.stringify(contextJson)});
${Object.keys(needed)
  .map((k) => `const ${k} = __ctx[${JSON.stringify(k)}];`)
  .join("\n")}`;
    const setupResult = vm.evalCode(setup, "setup.js", { type: "global" });
    if (setupResult.error) {
      const thrown = takeThrown(setupResult.error);
      if (!thrown) throw new SandboxError(timeoutMessage, TIMEOUT);
      throw new SandboxError(
        `Context setup failed: ${thrown.text}${isOutOfMemory(thrown) ? `. ${OUT_OF_MEMORY_HINT}` : ""}`,
        thrown.errorClass,
      );
    }
    setupResult.value.dispose();

    // Evaluate the expression. The line break lets it end in a `//` comment.
    const result = vm.evalCode(`JSON.stringify((${expression}\n))`, EXPRESSION_FILE);
    if (result.error) {
      const thrown = takeThrown(result.error);
      if (!thrown) throw new SandboxError(timeoutMessage, TIMEOUT);
      throw new SandboxError(
        thrown.syntaxErrorFile === EXPRESSION_FILE
          ? `${thrown.text}. ${SINGLE_EXPRESSION_HINT}`
          : isOutOfMemory(thrown)
            ? `${thrown.text}. ${OUT_OF_MEMORY_HINT}`
            : thrown.text,
        thrown.errorClass,
      );
    }
    // `JSON.stringify` gives `undefined` for a value JSON has no form for.
    const json = vm.typeof(result.value) === "string" ? vm.getString(result.value) : "null";
    result.value.dispose();
    return JSON.parse(json);
  } finally {
    runtime.setInterruptHandler(() => false);
    vm.dispose();
  }
}

function isOutOfMemory(thrown: Thrown): boolean {
  return /out of memory/i.test(thrown.text);
}
