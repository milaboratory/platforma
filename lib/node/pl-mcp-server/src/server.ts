import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, McpServer, type McpHttpHandler } from "@modelcontextprotocol/server";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import type { MiLogger } from "@milaboratories/helpers";
import { asProjectHolder } from "@milaboratories/pl-middle-layer";
import type { MiddleLayer, Project } from "@milaboratories/pl-middle-layer";
import type { BlockId, Branded, ProjectId } from "@milaboratories/pl-model-common";
import { version } from "../package.json";
import { AgentTables, projectHoldsWithTables } from "./agent-tables";
import type { OwnedHandle } from "./handle-owners";
import { HandleOwners, handlesIn } from "./handle-owners";
import { SERVER_INSTRUCTIONS } from "./instructions";
import type { ProjectHolds } from "./project-holds";
import { findListedProject } from "./project-list";
import type { TxCounters } from "./server-log";
import { ServerLog } from "./server-log";
import type { ToolContext, ToolRegistrar } from "./tools/types";
import { authorMarkerSource } from "./tools/types";
import { registerPingTool } from "./tools/ping";
import { registerConnectionTools } from "./tools/connection";
import { registerProjectTools } from "./tools/projects";
import { registerBlockTools } from "./tools/blocks";
import { registerBlockUpdateTools } from "./tools/block-updates";
import { registerBlockParamsTools } from "./tools/block-params";
import { registerBlockStateTools } from "./tools/block-state";
import { registerBlockActionContextTools } from "./tools/block-action-context";
import { registerAwaitTools } from "./tools/await";
import { registerLogTools } from "./tools/logs";
import { registerDataQueryTools } from "./tools/data-query";
import { registerFileTools } from "./tools/files";
import { registerResultPoolTools } from "./tools/result-pool";
import {
  AGENT_TABLE_IDLE_MS,
  MAX_AGENT_TABLES,
  registerAgentTableTools,
} from "./tools/agent-tables";
import { pendingUploadsOfProject } from "./tools/imports";

export interface PlMcpServerCallbacks {
  onProjectCreated?: (projectId: ProjectId) => void | Promise<void>;
  /** @deprecated Never called: the server has no tool that opens a project. */
  onProjectOpened?: (projectId: ProjectId) => void | Promise<void>;
  /** @deprecated Never called: the server has no tool that closes a project. */
  onProjectClosed?: (projectId: ProjectId) => void | Promise<void>;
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
}

export interface ServerConnection {
  addr: string;
  login: string;
  coreVersion?: string;
  lastConnected?: string;
}

/** Branded type for the MCP server URL secret path segment. */
export type McpSecret = Branded<string, "McpSecret">;

/**
 * Id of one server instance, `mcp-<8 hex>`: the author id of every write the instance makes and the
 * first part of every call id in its log.
 */
export type McpInstanceId = Branded<string, "McpInstanceId">;

/** Makes the id of a new server instance. */
function newMcpInstanceId(): McpInstanceId {
  return `mcp-${randomUUID().slice(0, 8)}` as McpInstanceId;
}

export interface PlMcpServerOptions {
  /** MiddleLayer instance providing access to projects, blocks, etc. Optional — server can start without it. */
  middleLayer?: MiddleLayer;
  /** Port to listen on. */
  port: number;
  /** Secret path segment for URL security. */
  secret: McpSecret;
  /** Optional callbacks for project lifecycle events (e.g. to sync UI state). */
  callbacks?: PlMcpServerCallbacks;
  /**
   * Where the server writes what it does: a line per tool call, the errors of failed calls, slow
   * calls, its start and stop, and the failures outside tool handlers. The secret and the values of
   * secret arguments (`password` and the like) are never written; the error of a failed call is
   * written as it is. Without a logger the server writes nothing.
   */
  logger?: MiLogger;
  /**
   * How long, in milliseconds, the server keeps holding a project after the last tool call on it
   * ended. Holding keeps the project loaded, so the next call does not load it again; the price is
   * the project's maintenance loop running meanwhile. A project whose blocks still have files to
   * upload is held on while the uploads move; after 5 idle times in a row with no byte uploaded
   * (15 minutes at the default) it is let go, and the log says so. Default
   * {@link DEFAULT_PROJECT_IDLE_RELEASE_MS}.
   */
  projectIdleReleaseMs?: number;
}

