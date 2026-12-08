import type {
  AuthorMarker,
  MiddleLayer,
  Project,
  ProjectHolder,
  ProjectId,
  ProjectListEntry,
} from "@milaboratories/pl-middle-layer";
import type { AgentTables } from "../agent-tables";
import type { McpInstanceId, PlMcpServerCallbacks } from "../server";
import { errorMessage, refusal, type Refusal, type RefusalCode } from "./errors";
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

/** How long one driver read of a tool (a table, a column's values, a file) may take. */
export const READ_TIMEOUT_MS = 60_000;

/** The signal of one driver read: the tool call's, and {@link READ_TIMEOUT_MS}. */
export function readSignal(callSignal: AbortSignal | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(READ_TIMEOUT_MS);
  return callSignal === undefined ? timeout : AbortSignal.any([callSignal, timeout]);
}

/** The most characters the text of a tool result may have. */
export const RESULT_CHAR_LIMIT = 60_000;

/** What a tool says when its result is over {@link RESULT_CHAR_LIMIT} and it has no better hint. */
const DEFAULT_OVER_LIMIT_HINT =
  "Ask for a part of it: use `transform` where the tool has one (get_block_state, " +
  "await_block_done, query_table), or narrower arguments.";

/** Options of {@link textResult}. */
export type TextResultOptions = {
  /** What to ask for instead, said by the outline of a result over the limit. */
  hint?: string;
  /**
   * Top-level keys of `data` that the outline of a result over the limit gives whole, next to
   * the outline of the rest: the small fields an agent acts on. A kept `note` is added to the
   * outline's own note, cut when long. Kept fields too long to fit together are left to the
   * outline, and the note names them.
   */
  keep?: readonly string[];
};

/**
 * Returns the result of a tool: `data` as JSON text. Every tool result goes through here, so two
 * rules hold for all of them:
 *
 * - binary data is replaced by `{bytes: N}` (see {@link stripBytes}): it never helps an agent and
 *   its JSON is many times its size;
 * - a result over {@link RESULT_CHAR_LIMIT} characters is replaced by an outline of it (keys, types
 *   and sizes, see {@link outlineValue}) with `hint`, saying how to ask for a part, and the
 *   top-level fields named in `keep`, whole. It is not an error: the agent learns what is there
 *   and asks again.
 */
export function textResult(data: unknown, options: TextResultOptions = {}) {
  const value = stripBytes(data);
  const text = JSON.stringify(value) ?? "null";
  if (text.length <= RESULT_CHAR_LIMIT) return { content: [{ type: "text" as const, text }] };
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(overLimitOutline(value, text.length, options)),
      },
    ],
  };
}

/**
 * The most JSON characters of the parts of an over-limit answer that come from the tool: its
 * `hint`, its note (the outline's own words and a kept `note` together), a kept `note` alone, and
 * the kept fields given whole. With the head's other fields (under 100 characters) they come to
 * under {@link RESULT_CHAR_LIMIT}, so the answer without its outline always fits.
 */
const OVER_LIMIT_HINT_CHARS = 2_000;
const OVER_LIMIT_NOTE_CHARS = 12_000;
const OVER_LIMIT_KEPT_NOTE_CHARS = 8_000;
const OVER_LIMIT_KEPT_CHARS = 40_000;

/**
 * What stands for a result over the limit; the outline loses depth until it fits. The fields
 * named in `keep` go whole beside it (a kept `note` into the head's note, cut when long), the
 * smallest first while they fit in {@link OVER_LIMIT_KEPT_CHARS}; the ones that do not are left to
 * the outline, and the note names them. When not even the shallowest outline fits, it is left out.
 */
