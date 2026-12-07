import { isPlainObject } from "@milaboratories/helpers";

/**
 * The code of the refusal a tool result answers with: the `code` of its `structuredContent` (see
 * `refusalResult`). `undefined` for a result that is not an error, or an error that is no refusal.
 */
export function refusalCodeOf(result: {
  content: unknown;
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
}): string | undefined {
  if (result.isError !== true || !isPlainObject(result.structuredContent)) return undefined;
  const code = result.structuredContent.code;
  return typeof code === "string" ? code : undefined;
}
