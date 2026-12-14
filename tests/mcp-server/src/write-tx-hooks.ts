import type { PlClient, PlTransaction } from "@milaboratories/pl-client";

type TxOptions = Parameters<PlClient["withWriteTx"]>[2];

/**
 * Runs `action` once, right after the first write transaction named `name` returns: for a project
 * action, after its commit and before the middle layer refreshes the project tree for it. The
 * caller sees the transaction's result only once `action` has finished.
 */
export function onceAfterWriteTx(
  pl: PlClient,
  name: string,
  action: () => Promise<void>,
): { restore: () => void; fired: () => boolean } {
  const unwrapped = pl.withWriteTx;
  const original = unwrapped.bind(pl);
  let fired = false;
  pl.withWriteTx = async <T>(
    txName: string,
    body: (tx: PlTransaction) => Promise<T>,
    ops?: TxOptions,
  ): Promise<T> => {
    const result = await original(txName, body, ops);
    if (!fired && txName === name) {
      fired = true;
      await action();
    }
    return result;
  };
  return {
    restore: () => {
      pl.withWriteTx = unwrapped;
    },
    fired: () => fired,
  };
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
