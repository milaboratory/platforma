import type {
  AuthorMarker,
  MiddleLayer,
  Project,
  ProjectId,
  ProjectListEntry,
} from "@milaboratories/pl-middle-layer";
import type { PlMcpServerCallbacks } from "../server";

export type { AuthorMarker };

export interface ToolContext {
  getMl: () => MiddleLayer | null;
  requireMl: () => MiddleLayer;
  resolveProject: (projectId: ProjectId) => Promise<ProjectListEntry>;
  getOpenedProject: (projectId: ProjectId) => Promise<Project>;
  callbacks: PlMcpServerCallbacks;
  /**
   * Returns the marker for the next write made through MCP. All writes of one server instance carry
   * the same `authorId`, whichever client asked for them, and a `localVersion` that grows with
   * every call.
   */
  getAuthorMarker: () => AuthorMarker;
}

/**
 * Makes the author markers of one writer: every call returns a marker with `authorId` and the next
 * `localVersion`, counted from 1.
 */
export function authorMarkerSource(authorId: string): () => AuthorMarker {
  let localVersion = 0;
  return () => ({ authorId, localVersion: ++localVersion });
}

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
  /** Acts on the application window or runs given code: the effect depends on what it hits. */
  unpredictable: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
} as const satisfies Record<string, ToolHints>;

export function textResult(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
  };
}

/** Return an MCP error result with an actionable hint for the AI agent. */
export function errorResult(message: string, hint?: string) {
  const text = hint ? `${message}\n\nHint: ${hint}` : message;
  return {
    content: [{ type: "text" as const, text }],
    isError: true,
  };
}
