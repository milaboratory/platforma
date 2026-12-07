/**
 * The code of the refusal a tool result answers with, as an agent reads it: the bracketed code
 * that leads the text of an error result (see `refusalResult`). `undefined` for a result that is
 * not an error, or an error without a code.
 */
export function refusalCodeOf(result: {
  content: { text: string }[];
  isError?: boolean;
}): string | undefined {
  if (result.isError !== true) return undefined;
  return /^\[([a-z-]+)\] /.exec(result.content[0]?.text ?? "")?.[1];
}
