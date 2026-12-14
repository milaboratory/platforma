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

/** What the tools use of a project they work on; the server gives them the middle layer's `Project`. */
export type ToolProject = Pick<
  Project,
  | "id"
  | "overview"
  | "getBlockState"
  | "getBlockReadiness"
  | "getBlockInitializationParams"
  | "getBlockActionContext"
  | "mutateBlockStorage"
  | "setBlockParams"
  | "addBlock"
  | "updateBlockPack"
  | "deleteBlock"
  | "runBlock"
  | "stopBlock"
  | "reorderBlocks"
  | "getPoolColumns"
  | "getPoolColumnsById"
  | "createPoolTable"
  | "createPoolFrame"
>;

/** What the tools working on a project use of the middle layer the project is of. */
export type ProjectMiddleLayer = Pick<
  MiddleLayer,
  "driverKit" | "internalDriverKit" | "blockRegistryProvider"
>;

export interface ToolContext {
  /** The middle layer the server has now; `null` when not connected. */
  getMl: () => MiddleLayer | null;
  /**
   * The middle layer the server has now, for the tools that work without a project; refuses the
   * call when not connected. A tool working on a project uses the middle layer `withProject`
   * gives it instead.
   */
  requireMl: () => MiddleLayer;
  /** The project's entry in the project list of `ml`; refuses the call when there is none. */
  resolveProject: (projectId: ProjectId, ml: MiddleLayer) => Promise<ProjectListEntry>;
  /**
   * Runs `fn` on the project, loading it when it is not loaded. The server holds the project
   * while `fn` runs, so neither the application nor anyone else can unload it under the call.
   * `fn` is also given the middle layer the project is of, which the server took when the call
   * started: its drivers are the ones that know the project's handles. A reconnect while `fn`
   * runs does not change it. A tool that already took the middle layer gives it as `ml`, and
   * the project is of that one.
   */
  withProject: <T>(
    projectId: ProjectId,
    fn: (project: ToolProject, ml: ProjectMiddleLayer) => Promise<T>,
    ml?: MiddleLayer,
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
