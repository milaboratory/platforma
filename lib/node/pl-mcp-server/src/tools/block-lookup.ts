import type { BlockId, ProjectId } from "@milaboratories/pl-model-common";
import { refusal, type Refusal } from "./errors";

/** The refusal of a tool given a block id the project does not have. */
export function unknownBlock(projectId: ProjectId, blockId: BlockId, nothingChanged = false) {
  return refusal(
    "block-not-found",
    `Block ${blockId} is not in project ${projectId}.${nothingChanged ? " Nothing was changed." : ""}`,
    "Use get_project_overview to list the block ids of the project.",
  );
}

/** The refusal of a write to a block id the project does not have (see `unwritableBlock`). */
export function unknownBlockToWrite(blockId: BlockId): Refusal {
  return refusal(
    "block-not-found",
    `Block ${blockId} not found. Nothing was changed.`,
    "Use get_project_overview to list the block IDs of the project.",
  );
}

/** The refusal of a tool that needs the project overview while it is not computed yet. */
export function overviewNotReady(nothingChanged = false): Refusal {
  return refusal(
    "not-ready",
    `Project overview not available yet.${nothingChanged ? " Nothing was changed." : " Try again."}`,
  );
}

/** What {@link findBlock} needs of a project. */
export type BlockLookupProject<B extends { id: string }> = {
  overview: { getValue(): Promise<{ blocks: B[] } | undefined> };
};

/**
 * Finds a block in the project overview. A block the project does not have, or a project whose
 * overview is not ready, comes back as the refusal to answer with.
 */
export async function findBlock<B extends { id: string }>(
  project: BlockLookupProject<B>,
  projectId: ProjectId,
  blockId: BlockId,
  options: { nothingChanged?: boolean } = {},
): Promise<{ block: B; refusal?: undefined } | { block?: undefined; refusal: Refusal }> {
  const overview = await project.overview.getValue();
  if (overview === undefined) return { refusal: overviewNotReady() };
  const block = overview.blocks.find((b) => b.id === blockId);
  if (block === undefined)
    return { refusal: unknownBlock(projectId, blockId, options.nothingChanged) };
  return { block };
}
