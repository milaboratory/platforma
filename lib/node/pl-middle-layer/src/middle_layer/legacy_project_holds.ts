/** What {@link LegacyProjectHolds} needs of a project hold. */
export interface LegacyHold {
  readonly signal: AbortSignal;
  readonly ended: boolean;
  release(): Promise<void>;
}

/**
 * The holds of the deprecated `openProject` / `closeProject`: one hold per project, taken by the
 * first open and released by a close.
 *
 * The opens and closes of one project run one after another, in the order they were called. So a
 * close that comes while an open is still loading the project waits for that open and then
 * releases its hold, instead of finding nothing to close and leaving the hold the open takes
 * afterwards; an open after that close takes a new hold.
 */
export class LegacyProjectHolds<Id, Hold extends LegacyHold> {
  private readonly holds = new Map<Id, Hold>();
  /** The last open or close of each project, settled or not; the next one waits for it. */
  private readonly tails = new Map<Id, Promise<void>>();

  constructor(
    private readonly acquire: (id: Id) => Promise<Hold>,
    private readonly log: (msg: string) => void,
  ) {}

  /** Takes the hold on `id`, unless it is held already. Rejects when the project cannot be loaded. */
  public async open(id: Id): Promise<void> {
    await this.inTurn(id, async () => {
      if (this.holds.get(id)?.ended === false) return;
      const hold = await this.acquire(id);
      this.holds.set(id, hold);
      // A hold taken from this API (deleted, closed) leaves nothing behind.
      hold.signal.addEventListener(
        "abort",
        () => {
          if (this.holds.get(id) === hold) this.holds.delete(id);
        },
        { once: true },
      );
    });
  }

  /** Releases the hold on `id`, after the opens called before it. Does nothing when not held. */
  public async close(id: Id): Promise<void> {
    await this.inTurn(id, async () => {
      const hold = this.holds.get(id);
      this.holds.delete(id);
      if (hold === undefined || hold.ended) {
        this.log(`closeProject: project ${String(id)} is not held by openProject`);
        return;
      }
      await hold.release();
    });
  }

  /** Whether `id` is held, for tests. */
  public has(id: Id): boolean {
    return this.holds.get(id)?.ended === false;
  }

  /** Runs `op` after the opens and closes of `id` called before it. */
  private async inTurn(id: Id, op: () => Promise<void>): Promise<void> {
    const previous = this.tails.get(id) ?? Promise.resolve();
    const result = previous.then(op);
    const tail = result.catch(() => {});
    this.tails.set(id, tail);
    void tail.then(() => {
      if (this.tails.get(id) === tail) this.tails.delete(id);
    });
    await result;
  }
}
