import type { PTableHandle, ProjectId } from "@milaboratories/pl-model-common";
import { ProjectHolds, type ProjectHoldsOptions } from "./project-holds";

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

/** What {@link AgentTables.add} did with a table. */
export type TableAdded =
  /** Kept; `evicted`: the handles of the tables dropped to stay within the cap. */
  | { readonly type: "added"; readonly evicted: PTableHandle[] }
  /**
   * Not kept, and given back: the registry was emptied ({@link AgentTables.releaseAll}) after the
   * call that built it started, so it belongs to a connection the server no longer has.
   */
  | { readonly type: "reset" };

type Entry = {
  readonly handle: PTableHandle;
  /** The projects the table was built over, each with its own reference. */
  readonly refs: Map<ProjectId, HeldTable>;
  readonly timer: NodeJS.Timeout;
  /**
   * The calls of `create_table` that added the table and did not {@link AgentTables.abandon} it:
   * those that answered its handle, and those still running.
   */
  claims: number;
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
 * entry. For each project it keeps the reference built last, and gives the one it replaces back,
 * so whether the table is stale is told by the newest build. Every build is a claim on the entry;
 * a build that is not answered gives its claim back ({@link abandon}), and only the last claim
 * given back releases the table, so a cancelled build does not take away a table an earlier call
 * answered.
 *
 * {@link releaseAll} starts a new {@link generation}: a call that started before it, on the
 * connection the server no longer has, cannot add its table.
 */
export class AgentTables {
  /** The open tables; the map's order is the order of use, oldest first. */
  private readonly open = new Map<PTableHandle, Entry>();
  /** Handles of tables no longer kept, with the reason; oldest first. */
  private readonly forgotten = new Map<PTableHandle, TableGone>();
  private currentGeneration = 0;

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
   * Counts {@link releaseAll}. A call takes it before its first wait and gives it to {@link add}:
   * a table built across a release of everything is not kept.
   */
  get generation(): number {
    return this.currentGeneration;
  }

  /**
   * Keeps `table`, built over project `projectId`, under `handle`, as a claim of the call that
   * built it; `generation` is {@link generation} as that call found it when it started. A table of
   * a call that started before the last {@link releaseAll} is given back at once and not kept.
   */
  add(
    projectId: ProjectId,
    handle: PTableHandle,
    table: HeldTable,
    generation: number = this.currentGeneration,
  ): TableAdded {
    if (generation !== this.currentGeneration) {
      table.resetState();
      return { type: "reset" };
    }
    this.forgotten.delete(handle);
    const entry = this.open.get(handle);
    if (entry !== undefined) {
      // The newest build replaces the reference of its project: the new one is set before the old
      // one is given back, so the driver never sees the table without a reference.
      const previous = entry.refs.get(projectId);
      entry.refs.set(projectId, table);
      previous?.resetState();
      entry.claims++;
      this.touchEntry(entry);
      return { type: "added", evicted: [] };
    }
    const added: Entry = {
      handle,
      refs: new Map([[projectId, table]]),
      timer: setTimeout(() => this.release(added, "expired"), this.options.idleMs),
      claims: 1,
    };
    added.timer.unref();
    this.open.set(handle, added);
    const evicted: PTableHandle[] = [];
    for (const oldest of this.open.values()) {
      if (this.open.size <= this.options.maxTables) break;
      evicted.push(oldest.handle);
      this.release(oldest, "evicted");
    }
    return { type: "added", evicted };
  }

  /**
   * Gives back the claim of a call that added the table under `handle` and will not answer it (it
   * was cancelled, or failed after adding). The table is released when no claim is left, and its
   * handle is not remembered: nobody was given it. Nothing for a handle that is not open.
   */
  abandon(handle: PTableHandle): void {
    const entry = this.open.get(handle);
    if (entry === undefined) return;
    entry.claims--;
    if (entry.claims <= 0) this.release(entry, undefined);
  }

  /**
   * Looks `handle` up for a read. A table that is open counts as used: its idle time starts again.
   * `stale`: what it was built from may have changed.
   */
  use(handle: PTableHandle): TableLookup {
    const entry = this.open.get(handle);
    if (entry !== undefined) this.touchEntry(entry);
    return this.lookUp(handle);
  }

  /** Looks `handle` up as {@link use} does, without counting it as used. */
  lookUp(handle: PTableHandle): TableLookup {
    const entry = this.open.get(handle);
    if (entry !== undefined) {
      const [projectId] = entry.refs.keys();
      const stale = [...entry.refs.values()].some((t) => t.isChanged());
      return { type: "live", projectId, stale };
    }
    const reason = this.forgotten.get(handle);
    return reason === undefined ? { type: "unknown" } : { type: "gone", reason };
  }

  /** Whether `handle` is an open table built over `projectId`. */
  isOpenIn(handle: PTableHandle, projectId: ProjectId): boolean {
    return this.open.get(handle)?.refs.has(projectId) === true;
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

  /**
   * Gives back every table, and starts a new {@link generation}: a call that started before this
   * cannot add its table.
   */
  releaseAll(reason: TableGone = "reset"): void {
    this.currentGeneration++;
    for (const entry of this.open.values()) this.release(entry, reason);
  }

  /** Gives the table back; `reason` is remembered for its handle, none for a table never answered. */
  private release(entry: Entry, reason: TableGone | undefined): void {
    if (this.open.get(entry.handle) !== entry) return;
    clearTimeout(entry.timer);
    this.open.delete(entry.handle);
    for (const table of entry.refs.values()) table.resetState();
    entry.refs.clear();
    this.forgotten.delete(entry.handle);
    if (reason === undefined) return;
    this.forgotten.set(entry.handle, reason);
    const max = this.options.maxForgotten ?? 1024;
    for (const handle of this.forgotten.keys()) {
      if (this.forgotten.size <= max) break;
      this.forgotten.delete(handle);
    }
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