/** Default of {@link PlMcpServerOptions.projectIdleReleaseMs}: three minutes. */
export const DEFAULT_PROJECT_IDLE_RELEASE_MS = 180_000;

export class PlMcpServer {
  private ml: MiddleLayer | null;
  private port: number;
  private readonly secret: McpSecret;
  private readonly callbacks: PlMcpServerCallbacks;
  private httpServer: Server | undefined;
  /** Serves the MCP requests of the running HTTP server. */
  private handler: McpHttpHandler | undefined;
  /**
   * What the tools work with. One per server instance, so every write made through MCP carries the
   * same author id, whichever client and connection it came from.
   */
  private readonly toolContext: ToolContext;
  /** Writes the server's log; absent when the server was given no logger. */
  private readonly log: ServerLog | undefined;
  /** The server's holds on the projects its tools work on. */
  private readonly holds: ProjectHolds<Project>;
  /**
   * The projects whose block outputs carried each PFrame, PTable or blob handle. A table or blob
   * read holds one of them, as any other call on it does.
   */
  private readonly handleOwners = new HandleOwners(MAX_REMEMBERED_HANDLES);
  /**
   * The tables agents built with create_table. A table goes with the server's hold on its
   * project, at the latest.
   */
  private readonly agentTables = new AgentTables({
    idleMs: AGENT_TABLE_IDLE_MS,
    maxTables: MAX_AGENT_TABLES,
  });

  constructor(options: PlMcpServerOptions) {
    this.ml = options.middleLayer ?? null;
    this.port = options.port;
    this.secret = options.secret;
    this.callbacks = options.callbacks ?? {};
    // Also the first part of every call id in the log, which ties a logged call to the writes it
    // made.
    const instanceId = newMcpInstanceId();
    this.log = options.logger
      ? new ServerLog({
          logger: options.logger,
          instanceId,
          txCounters: () => this.txCounters(),
          secrets: [this.secret],
        })
      : undefined;
    // Every hold the server takes carries this label, so the middle layer can tell them from the
    // holds of the application and of other servers.
    const projectHolder = asProjectHolder(`mcp:${instanceId}`);
    // The agent tables of a project go with the server's hold on it, but not under a call still
    // running on the project.
    this.holds = projectHoldsWithTables<Project>(this.agentTables, {
      holder: projectHolder,
      idleMs: options.projectIdleReleaseMs ?? DEFAULT_PROJECT_IDLE_RELEASE_MS,
      onRelease: (projectId, reason) => this.log?.projectReleased(projectId, reason),
      // Q-002: an upload runs only while its project is loaded, so a project with files still
      // uploading stays held after the agent's last call, while the uploads move.
      pendingWork: async (_projectId, project) => {
        const uploads = await pendingUploadsOfProject(project);
        return { count: uploads.count, progress: uploads.bytesProcessed };
      },
      onKeep: (projectId, reason, pending) => this.log?.projectKept(projectId, reason, pending),
    });
    this.toolContext = {
      getMl: () => this.ml,
      requireMl: () => this.requireMl(),
      resolveProject: (id) => this.resolveProject(id),
      withProject: (id, fn) => this.withProject(id, fn),
      rememberHandles: (projectId, outputs) =>
        this.handleOwners.record(projectId, handlesIn(outputs)),
      withHandleProject: (handle, fn) => this.withHandleProject(handle, fn),
      agentTables: this.agentTables,
      projectHolder,
      callsInFlight: (projectId) => this.holds.callsInFlight(projectId),
      callbacks: this.callbacks,
      getAuthorMarker: authorMarkerSource(instanceId),
    };
  }

