import type { ProjectId } from "@milaboratories/pl-model-common";
import type { ProjectMeta } from "./project";

/** Represents single entry in the list of projects owned by current user */
export interface ProjectListEntry {
  /** Unique project identifier in middle layer. Use to operate with given project. */
  id: ProjectId;
  /** Creation timestamp. */
  created: Date;
  /** Last modification timestamp. */
  lastModified: Date;
  /** True if the project is loaded in this middle layer, whoever holds it: the application, an MCP
   * server or any other holder. */
  opened: boolean;
  /** Project meta, namely label */
  meta: ProjectMeta;
  /**
   * Where the production results of the project's blocks stand. Absent when the connected backend
   * cannot keep the list up to date with it cheaply: one that does not advertise
   * `treeChangedSince:v2`.
   */
  blocksStatuses?: ProjectBlocksStatuses;
}

/**
 * How many of a project's blocks are in each status, as the project list sees them: counts, not one
 * status per block. A block
 * is counted the way the project overview reports its `calculationStatus`: a block in limbo, or one
 * never run, is in neither count.
 */
export interface ProjectBlocksStatuses {
  /** Blocks whose production results are not ready yet: being calculated, or waiting to be. */
  readonly running: number;
  /** Blocks whose production results are ready and carry an error. */
  readonly failed: number;
}

// export type ProjectList = ProjectListEntry[];
