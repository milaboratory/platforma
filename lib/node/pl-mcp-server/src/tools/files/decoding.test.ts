import { describe, expect, test } from "vitest";
import { decodeContent } from "./decoding";

describe("decoding", () => {
  test("a character cut by the range end is left for the next read, unless the file ends there", () => {
    const bytes = Buffer.from("aé z").subarray(0, 2); // 61 c3
    expect(decodeContent(bytes)).toEqual({
      encoding: "utf-8",
      text: "a",
      skippedBytes: 0,
      usedBytes: 1,
    });
    expect(decodeContent(bytes, { atEnd: true })).toEqual({ encoding: "binary", usedBytes: 2 });
  });

  test("a range that starts inside a character starts after it", () => {
    const bytes = Buffer.from("é z"); // c3 a9 20 7a
    expect(decodeContent(bytes.subarray(1), { skipLead: true, atEnd: true })).toEqual({
      encoding: "utf-8",
      text: " z",
      skippedBytes: 1,
      usedBytes: 2,
    });
    const emoji = Buffer.from("😀x"); // f0 9f 98 80 78
    expect(decodeContent(emoji.subarray(1), { skipLead: true })).toMatchObject({
      text: "x",
      skippedBytes: 3,
    });
    // At the start of the file nothing is skipped: not UTF-8, so binary.
    expect(decodeContent(Buffer.from([0x80, 0x41]))).toEqual({ encoding: "binary", usedBytes: 2 });
  });

  test("NUL bytes or invalid UTF-8 make it binary", () => {
    expect(decodeContent(Buffer.from([0x61, 0])).encoding).toBe("binary");
    expect(decodeContent(Buffer.from([0xff, 0xfe, 0x61]))).toEqual({
      encoding: "binary",
      usedBytes: 3,
    });
    // An invalid sequence inside the range: binary, all of it.
    expect(decodeContent(Buffer.from([0x61, 0xc3, 0x41]))).toEqual({
      encoding: "binary",
      usedBytes: 3,
    });
    // ed a0 80 is a surrogate, not a character.
    expect(decodeContent(Buffer.from([0x61, 0xed, 0xa0, 0x80])).encoding).toBe("binary");
  });
});
