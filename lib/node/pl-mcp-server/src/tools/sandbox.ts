import { getQuickJS, type QuickJSHandle, type QuickJSRuntime } from "quickjs-emscripten";

/** Lazily initialized QuickJS runtime shared across evaluations. */
let sharedRuntime: QuickJSRuntime | undefined;

async function getRuntime(): Promise<QuickJSRuntime> {
  if (!sharedRuntime) {
    const quickjs = await getQuickJS();
    sharedRuntime = quickjs.newRuntime();
    sharedRuntime.setMemoryLimit(1024 * 1024 * 16); // 16 MB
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

/**
 * Evaluate a JS expression in a QuickJS sandbox.
 * Variables from `context` are injected as globals.
 * Data is marshaled via JSON — no access to Node APIs, filesystem, or process.
 *
 * A failed evaluation throws a {@link SandboxError} whose message is the error as QuickJS reports it (`Name: message`),
 * with a hint on writing several statements when the expression does not parse. An evaluation that runs longer than
 * `timeout` milliseconds throws a {@link SandboxError} saying that it timed out.
 */
export async function safeEval(
  expression: string,
  context: Record<string, unknown>,
  timeout: number,
): Promise<unknown> {
  const runtime = await getRuntime();

  // Set interrupt handler for timeout. QuickJS reports an interrupted evaluation as `InternalError: interrupted`,
  // so the flag is what tells a timeout from an error of the code itself.
  const deadline = Date.now() + timeout;
  let timedOut = false;
  runtime.setInterruptHandler(() => {
    if (Date.now() > deadline) timedOut = true;
    return timedOut;
  });
  const timeoutMessage = `Evaluation timed out after ${timeout} ms`;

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
    const contextJson = JSON.stringify(context);
    const setup = `const __ctx = JSON.parse(${JSON.stringify(contextJson)});
${Object.keys(context)
  .map((k) => `const ${k} = __ctx[${JSON.stringify(k)}];`)
  .join("\n")}`;
    const setupResult = vm.evalCode(setup, "setup.js", { type: "global" });
    if (setupResult.error) {
      const thrown = takeThrown(setupResult.error);
      if (!thrown) throw new SandboxError(timeoutMessage, TIMEOUT);
      throw new SandboxError(`Context setup failed: ${thrown.text}`, thrown.errorClass);
    }
    setupResult.value.dispose();

    // Evaluate the expression
    const result = vm.evalCode(`JSON.stringify((${expression}))`, EXPRESSION_FILE);
    if (result.error) {
      const thrown = takeThrown(result.error);
      if (!thrown) throw new SandboxError(timeoutMessage, TIMEOUT);
      throw new SandboxError(
        thrown.syntaxErrorFile === EXPRESSION_FILE
          ? `${thrown.text}. ${SINGLE_EXPRESSION_HINT}`
          : thrown.text,
        thrown.errorClass,
      );
    }
    const json = vm.getString(result.value);
    result.value.dispose();
    return JSON.parse(json);
  } finally {
    runtime.setInterruptHandler(() => false);
    vm.dispose();
  }
}
