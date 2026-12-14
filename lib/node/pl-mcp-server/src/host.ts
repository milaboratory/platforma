import type { BlockPackProvider } from "@milaboratories/pl-middle-layer";
import type { BlockId, ProjectId } from "@milaboratories/pl-model-common";

/**
 * What the application hosting the server does for it: the work the server cannot do itself. The
 * server calls each callback unbound, as a plain function: `this` is not the object given.
 */
export interface PlMcpServerCallbacks {
  onProjectCreated?: (projectId: ProjectId) => void | Promise<void>;
  onProjectDeleted?: (projectId: ProjectId) => void | Promise<void>;
  /** List available blocks from all configured registries. */
  listAvailableBlocks?: (query?: string) => Promise<unknown[]>;
  /** Show a block to the user: the application's window navigates to it. */
  selectBlock?: (projectId: ProjectId, blockId: BlockId) => Promise<void>;
  /** Read recent lines from the application log. */
  readAppLog?: (lines: number, search?: string) => Promise<string>;
  /** List saved server connections. */
  listConnections?: () => Promise<ServerConnection[]>;
  /** Connect to a server. */
  connectToServer?: (
    addr: string,
    login: string,
    password?: string,
  ) => Promise<{ status: string; message: string }>;
  /** Get current connection status. */
  getConnectionStatus?: () => Promise<{
    connected: boolean;
    type?: string;
    addr?: string;
    login?: string;
  }>;
  /** Disconnect from current server. */
  disconnect?: () => Promise<void>;
  /**
   * Get detailed info about a specific block package. `registry` is what the agent gave: the
   * `registryId` list_available_blocks returns, or the address of a remote registry.
   */
  getBlockInfo?: (
    registry: string,
    organization: string,
    name: string,
    version: string,
  ) => Promise<unknown>;
  /**
   * Where the blocks of a template come from (create_project_from_template): the block registries
   * the application reads, the provider its own Create Project from Template uses. Asked once per
   * call, so a change of the application's registries counts from the next call. Without it,
   * create_project_from_template creates nothing and says it is not available.
   */
  templateBlockPackProvider?: () => Promise<BlockPackProvider>;
}

export interface ServerConnection {
  addr: string;
  login: string;
  coreVersion?: string;
  lastConnected?: string;
}
