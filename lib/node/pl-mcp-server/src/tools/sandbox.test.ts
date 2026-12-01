import { describe, expect, it, vi } from "vitest";
import {
  contextFor,
  MAX_EXPRESSION_TIMEOUT_MS,
  safeEval,
  SandboxError,
  staticKeysOf,
} from "./sandbox";

const TIMEOUT = 5000;

/** The class of the failure `safeEval` throws: what the server's log writes of it. */
async function failureClass(
  expression: string,
  context: Record<string, unknown> = {},
  timeout: number = TIMEOUT,
): Promise<string> {
  try {
    await safeEval(expression, context, timeout);
  } catch (e: unknown) {
    if (e instanceof SandboxError) return e.errorClass;
    throw e;
  }
  throw new Error(`Expected the evaluation to fail: ${expression}`);
}

/** The message of the error `safeEval` throws: the text a tool puts after `Transform failed: `. */
async function failureMessage(
  expression: string,
  context: Record<string, unknown> = {},
  timeout: number = TIMEOUT,
): Promise<string> {
  try {
    await safeEval(expression, context, timeout);
  } catch (e: unknown) {
    if (e instanceof Error) return e.message;
    throw e;
  }
  throw new Error(`Expected the evaluation to fail: ${expression}`);
}

const STATEMENTS = "const a = rows.map(r => r[0]); a.slice(0, 5)";
const ENDLESS_LOOP = "(() => { while (true) {} })()";
const ROWS = {
  rows: [
    [1, "a"],
    [2, "b"],
  ],
};

