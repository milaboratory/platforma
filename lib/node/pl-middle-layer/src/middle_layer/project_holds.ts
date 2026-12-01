import type { Branded } from "@milaboratories/pl-model-common";
import type { MiLogger } from "@milaboratories/ts-helpers";
import type { ProjectId } from "../model/project_model";
import { notListedError } from "../mutator/list";
import type { Project } from "./project";

/**
 * Who holds a loaded project: a free-form label for diagnostics, logs and `refuseIfHeldBy`, e.g.
 * `desktop` or `mcp:mcp-1a2b3c4d`. Not an identity: two holds with the same label are two holds.
 */
export type ProjectHolder = Branded<string, "ProjectHolder">;

/** Brands a label as a {@link ProjectHolder}; each holder makes its label once. */
export function asProjectHolder(label: string): ProjectHolder {
  return label as ProjectHolder;
}

/** Why a {@link ProjectHandle} stopped holding its project. */
export type ProjectHandleEnd =
  /** The holder gave the hold back. */
  | "released"
  /** The project was deleted, here or by another client. */
  | "deleted"
  /** The middle layer was closed. */
  | "closed";

/**
 * One holder's hold on a loaded project. A project stays loaded while anyone holds it, and is
 * destroyed when the last hold is given back; nobody else's release can take it from under a
 * holder. Every holder releases its own handle exactly when it is done with the project.
 */
export interface ProjectHandle extends AsyncDisposable {
  readonly id: ProjectId;
  /** Who holds the project; see {@link ProjectHolder}. */
  readonly holder: ProjectHolder;
  /** The loaded project. Throws once the handle has ended. */
  readonly project: Project;
  /** Aborted when this handle stops holding; `signal.reason` is a {@link ProjectHandleEnd}. */
  readonly signal: AbortSignal;
  /** Whether this handle no longer holds the project. */
  readonly ended: boolean;
  /** Gives the hold back. Idempotent; never throws; resolves when a destroy it caused has finished. */
  release(): Promise<void>;
}

/**
 * Thrown by a delete that was told to refuse while the project is held: the project is untouched.
 * `holders` are the labels of the holds (finished or still loading) that caused the refusal.
 */
export class ProjectInUseError extends Error {
  override name = "ProjectInUseError";

  constructor(
    readonly projectId: ProjectId,
    readonly holders: ProjectHolder[],
  ) {
    super(`Project ${projectId} is in use by ${holders.join(", ")}`);
  }
}

/** Whether `error` is a {@link ProjectInUseError}, also across copies of this package. */
export function isProjectInUseError(error: unknown): error is ProjectInUseError {
  return error instanceof Error && error.name === "ProjectInUseError";
}

/** What {@link ProjectSlots} needs from a loaded project. */
export interface SlotProject {
  destroy(): Promise<void>;
  snapshotOnClose(): Promise<void>;
}

/** What {@link ProjectSlots} is built on. */
export interface ProjectSlotsDeps<P extends SlotProject> {
  /** Loads a project. The loaded project calls `onGone` when it finds it was deleted elsewhere. */
  load: (id: ProjectId, onGone: (project: P) => void) => Promise<P>;
  /**
   * Asked after a load failed: whether the project is gone from the project list. A project
   * deleted while it loads fails the load with whatever the backend said; it is reported as not
   * found instead. Resolves `false` when it cannot tell.
   */
  isDeleted: (id: ProjectId) => Promise<boolean>;
  /** Keeps a close-boundary snapshot write, so the middle layer's close can drain it. */
  trackSnapshotWrite: (write: Promise<void>) => void;
  /** Receives the ids of the open projects every time that set changes. */
  publish: (open: ProjectId[]) => void;
  logger: Pick<MiLogger, "info" | "warn">;
}

