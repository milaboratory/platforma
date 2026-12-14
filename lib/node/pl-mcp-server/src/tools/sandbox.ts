import { getQuickJS, type QuickJSHandle, type QuickJSRuntime } from "quickjs-emscripten";
import { isPlainObject } from "@milaboratories/helpers";
import { z } from "zod";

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

/** How long an expression may run, in milliseconds, when the caller does not say. */
export const DEFAULT_EXPRESSION_TIMEOUT_MS = 5000;

/** The longest an expression may run, in milliseconds, whatever the caller asks for. */
export const MAX_EXPRESSION_TIMEOUT_MS = 10_000;

/**
 * The timeout an evaluation runs under: `requested`, at most {@link MAX_EXPRESSION_TIMEOUT_MS};
 * {@link DEFAULT_EXPRESSION_TIMEOUT_MS} when not given. The sandbox runs on the server's thread, so
 * a long evaluation holds every other call up.
 */
export function clampExpressionTimeout(requested: number | undefined): number {
  if (requested === undefined) return DEFAULT_EXPRESSION_TIMEOUT_MS;
  if (Number.isNaN(requested)) return MAX_EXPRESSION_TIMEOUT_MS;
  return Math.min(requested, MAX_EXPRESSION_TIMEOUT_MS);
}

/**
 * The timeout argument of an expression (`transformTimeout`, `updateTimeout`): how long `subject`
 * may run, a whole number of milliseconds from 1. {@link safeEval} reads it and takes a longer one
 * as {@link MAX_EXPRESSION_TIMEOUT_MS} (see {@link clampExpressionTimeout}); the schema refuses a
 * shorter one, as it refuses a paging limit below its least.
 */
export function expressionTimeoutArg(subject: string) {
  return z
    .number()
    .int()
    .min(1)
    .default(DEFAULT_EXPRESSION_TIMEOUT_MS)
    .describe(
      `Timeout in ms for ${subject} (default ${DEFAULT_EXPRESSION_TIMEOUT_MS}, at most ` +
        `${MAX_EXPRESSION_TIMEOUT_MS}).`,
    );
}

/**
 * The `transform` and `transformTimeout` arguments of a tool that answers with the value of an
 * expression the caller gives, evaluated in the sandbox against what the tool read; `description`
 * says what the expression reads. {@link safeEval} reads the timeout.
 */
export function transformArgs(description: string) {
  return {
    transform: z.string().optional().describe(description),
    transformTimeout: expressionTimeoutArg("the `transform` expression"),
  };
}

const OUT_OF_MEMORY_HINT =
  "The values the expression reads do not fit in the sandbox's 16 MB. Read less: name the " +
  "parts you need, e.g. `outputs.<key>?.value` or `data.<key>`, instead of whole values.";

/**
 * Installs the context in the sandbox as globals that read their value from the host on first
 * use, so a variable the expression does not read is never copied in. A plain-object variable is
 * a Proxy that reads one key at a time: `outputs.qc?.value` copies `qc` only, `Object.keys(outputs)`
 * the keys only, a spread or `JSON.stringify(outputs)` all of it. Values are copied as JSON.
 *
 * Writes behave as on a plain object. A value read once is kept, so a change inside it stays. The
 * first change of the record itself (a key set, added or deleted, or the record frozen) copies
 * every key into the Proxy's target, which from then on is the record. A global can be assigned.
 */
const CONTEXT_SETUP = `(() => {
  const value = globalThis.__plValue, keysOf = globalThis.__plKeys;
  delete globalThis.__plValue;
  delete globalThis.__plKeys;
  const parse = (json) => (json === undefined ? undefined : JSON.parse(json));
  const record = (name) => {
    const cache = new Map();
    let keys;
    // Set by the first change: the target then holds every key and answers for the record.
    let copied = false;
    const keyList = () => (keys ??= JSON.parse(keysOf(name)));
    const own = (k) => !copied && typeof k === "string" && keyList().includes(k);
    const read = (k) => {
      if (!cache.has(k)) cache.set(k, parse(value(name, k)));
      return cache.get(k);
    };
    const copy = (t) => {
      if (copied) return;
      for (const k of keyList())
        Object.defineProperty(t, k, {
          value: read(k), writable: true, enumerable: true, configurable: true,
        });
      copied = true;
    };
    return new Proxy({}, {
      get: (t, k, r) => (own(k) ? read(k) : Reflect.get(t, k, r)),
      has: (t, k) => own(k) || Reflect.has(t, k),
      ownKeys: (t) => (copied ? Reflect.ownKeys(t) : [...keyList()]),
      // An accessor, so that listing the keys (Object.keys) reads no value.
      getOwnPropertyDescriptor: (t, k) =>
        own(k)
          ? { get: () => read(k), enumerable: true, configurable: true }
          : Reflect.getOwnPropertyDescriptor(t, k),
      set: (t, k, v, r) => (copy(t), Reflect.set(t, k, v, r)),
      defineProperty: (t, k, d) => (copy(t), Reflect.defineProperty(t, k, d)),
      deleteProperty: (t, k) => (copy(t), Reflect.deleteProperty(t, k)),
      preventExtensions: (t) => (copy(t), Reflect.preventExtensions(t)),
    });
  };
  for (const [name, isRecord] of JSON.parse(keysOf())) {
    let done = false, v;
    Object.defineProperty(globalThis, name, {
      get: () => {
        if (!done) { v = isRecord ? record(name) : parse(value(name)); done = true; }
        return v;
      },
      set: (next) => { v = next; done = true; },
    });
  }
})()`;

/**
 * Evaluate a JS expression in a QuickJS sandbox.
 * Variables from `context` are globals read from the host when the expression reads them (see
 * {@link CONTEXT_SETUP}), so a large value it does not read costs nothing.
 * Data is marshaled via JSON — no access to Node APIs, filesystem, or process.
 *
 * A failed evaluation throws a {@link SandboxError} whose message is the error as QuickJS reports it (`Name: message`),
 * with a hint on writing several statements when the expression does not parse, and one on reading less when the
 * sandbox runs out of memory. An evaluation that runs longer than `timeout` milliseconds (see
 * {@link clampExpressionTimeout}) throws a {@link SandboxError} saying that it timed out. An expression whose value
 * is `undefined` (or anything else JSON has no form for, such as a function) gives `null`.
 */
export async function safeEval(
  expression: string,
  context: Record<string, unknown>,
  timeout?: number,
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
    const valueOf = vm.newFunction("__plValue", (nameHandle, keyHandle) => {
      const value = context[vm.getString(nameHandle)];
      const json = JSON.stringify(
        keyHandle === undefined || !isPlainObject(value)
          ? value
          : (Object.getOwnPropertyDescriptor(value, vm.getString(keyHandle))?.value as unknown),
      );
      return json === undefined ? vm.undefined : vm.newString(json);
    });
    const keysOf = vm.newFunction("__plKeys", (nameHandle) => {
      const keys =
        nameHandle === undefined
          ? Object.entries(context).map(([name, value]) => [name, isPlainObject(value)])
          : Object.keys(context[vm.getString(nameHandle)] as object);
      return vm.newString(JSON.stringify(keys));
    });
    vm.setProp(vm.global, "__plValue", valueOf);
    vm.setProp(vm.global, "__plKeys", keysOf);
    valueOf.dispose();
    keysOf.dispose();
    const setupResult = vm.evalCode(CONTEXT_SETUP, "setup.js", { type: "global" });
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
