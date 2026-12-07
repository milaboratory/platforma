import { describe, expect, test } from "vitest";
import type { McpInstanceId } from "../server";
import { authorMarkerSource, RESULT_CHAR_LIMIT, textResult } from "./types";

test("author markers keep the id and count the version up from 1", () => {
  const next = authorMarkerSource("mcp-1a2b3c4d" as McpInstanceId);
  expect([next(), next(), next()]).toEqual([
    { authorId: "mcp-1a2b3c4d", localVersion: 1 },
    { authorId: "mcp-1a2b3c4d", localVersion: 2 },
    { authorId: "mcp-1a2b3c4d", localVersion: 3 },
  ]);
});

test("two sources count separately", () => {
  const first = authorMarkerSource("mcp-aaaaaaaa" as McpInstanceId);
  const second = authorMarkerSource("mcp-bbbbbbbb" as McpInstanceId);
  first();
  expect(second()).toEqual({ authorId: "mcp-bbbbbbbb", localVersion: 1 });
  expect(first()).toEqual({ authorId: "mcp-aaaaaaaa", localVersion: 2 });
});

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