/** One project's place in {@link ProjectSlots}: loading, open, or being destroyed. */
class Slot<P> {
  state: "loading" | "open" | "closing" = "loading";
  project: P | undefined = undefined;
  readonly holds = new Set<SlotHandle<P>>();
  /** Acquires waiting for the load. The slot is not closed while any wait. */
  waiting = 0;
  /** Set when the slot was taken away from its holders rather than released. */
  evicted: ProjectHandleEnd | undefined = undefined;
  /** The destroy, once the slot is closing. */
  closed: Promise<void> | undefined = undefined;
  readonly load: Promise<P>;

  constructor(run: (slot: Slot<P>) => Promise<P>) {
    this.load = run(this);
  }
}

/** A hold handed out by {@link ProjectSlots}. */
export class SlotHandle<P> {
  private readonly controller = new AbortController();

  constructor(
    readonly id: ProjectId,
    readonly holder: ProjectHolder,
    private readonly loaded: P,
    private readonly slot: Slot<P>,
    private readonly owner: { release(handle: SlotHandle<P>, slot: Slot<P>): Promise<void> },
  ) {}

  get project(): P {
    if (this.ended)
      throw new Error(
        `The hold of ${this.holder} on project ${this.id} has ended: ${String(this.signal.reason)}`,
      );
    return this.loaded;
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get ended(): boolean {
    return this.controller.signal.aborted;
  }

  /** Ends the hold without touching the slot; the caller does the bookkeeping. */
  end(reason: ProjectHandleEnd): void {
    this.controller.abort(reason);
  }

  release(): Promise<void> {
    return this.owner.release(this, this.slot);
  }

  [Symbol.asyncDispose](): Promise<void> {
    return this.release();
  }
}

const noop = () => {};

/**
 * The loaded projects of a middle layer and their holders.
 *
 * At most one project object exists per id: concurrent acquires share one load, and an acquire
 * that comes while the project is being destroyed waits for the destroy and loads it anew. The
 * project is destroyed when its last hold is released, when it is deleted, and when the middle
 * layer closes. Every state change that matters to a release happens synchronously, so a release
 * that is not awaited followed at once by an acquire is safe.
 */
export class ProjectSlots<P extends SlotProject> {
  private readonly slots = new Map<ProjectId, Slot<P>>();
  /** The labels of the acquires not answered yet, per project; a label once per acquire. */
  private readonly pending = new Map<ProjectId, ProjectHolder[]>();
  /** The deletes in flight, per project. Acquires of the project wait for them. */
  private readonly deletes = new Map<ProjectId, Promise<void>>();
  private closing = false;

  constructor(private readonly deps: ProjectSlotsDeps<P>) {}

  /**
   * Takes a hold on the project, loading it when nobody holds it. From the call on, `holder` is
   * among the project's {@link holders}, also while the project loads.
   */
  async acquire(id: ProjectId, holder: ProjectHolder): Promise<SlotHandle<P>> {
    if (this.closing) throw new Error("Middle layer is closed");
    this.addPending(id, holder);
    try {
      for (;;) {
        if (this.closing) throw new Error("Middle layer is closed");
        const deleting = this.deletes.get(id);
        if (deleting !== undefined) {
          await deleting;
          continue;
        }
        const slot = this.slots.get(id) ?? this.startLoad(id, holder);
        if (slot.state === "closing") {
          await slot.closed;
          continue;
        }
        if (slot.state === "loading") {
          slot.waiting++;
          try {
            await slot.load;
          } finally {
            slot.waiting--;
          }
          // A finished load leaves the slot open unless it was evicted meanwhile.
          if (slot.evicted !== undefined) throw evictionError(id, slot.evicted);
        }
        return this.addHold(slot, id, holder);
      }
    } finally {
      this.removePending(id, holder);
    }
  }

  /** The loaded project, when the slot is open, whoever holds it. */
  get(id: ProjectId): P | undefined {
    const slot = this.slots.get(id);
    return slot?.state === "open" ? slot.project : undefined;
  }

  /**
   * Labels of the live holds on the project and of the acquires of it not answered yet, one per
   * hold or acquire; empty when nobody holds or acquires it.
   */
  holders(id: ProjectId): ProjectHolder[] {
    const slot = this.slots.get(id);
    const held = slot === undefined ? [] : [...slot.holds].map((h) => h.holder);
    return [...held, ...(this.pending.get(id) ?? [])];
  }

