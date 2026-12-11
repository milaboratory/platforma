import type { ProjectId } from "@milaboratories/pl-model-common";

/** The middle layer's project list, as {@link findListedProject} reads it. */
export type ProjectList<E extends { id: string }> = {
  /** The list as last read from the backend; kept fresh by the middle layer's own polling. */
  awaitStableValue(): Promise<readonly E[]>;
  /** Reads the list from the backend now. */
  refreshState(): Promise<void>;
};

/**
 * The entry of project `projectId`, from the list as the middle layer last read it. Only a project
 * the list does not have yet (made a moment ago, by this server or anyone else) makes it read the
 * list from the backend again: a call on a known project costs no round trip. `undefined` when the
 * fresh list does not have it either.
 */
export async function findListedProject<E extends { id: string }>(
  list: ProjectList<E>,
  projectId: ProjectId,
): Promise<E | undefined> {
  const cached = (await list.awaitStableValue()).find((p) => p.id === projectId);
  if (cached !== undefined) return cached;
  await list.refreshState();
  return (await list.awaitStableValue()).find((p) => p.id === projectId);
}
