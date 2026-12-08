import type {
  AuthorMarker,
  MiddleLayer,
  Project,
  ProjectHolder,
  ProjectId,
  ProjectListEntry,
} from "@milaboratories/pl-middle-layer";
import type { AgentTables } from "../agent-table-registry";
import type { PlMcpServerCallbacks } from "../host";
import type { McpInstanceId } from "../instance-id";

export type { AuthorMarker };

export interface ToolContext {
  getMl: () => MiddleLayer | null;
  requireMl: () => MiddleLayer;
  resolveProject: (projectId: ProjectId) => Promise<ProjectListEntry>;
  /**
   * Runs `fn` on the project, loading it when it is not loaded. The server holds the project
   * while `fn` runs, so neither the application nor anyone else can unload it under the call.
   * `fn` is also given the middle layer the project is of, which the server took when the call
   * started: its drivers are the ones that know the project's handles.
   */
  withProject: <T>(
    projectId: ProjectId,
    fn: (project: Project, ml: MiddleLayer) => Promise<T>,
  ) => Promise<T>;
  /**
   * The tables agents built with create_table, by handle: reads find their project here, and
   * the server gives them back when they expire, are dropped or lose their project.
   */
  agentTables: AgentTables;
  /** The holder of this server's holds, as the middle layer's `projectHolders` lists them. */
  projectHolder: ProjectHolder;
  /** How many tool calls of this server are working on the project now. */
  callsInFlight: (projectId: ProjectId) => number;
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
export function authorMarkerSource(authorId: McpInstanceId): () => AuthorMarker {
  let localVersion = 0;
  return () => ({ authorId, localVersion: ++localVersion });
}
