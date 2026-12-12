import { RESULT_CHAR_LIMIT } from "../results";

/** The most bytes of one UTF-8 character: the shortest read, so that text always advances. */
export const UTF8_MAX_BYTES = 4;

function isUtf8Continuation(b: number): boolean {
  return (b & 0xc0) === 0x80;
}

/** Decoded content: text when it is UTF-8 without NUL bytes, otherwise binary. */
export type Decoded =
  | { encoding: "utf-8"; text: string; skippedBytes: number; usedBytes: number }
  | { encoding: "binary"; usedBytes: number };

/**
 * Decodes `bytes`, a range of a file, as text of whole characters:
 * - `skipLead` (the range does not start the file): up to 3 leading continuation bytes, the tail
 *   of a character begun before the range, are skipped (`skippedBytes`);
 * - unless `atEnd` (the range ends the file), an incomplete character at the end is left for the
 *   next read: `usedBytes` stops before it.
 *
 * Content that is not UTF-8, or holds NUL bytes, is binary: all the bytes, none skipped.
 */
export function decodeContent(
  bytes: Uint8Array,
  options: { skipLead?: boolean; atEnd?: boolean } = {},
): Decoded {
  let start = 0;
  if (options.skipLead === true)
    while (start < UTF8_MAX_BYTES - 1 && start < bytes.length && isUtf8Continuation(bytes[start]))
      start++;
  const part = bytes.subarray(start);
  if (part.includes(0)) return { encoding: "binary", usedBytes: bytes.length };
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(part, {
      stream: options.atEnd !== true,
    });
    return {
      encoding: "utf-8",
      text,
      skippedBytes: start,
      usedBytes: Buffer.byteLength(text, "utf8"),
    };
  } catch {
    return { encoding: "binary", usedBytes: bytes.length };
  }
}

/** Characters of a `read_file` result the content may take; the rest is for the other fields. */
export const READ_CONTENT_CHARS = RESULT_CHAR_LIMIT - 1000;

/**
 * Cuts decoded content so that the result stays under the result size limit: text to the
 * characters whose JSON fits in {@link READ_CONTENT_CHARS}, base64 to the bytes whose encoding
 * fits. `usedBytes` then counts the bytes kept, so `nextOffset` continues after them.
 */
export function fitToResult(decoded: Decoded, base64: boolean): Decoded {
  if (decoded.encoding === "binary") {
    if (!base64) return decoded;
    const maxBytes = Math.floor(READ_CONTENT_CHARS / 4) * 3;
    return decoded.usedBytes <= maxBytes ? decoded : { encoding: "binary", usedBytes: maxBytes };
  }
  if (JSON.stringify(decoded.text).length <= READ_CONTENT_CHARS) return decoded;
  // The longest prefix whose JSON fits; a cut never splits a surrogate pair.
  let lo = 0;
  let hi = decoded.text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (JSON.stringify(decoded.text.slice(0, mid)).length <= READ_CONTENT_CHARS) lo = mid;
    else hi = mid - 1;
  }
  let cut = lo;
  const code = decoded.text.charCodeAt(cut - 1);
  if (cut > 0 && code >= 0xd800 && code <= 0xdbff) cut--;
  const text = decoded.text.slice(0, cut);
  return { ...decoded, text, usedBytes: Buffer.byteLength(text, "utf8") };
}
