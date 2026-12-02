const NODE_LIMIT = 10_000;
const CHARS_PER_TOKEN = 4;

/**
 * Estimate the number of LLM tokens needed to represent a value as JSON,
 * without actually serializing it. Walks the object tree and sums up
 * the JSON character lengths, then divides by ~4 chars/token.
 *
 * Returns token estimate, or a string like ">1234 (truncated at 10000 nodes)"
 * if the object graph is too large to fully traverse.
 */
export function estimateTokens(value: unknown, nodeLimit = NODE_LIMIT): number | string {
  let nodes = 0;
  let chars = 0;

  /** Returns true if node limit exceeded. */
  function walk(v: unknown): boolean {
    if (++nodes > nodeLimit) return true;
    if (v === null || v === undefined) {
      chars += 4; // "null"
      return false;
    }
    switch (typeof v) {
      case "string":
        chars += v.length + 2; // content + quotes
        return false;
      case "number":
        chars += String(v).length;
        return false;
      case "boolean":
        chars += v ? 4 : 5; // "true" or "false"
        return false;
      case "bigint":
        chars += String(v).length;
        return false;
      default:
        break;
    }
    if (v instanceof Uint8Array || ArrayBuffer.isView(v)) {
      // serialized as array of numbers
      const arr = v as Uint8Array;
      chars += 2 + Math.max(0, arr.length - 1); // [] + commas
      for (let i = 0; i < arr.length; i++) {
        chars += String(arr[i]).length;
      }
      return false;
    }
    if (Array.isArray(v)) {
      chars += 2; // []
      if (v.length > 1) chars += v.length - 1; // commas
      for (const item of v) {
        if (walk(item)) return true;
      }
      return false;
    }
    if (typeof v === "object") {
      const entries = Object.entries(v as Record<string, unknown>);
      chars += 2; // {}
      if (entries.length > 1) chars += entries.length - 1; // commas
      for (const [k, val] of entries) {
        chars += k.length + 3; // "key":
        if (walk(val)) return true;
      }
    }
    return false;
  }

  const overflow = walk(value);
  const tokens = Math.ceil(chars / CHARS_PER_TOKEN);
  return overflow ? `>${tokens} (truncated at ${nodeLimit} nodes)` : tokens;
}

/** The most characters of error text get_block_outputs gives per output it was not asked for by key. */
export const OUTPUT_ERROR_CHARS = 400;

/**
 * The most outputs of one get_block_outputs call, without `keys`, that carry error text; the rest
 * the status only.
 */
export const OUTPUT_ERROR_TEXTS = 10;

/**
 * The most characters of error text one get_block_outputs call gives, shared by the failed outputs
 * it was asked for by key: well under the server's result limit, `RESULT_CHAR_LIMIT`.
 */
export const NAMED_OUTPUT_ERRORS_CHARS = 40_000;

/** One block output, summed up without its value or its error. */
export type OutputSummary = {
  key: string;
  /**
   * `error`: the output failed; `pending`: it has no final value yet (the model marks it not
   * stable); `ok`: it is computed.
   */
  status: "ok" | "pending" | "error";
  /** @deprecated Kept for one release: `status !== "error"`. */
  ok: boolean;
  hasValue: boolean;
  tokensEstimate?: number | string;
};

/** Cuts `text` to `max` characters, marking the cut. */
export function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** Cuts `text` to `max` characters in the middle, keeping its start and its end. */
export function clipMiddle(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.ceil((max - 1) / 2);
  return `${text.slice(0, head)}…${text.slice(text.length - (max - 1 - head))}`;
}

/** The error text of a failed output: the messages of its errors, one per line. */
export function outputErrorText(output: unknown): string | undefined {
  const errors =
    typeof output === "object" && output !== null && "errors" in output ? output.errors : undefined;
  if (!Array.isArray(errors) || errors.length === 0) return undefined;
  const messages = errors.map((e: unknown) =>
    typeof e === "object" && e !== null && "message" in e && typeof e.message === "string"
      ? e.message
      : String(e),
  );
  return messages.join("\n");
}

/**
 * Sums up block outputs: per output its status, whether it has a value and the estimated tokens of
 * that value. Error texts are left out: one failed run fails every output with the same text.
 */
export function summarizeOutputs(outputs: Record<string, unknown> | undefined): OutputSummary[] {
  if (!outputs) return [];
  return Object.entries(outputs).map(([key, out]): OutputSummary => {
    const o = typeof out === "object" && out !== null ? out : {};
    const ok = "ok" in o && o.ok === true;
    const value = "value" in o ? o.value : undefined;
    const hasValue = ok && value != null;
    const summary: OutputSummary = {
      key,
      status: !ok ? "error" : "stable" in o && o.stable === false ? "pending" : "ok",
      ok,
      hasValue,
    };
    if (hasValue) summary.tokensEstimate = estimateTokens(value);
    return summary;
  });
}

/** The output summary of a block view, and when outputs failed a note on where to read why. */
export type OutputsView = { outputs: OutputSummary[]; outputsNote?: string };

/** Sums up block outputs ({@link summarizeOutputs}); a failed output adds `outputsNote`. */
export function outputsView(outputs: Record<string, unknown> | undefined): OutputsView {
  const summaries = summarizeOutputs(outputs);
  const failed = summaries.filter((s) => s.status === "error");
  const first = failed[0];
  if (first === undefined) return { outputs: summaries };
  return { outputs: summaries, outputsNote: failedOutputsNote(failed.length, first.key) };
}

/** Says how many outputs failed and how to read the error of one of them, `key`. */
export function failedOutputsNote(failed: number, key: string): string {
  return (
    `${failed} ${failed === 1 ? "output" : "outputs"} failed; get_block_outputs with ` +
    `\`keys: [${JSON.stringify(key)}]\` gives its error.`
  );
}
