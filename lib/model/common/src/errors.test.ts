import { describe, test, expect } from "vitest";
import {
  deserializeResult,
  unwrapResult,
  AbortError,
  hasAbortError,
  wrapAndSerializeAsync,
  isPFrameDriverError,
  isPFrameUnknownHandleError,
  PFrameDriverError,
  PFrameUnknownHandleError,
  deserializeError,
  serializeError,
} from "./errors";

describe("Full error handling cycle example", () => {
  test("should handle complete workflow: async callback -> serialize -> deserialize with nested AbortError", async () => {
    const abortError = new AbortError("Operation was aborted");
    const middleError = new Error("Middle layer failed", { cause: abortError });
    const topError = new Error("Top level operation failed", { cause: middleError });

    const serialized = await wrapAndSerializeAsync(async () => {
      throw topError;
    });

    expect(serialized.error).toBeDefined();
    expect(serialized.error?.message).toBe("Top level operation failed");
    expect(serialized.error?.cause?.message).toBe("Middle layer failed");
    expect(serialized.error?.cause?.cause?.message).toBe("Operation was aborted");
    expect(serialized.error?.cause?.cause?.name).toBe("AbortError");

    const deserialized = deserializeResult(serialized);
    expect(deserialized.error).toBeInstanceOf(Error);
    expect(deserialized.error?.message).toBe("Top level operation failed");

    if (!deserialized.error) {
      throw new Error("Deserialized error is undefined");
    }

    const deserializedError = deserialized.error;
    const middleCause = deserializedError.cause as Error;
    const abortCause = middleCause.cause as Error;

    expect(middleCause).toBeInstanceOf(Error);
    expect(middleCause.message).toBe("Middle layer failed");

    expect(abortCause).toBeInstanceOf(Error);
    expect(abortCause.message).toBe("Operation was aborted");
    expect(abortCause.name).toBe("AbortError");

    expect(() => unwrapResult(deserialized)).toThrow("Top level operation failed");
    expect(hasAbortError(deserialized.error)).toBe(true);
  });
});

describe("PFrameUnknownHandleError", () => {
  test("is a PFrame driver error with the text the driver has always given", () => {
    const frame = new PFrameUnknownHandleError("PFrame");
    expect(isPFrameDriverError(frame)).toBe(true);
    expect(frame.name).toBe("PFrameError.Driver");
    expect(frame.message).toBe("Invalid PFrame handle");
    expect(new PFrameUnknownHandleError("PTable").message).toBe("Invalid PTable handle");
  });

  test("is told apart from other driver errors by its code, not its text", () => {
    expect(isPFrameUnknownHandleError(new PFrameUnknownHandleError("PTable"))).toBe(true);
    expect(isPFrameUnknownHandleError(new PFrameDriverError("Invalid PTable handle"))).toBe(false);
    expect(isPFrameUnknownHandleError(new Error("Invalid PFrame handle"))).toBe(false);
  });

  test("is still recognised after a serialize/deserialize round trip", () => {
    const serialized = serializeError(new PFrameUnknownHandleError("PTable"));
    expect(serialized.code).toBe("UnknownHandle");
    const restored = deserializeError(serialized);
    expect(isPFrameUnknownHandleError(restored)).toBe(true);
    expect(restored.name).toBe("PFrameError.Driver");
    expect(restored.message).toBe("Invalid PTable handle");
  });

  test("an error without a code round-trips without one", () => {
    const serialized = serializeError(new PFrameDriverError("boom"));
    expect("code" in serialized).toBe(false);
    const restored = deserializeError(serialized);
    expect("code" in restored).toBe(false);
    expect(isPFrameDriverError(restored)).toBe(true);
    expect(isPFrameUnknownHandleError(restored)).toBe(false);
    expect(restored.message).toBe("boom");
  });
});
