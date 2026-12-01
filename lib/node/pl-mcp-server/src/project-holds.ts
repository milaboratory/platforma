import type { ProjectHolder, ProjectId } from "@milaboratories/pl-middle-layer";

/** A hold on a loaded project, as {@link ProjectHolds} uses it: the middle layer's `ProjectHandle`. */
export interface Hold<P> {
  readonly project: P;
  readonly signal: AbortSignal;
  readonly ended: boolean;
  release(): Promise<void>;
}

/** Where holds come from: the middle layer, or a fake of it in tests. */
export interface HoldSource<P> {
  acquireProject(id: ProjectId, holder: ProjectHolder): Promise<Hold<P>>;
}

/** Why {@link ProjectHolds} gave a kept hold back. */
export type KeptHoldRelease = "idle" | "release-all" | "dropped";

export interface ProjectHoldsOptions<P = unknown> {
  /** The holder every hold is taken under. */
  holder: ProjectHolder;
  /** How long a project stays held after the last call on it ended. */
  idleMs: number;
  /** Told about every kept hold given back. */
  onRelease?: (id: ProjectId, reason: KeptHoldRelease) => void;
  /**
   * Asked when the idle time of a kept hold is over: how much work the project still does that
   * needs it loaded (Q-002: imports to upload). More than 0 keeps the hold for another idle time;
   * 0, or a failed check, gives it back.
   */
  pendingWork?: (id: ProjectId, project: P) => Promise<number>;
  /** Told about every kept hold the idle time did not end, with what {@link pendingWork} said. */
  onKeep?: (id: ProjectId, reason: KeptHoldKeep, pending: number) => void;
}

/** Why {@link ProjectHolds} kept a hold past its idle time. */
export type KeptHoldKeep = "imports";

type Kept<P> = {
  source: HoldSource<P>;
  hold: Hold<P>;
  timer: NodeJS.Timeout;
  /** Counts the calls that ended on the project: a check that started before one is stale. */
  uses: number;
};

/**
 * The MCP server's holds on projects.
 *
 * Every call takes a hold of its own for as long as it runs, so nobody else's release can destroy
 * the project under it. When the call ends, one hold per project is kept for `idleMs` more, so a
 * run of calls on a project does not load it again for each call; the idle time restarts with
 * every call. A kept hold the middle layer ends (the project was deleted, the middle layer closed)
 * is forgotten.
 *
 * When the idle time is over and the project still has work that needs it loaded (Q-002: files
 * being uploaded, which stop when the project is unloaded), the hold is kept for another idle
 * time, as often as that holds.
 */
export class ProjectHolds<P> {
  private readonly kept = new Map<ProjectId, Kept<P>>();
  /** Counts {@link releaseAll}: a call that started before the last one keeps nothing. */
  private generation = 0;

  constructor(private readonly options: ProjectHoldsOptions<P>) {}

  /** Runs `fn` on the project while holding it. */
  async use<T>(source: HoldSource<P>, id: ProjectId, fn: (project: P) => Promise<T>): Promise<T> {
    const generation = this.generation;
    const hold = await source.acquireProject(id, this.options.holder);
    try {
      return await fn(hold.project);
    } finally {
      if (generation === this.generation) this.keep(source, id, hold);
      else void hold.release();
    }
  }

  /**
   * Gives back every kept hold. Holds of calls still running are given back when those calls end,
   * not kept.
   */
  releaseAll(): void {
    this.generation++;
    for (const id of this.kept.keys()) this.release(id, "release-all");
  }

  /** The projects held between calls. */
  get keptProjects(): ProjectId[] {
    return [...this.kept.keys()];
  }

  /** Makes the hold of a finished call the kept one, or gives it back when one is kept already. */
  private keep(source: HoldSource<P>, id: ProjectId, hold: Hold<P>): void {
    const current = this.kept.get(id);
    if (current !== undefined && (current.source !== source || current.hold.ended)) {
      // Kept on a middle layer that is no longer the server's, or ended under us.
      this.release(id, "dropped");
    }
    if (hold.ended) return;

    const kept = this.kept.get(id);
    if (kept !== undefined) {
      void hold.release();
      kept.uses++;
      kept.timer.refresh();
      return;
    }

    const entry: Kept<P> = {
      source,
      hold,
      uses: 0,
      timer: setTimeout(() => void this.idle(id, entry), this.options.idleMs),
    };
    entry.timer.unref();
    hold.signal.addEventListener(
      "abort",
      () => {
        if (this.kept.get(id) !== entry) return;
        clearTimeout(entry.timer);
        this.kept.delete(id);
      },
      { once: true },
    );
    this.kept.set(id, entry);
  }

  /** The idle time of a kept hold is over: keep it while the project has pending work. */
  private async idle(id: ProjectId, entry: Kept<P>): Promise<void> {
    if (this.kept.get(id) !== entry) return;
    const check = this.options.pendingWork;
    if (check === undefined) return this.release(id, "idle");
    const uses = entry.uses;
    let pending: number;
    try {
      pending = await check(id, entry.hold.project);
    } catch {
      pending = 0;
    }
    // Released, replaced, or used meanwhile: a call that ended restarted the idle time.
    if (this.kept.get(id) !== entry || entry.uses !== uses) return;
    if (pending > 0) {
      entry.timer.refresh();
      this.options.onKeep?.(id, "imports", pending);
      return;
    }
    this.release(id, "idle");
  }

  private release(id: ProjectId, reason: KeptHoldRelease): void {
    const entry = this.kept.get(id);
    if (entry === undefined) return;
    clearTimeout(entry.timer);
    this.kept.delete(id);
    void entry.hold.release();
    this.options.onRelease?.(id, reason);
  }
}
