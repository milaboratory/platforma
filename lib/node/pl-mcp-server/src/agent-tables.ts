import type { PTableHandle, ProjectId } from "@milaboratories/pl-model-common";

/**
 * What the server keeps of a table an agent built: the computable that holds the driver's
 * reference to it (the middle layer's `Project.createPoolTable`).
 */
export interface HeldTable {
  /** Gives the driver's reference back. Called exactly once per table the registry was given. */
  resetState(): void;
  /** Whether what the table was built from may have changed since it was built. */
  isChanged(): boolean;
}

/**
 * Why a table is no longer kept:
 * - `dropped`: `drop_table`;
 * - `expired`: nobody read it for the idle time;
 * - `released`: the server let go of its project;
 * - `evicted`: too many tables were open, and it was the least recently used;
 * - `reset`: the server changed its middle layer or stopped.
 */
export type TableGone = "dropped" | "expired" | "released" | "evicted" | "reset";

/** What {@link AgentTables.use} finds for a handle. */
export type TableLookup =
  | { readonly type: "live"; readonly projectId: ProjectId; readonly stale: boolean }
  | { readonly type: "gone"; readonly reason: TableGone }
  | { readonly type: "unknown" };

export interface AgentTablesOptions {
  /** How long a table is kept after it was built or last read. */
  idleMs: number;
  /** How many tables are kept; the least recently used goes when one more is added. */
  maxTables: number;
  /** How many handles of tables no longer kept are remembered with the reason. Default 1024. */
  maxForgotten?: number;
}

type Entry = {
  readonly handle: PTableHandle;
  /** The projects the table was built over, each with its own reference. */
  readonly refs: Map<ProjectId, HeldTable>;
  readonly timer: NodeJS.Timeout;
};

/**
 * The tables agents built with `create_table`, by handle.
 *
 * A table is given back (its computable reset, which releases the driver's reference) at the
 * earliest of: {@link drop}; {@link AgentTablesOptions.idleMs} after it was built or last used;
 * {@link releaseProject} of its project, when the server lets go of it; {@link releaseAll}; or
 * when more than {@link AgentTablesOptions.maxTables} are open and it is the least recently used.
 * Every computable the registry is given is reset exactly once.
 *
 * The same definition over the same data gives the same handle: building a table twice gives one
 * entry, and the second reference is given back at once.
 */
export class AgentTables {
  /** The open tables; the map's order is the order of use, oldest first. */
  private readonly open = new Map<PTableHandle, Entry>();
  /** Handles of tables no longer kept, with the reason; oldest first. */
  private readonly forgotten = new Map<PTableHandle, TableGone>();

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
   * Keeps `table`, built over project `projectId`, under `handle`. Returns the handles of the
   * tables dropped to stay within {@link AgentTablesOptions.maxTables}.
   */
  add(projectId: ProjectId, handle: PTableHandle, table: HeldTable): PTableHandle[] {
    this.forgotten.delete(handle);
    const entry = this.open.get(handle);
    if (entry !== undefined) {
      if (entry.refs.has(projectId)) table.resetState();
      else entry.refs.set(projectId, table);
      this.touchEntry(entry);
      return [];
    }
    const added: Entry = {
      handle,
      refs: new Map([[projectId, table]]),
      timer: setTimeout(() => this.release(added, "expired"), this.options.idleMs),
    };
    added.timer.unref();
    this.open.set(handle, added);
    const evicted: PTableHandle[] = [];
    for (const oldest of this.open.values()) {
      if (this.open.size <= this.options.maxTables) break;
      evicted.push(oldest.handle);
      this.release(oldest, "evicted");
    }
    return evicted;
  }

  /**
   * Looks `handle` up for a read. A table that is open counts as used: its idle time starts again.
   * `stale`: what it was built from may have changed.
   */
  use(handle: PTableHandle): TableLookup {
    const entry = this.open.get(handle);
    if (entry !== undefined) {
      this.touchEntry(entry);
      const [projectId] = entry.refs.keys();
      const stale = [...entry.refs.values()].some((t) => t.isChanged());
      return { type: "live", projectId, stale };
    }
    const reason = this.forgotten.get(handle);
    return reason === undefined ? { type: "unknown" } : { type: "gone", reason };
  }

  /** Starts the idle time of an open table again; nothing for any other handle. */
  touch(handle: PTableHandle): void {
    const entry = this.open.get(handle);
    if (entry !== undefined) this.touchEntry(entry);
  }

  private touchEntry(entry: Entry): void {
    entry.timer.refresh();
    this.open.delete(entry.handle);
    this.open.set(entry.handle, entry);
  }

  /** Gives back the table under `handle`. False when no such table is open. */
  drop(handle: PTableHandle): boolean {
    const entry = this.open.get(handle);
    if (entry === undefined) return false;
    this.release(entry, "dropped");
    return true;
  }

  /** Gives back every table built over `projectId`. */
  releaseProject(projectId: ProjectId): void {
    for (const entry of this.open.values()) {
      const table = entry.refs.get(projectId);
      if (table === undefined) continue;
      entry.refs.delete(projectId);
      table.resetState();
      if (entry.refs.size === 0) this.release(entry, "released");
    }
  }

  /** Gives back every table. */
  releaseAll(reason: TableGone = "reset"): void {
    for (const entry of this.open.values()) this.release(entry, reason);
  }

  private release(entry: Entry, reason: TableGone): void {
    if (this.open.get(entry.handle) !== entry) return;
    clearTimeout(entry.timer);
    this.open.delete(entry.handle);
    for (const table of entry.refs.values()) table.resetState();
    entry.refs.clear();
    this.forgotten.delete(entry.handle);
    this.forgotten.set(entry.handle, reason);
    const max = this.options.maxForgotten ?? 1024;
    for (const handle of this.forgotten.keys()) {
      if (this.forgotten.size <= max) break;
      this.forgotten.delete(handle);
    }
  }
}
