import { describe, expect, test } from "vitest";
import { z } from "zod";
import { page, pageWindow, pagingArgs } from "./paging";

const bounds = { defaultLimit: 2, maxLimit: 3 };

describe("page", () => {
  const items = [1, 2, 3, 4, 5];

  test("the first page says more follow", () => {
    expect(page(items, {}, bounds)).toEqual({
      items: [1, 2],
      total: 5,
      offset: 0,
      hasMore: true,
    });
  });

  test("the last page says none follow", () => {
    expect(page(items, { offset: 4 }, bounds)).toEqual({
      items: [5],
      total: 5,
      offset: 4,
      hasMore: false,
    });
  });

  test("an offset past the end is an empty page", () => {
    expect(page(items, { offset: 9 }, bounds)).toEqual({
      items: [],
      total: 5,
      offset: 9,
      hasMore: false,
    });
  });
});

describe("pageWindow", () => {
  test("takes a limit above the bounds as the largest", () => {
    expect(pageWindow({ limit: 1000 }, bounds)).toEqual({ offset: 0, limit: 3 });
    expect(pageWindow({ limit: 2, offset: 1 }, bounds)).toEqual({ offset: 1, limit: 2 });
  });

  test("takes a limit of 0 where the bounds allow it", () => {
    expect(pageWindow({ limit: 0 }, { ...bounds, minLimit: 0 })).toEqual({ offset: 0, limit: 0 });
  });
});

describe("pagingArgs", () => {
  const schema = z.object(pagingArgs("things", bounds));

  test("fills in the defaults and accepts a limit above the bounds: the page takes the largest", () => {
    expect(schema.parse({})).toEqual({ limit: 2, offset: 0 });
    expect(schema.parse({ limit: 1000, offset: 7 })).toEqual({ limit: 1000, offset: 7 });
  });

  test("refuses a limit below the least, a negative offset and numbers that are not whole", () => {
    expect(schema.safeParse({ limit: 0 }).success).toBe(false);
    expect(schema.safeParse({ limit: -1 }).success).toBe(false);
    expect(schema.safeParse({ limit: 2.5 }).success).toBe(false);
    expect(schema.safeParse({ offset: -1 }).success).toBe(false);
    expect(schema.safeParse({ offset: 1.5 }).success).toBe(false);
  });

  test("accepts a limit of 0 where the bounds allow it", () => {
    const withZero = z.object(pagingArgs("things", { ...bounds, minLimit: 0 }));
    expect(withZero.parse({ limit: 0 })).toEqual({ limit: 0, offset: 0 });
  });

  test("says the bounds, and the note", () => {
    expect(schema.shape.limit.description).toBe(
      "The most things to return (default 2, at most 3; an integer above the maximum is taken as 3).",
    );
    expect(pagingArgs("things", bounds, "A note.").limit.description).toBe(
      "The most things to return (default 2, at most 3; an integer above the maximum is taken as 3). A note.",
    );
  });
});
