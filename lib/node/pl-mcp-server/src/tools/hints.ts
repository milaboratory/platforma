/**
 * The four behaviour hints of a tool, all stated. A client reads a missing hint as the worst case
 * (not read-only, destructive, not idempotent, open world), so no tool leaves one out.
 */
export type ToolHints = {
  /** The tool changes nothing. */
  readOnlyHint: boolean;
  /** The tool may replace or discard existing data or work, not only add to it. */
  destructiveHint: boolean;
  /** Calling the tool again with the same arguments changes nothing further. */
  idempotentHint: boolean;
  /** The tool reaches beyond the application and the backend it is connected to. */
  openWorldHint: boolean;
};

/** The hint sets tools choose from. A tool that fits none spreads the nearest one and overrides. */
export const hints = {
  /** Reads state; safe to call in parallel and to repeat. */
  read: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  /** Adds something or starts something; a second call does it again. Loses nothing. */
  additive: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  /** Puts the application into a state; a second call changes nothing. Loses nothing. */
  idempotent: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  /** Replaces or discards data, configuration or running work; a second call changes nothing more. */
  destructive: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
} as const satisfies Record<string, ToolHints>;
