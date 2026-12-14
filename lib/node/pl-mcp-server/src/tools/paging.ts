import { z } from "zod";

/**
 * The `limit` and `offset` arguments of a tool that lists items page by page, so a caller can
 * always reach every item (and its id), however many there are.
 */
export function pagingArgs(what: string, defaultLimit: number, maxLimit: number) {
  return {
    limit: z
      .number()
      .int()
      .min(1)
      .max(maxLimit)
      .optional()
      .describe(`The most ${what} to return (default ${defaultLimit}, at most ${maxLimit}).`),
    offset: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe(`How many ${what} to skip (default 0); with \`limit\`, pages through them.`),
  };
}

/** One page of `items`: the items, how many there are in all and whether more follow. */
export function page<T>(
  items: readonly T[],
  offset: number | undefined,
  limit: number,
): { items: T[]; total: number; offset: number; hasMore: boolean } {
  const start = offset ?? 0;
  const slice = items.slice(start, start + limit);
  return {
    items: slice,
    total: items.length,
    offset: start,
    hasMore: start + slice.length < items.length,
  };
}