  /**
   * Set or update the MiddleLayer instance (e.g. after connecting to a server). The projects held
   * on the previous one are given back.
   */
  setMiddleLayer(ml: MiddleLayer | null | undefined) {
    const next = ml ?? null;
    if (next !== this.ml) {
      this.holds.releaseAll();
      // Handles belong to the driver of the middle layer that made them.
      this.handleOwners.clear();
      this.agentTables.releaseAll();
    }
    this.ml = next;
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}/${this.secret}/mcp`;
  }

  async start(): Promise<void> {
    if (this.httpServer) {
      throw new Error("MCP server is already running");
    }

    const expectedPath = `/${this.secret}/mcp`;

    // Nothing is kept between requests: every request is answered by an MCP server made for it.
    // Clients of the 2025 protocol revisions are served the same way, without a session.
    const handler = createMcpHandler(() => this.createMcpServer(), {
      // A tool can hold a request for minutes (a wait for a block). Answering as an event stream
      // with keep-alives is what keeps a client from timing out while it waits for the headers;
      // without this a 2026-07-28 request gets one JSON body, and no bytes until the tool returns.
      responseMode: "sse",
      // Errors the handler has nobody to answer with, and requests it refused.
      onerror: (error) => this.log?.sdkError(error),
    });
    const serveMcp = toNodeHandler(handler);
    this.handler = handler;

    const requestHandler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
      try {
        // Origin validation — only allow localhost
        if (req.headers.origin !== undefined) {
          try {
            const origin = new URL(req.headers.origin);
            if (origin.hostname !== "localhost" && origin.hostname !== "127.0.0.1") {
              res.writeHead(403, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "Forbidden" }));
              return;
            }
          } catch {
            res.writeHead(403, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Forbidden" }));
            return;
          }
        }

        // Secret path check
        if (req.url !== expectedPath) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Not Found" }));
          return;
        }

        await serveMcp(req, res);
      } catch (error: unknown) {
        // With the headers already sent there is no status left to answer with.
        this.log?.requestFailed(req.method, res.headersSent ? undefined : 500, error);
        if (!res.headersSent) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Internal Server Error" }));
        }
      }
    };

    this.httpServer = createServer(requestHandler);

    const maxRetries = 10;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const server = this.httpServer;
      try {
        await new Promise<void>((resolve, reject) => {
          server.listen(this.port, "127.0.0.1", () => resolve());
          server.once("error", reject);
        });
        // Read back the actual port (important when port is 0)
        const addr = server.address();
        if (addr && typeof addr === "object") {
          this.port = addr.port;
        }
        this.log?.serverStarted(this.port, version);
        return;
      } catch (err: unknown) {
        if (
          err instanceof Error &&
          "code" in err &&
          err.code === "EADDRINUSE" &&
          attempt < maxRetries - 1
        ) {
          server.removeAllListeners();
          this.httpServer = createServer(requestHandler);
          this.port++;
          continue;
        }
        // Nothing is listening: leave the instance as it was before the call, so that `stop()`
        // has nothing to close and a later `start()` is not refused as already running.
        this.httpServer = undefined;
        this.handler = undefined;
        throw err;
      }
    }
  }

  async stop(): Promise<void> {
    this.holds.releaseAll();
    this.agentTables.releaseAll();
    const handler = this.handler;
    this.handler = undefined;
    await handler?.close();

    const server = this.httpServer;
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
        // Requests still being answered would keep the server open until they finish, and a
        // request waiting for a block can take long.
        server.closeAllConnections();
      });
      this.httpServer = undefined;
      this.log?.serverStopped(this.port);
    }
  }

  private createMcpServer(): McpServer {
    const server = new McpServer(
      { name: "pl", title: "Platforma", version },
      // The set of tools never changes while the server runs.
      { capabilities: { tools: { listChanged: false } }, instructions: SERVER_INSTRUCTIONS },
    );
    this.registerTools(server);
    return server;
  }

  private registerTools(server: McpServer): void {
    // The tools are registered through the log, which puts itself around every call. Nothing below
    // sees the server itself, so a tool added here cannot be left out of the log.
    registerAllTools(this.log ? this.log.registrar(server) : server, this.toolContext);
  }

  /** The counters of the backend client in use, for the log; `undefined` when not connected. */
  private txCounters(): TxCounters | undefined {
    const pl = this.ml?.pl;
    if (pl === undefined) return undefined;
    return { client: pl, conflicts: pl.txConflictStat.txCount };
  }

  /** Throws if MiddleLayer is not available (not connected to a server). */
  private requireMl(): MiddleLayer {
    if (!this.ml) throw new Error("Not connected to a server. Use connect_to_server first.");
    return this.ml;
  }

  /**
   * Resolves a project from the list by its projectId: the list as the middle layer last read it,
   * read again from the backend only when the project is not in it (see {@link findListedProject}).
   */
  private async resolveProject(projectId: ProjectId, ml: MiddleLayer = this.requireMl()) {
    const entry = await findListedProject(ml.projectList, projectId);
    if (!entry) throw new Error(`Project ${projectId} not found`);
    return entry;
  }

  /**
   * Runs `fn` on the project, loading it when nobody holds it. The project is held while `fn`
   * runs, so nothing else can destroy it under the call, and for the idle time after. `fn` is
   * also given the middle layer the project is of.
   */
  private async withProject<T>(
    projectId: ProjectId,
    fn: (project: Project, ml: MiddleLayer) => Promise<T>,
  ): Promise<T> {
    // The project and what `fn` is given of the middle layer come from the same one.
    const ml = this.requireMl();
    const entry = await this.resolveProject(projectId, ml);
    return await this.holds.use(ml, entry.id, (project) => fn(project, ml));
  }

  /**
   * Runs `fn`, a read of a PFrame, PTable or blob handle, holding a loaded project whose block
   * outputs carried the handle. Owners that no longer exist are forgotten. A handle with no owner
   * loaded is read with no project held, and none is loaded for it: whether it still works is for
   * the driver to say (it does not, and the agent is told to read the outputs again).
   */
  private async withHandleProject<T>(
    handle: OwnedHandle,
    fn: (owner: ProjectId | undefined) => Promise<T>,
  ): Promise<T> {
    const ml = this.requireMl();
    return await this.handleOwners.withLoadedOwner(
      handle,
      {
        listed: async () => (await ml.projectList.awaitStableValue()).map((p) => p.id),
        isLoaded: (id) => ml.isProjectOpened(id) || ml.projectHolders(id).length > 0,
        hold: (id, read) => this.holds.use(ml, id, () => read()),
      },
      fn,
    );
  }
}

/** How many handles {@link PlMcpServer} remembers the owners of; the least recently used go first. */
const MAX_REMEMBERED_HANDLES = 4096;

/** Registers every tool of the server with `tools`. */
function registerAllTools(tools: ToolRegistrar, ctx: ToolContext): void {
  registerPingTool(tools, ctx);
  registerConnectionTools(tools, ctx);
  registerProjectTools(tools, ctx);
  registerBlockTools(tools, ctx);
  registerBlockUpdateTools(tools, ctx);
  registerBlockParamsTools(tools, ctx);
  registerBlockStateTools(tools, ctx);
  registerBlockActionContextTools(tools, ctx);
  registerAwaitTools(tools, ctx);
  registerLogTools(tools, ctx);
  registerDataQueryTools(tools, ctx);
  registerFileTools(tools, ctx);
  registerResultPoolTools(tools, ctx);
  registerAgentTableTools(tools, ctx);
}
