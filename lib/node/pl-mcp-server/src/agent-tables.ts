import type { PTableHandle, ProjectId } from "@milaboratories/pl-model-common";
import { ProjectHolds, type ProjectHoldsOptions } from "./project-holds";

/**
 * What the server keeps of a table an agent built: the computable that holds the driver's
 * reference to it (the middle layer's `Project.createPoolTable`).
 */
export interface HeldTable {
  /** Gives the driver's reference back. */
  resetState(): void;
  /** Whether what the table was built from may have changed since it was built. */
  isChanged(): boolean;
}

export interface AgentTablesOptions {
  /** How long a table is kept after it was built or last read. */
  idleMs: number;
  /** How many tables are kept; the least recently used goes when one more is added. */
  maxTables: number;
}

type Entry = {
  readonly projectId: ProjectId;
  readonly table: HeldTable;
  readonly timer: NodeJS.Timeout;
};

/**
 * The tables agents built with `create_table`, by handle.
 *
 * A table is given back (its computable reset, which releases the driver's reference) at the
 * earliest of: {@link drop}; {@link AgentTablesOptions.idleMs} after it was built or last used;
 * {@link releaseProject} of its project, when the server lets go of it; {@link releaseAll}; or
 * when more than {@link AgentTablesOptions.maxTables} are open and it is the least recently used.
 * A read of a table that went meanwhile fails as a read of any stale handle does.
 *
 * The same definition over the same data gives the same handle: building it again replaces the
 * entry, and the newer reference is in place before the older one is given back.
 */
export class AgentTables {
  /** The open tables; the map's order is the order of use, oldest first. */
  private readonly open = new Map<PTableHandle, Entry>();

  constructor(private readonly options: AgentTablesOptions) {}

  /** How many tables are open. */
  get size(): number {
    return this.open.size;
  }

  /** The idle time of a table, in whole seconds. */
  get expiresInSec(): number {
    return Math.round(this.options.idleMs / 1000);
  }

  /**
   * Keeps `table`, built over project `projectId`, under `handle`. Gives the handles of the tables
   * let go to stay within the cap.
   */
  add(projectId: ProjectId, handle: PTableHandle, table: HeldTable): PTableHandle[] {
    const previous = this.open.get(handle);
    const entry: Entry = {
      projectId,
      table,
      timer: setTimeout(() => this.release(handle, entry), this.options.idleMs),
    };
    entry.timer.unref();
    this.open.delete(handle);
    this.open.set(handle, entry);
    if (previous !== undefined) {
      clearTimeout(previous.timer);
      previous.table.resetState();
    }
    const evicted: PTableHandle[] = [];
    for (const [oldest, old] of this.open) {
      if (this.open.size <= this.options.maxTables) break;
      evicted.push(oldest);
      this.release(oldest, old);
    }
    return evicted;
  }

  /**
   * The table under `handle`, counted as used: its idle time starts again. `stale`: what it was
   * built from may have changed. `undefined` when no such table is open.
   */
  use(handle: PTableHandle): { projectId: ProjectId; stale: boolean } | undefined {
    const entry = this.open.get(handle);
    if (entry === undefined) return undefined;
    entry.timer.refresh();
    this.open.delete(handle);
    this.open.set(handle, entry);
    return { projectId: entry.projectId, stale: entry.table.isChanged() };
  }

  /** Gives back the table under `handle`. False when no such table is open. */
  drop(handle: PTableHandle): boolean {
    const entry = this.open.get(handle);
    if (entry === undefined) return false;
    this.release(handle, entry);
    return true;
  }

  /** Gives back every table built over `projectId`. */
  releaseProject(projectId: ProjectId): void {
    for (const [handle, entry] of this.open)
      if (entry.projectId === projectId) this.release(handle, entry);
  }

  /** Gives back every table. */
  releaseAll(): void {
    for (const [handle, entry] of this.open) this.release(handle, entry);
  }

  private release(handle: PTableHandle, entry: Entry): void {
    if (this.open.get(handle) !== entry) return;
    clearTimeout(entry.timer);
    this.open.delete(handle);
    entry.table.resetState();
  }
}

/**
 * The server's holds on projects, wired to its agent tables: the tables built over a project go
 * when the server's kept hold on it is given back or ended, but not while a call on the project is
 * still running. Such a call ends by keeping the project again ({@link ProjectHolds}), and the
 * release of that hold lets the tables go then.
 */
export function projectHoldsWithTables<P>(
  tables: AgentTables,
  options: ProjectHoldsOptions<P>,
): ProjectHolds<P> {
  const holds: ProjectHolds<P> = new ProjectHolds<P>({
    ...options,
    onRelease: (projectId, reason) => {
      if (holds.callsInFlight(projectId) === 0) tables.releaseProject(projectId);
      options.onRelease?.(projectId, reason);
    },
    onEnded: (projectId) => {
      tables.releaseProject(projectId);
      options.onEnded?.(projectId);
    },
  });
  return holds;
}