function overLimitOutline(value: unknown, chars: number, options: TextResultOptions) {
  const head = {
    resultTooLarge: true,
    chars,
    limit: RESULT_CHAR_LIMIT,
    note: "The result is over the size limit; this outline shows its keys, types and sizes (chars).",
    hint: cutForJson(options.hint ?? DEFAULT_OVER_LIMIT_HINT, OVER_LIMIT_HINT_CHARS),
  };
  // A kept `note` of the result joins the outline's own note: it is what the agent must read.
  const reserved = new Set(Object.keys(head).filter((key) => key !== "note"));
  const named = keptEntries(value, options.keep ?? [], reserved);
  const ownNote = named.find(([key]) => key === "note")?.[1];
  const { whole, tooLong } = fitKept(
    named.filter(([key]) => key !== "note"),
    OVER_LIMIT_KEPT_CHARS,
  );
  const rest = withoutKeys(
    value,
    new Set([...Object.keys(whole), ...(ownNote === undefined ? [] : ["note"])]),
  );
  let note = head.note;
  if (Object.keys(whole).length > 0)
    note += ` Its top-level fields ${Object.keys(whole).join(", ")} are given whole, beside the outline.`;
  if (tooLong.length > 0)
    note += ` Its top-level fields ${tooLong.join(", ")} are too long to give whole; the outline shows them.`;
  if (ownNote !== undefined) {
    const text = typeof ownNote === "string" ? ownNote : JSON.stringify(ownNote);
    note += ` Its note: ${cutForJson(text, OVER_LIMIT_KEPT_NOTE_CHARS)}`;
  }
  const withNote = { ...head, note: cutForJson(note, OVER_LIMIT_NOTE_CHARS) };
  for (const maxDepth of [3, 2, 1, 0]) {
    const outlined = { ...withNote, ...whole, outline: outlineValue(rest, { maxDepth }) };
    if (jsonChars(outlined) <= RESULT_CHAR_LIMIT) return outlined;
  }
  // Within the limit by the budgets above: each part is cut or chosen to fit its own.
  return {
    ...head,
    note: cutForJson(
      `${note} Not even its shallowest outline fits; it is left out.`,
      OVER_LIMIT_NOTE_CHARS,
    ),
    ...whole,
  };
}

/**
 * The top-level fields of `value` named in `keep` (a key of the outline's own head excepted), in
 * their order in `value`.
 */
function keptEntries(
  value: unknown,
  keep: readonly string[],
  reserved: ReadonlySet<string>,
): [string, unknown][] {
  if (keep.length === 0 || !isRecord(value)) return [];
  const wanted = new Set(keep);
  return Object.entries(value).filter(
    ([key, item]) => wanted.has(key) && !reserved.has(key) && item !== undefined,
  );
}

/**
 * The kept fields given whole, the smallest first while their JSON fits in `budget` characters,
 * and the names of the ones that do not fit.
 */
function fitKept(
  entries: [string, unknown][],
  budget: number,
): { whole: Record<string, unknown>; tooLong: string[] } {
  // A field takes its key, a colon, its value and a comma.
  const sizes = new Map(entries.map(([key, item]) => [key, jsonChars(key) + jsonChars(item) + 2]));
  const size = (key: string) => sizes.get(key) ?? 0;
  const taken = new Set<string>();
  let used = 0;
  for (const [key] of [...entries].sort(([a], [b]) => size(a) - size(b))) {
    if (used + size(key) > budget) break;
    used += size(key);
    taken.add(key);
  }
  // `Object.fromEntries` defines own keys: a key such as `__proto__` stays a key.
  return {
    whole: Object.fromEntries(entries.filter(([key]) => taken.has(key))),
    tooLong: entries.filter(([key]) => !taken.has(key)).map(([key]) => key),
  };
}

