import { z } from "zod";

/** How many items one page of a tool holds: by default, at most, and at least (default 1). */
export type PageBounds = { defaultLimit: number; maxLimit: number; minLimit?: number };

/**
 * The pages of the lists whose items are small: projects, templates, registry blocks, the entries
 * of a folder.
 */
export const LIST_PAGE: PageBounds = { defaultLimit: 100, maxLimit: 500 };

/**
 * The pages of the lists whose items carry much each: blocks with their readiness or their updates,
 * result pool columns with their specs.
 */
export const DETAIL_PAGE: PageBounds = { defaultLimit: 50, maxLimit: 200 };

/** The paging arguments as a tool's input gives them. */
export type PagingInput = { limit?: number; offset?: number };

/**
 * The `limit` argument of a tool: the most `what` one call returns. An integer above `bounds` is
 * taken as the largest, as the description says: the answer's paging fields (`hasMore`, `total`,
 * `overflow`) show what was left out. A limit below the least, or not a whole number, is refused;
 * so is one above 2^53 − 1, which zod's `.int()` does not count as an integer.
 * `note`, when given, ends the description.
 */
export function limitArg(what: string, bounds: PageBounds, note?: string) {
  return z
    .number()
    .int()
    .min(bounds.minLimit ?? 1)
    .default(bounds.defaultLimit)
    .describe(
      `The most ${what} to return (default ${bounds.defaultLimit}, at most ${bounds.maxLimit}; ` +
        `an integer above the maximum is taken as ${bounds.maxLimit}).${note === undefined ? "" : ` ${note}`}`,
    );
}

/**
 * The `limit` and `offset` arguments of a tool that lists items page by page, so a caller can
 * always reach every item (and its id), however many there are. {@link pageWindow} reads them;
 * `limitNote` ends the description of `limit` (see {@link limitArg}).
 */
export function pagingArgs(what: string, bounds: PageBounds, limitNote?: string) {
  return {
    limit: limitArg(what, bounds, limitNote),
    offset: z
      .number()
      .int()
      .min(0)
      .default(0)
      .describe(`How many ${what} to skip (default 0); with \`limit\`, pages through them.`),
  };
}

/**
 * The page the paging arguments ask for: the default limit when none is given, a limit above
 * `bounds` taken as the largest. The schema of the arguments (see {@link pagingArgs}) refuses the
 * values below the least and the numbers that are not whole.
 */
export function pageWindow(
  input: PagingInput,
  bounds: PageBounds,
): { offset: number; limit: number } {
  return {
    offset: input.offset ?? 0,
    limit: Math.min(input.limit ?? bounds.defaultLimit, bounds.maxLimit),
  };
}

/**
 * The page of `items` the paging arguments ask for (see {@link pageWindow}): the items, how many
 * there are in all and whether more follow.
 */
export function page<T>(
  items: readonly T[],
  input: PagingInput,
  bounds: PageBounds,
): { items: T[]; total: number; offset: number; hasMore: boolean } {
  const { offset, limit } = pageWindow(input, bounds);
  const slice = items.slice(offset, offset + limit);
  return {
    items: slice,
    total: items.length,
    offset,
    hasMore: offset + slice.length < items.length,
  };
}