  /**
   * Deletes the project with `remove` (the backend write) and takes it from every holder, as
   * {@link evict} with `deleted` does. Acquires of the project that come while it runs wait for it,
   * and then find the project gone.
   *
   * With `refuseIfHeldBy`, the delete is refused with a {@link ProjectInUseError}, and `remove`
   * not run, when any of the {@link holders} at the start, loading ones included, is one it
   * returns `true` for. The check and the start of the delete happen at once: no acquire comes in
   * between.
   */
  async delete(
    id: ProjectId,
    remove: () => Promise<void>,
    refuseIfHeldBy?: (holder: ProjectHolder) => boolean,
  ): Promise<void> {
    // One delete of a project at a time; a later one finds the project gone.
    for (let earlier = this.deletes.get(id); earlier !== undefined; earlier = this.deletes.get(id))
      await earlier;
    if (refuseIfHeldBy !== undefined) {
      const refused = this.holders(id).filter(refuseIfHeldBy);
      if (refused.length > 0) throw new ProjectInUseError(id, refused);
    }
    let evicted: Promise<void> = Promise.resolve();
    const run = (async () => {
      await remove();
      // Before the waiting acquires go on, so none of them gets a hold that is ending.
      evicted = this.evict(id, "deleted");
    })();
    const gate = run.then(noop, noop);
    this.deletes.set(id, gate);
    try {
      await run;
    } finally {
      if (this.deletes.get(id) === gate) this.deletes.delete(id);
    }
    await evicted;
  }

  /**
   * Takes the project away from all its holders: every hold ends with `reason`, a load in flight
   * is discarded, and the loaded project is destroyed without a snapshot. Resolves when the destroy
   * has finished. A load in flight is not waited for (the eviction may come from inside it): it
   * destroys its project when it finishes, and the acquires waiting for it are rejected.
   */
  evict(id: ProjectId, reason: ProjectHandleEnd): Promise<void> {
    const slot = this.slots.get(id);
    if (slot === undefined) return Promise.resolve();
    if (slot.state === "loading") {
      slot.evicted = reason;
      slot.state = "closing";
      // An acquire meanwhile waits for this, then loads anew.
      slot.closed = slot.load.then(noop, noop).finally(() => this.remove(id, slot));
      this.deps.logger.info(`project ${id}: load discarded (${reason})`);
      return Promise.resolve();
    }
    if (slot.state === "open") {
      slot.evicted = reason;
      for (const hold of slot.holds) hold.end(reason);
      slot.holds.clear();
      this.close(slot, id, reason, undefined, false);
    }
    return slot.closed ?? Promise.resolve();
  }

  /**
   * Ends every hold with `closed`, destroys every loaded project and refuses later acquires.
   * Resolves when every project is destroyed, those of loads in flight included: such a load runs
   * to its end, and its project is destroyed then.
   */
  async closeAll(): Promise<void> {
    this.closing = true;
    const slots = [...this.slots.entries()];
    await Promise.all(slots.map(([id]) => this.evict(id, "closed")));
    await Promise.all(slots.map(([, slot]) => slot.closed));
  }

  /** @internal Called by {@link SlotHandle.release}. */
  release(handle: SlotHandle<P>, slot: Slot<P>): Promise<void> {
    if (handle.ended) return slot.closed ?? Promise.resolve();
    handle.end("released");
    slot.holds.delete(handle);
    if (slot.state === "open" && slot.holds.size === 0 && slot.waiting === 0)
      this.close(slot, handle.id, "released", handle.holder, true);
    return slot.closed ?? Promise.resolve();
  }

