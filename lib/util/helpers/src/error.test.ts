import { describe, expect, test } from "vitest";
import { thrownMessage } from "./error";

describe("thrownMessage", () => {
  test("returns a string as is", () => {
    expect(thrownMessage("boom")).toBe("boom");
    expect(thrownMessage("")).toBe("");
  });

  test("returns the message of an error", () => {
    expect(thrownMessage(new Error("broken"))).toBe("broken");
  });

  test("returns the message of an object with a string message field", () => {
    expect(thrownMessage({ message: "from object", code: 1 })).toBe("from object");
  });

  test("serializes other objects to JSON", () => {
    expect(thrownMessage({ code: 42 })).toBe('{"code":42}');
  });

  test("falls back to String for values JSON cannot represent", () => {
    expect(thrownMessage(undefined)).toBe("undefined");
  });

  test("falls back to the object tag when serialization throws", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(thrownMessage(circular)).toBe("[object Object]");
  });
});