describe("safeEval", () => {
  it("returns the value of an expression that uses a context variable", async () => {
    expect(await safeEval("rows.map(r => r[0])", ROWS, TIMEOUT)).toEqual([1, 2]);
    expect(
      await safeEval("({ count: rows.length, offset })", { ...ROWS, offset: 10 }, TIMEOUT),
    ).toEqual({
      count: 2,
      offset: 10,
    });
  });

  it("runs several statements wrapped the way the hint shows", async () => {
    expect(
      await safeEval(
        "(() => { const a = rows.map(r => r[0]); return a.slice(0, 5); })()",
        ROWS,
        TIMEOUT,
      ),
    ).toEqual([1, 2]);
  });

  it("reports statements in place of an expression as a syntax error with the one-expression hint", async () => {
    const message = await failureMessage(STATEMENTS, ROWS);
    expect(message).toMatch(/^SyntaxError: .*const/);
    expect(message).toContain("A transform is a single expression");
    expect(message).toContain("(() => { ...; return value; })()");
  });

  it("gives the hint for any expression that does not parse", async () => {
    const message = await failureMessage("rows.map(");
    expect(message).toMatch(/^SyntaxError: /);
    expect(message).toContain("A transform is a single expression");
  });

  it("names the unknown variable of a reference error", async () => {
    const message = await failureMessage("missingVariable.length");
    expect(message).toMatch(/^ReferenceError: .*missingVariable.* is not defined$/);
  });

  it("reports a thrown Error by its name and message", async () => {
    expect(await failureMessage('(() => { throw new Error("boom"); })()')).toBe("Error: boom");
    expect(await failureMessage("rows[5][0]", ROWS)).toMatch(/^TypeError: /);
  });

  it("reports a thrown non-error value as the value", async () => {
    expect(await failureMessage('(() => { throw "plain text"; })()')).toBe(
      "Thrown value: plain text",
    );
    expect(await failureMessage('(() => { throw { code: 42, why: "nope" }; })()')).toBe(
      'Thrown value: {"code":42,"why":"nope"}',
    );
    expect(await failureMessage("(() => { throw 42; })()")).toBe("Thrown value: 42");
    expect(await failureMessage("(() => { throw null; })()")).toBe("Thrown value: null");
    expect(await failureMessage("(() => { throw undefined; })()")).toBe("Thrown value: undefined");
    expect(await failureMessage("(() => { throw Promise.resolve(1); })()")).toBe(
      'Thrown value: {"type":"fulfilled","value":1}',
    );
  });

  it("gives no one-expression hint for a syntax error raised at run time", async () => {
    const message = await failureMessage('JSON.parse("{bad")');
    expect(message).toMatch(/^SyntaxError: /);
    expect(message).not.toContain("single expression");
  });

  it("says that an endless loop timed out, and the shared runtime keeps working", async () => {
    expect(await failureMessage(ENDLESS_LOOP, {}, 50)).toBe("Evaluation timed out after 50 ms");
    expect(await safeEval("rows.length + 1", ROWS, TIMEOUT)).toBe(3);
  });

  it("reports a failed context setup with the real error", async () => {
    const message = await failureMessage('"not-an-identifier"', { "not-an-identifier": 1 });
    expect(message).toMatch(/^Context setup failed: SyntaxError: /);
    expect(message).not.toContain("single expression");
  });

  it("says that the setup step timed out", async () => {
    // QuickJS calls the interrupt handler once when an evaluation starts, so a deadline already in the past
    // stops the setup step.
    expect(await failureMessage("1", { a: 1 }, -1)).toBe("Evaluation timed out after -1 ms");
    expect(await safeEval("a + 1", { a: 1 }, TIMEOUT)).toBe(2);
  });

  it("reports an error with an empty name and message as an error", async () => {
    expect(
      await failureMessage('(() => { const e = new Error(""); e.name = ""; throw e; })()'),
    ).toBe("Error");
    expect(
      await failureMessage('(() => { const e = new Error("boom"); e.name = ""; throw e; })()'),
    ).toBe("Error: boom");
  });

  it("says what class of failure it was, in words the code cannot choose", async () => {
    expect(await failureClass(STATEMENTS, ROWS)).toBe("SyntaxError");
    expect(await failureClass("missingVariable.length")).toBe("ReferenceError");
    expect(await failureClass("rows[5][0]", ROWS)).toBe("TypeError");
    expect(await failureClass('(() => { throw new Error("boom"); })()')).toBe("Error");
    expect(await failureClass('(() => { throw "plain text"; })()')).toBe("Thrown value");
    expect(await failureClass("(() => { throw rows; })()", ROWS)).toBe("Thrown value");
    // A name the code gave its error can be anything, data included.
    expect(
      await failureClass(
        '(() => { const e = new Error("x"); e.name = rows[0][1]; throw e; })()',
        ROWS,
      ),
    ).toBe("Error");
    expect(await failureClass('(() => { throw { name: "donor_17", message: "" }; })()')).toBe(
      "Error",
    );
    expect(await failureClass(ENDLESS_LOOP, {}, 50)).toBe("timeout");
    expect(await failureClass('"not-an-identifier"', { "not-an-identifier": 1 })).toBe(
      "SyntaxError",
    );
  });

  it.each([
    ["statements", STATEMENTS, ROWS, TIMEOUT],
    ["unknown variable", "missingVariable.length", {}, TIMEOUT],
    ["thrown Error", '(() => { throw new Error("boom"); })()', {}, TIMEOUT],
    ["thrown string", '(() => { throw "plain text"; })()', {}, TIMEOUT],
    ["thrown object", '(() => { throw { code: 42, why: "nope" }; })()', {}, TIMEOUT],
    ["thrown array of objects", "(() => { throw [{ a: 1 }]; })()", {}, TIMEOUT],
    ["thrown function", "(() => { throw function f() {}; })()", {}, TIMEOUT],
    ["value JSON cannot hold", "10n", {}, TIMEOUT],
    ["endless loop", ENDLESS_LOOP, {}, 50],
    ["context setup", '"not-an-identifier"', { "not-an-identifier": 1 }, TIMEOUT],
    [
      "error without name or message",
      '(() => { const e = new Error(""); e.name = ""; throw e; })()',
      {},
      TIMEOUT,
    ],
  ])(
    "keeps [object Object] out of the message: %s",
    async (_name, expression, context, timeout) => {
      const message = await failureMessage(expression, context, timeout);
      expect(message).not.toBe("");
      expect(message).not.toContain("[object Object]");
    },
  );

  it("clamps a timeout over the limit to it", async () => {
    // Every look at the clock is a second later, so the loop runs out of time at once.
    let now = Date.now();
    const clock = vi.spyOn(Date, "now").mockImplementation(() => (now += 1000));
    try {
      expect(await failureMessage(ENDLESS_LOOP, {}, 600_000)).toBe(
        `Evaluation timed out after ${MAX_EXPRESSION_TIMEOUT_MS} ms`,
      );
    } finally {
      clock.mockRestore();
    }
  });

  it("gives null for an expression whose value is undefined, not a host error", async () => {
    expect(await safeEval("outputs.missing?.value", { outputs: {} }, TIMEOUT)).toBeNull();
    expect(await safeEval("undefined", {}, TIMEOUT)).toBeNull();
    expect(await safeEval("() => 1", {}, TIMEOUT)).toBeNull();
  });

  it("takes an expression that ends in a line comment", async () => {
    expect(await safeEval("rows.length // how many", ROWS, TIMEOUT)).toBe(2);
  });

  it("gives the expression only the variables it names", async () => {
    // `big` would not fit in the sandbox; an expression that does not name it never pays for it.
    const big = "x".repeat(20 * 1024 * 1024);
    expect(await safeEval("rows.length", { ...ROWS, big }, TIMEOUT)).toBe(2);
    expect(await failureMessage("missing", { rows: [] })).toMatch(/ReferenceError/);
  });

  it("gives only the outputs the expression reads by name", async () => {
    const big = "x".repeat(20 * 1024 * 1024);
    const outputs = { qc: { ok: true, value: 7 }, table: { ok: true, value: big } };
    expect(await safeEval("outputs.qc?.value", { outputs }, TIMEOUT, { narrow: ["outputs"] })).toBe(
      7,
    );
    expect(
      await safeEval('outputs["qc"].value + 1', { outputs }, TIMEOUT, { narrow: ["outputs"] }),
    ).toBe(8);
  });

  it("says how to read less when the values do not fit in the sandbox", async () => {
    const big = "x".repeat(20 * 1024 * 1024);
    const outputs = { qc: { ok: true, value: 7 }, table: { ok: true, value: big } };
    const message = await failureMessage("Object.keys(outputs)", { outputs });
    expect(message).toMatch(/^Context setup failed: .*out of memory/i);
    expect(message).toContain("outputs.<key>?.value");
  });
});

