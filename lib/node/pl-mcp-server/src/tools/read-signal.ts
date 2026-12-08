/** How long one driver read of a tool (a table, a column's values, a file) may take. */
export const READ_TIMEOUT_MS = 60_000;

/** The signal of one driver read: the tool call's, and {@link READ_TIMEOUT_MS}. */
export function readSignal(callSignal: AbortSignal | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(READ_TIMEOUT_MS);
  return callSignal === undefined ? timeout : AbortSignal.any([callSignal, timeout]);
}
