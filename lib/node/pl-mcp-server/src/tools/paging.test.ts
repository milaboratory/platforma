import { describe, expect, test } from "vitest";
import { z } from "zod";
import { page, pagingArgs } from "./paging";

describe("page", () => {
  const items = [1, 2, 3, 4, 5];

  test("the first page says more follow", () => {
    expect(page(items, undefined, 2)).toEqual({
      items: [1, 2],
      total: 5,
      offset: 0,
      hasMore: true,
    });
  });

  test("the last page says none follow", () => {
    expect(page(items, 4, 2)).toEqual({ items: [5], total: 5, offset: 4, hasMore: false });
  });

  test("an offset past the end is an empty page", () => {
    expect(page(items, 9, 2)).toEqual({ items: [], total: 5, offset: 9, hasMore: false });
  });
});

describe("pagingArgs", () => {
  const schema = z.object(pagingArgs("things", 10, 50));

  test("accepts limits within bounds and no arguments at all", () => {
    expect(schema.parse({})).toEqual({});
    expect(schema.parse({ limit: 50, offset: 3 })).toEqual({ limit: 50, offset: 3 });
  });

  test("refuses a limit over the most and a negative offset", () => {
    expect(schema.safeParse({ limit: 51 }).success).toBe(false);
    expect(schema.safeParse({ limit: 0 }).success).toBe(false);
    expect(schema.safeParse({ offset: -1 }).success).toBe(false);
  });
});
