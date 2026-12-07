import { clamp } from "@milaboratories/helpers";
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
 * The `limit` argument of a tool: the most `what` one call returns. A limit out of `bounds` is
 * taken as the nearest bound, as the description says: the answer's paging fields (`hasMore`,
 * `total`, `overflow`) show what was left out.
 */
export function limitArg(what: string, bounds: PageBounds) {
  return z
    .number()
    .default(bounds.defaultLimit)
    .describe(
      `The most ${what} to return (default ${bounds.defaultLimit}, at most ${bounds.maxLimit}; ` +
        `a larger limit is taken as ${bounds.maxLimit}).`,
    );
}

/**
 * The `limit` and `offset` arguments of a tool that lists items page by page, so a caller can
 * always reach every item (and its id), however many there are. {@link pageWindow} reads them.
 */
export function pagingArgs(what: string, bounds: PageBounds) {
  return {
    limit: limitArg(what, bounds),
    offset: z
      .number()
      .default(0)
      .describe(`How many ${what} to skip (default 0); with \`limit\`, pages through them.`),
  };
}

/**
 * The page the paging arguments ask for: `offset` a whole number from 0, `limit` a whole number
 * within `bounds`, the default when not given.
 */
export function pageWindow(
  input: PagingInput,
  bounds: PageBounds,
): { offset: number; limit: number } {
  return {
    offset: wholeWithin(input.offset, 0, 0, Number.MAX_SAFE_INTEGER),
    limit: wholeWithin(input.limit, bounds.defaultLimit, bounds.minLimit ?? 1, bounds.maxLimit),
  };
}

function wholeWithin(value: number | undefined, fallback: number, min: number, max: number) {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return clamp(Math.floor(value), min, max);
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
