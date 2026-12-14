import type { PlClient, PlTransaction } from "@milaboratories/pl-client";

type TxOptions = Parameters<PlClient["withWriteTx"]>[2];

/**
 * Wraps `pl.withWriteTx` so that `after` runs once a write transaction has returned, before its
 * caller sees the result: for a project action, after the commit and before the action's own
 * post-commit refresh. Returns the function that puts the original back.
 *
 * `after` gets the transaction name, e.g. `ProjectAction: addBlock`, and runs for every write
 * transaction until restored; it is not run for the transactions it makes itself.
 */
export function afterWriteTx(pl: PlClient, after: (name: string) => Promise<void>): () => void {
  const unwrapped = pl.withWriteTx;
  const original = unwrapped.bind(pl);
  let inHook = false;
  pl.withWriteTx = async <T>(
    name: string,
    body: (tx: PlTransaction) => Promise<T>,
    ops?: TxOptions,
  ): Promise<T> => {
    const result = await original(name, body, ops);
    if (!inHook) {
      inHook = true;
      try {
        await after(name);
      } finally {
        inHook = false;
      }
    }
    return result;
  };
  return () => {
    pl.withWriteTx = unwrapped;
  };
}

/** Runs `action` once, after the first write transaction named `name` returns. */
export function onceAfterWriteTx(
  pl: PlClient,
  name: string,
  action: () => Promise<void>,
): { restore: () => void; fired: () => boolean } {
  let fired = false;
  const restore = afterWriteTx(pl, async (txName) => {
    if (fired || txName !== name) return;
    fired = true;
    await action();
  });
  return { restore, fired: () => fired };
}

/** Counts the write transactions by name as they start, from now until restored. */
export function countWriteTx(pl: PlClient): {
  count: (name: string) => number;
  restore: () => void;
} {
  const counts = new Map<string, number>();
  const unwrapped = pl.withWriteTx;
  const original = unwrapped.bind(pl);
  pl.withWriteTx = async <T>(
    name: string,
    body: (tx: PlTransaction) => Promise<T>,
    ops?: TxOptions,
  ): Promise<T> => {
    counts.set(name, (counts.get(name) ?? 0) + 1);
    return await original(name, body, ops);
  };
  return {
    count: (name) => counts.get(name) ?? 0,
    restore: () => {
      pl.withWriteTx = unwrapped;
    },
  };
}