/** `value` without the top-level fields named in `keys`; a value that is no object as it is. */
function withoutKeys(value: unknown, keys: ReadonlySet<string>): unknown {
  if (keys.size === 0 || !isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.has(key)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * `text` cut so that its JSON is at most `max` characters, with a mark saying how long it was.
 * JSON escapes each code point on its own, so the JSON of the cut text is the sum of its parts.
 */
function cutForJson(text: string, max: number): string {
  if (jsonChars(text) <= max) return text;
  const mark = `… [cut: ${text.length} chars in all]`;
  // `jsonChars(mark)` counts the two quotes of the whole string too.
  let budget = max - jsonChars(mark);
  let end = 0;
  for (const point of text) {
    const size = jsonChars(point) - 2;
    if (size > budget) break;
    budget -= size;
    end += point.length;
  }
  return text.slice(0, end) + mark;
}

/**
 * An MCP error result: `message`, then `hint` after a blank line. The text is cut at
 * {@link RESULT_CHAR_LIMIT} characters. A refusal goes through {@link refusalResult}; this alone is
 * for a failure the tool did not expect (see `thrownResult`).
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

/**
 * The error result of a refusal, given as a {@link Refusal} or as its code, message and hint.
 * Its text is the code in brackets, then the message, then the hint, as
 * `[block-not-found] Block b-1 is not in project p-1.\n\nHint: …`: the text is what an agent
 * reads of a result, and many clients show nothing else. Its `structuredContent` is the refusal
 * itself, `{code, message, hint?}`, for a client (and a test, and the server's log) that reads
 * fields. A failure nobody expected has neither (see {@link errorResult}).
 */
export function refusalResult(refusal: Refusal): RefusalResult;
export function refusalResult(code: RefusalCode, message: string, hint?: string): RefusalResult;
export function refusalResult(
  given: Refusal | RefusalCode,
  message?: string,
  hint?: string,
): RefusalResult {
  const refused = cutRefusal(
    typeof given === "string" ? refusal(given, message ?? "", hint) : given,
  );
  return {
    ...errorResult(`[${refused.code}] ${refused.message}`, refused.hint),
    structuredContent: { ...refused },
  };
}

/**
 * `refused` with its message and hint cut so that its text (see {@link refusalResult}) is at most
 * {@link RESULT_CHAR_LIMIT} characters, each part with a mark saying how long it was. The hint
 * keeps at least half of what is left when both are long. The text and `structuredContent` are
 * built from it, so neither is over the limit.
 */
function cutRefusal(refused: Refusal): Refusal {
  const { code, message, hint } = refused;
  const room =
    RESULT_CHAR_LIMIT - `[${code}] `.length - (hint === undefined ? 0 : "\n\nHint: ".length);
  if (message.length + (hint?.length ?? 0) <= room) return refused;
  if (hint === undefined) return refusal(code, cutText(message, room));
  const cutHint = cutText(hint, Math.max(room - message.length, Math.floor(room / 2)));
  return refusal(code, cutText(message, room - cutHint.length), cutHint);
}

/** `text` cut to at most `max` characters, with a mark saying how long it was. */
function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  const mark = `… [cut: ${text.length} chars in all]`;
  return text.slice(0, Math.max(0, max - mark.length)) + mark;
}

/** The error result of a refusal (see {@link refusalResult}). */
export type RefusalResult = ErrorResult & { structuredContent: Refusal };

/** The error result a tool returns; a refusal's is one of them. */
export type ErrorResult = ReturnType<typeof errorResult>;

/**
 * Returns the result of a tool that waited for something and ran out of time: the JSON of `data`
 * with `timedOut: true` in front. It is not an error result, the caller is expected to wait again.
 * The result is marked `timedOut` besides: the registrar hands the mark to the server's log and
 * takes it off before the result is sent (see `ToolResult`).
 */
export function timedOutResult(data: Record<string, unknown>) {
  return { ...textResult({ timedOut: true, ...data }), timedOut: true as const };
}

/**
 * The refusal of a call whose `transform` or `update` expression failed: `Transform failed: ` and
 * the whole error, then `hint`. The agent needs the whole error to fix its expression.
 */
export function transformFailed(error: unknown, hint: string): Refusal {
  return refusal("expression-failed", `Transform failed: ${errorMessage(error)}`, hint);
}

/** The error result of {@link transformFailed}. */
export function transformFailedResult(error: unknown, hint: string) {
  return refusalResult(transformFailed(error, hint));
}
