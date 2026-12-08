import { describe, expect, test } from "vitest";
import { BLOCK_STATE_KEPT_FIELDS, blockStateResult } from "./block-state";
import type { Readiness } from "./readiness";
import { RESULT_CHAR_LIMIT } from "./results";
import { storage } from "../test/block-storage";

describe("get_block_state over the size limit", () => {
  const readiness: Readiness = {
    status: "blocked",
    blockers: [{ kind: "args", message: "Select a dataset." }],
    warnings: [],
    prerun: "staged",
  };

  test("keeps readiness and the other small fields whole", () => {
    const big = { rows: Array.from({ length: 20000 }, (_, i) => `row-${i}`) };
    const result = blockStateResult(
      { blockStorage: storage(big), outputs: { table: { ok: true, value: 1 } } },
      readiness,
    );
    const text = result.content[0].text;
    expect(text.length).toBeLessThanOrEqual(RESULT_CHAR_LIMIT);
    const parsed = JSON.parse(text) as Record<string, unknown>;
    expect(parsed).toMatchObject({
      resultTooLarge: true,
      dataVersion: "v1",
      outputsSettled: true,
      readiness,
      outline: { type: "object", fields: { data: { type: "object" } } },
    });
    for (const key of Object.keys(parsed.outline as object))
      expect(BLOCK_STATE_KEPT_FIELDS).not.toContain(key);
  });

  test("an answer under the limit is the whole view", () => {
    const result = blockStateResult({ blockStorage: storage({ a: 1 }), outputs: {} }, readiness);
    expect(JSON.parse(result.content[0].text)).toEqual({
      dataVersion: "v1",
      data: { a: 1 },
      outputs: [],
      outputsSettled: true,
      readiness,
    });
  });
});
