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
  test("takes a limit out of bounds as the nearest bound, and a whole number", () => {
    expect(pageWindow({ limit: 1000 }, bounds)).toEqual({ offset: 0, limit: 3 });
    expect(pageWindow({ limit: 0 }, bounds)).toEqual({ offset: 0, limit: 1 });
    expect(pageWindow({ limit: 2.7, offset: 1.5 }, bounds)).toEqual({ offset: 1, limit: 2 });
    expect(pageWindow({ offset: -4 }, bounds)).toEqual({ offset: 0, limit: 2 });
  });

  test("takes a limit of 0 where the bounds allow it", () => {
    expect(pageWindow({ limit: 0 }, { ...bounds, minLimit: 0 })).toEqual({ offset: 0, limit: 0 });
  });
});

describe("pagingArgs", () => {
  const schema = z.object(pagingArgs("things", bounds));

  test("accepts any number, and fills in the defaults: the page takes it within bounds", () => {
    expect(schema.parse({})).toEqual({ limit: 2, offset: 0 });
    expect(schema.parse({ limit: 1000, offset: -1 })).toEqual({ limit: 1000, offset: -1 });
  });

  test("says the bounds", () => {
    expect(schema.shape.limit.description).toBe(
      "The most things to return (default 2, at most 3; a larger limit is taken as 3).",
    );
  });
});
