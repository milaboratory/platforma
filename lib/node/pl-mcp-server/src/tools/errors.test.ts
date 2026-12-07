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

  test("keeps a cause the message only contains, not ends with", () => {
    expect(errorMessage(new Error("cause 10", { cause: new Error("cause 1") }))).toBe(
      "cause 10: cause 1",
    );
    expect(
      errorMessage(new Error("column a of block b is missing", { cause: new Error("block b") })),
    ).toBe("column a of block b is missing: block b");
  });

  test("keeps a cause the message ends with only as part of a word", () => {
    expect(errorMessage(new Error("retry 11", { cause: new Error("1") }))).toBe("retry 11: 1");
  });

  test("leaves out a cause with the same text as the message", () => {
    expect(errorMessage(new Error("timed out", { cause: new Error("timed out") }))).toBe(
      "timed out",
    );
  });

  test("takes the string cause of a computable's error for the error", () => {
    // What a computable makes of a string its body threw: the string has no message to take.
    // Built here by name: the class is `ComputableError` of
    // lib/node/computable/src/computable/computable.ts, a package this one does not depend on.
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

    // One message over is written whole: a note in its place would save nothing.
    const oneOver = new Error("cause 6", { cause: fits });
    expect(errorMessage(oneOver)).toBe(
      "cause 6: cause 5: cause 4: cause 3: cause 2: cause 1: cause 0",
    );

    const twoOver = new Error("cause 7", { cause: oneOver });
    expect(errorMessage(twoOver)).toBe(
      "cause 7: cause 6: cause 5: cause 4: cause 3: [2 more causes]: cause 0",
    );
  });

  test("reads at most a hundred errors of a chain", () => {
    let endless = new Error("cause 000");
    for (let i = 1; i <= 150; i++)
      endless = new Error(`cause ${String(i).padStart(3, "0")}`, { cause: endless });
    expect(errorMessage(endless)).toBe(
      "cause 150: cause 149: cause 148: cause 147: cause 146: [94 more causes]: cause 051",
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
      code: "not-available",
      message:
        "Block listing is not available in this host: the application running this MCP server " +
        "does not provide it.",
      hint: "Use add_block with a kind.",
    });
  });
});