  private startLoad(id: ProjectId, holder: ProjectHolder): Slot<P> {
    const startedAt = Date.now();
    const slot = new Slot<P>(async (s) => {
      let project: P;
      try {
        project = await this.deps.load(id, (p) => this.onGone(id, p));
      } catch (e: unknown) {
        // A load that failed because the project was deleted under it says so plainly, also when
        // the delete was not seen here yet.
        if (s.evicted !== undefined) throw evictionError(id, s.evicted);
        if (await this.isDeleted(id)) throw notListedError("Project", id);
        throw e;
      }
      if (s.evicted !== undefined) {
        await destroyQuietly(project, this.deps.logger);
        throw evictionError(id, s.evicted);
      }
      s.project = project;
      s.state = "open";
      this.publish();
      this.deps.logger.info(`project ${id}: loaded for ${holder} in ${Date.now() - startedAt} ms`);
      return project;
    });
    this.slots.set(id, slot);
    slot.load.catch((e: unknown) => {
      // A load that was evicted is removed by the eviction.
      if (slot.state !== "loading") return;
      this.remove(id, slot);
      this.deps.logger.info(
        `project ${id}: load for ${holder} failed: ${e instanceof Error ? e.message : String(e)}`,
      );
    });
    return slot;
  }

  private addHold(slot: Slot<P>, id: ProjectId, holder: ProjectHolder): SlotHandle<P> {
    if (slot.project === undefined) throw new Error(`Project ${id} is open but not loaded`);
    const handle = new SlotHandle(id, holder, slot.project, slot, this);
    slot.holds.add(handle);
    return handle;
  }

  /** Starts destroying an open slot. Everything before the first await happens synchronously. */
  private close(
    slot: Slot<P>,
    id: ProjectId,
    cause: ProjectHandleEnd,
    holder: ProjectHolder | undefined,
    snapshot: boolean,
  ): void {
    const project = slot.project;
    if (project === undefined) throw new Error(`Project ${id} is open but not loaded`);
    slot.state = "closing";
    this.publish();
    // The capture inside is synchronous and needs the tree alive, so it comes before destroy.
    if (snapshot) this.deps.trackSnapshotWrite(project.snapshotOnClose());
    slot.closed = (async () => {
      try {
        await destroyQuietly(project, this.deps.logger);
      } finally {
        this.remove(id, slot);
      }
      this.deps.logger.info(
        `project ${id}: destroyed (${cause}${holder === undefined ? "" : ` by ${holder}`})`,
      );
    })();
  }

  private async isDeleted(id: ProjectId): Promise<boolean> {
    try {
      return await this.deps.isDeleted(id);
    } catch {
      return false;
    }
  }

  private addPending(id: ProjectId, holder: ProjectHolder): void {
    const labels = this.pending.get(id);
    if (labels === undefined) this.pending.set(id, [holder]);
    else labels.push(holder);
  }

  private removePending(id: ProjectId, holder: ProjectHolder): void {
    const labels = this.pending.get(id);
    if (labels === undefined) return;
    const at = labels.indexOf(holder);
    if (at >= 0) labels.splice(at, 1);
    if (labels.length === 0) this.pending.delete(id);
  }

  private onGone(id: ProjectId, project: P): void {
    const slot = this.slots.get(id);
    if (slot === undefined) return;
    if (slot.project !== project && slot.state !== "loading") return;
    this.deps.logger.info(`project ${id}: deleted elsewhere`);
    void this.evict(id, "deleted");
  }

  private remove(id: ProjectId, slot: Slot<P>): void {
    if (this.slots.get(id) === slot) this.slots.delete(id);
  }

  private publish(): void {
    const open: ProjectId[] = [];
    for (const [id, slot] of this.slots) if (slot.state === "open") open.push(id);
    this.deps.publish(open);
  }
}

function evictionError(id: ProjectId, reason: ProjectHandleEnd): Error {
  return reason === "deleted" ? notListedError("Project", id) : new Error("Middle layer is closed");
}

async function destroyQuietly(project: SlotProject, logger: Pick<MiLogger, "warn">): Promise<void> {
  try {
    await project.destroy();
  } catch (e: unknown) {
    logger.warn(new Error("Project destroy failed", { cause: e }));
  }
}
