import { describe, expect, test } from "vitest";
import { RESULT_CHAR_LIMIT, refusalResult, textResult } from "./results";

describe("an over-limit answer with long kept fields", () => {
  const rows = Array.from({ length: 20000 }, (_, i) => `row-${i}`);

  test("a kept note over the limit is cut and the answer fits", () => {
    for (const note of ["n".repeat(RESULT_CHAR_LIMIT + 5000), "\u0001".repeat(RESULT_CHAR_LIMIT)]) {
      const text = textResult({ projectId: "p-1", note, rows }, { keep: ["projectId", "note"] })
        .content[0].text;
      expect(text.length).toBeLessThanOrEqual(RESULT_CHAR_LIMIT);
      const answer = JSON.parse(text);
      expect(answer).toMatchObject({
        resultTooLarge: true,
        projectId: "p-1",
        outline: { type: "object", fields: { rows: { type: "array", length: 20000 } } },
      });
      expect(answer.note).toContain(`[cut: ${note.length} chars in all]`);
    }
  });

  test("kept fields over the limit are left to the outline and the answer fits", () => {
    const text = textResult(
      {
        projectId: "p-1",
        label: "x".repeat(RESULT_CHAR_LIMIT),
        announceError: "\u0001".repeat(RESULT_CHAR_LIMIT),
        note: "n".repeat(RESULT_CHAR_LIMIT),
        rows,
      },
      {
        keep: ["projectId", "label", "announceError", "note"],
        hint: "h".repeat(RESULT_CHAR_LIMIT),
      },
    ).content[0].text;
    expect(text.length).toBeLessThanOrEqual(RESULT_CHAR_LIMIT);
    const answer = JSON.parse(text);
    expect(answer).toMatchObject({
      resultTooLarge: true,
      projectId: "p-1",
      outline: {
        type: "object",
        fields: { label: { type: "string" }, announceError: { type: "string" } },
      },
    });
    expect(answer).not.toHaveProperty("label");
    expect(answer).not.toHaveProperty("announceError");
    expect(answer.note).toContain("label, announceError are too long to give whole");
    expect(answer.hint).toContain("[cut:");
  });
});

describe("a refusal over the limit", () => {
  const long = "m".repeat(RESULT_CHAR_LIMIT + 5000);

  test("is cut once: the text and the structured refusal carry the same cut message", () => {
    const result = refusalResult("expression-failed", long, "Fix the expression.");
    const text = result.content[0].text;
    expect(text.length).toBeLessThanOrEqual(RESULT_CHAR_LIMIT);
    const { code, message, hint } = result.structuredContent;
    expect(code).toBe("expression-failed");
    expect(hint).toBe("Fix the expression.");
    expect(message).toContain(`[cut: ${long.length} chars in all]`);
    expect(text).toBe(`[${code}] ${message}\n\nHint: ${hint}`);
  });

  test("keeps half the room for a long hint, and fits with no hint", () => {
    const both = refusalResult("expression-failed", long, "h".repeat(RESULT_CHAR_LIMIT));
    expect(both.content[0].text.length).toBeLessThanOrEqual(RESULT_CHAR_LIMIT);
    expect(both.structuredContent.hint?.length).toBeGreaterThanOrEqual(RESULT_CHAR_LIMIT / 2 - 20);
    const alone = refusalResult("expression-failed", long);
    expect(alone.content[0].text).toBe(`[expression-failed] ${alone.structuredContent.message}`);
    expect(alone.content[0].text.length).toBeLessThanOrEqual(RESULT_CHAR_LIMIT);
  });

  test("a refusal that fits is given whole", () => {
    const result = refusalResult("block-not-found", "Block b-1 is not in project p-1.");
    expect(result.structuredContent).toEqual({
      code: "block-not-found",
      message: "Block b-1 is not in project p-1.",
    });
  });
});

describe("tool results", () => {
  test("binary data is replaced by its size", () => {
    const result = textResult({
      organization: { logo: { content: new Uint8Array(24439), mimeType: "image/png" } },
    });
    expect(JSON.parse(result.content[0].text)).toEqual({
      organization: { logo: { content: { bytes: 24439 }, mimeType: "image/png" } },
    });
  });

  test("a result over the limit is an outline with a hint, not an error", () => {
    const big = { small: 1, rows: Array.from({ length: 20000 }, (_, i) => `row-${i}`) };
    const result = textResult(big, { hint: "Use transform." });
    const text = result.content[0].text;
    expect(text.length).toBeLessThanOrEqual(RESULT_CHAR_LIMIT);
    expect("isError" in result).toBe(false);
    const parsed: unknown = JSON.parse(text);
    expect(parsed).toMatchObject({
      resultTooLarge: true,
      limit: RESULT_CHAR_LIMIT,
      hint: "Use transform.",
      outline: {
        type: "object",
        fields: { small: { type: "number" }, rows: { type: "array", length: 20000 } },
      },
    });
  });

  test("a result under the limit is the JSON itself", () => {
    expect(textResult({ a: 1 }).content[0].text).toBe('{"a":1}');
  });

  test("a result over the limit keeps the named top-level fields whole", () => {
    const big = {
      status: { ok: false, blockers: ["no input"] },
      rows: Array.from({ length: 20000 }, (_, i) => `row-${i}`),
      chars: "a field named like the outline's own",
    };
    const parsed: unknown = JSON.parse(
      textResult(big, { keep: ["status", "chars", "absent"] }).content[0].text,
    );
    expect(parsed).toMatchObject({
      resultTooLarge: true,
      status: { ok: false, blockers: ["no input"] },
      outline: { type: "object", fields: { rows: { type: "array", length: 20000 } } },
    });
    const outlined = parsed as { chars: unknown; note: string; outline: { fields: object } };
    // `chars` of the outline's head is not replaced by the field of that name.
    expect(typeof outlined.chars).toBe("number");
    expect(outlined.note).toContain("status are given whole");
    expect(Object.keys(outlined.outline.fields)).toEqual(["rows", "chars"]);
  });
});
