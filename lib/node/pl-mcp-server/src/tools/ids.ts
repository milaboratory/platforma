import { asProjectId, type Branded } from "@milaboratories/pl-model-common";
import { z } from "zod";

/** A block's id within its project, as the middle layer gives it (`Project.addBlock`, overview). */
export type BlockId = Branded<string, "BlockId">;

/** Brands a string already known to be a block id, such as one handed back by an agent. */
export function asBlockId(id: string): BlockId {
  return id as BlockId;
}

/**
 * A project id argument of a tool. The agent sends a string; the tool receives a `ProjectId`.
 * Each tool adds its own description.
 */
export const projectIdInput = z.string().transform(asProjectId);

/** A block id argument of a tool. The agent sends a string; the tool receives a {@link BlockId}. */
export const blockIdInput = z.string().transform(asBlockId);
