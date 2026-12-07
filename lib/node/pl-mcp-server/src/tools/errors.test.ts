import {
  BlockInitParamsRejectedError,
  ModelAPIVersionMismatchError,
} from "@milaboratories/pl-errors";
import { describe, expect, test } from "vitest";
import {
  errorMessage,
  isBlockInitParamsRejectedError,
  isModelApiVersionMismatchError,
  requireCallback,
  ToolError,
} from "./errors";

/** An error made by another copy of the package: same name and fields, another class. */
function copied(name: string, fields: Record<string, unknown> = {}): Error {
  const e = new Error("from another copy");
  e.name = name;
  return Object.assign(e, fields);
}

describe("error guards", () => {
  test("know the errors by name, whichever copy of the package made them", () => {
    expect(isModelApiVersionMismatchError(new ModelAPIVersionMismatchError("b", 2, 1))).toBe(true);
    expect(isModelApiVersionMismatchError(copied("ModelAPIVersionMismatchError"))).toBe(true);

    const rejected = new BlockInitParamsRejectedError("bad");
    expect(isBlockInitParamsRejectedError(rejected)).toBe(true);
    expect(
      isBlockInitParamsRejectedError(copied("BlockInitParamsRejectedError", { reason: "x" })),
    ).toBe(true);
  });

  test("take nothing else for them", () => {
    expect(isModelApiVersionMismatchError(new Error("x"))).toBe(false);
    expect(isModelApiVersionMismatchError({ name: "ModelAPIVersionMismatchError" })).toBe(false);
    // Without its reason the error cannot be answered in the block's words.
    expect(isBlockInitParamsRejectedError(copied("BlockInitParamsRejectedError"))).toBe(false);
  });
});

describe("errorMessage", () => {
  test("gives the message with the messages of its causes", () => {
    const error = new Error("The block was not added", {
      cause: new Error("transaction failed", { cause: new TypeError("socket hang up") }),
    });
    expect(errorMessage(error)).toBe("The block was not added: transaction failed: socket hang up");
  });

  test("leaves out a cause the message already says", () => {
    const cause = new Error("no such column");
    expect(errorMessage(new Error(`Computable error: ${cause.message}`, { cause }))).toBe(
      "Computable error: no such column",
    );
  });

  test("takes the string cause of a computable's error for the error", () => {
    // What a computable makes of a string its body threw: the string has no message to take.
    const computable = Object.assign(
      new Error("Computable error: undefined", { cause: "join refused" }),
      { name: "ComputableError" },
    );
    expect(errorMessage(computable)).toBe("join refused");
    expect(errorMessage(new Error("Reading the table failed", { cause: computable }))).toBe(
      "Reading the table failed: join refused",
    );
  });

  test("takes the string cause of any other error for one more link", () => {
    expect(errorMessage(new Error("Upload failed", { cause: "disk full" }))).toBe(
      "Upload failed: disk full",
    );
  });

  test("stops where the chain loops", () => {
    const a = new Error("a");
    const b = new Error("b", { cause: a });
    a.cause = b;
    expect(errorMessage(a)).toBe("a: b");
  });

  test("cuts a long chain between the outermost messages and the root cause", () => {
    let long = new Error("cause 00");
    for (let i = 1; i <= 20; i++)
      long = new Error(`cause ${String(i).padStart(2, "0")}`, { cause: long });
    expect(errorMessage(long)).toBe(
      "cause 20: cause 19: cause 18: cause 17: cause 16: [15 more causes]: cause 00",
    );

    let fits = new Error("cause 0");
    for (let i = 1; i <= 5; i++) fits = new Error(`cause ${i}`, { cause: fits });
    expect(errorMessage(fits)).toBe("cause 5: cause 4: cause 3: cause 2: cause 1: cause 0");

    const oneOver = new Error("cause 6", { cause: fits });
    expect(errorMessage(oneOver)).toBe(
      "cause 6: cause 5: cause 4: cause 3: cause 2: [1 more cause]: cause 0",
    );
  });

  test("writes a thrown value that is not an error", () => {
    expect(errorMessage("just a string")).toBe("just a string");
    expect(errorMessage({ code: 7 })).toBe('{"code":7}');
    expect(errorMessage(undefined)).toBe("undefined");
  });
});

describe("requireCallback", () => {
  test("gives the callback the application provided", async () => {
    const readAppLog = async () => "a line";
    expect(requireCallback({ readAppLog }, "readAppLog", "Reading the application log")).toBe(
      readAppLog,
    );
  });

  test("without it, throws the same error for every feature, with the hint given", () => {
    const thrown = (() => {
      try {
        requireCallback({}, "listAvailableBlocks", "Block listing", "Use add_block with a kind.");
      } catch (e: unknown) {
        return e;
      }
      return undefined;
    })();
    expect(thrown).toBeInstanceOf(ToolError);
    expect(thrown).toMatchObject({
      message:
        "Block listing is not available in this host: the application running this MCP server " +
        "does not provide it.",
      hint: "Use add_block with a kind.",
    });
  });
});
