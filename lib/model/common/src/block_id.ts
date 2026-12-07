import type { Branded } from "./branding";

/**
 * Identifier of a block within its project: the id the middle layer assigns when the block is
 * added and lists in the project overview. Unique within one project only.
 */
export type BlockId = Branded<string, "BlockId">;

/** Brands a string already known to be a block id, such as one handed back by a caller. */
export function asBlockId(id: string): BlockId {
  return id as BlockId;
}
