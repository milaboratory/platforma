import { describe, expect, it } from "vitest";
import { safeEval } from "./sandbox";

const TIMEOUT = 5000;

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
    const message = await failureMessage("1", { "not-an-identifier": 1 });
    expect(message).toMatch(/^Context setup failed: SyntaxError: /);
    expect(message).not.toContain("single expression");
  });

  it("says that the setup step timed out", async () => {
    // QuickJS calls the interrupt handler once when an evaluation starts, so a deadline already in the past
    // stops the setup step.
    expect(await failureMessage("1", { a: 1 }, -1)).toBe("Evaluation timed out after -1 ms");
    expect(await safeEval("a + 1", { a: 1 }, TIMEOUT)).toBe(2);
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
    ["context setup", "1", { "not-an-identifier": 1 }, TIMEOUT],
  ])(
    "keeps [object Object] out of the message: %s",
    async (_name, expression, context, timeout) => {
      const message = await failureMessage(expression, context, timeout);
      expect(message).not.toBe("");
      expect(message).not.toContain("[object Object]");
    },
  );
});
