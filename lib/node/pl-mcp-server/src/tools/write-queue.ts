import type { BlockId } from "@milaboratories/pl-model-common";

/**
 * How long a queued change may hold up the ones queued after it, in milliseconds. A change that
 * takes longer keeps running, but the next one starts: one stuck write must not stop every later
 * write to its block for good. The writes of block data keep their precondition (Q-018), so a
 * write that starts early still does not overwrite a newer value unseen.
 */
export const QUEUED_TASK_TIMEOUT_MS = 300_000;

/** What a change is queued under: one block of the project, or the project's block list. */
export type WriteScope = { blockId: BlockId } | "project";

/**
 * The changes this server makes to one project, one at a time where they touch the same thing
 * (Q-020): the changes of one block (its data, its block pack, its removal) run one after another,
 * and changes of the block list (adding a block, reordering) run alone, after every change queued
 * before them and before every change queued after them. Changes of different blocks run side by
 * side.
 */
export class WriteQueue {
  private projectTail: Promise<void> = Promise.resolve();
  private readonly blockTails = new Map<BlockId, Promise<void>>();

  constructor(private readonly taskTimeoutMs: number = QUEUED_TASK_TIMEOUT_MS) {}

  /** Runs `fn` when the changes queued before it under `scope` are over; returns what it returns. */
  async run<T>(scope: WriteScope, fn: () => Promise<T>): Promise<T> {
    const before =
      scope === "project"
        ? [this.projectTail, ...this.blockTails.values()]
        : [this.projectTail, this.blockTails.get(scope.blockId) ?? Promise.resolve()];
    const run = Promise.all(before).then(fn);
    const tail = this.bounded(run);
    if (scope === "project") {
      // Every change of a block queued from now on waits for this one, and this one for every
      // change of a block queued before.
      this.projectTail = tail;
      this.blockTails.clear();
    } else {
      this.blockTails.set(scope.blockId, tail);
      void tail.then(() => {
        if (this.blockTails.get(scope.blockId) === tail) this.blockTails.delete(scope.blockId);
      });
    }
    return await run;
  }

  /** Settles when `run` does, or after {@link taskTimeoutMs}, whichever comes first; never fails. */
  private bounded(run: Promise<unknown>): Promise<void> {
    return new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, this.taskTimeoutMs);
      timer.unref?.();
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      run.then(done, done);
    });
  }
}

const queues = new WeakMap<object, WriteQueue>();

/** The write queue of a loaded project; one per project object, made on first use. */
export function writeQueueOf(project: object): WriteQueue {
  let queue = queues.get(project);
  if (queue === undefined) {
    queue = new WriteQueue();
    queues.set(project, queue);
  }
  return queue;
}
