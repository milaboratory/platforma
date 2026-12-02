import type {
  AuthorMarker,
  MiddleLayer,
  Project,
  ProjectHolder,
  ProjectId,
  ProjectListEntry,
} from "@milaboratories/pl-middle-layer";
import type {
  Icon,
  RegisteredTool,
  ScopeChallengeHandler,
  StandardSchemaWithJSON,
  ToolAnnotations,
  ToolCallback,
} from "@modelcontextprotocol/server";
import type { AgentTables } from "../agent-tables";
import type { OwnedHandle } from "../handle-owners";
import type { McpInstanceId, PlMcpServerCallbacks } from "../server";
import { errorClassOf, SandboxError, THROWN_VALUE } from "./sandbox";
import { jsonChars, outlineValue, stripBytes } from "./value-outline";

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
   * Records the project as an owner of every PFrame, PTable or blob handle in `outputs`, the
   * outputs of one of its blocks. Tools that return block outputs call it, so a later read of a
   * handle can hold a project it came from.
   */
  rememberHandles: (projectId: ProjectId, outputs: unknown) => void;
  /**
   * Runs `fn`, a read of a PFrame, PTable or blob handle, holding a loaded project the handle was
   * recorded for by {@link rememberHandles}; `fn` is told which. With no owner loaded `fn` runs
   * holding nothing (no project is loaded for it) and is told `undefined`, and the driver alone
   * decides whether the handle still works.
   */
  withHandleProject: <T>(
    handle: OwnedHandle,
    fn: (owner: ProjectId | undefined) => Promise<T>,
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
 * What a tool is registered with: the `registerTool` of an `McpServer`, in its form that takes
 * schemas. The `register*Tools` functions get this and not the server, so that every tool they
 * register goes through whatever the server put around the registration (the call log).
 */
export interface ToolRegistrar {
  registerTool<
    OutputArgs extends StandardSchemaWithJSON,
    InputArgs extends StandardSchemaWithJSON | undefined = undefined,
  >(
    name: string,
    config: {
      title?: string;
      description?: string;
      inputSchema?: InputArgs;
      outputSchema?: OutputArgs;
      annotations?: ToolAnnotations;
      icons?: Icon[];
      scopeChallenge?: ScopeChallengeHandler;
      _meta?: Record<string, unknown>;
    },
    cb: ToolCallback<InputArgs>,
  ): RegisteredTool;
}

/**
 * Makes the author markers of one writer: every call returns a marker with `authorId` and the next
 * `localVersion`, counted from 1.
 */
export function authorMarkerSource(authorId: McpInstanceId): () => AuthorMarker {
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
} as const satisfies Record<string, ToolHints>;

/** The most characters the text of a tool result may have. */
export const RESULT_CHAR_LIMIT = 60_000;

/** What a tool says when its result is over {@link RESULT_CHAR_LIMIT} and it has no better hint. */
const DEFAULT_OVER_LIMIT_HINT =
  "Ask for a part of it: use `transform` where the tool has one (get_block_state, " +
  "await_block_done, query_table), or narrower arguments.";

/**
 * Returns the result of a tool: `data` as JSON text. Every tool result goes through here, so two
 * rules hold for all of them:
 *
 * - binary data is replaced by `{bytes: N}` (see {@link stripBytes}): it never helps an agent and
 *   its JSON is many times its size;
 * - a result over {@link RESULT_CHAR_LIMIT} characters is replaced by an outline of it (keys, types
 *   and sizes, see {@link outlineValue}) with `hint`, saying how to ask for a part. It is not an
 *   error: the agent learns what is there and asks again.
 */
export function textResult(data: unknown, options: { hint?: string } = {}) {
  const value = stripBytes(data);
  const text = JSON.stringify(value) ?? "null";
  if (text.length <= RESULT_CHAR_LIMIT) return { content: [{ type: "text" as const, text }] };
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(overLimitOutline(value, text.length, options.hint)),
      },
    ],
  };
}

/** What stands for a result over the limit; the outline loses depth until it fits. */
function overLimitOutline(value: unknown, chars: number, hint: string | undefined) {
  const head = {
    resultTooLarge: true,
    chars,
    limit: RESULT_CHAR_LIMIT,
    note: "The result is over the size limit; this outline shows its keys, types and sizes (chars).",
    hint: hint ?? DEFAULT_OVER_LIMIT_HINT,
  };
  for (const maxDepth of [3, 2, 1, 0]) {
    const outlined = { ...head, outline: outlineValue(value, { maxDepth }) };
    if (jsonChars(outlined) <= RESULT_CHAR_LIMIT) return outlined;
  }
  return head;
}

/**
 * Return an MCP error result with an actionable hint for the AI agent. The text is cut at
 * {@link RESULT_CHAR_LIMIT} characters.
 */
export function errorResult(message: string, hint?: string) {
  const full = hint ? `${message}\n\nHint: ${hint}` : message;
  const text =
    full.length <= RESULT_CHAR_LIMIT
      ? full
      : `${full.slice(0, RESULT_CHAR_LIMIT - 40)}… [cut: ${full.length} chars in all]`;
  return {
    content: [{ type: "text" as const, text }],
    isError: true,
  };
}

/** The results made by {@link timedOutResult}. */
const timedOutResults = new WeakSet<object>();

/**
 * Returns the result of a tool that waited for something and ran out of time: the JSON of `data`
 * with `timedOut: true` in front. It is not an error result, the caller is expected to wait again.
 * The server's log recognises such a result with {@link isTimedOutResult}.
 */
export function timedOutResult(data: Record<string, unknown>) {
  const result = textResult({ timedOut: true, ...data });
  timedOutResults.add(result);
  return result;
}

/** Whether `result` was made by {@link timedOutResult}. */
export function isTimedOutResult(result: unknown): boolean {
  return typeof result === "object" && result !== null && timedOutResults.has(result);
}

/** The results made by {@link transformFailedResult}, with the class of their failure. */
const failedTransforms = new WeakMap<object, string>();

/**
 * Returns the error result of a tool whose `transform` failed: `Transform failed: ` and the whole
 * error, then `hint`. The agent needs the whole error to fix its expression; the server's log
 * writes only the class of the failure (see {@link SandboxError.errorClass}), read with
 * {@link transformFailureClass}, because the rest can hold the data the expression ran on.
 */
export function transformFailedResult(error: unknown, hint: string) {
  const result = errorResult(
    `Transform failed: ${error instanceof Error ? error.message : String(error)}`,
    hint,
  );
  failedTransforms.set(
    result,
    error instanceof SandboxError
      ? error.errorClass
      : error instanceof Error
        ? errorClassOf(error.name)
        : THROWN_VALUE,
  );
  return result;
}

/**
 * The class of the failure of a result made by {@link transformFailedResult}, such as
 * `ReferenceError`, `Thrown value` or `timeout`; `undefined` for any other result.
 */
export function transformFailureClass(result: unknown): string | undefined {
  return typeof result === "object" && result !== null ? failedTransforms.get(result) : undefined;
}