describe("contextFor", () => {
  const context = { data: { a: 1 }, plugins: { p: 1 }, outputs: { x: 1, y: 2 } };

  it("keeps the variables the expression names", () => {
    expect(contextFor("data.a", context)).toEqual({ data: { a: 1 } });
    expect(contextFor("({ d: data, o: outputs })", context)).toEqual({
      data: { a: 1 },
      outputs: { x: 1, y: 2 },
    });
    // A longer name that contains a variable's name is not that variable.
    expect(contextFor("metadata", context)).toEqual({});
  });

  it("narrows a record to the keys read by name, only when every use reads one", () => {
    expect(contextFor("outputs.x", context, ["outputs"])).toEqual({ outputs: { x: 1 } });
    expect(contextFor("outputs?.x ?? outputs['y']", context, ["outputs"])).toEqual({
      outputs: { x: 1, y: 2 },
    });
    expect(contextFor("Object.keys(outputs)", context, ["outputs"])).toEqual({
      outputs: { x: 1, y: 2 },
    });
    expect(contextFor("outputs.x", context)).toEqual({ outputs: { x: 1, y: 2 } });
  });

  it("keeps keys named with characters outside ASCII", async () => {
    const params = { café: 1, caf: 2, other: 3 };
    expect(contextFor("params.café", { params }, ["params"])).toEqual({ params: { café: 1 } });
    expect(await safeEval("params.café", { params }, TIMEOUT, { narrow: ["params"] })).toBe(1);
    // A key with an escape is not read with certainty: the whole record is kept.
    expect(contextFor("params.caf\\u00e9", { params }, ["params"])).toEqual({ params });
    // A longer name that contains a variable's name is not that variable, whatever its letters.
    expect(contextFor("éparams", { params })).toEqual({});
  });

  it("narrows the records of the shapes a transform reads them in", () => {
    const outputs = { "a b": 1, x: 2, y: 3 };
    expect(contextFor('outputs["a b"]', { outputs }, ["outputs"])).toEqual({
      outputs: { "a b": 1 },
    });
    expect(contextFor("outputs?.x", { outputs }, ["outputs"])).toEqual({ outputs: { x: 2 } });
    const data = { x: 1, y: 2 };
    expect(contextFor("data.x // comment", { data }, ["data"])).toEqual({ data: { x: 1 } });
  });
});

describe("staticKeysOf", () => {
  it.each([
    ["outputs.a", ["a"]],
    ["outputs?.a?.value", ["a"]],
    ['outputs["b c"]', ["b c"]],
    ["outputs?.['a']", ["a"]],
    ["outputs.a.value + outputs.b.value", ["a", "b"]],
    // `.outputs` of another value is not the variable.
    ["block.outputs.length + outputs.a", ["a"]],
    ["outputs.café", ["café"]],
    ["outputs?.ключ", ["ключ"]],
    ["outputs.$a_1", ["$a_1"]],
    ["outputs.\u{1d465}", ["\u{1d465}"]],
    ["outputs.a // comment", ["a"]],
  ])("%s reads %j", (expression, keys) => {
    expect([...(staticKeysOf(expression, "outputs") ?? [])].toSorted()).toEqual(keys);
  });

  it.each([
    "outputs",
    "outputs[k]",
    "({ ...outputs })",
    "Object.keys(outputs)",
    "f(outputs).a",
    // Uses that cannot be read with certainty.
    "outputs.caf\\u00e9",
    'outputs["a\\"b"]',
    "outputs[`a`]",
    "outputs?.(1)",
    "outputs?.[k]",
    "outputs./* c */a",
  ])("%s reads it whole", (expression) => {
    expect(staticKeysOf(expression, "outputs")).toBeUndefined();
  });
});
