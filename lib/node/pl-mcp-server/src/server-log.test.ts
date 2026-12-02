import type { MiLogger } from "@milaboratories/helpers";
import type { ProjectId } from "@milaboratories/pl-model-common";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import type { McpInstanceId } from "./server";
import type { ServerLogOptions, TxCounters } from "./server-log";
import { describeError, fields, ServerLog } from "./server-log";
import { recordingLogger } from "./test/recording-logger";
import { safeEval } from "./tools/sandbox";
import {
  errorResult,
  isTimedOutResult,
  textResult,
  timedOutResult,
  transformFailedResult,
  transformFailureClass,
} from "./tools/types";

const instanceId = "mcp-1a2b3c4d" as McpInstanceId;
const P1 = "p-1" as ProjectId;

/** A log writing to a recording logger, on a clock the test moves by hand. */
function logOnManualClock(options: Partial<ServerLogOptions> = {}) {
  const recorded = recordingLogger();
  const clock = { ms: 1000 };
  const log = new ServerLog({
    logger: recorded.logger,
    instanceId,
    now: () => clock.ms,
    ...options,
  });
  /** A handler that takes `ms` and then returns `result`. */
  const returning =
    <T>(result: T, ms = 0) =>
    async (): Promise<T> => {
      clock.ms += ms;
      return result;
    };
  /** A handler that takes `ms` and then throws `error`. */
  const throwing =
    (error: unknown, ms = 0) =>
    async (): Promise<never> => {
      clock.ms += ms;
      throw error;
    };
  return { ...recorded, log, clock, returning, throwing };
}

/** A promise settled from outside, to hold a call open. */
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** The size `resultBytes` gives for a result of text items: the UTF-8 bytes of the texts. */
function textBytes(result: { content: { text: string }[] }): number {
  return result.content.reduce((sum, item) => sum + Buffer.byteLength(item.text), 0);
}

/** Reads the fields of a `key=value` line into a record; the first word is the kind of line. */
function parse(line: string): Record<string, string> {
  const firstLine = line.split("\n", 1)[0] ?? "";
  const parsed: Record<string, string> = {};
  for (const match of firstLine.matchAll(/(\w+)=("(?:[^"\\]|\\.)*"|\S*)/g)) {
    const [, key, value] = match;
    if (key === undefined || value === undefined) continue;
    parsed[key] = value.startsWith('"') ? String(JSON.parse(value)) : value;
  }
  return parsed;
}

describe("a call that succeeds", () => {
  test("writes one info line with everything about the call", async () => {
    const { log, lines, returning } = logOnManualClock();
    const args = { projectId: "NG:0x35B1EB", blockId: "b-1", label: "Enter Numbers" };
    const result = textResult({ ok: true });

    const returned = await log.run("add_block", args, returning(result, 331));

    expect(returned).toBe(result);
    expect(lines).toEqual([
      {
        level: "info",
        text:
          "mcp-call call=mcp-1a2b3c4d#1 tool=add_block project=NG:0x35B1EB block=b-1 " +
          `argsBytes=${Buffer.byteLength(JSON.stringify(args))} ms=331 outcome=ok ` +
          `resultBytes=${textBytes(result)} inflight=0`,
      },
    ]);
  });

  test("leaves out the ids the arguments do not have", async () => {
    const { log, at, returning } = logOnManualClock();
    await log.run("list_projects", {}, returning(textResult([])));
    await log.run("ping", undefined, returning(textResult({ status: "ok" })));

    expect(at("info")).toEqual([
      "mcp-call call=mcp-1a2b3c4d#1 tool=list_projects argsBytes=2 ms=0 outcome=ok resultBytes=2 inflight=0",
      expect.stringMatching(/^mcp-call call=mcp-1a2b3c4d#2 tool=ping argsBytes=0 ms=0 outcome=ok /),
    ]);
  });

  test("takes an id only from a string argument", async () => {
    const { log, at, returning } = logOnManualClock();
    await log.run(
      "get_project_overview",
      { projectId: 5, blockId: { id: "b" } },
      returning(textResult(1)),
    );

    expect(parse(at("info")[0] ?? "")).not.toHaveProperty("project");
    expect(parse(at("info")[0] ?? "")).not.toHaveProperty("block");
  });

  test("measures sizes in bytes, not characters", async () => {
    const { log, at, returning } = logOnManualClock();
    await log.run("set_block_title", { title: "é" }, returning(textResult("ü")));

    const line = parse(at("info")[0] ?? "");
    expect(line.argsBytes).toBe(String('{"title":"é"}'.length + 1));
    expect(line.resultBytes).toBe(String('"ü"'.length + 1));
  });

  test("measures the content of a result, not the JSON around it", async () => {
    const { log, at, returning } = logOnManualClock();
    const image = "iVBORw0KGgo=";
    const result = {
      content: [
        { type: "text", text: 'a "quoted"\nline' },
        { type: "image", data: image, mimeType: "image/png" },
        { type: "resource", resource: { uri: "file:///a", text: "é" } },
        { type: "resource", resource: { uri: "file:///b", blob: image } },
      ],
    };

    await log.run("capture_screenshot", {}, returning(result));
    await log.run("ping", undefined, returning("not a tool result"));

    const [first, second] = at("info").map(parse);
    expect(first?.resultBytes).toBe(
      String(Buffer.byteLength('a "quoted"\nline') + image.length + 2 + image.length),
    );
    expect(second).not.toHaveProperty("resultBytes");
  });
});

describe("a call that returns an error result", () => {
  test("writes the info line and an error line with the text the handler returned", async () => {
    const { log, lines, returning } = logOnManualClock();
    const args = { projectId: "p-1", blockId: "b-9", timeout: 100 };
    const result = errorResult("Block b-9 not found in project p-1.", "Use get_project_overview.");

    const returned = await log.run("await_block_done", args, returning(result, 12));

    expect(returned).toBe(result);
    expect(lines).toEqual([
      {
        level: "info",
        text:
          "mcp-call call=mcp-1a2b3c4d#1 tool=await_block_done project=p-1 block=b-9 " +
          `argsBytes=${JSON.stringify(args).length} ms=12 outcome=error ` +
          `resultBytes=${textBytes(result)} inflight=0`,
      },
      {
        level: "error",
        text:
          "mcp-call-failed call=mcp-1a2b3c4d#1 tool=await_block_done project=p-1 block=b-9 " +
          'outcome=error argKeys=projectId,blockId,timeout error="Block b-9 not found in project p-1."\n' +
          "Block b-9 not found in project p-1.\n\nHint: Use get_project_overview.",
      },
    ]);
  });
});

describe("a call that throws", () => {
  test("throws the same error on, and writes it with its causes and stacks", async () => {
    const { log, lines, at, throwing } = logOnManualClock();
    const root = new TypeError("socket hang up");
    const middle = new Error("transaction failed", { cause: root });
    const thrown = new Error("Failed to add block", { cause: middle });

    await expect(log.run("add_block", { projectId: "p-1" }, throwing(thrown, 40))).rejects.toBe(
      thrown,
    );

    expect(lines.map((line) => line.level)).toEqual(["info", "error"]);
    expect(at("info")[0]).toBe(
      "mcp-call call=mcp-1a2b3c4d#1 tool=add_block project=p-1 argsBytes=19 ms=40 " +
        "outcome=thrown resultBytes=0 inflight=0",
    );

    const [head, ...rest] = (at("error")[0] ?? "").split("\n");
    expect(head).toBe(
      "mcp-call-failed call=mcp-1a2b3c4d#1 tool=add_block project=p-1 outcome=thrown " +
        'argKeys=projectId error="Failed to add block"',
    );
    const details = rest.join("\n");
    expect(details).toMatch(/^Error: Failed to add block\n\s+at /);
    expect(details).toMatch(/\nCaused by: Error: transaction failed\n\s+at /);
    expect(details).toMatch(/\nCaused by: TypeError: socket hang up\n\s+at /);
    // The stacks, not only the messages: this file is where the three errors were made.
    expect(details.match(/server-log\.test\.ts/g)?.length).toBeGreaterThanOrEqual(3);
  });

  test("writes a thrown value that is not an error", async () => {
    const { log, at, throwing } = logOnManualClock();

    await expect(log.run("ping", undefined, throwing("just a string"))).rejects.toBe(
      "just a string",
    );
    await expect(log.run("ping", undefined, throwing({ code: 7 }))).rejects.toEqual({ code: 7 });

    expect(at("error")).toEqual([
      'mcp-call-failed call=mcp-1a2b3c4d#1 tool=ping outcome=thrown argKeys="" error="just a string"\njust a string',
      'mcp-call-failed call=mcp-1a2b3c4d#2 tool=ping outcome=thrown argKeys="" error="{\\"code\\":7}"\n{"code":7}',
    ]);
  });

  test("stops at a cause chain that loops", () => {
    const a = new Error("a");
    const b = new Error("b", { cause: a });
    a.cause = b;

    const described = describeError(a);

    expect(described.match(/Caused by: /g)).toHaveLength(2);
    expect(described).toMatch(/Caused by: \(the rest of the cause chain is left out\)$/);
  });
});

describe("a slow call", () => {
  test("is reported with a warning once it takes longer than the threshold", async () => {
    const { log, lines, returning } = logOnManualClock();

    await log.run(
      "run_block",
      { projectId: "p-1", blockId: "b-1" },
      returning(textResult(1), 5000),
    );
    await log.run(
      "run_block",
      { projectId: "p-1", blockId: "b-1" },
      returning(textResult(1), 5001),
    );

    expect(lines.map((line) => line.level)).toEqual(["info", "info", "warn"]);
    expect(lines[2]?.text).toBe(
      "mcp-call-slow call=mcp-1a2b3c4d#2 tool=run_block project=p-1 block=b-1 ms=5001 thresholdMs=5000",
    );
  });

  test("is reported when it failed or threw, after the failure", async () => {
    const { log, lines, returning, throwing } = logOnManualClock({ slowCallMs: 10 });

    await log.run("run_block", {}, returning(errorResult("no"), 11));
    await expect(log.run("run_block", {}, throwing(new Error("no"), 11))).rejects.toThrow("no");

    expect(lines.map((line) => line.level)).toEqual([
      "info",
      "error",
      "warn",
      "info",
      "error",
      "warn",
    ]);
  });

  test("of the tool that waits for a block is not reported", async () => {
    const { log, lines, returning } = logOnManualClock();

    await log.run("await_block_done", { projectId: "p-1" }, returning(textResult(1), 120_000));

    expect(lines.map((line) => line.level)).toEqual(["info"]);
  });

  test("of a write asked to wait for the block is not reported; one that was not is", async () => {
    const { log, lines, returning } = logOnManualClock();

    // set_block_data and set_block_params wait by default; add_block only with `wait: true`.
    await log.run("set_block_data", { projectId: "p-1" }, returning(textResult(1), 30_000));
    await log.run("set_block_params", { projectId: "p-1" }, returning(textResult(1), 30_000));
    await log.run("add_block", { projectId: "p-1", wait: true }, returning(textResult(1), 30_000));
    expect(lines.map((line) => line.level)).toEqual(["info", "info", "info"]);

    await log.run(
      "set_block_data",
      { projectId: "p-1", wait: false },
      returning(textResult(1), 30_000),
    );
    await log.run(
      "set_block_params",
      { projectId: "p-1", wait: false },
      returning(textResult(1), 30_000),
    );
    await log.run("add_block", { projectId: "p-1" }, returning(textResult(1), 30_000));
    expect(lines.map((line) => line.level)).toEqual([
      "info",
      "info",
      "info",
      "info",
      "warn",
      "info",
      "warn",
      "info",
      "warn",
    ]);
  });
});

describe("a wait that ran out of time", () => {
  test("is reported with a warning, and its result is the plain JSON", async () => {
    const { log, lines, returning } = logOnManualClock();
    const result = timedOutResult({ status: "Running", hint: "Call again." });

    await log.run(
      "await_block_done",
      { projectId: "p-1", blockId: "b-1" },
      returning(result, 120_004),
    );

    expect(result).toEqual({
      content: [
        { type: "text", text: '{"timedOut":true,"status":"Running","hint":"Call again."}' },
      ],
    });
    expect(lines.map((line) => line.level)).toEqual(["info", "warn"]);
    expect(lines[0]?.text).toContain("outcome=ok");
    expect(lines[1]?.text).toBe(
      "mcp-call-timeout call=mcp-1a2b3c4d#1 tool=await_block_done project=p-1 block=b-1 ms=120004",
    );
  });

  test("is recognised by how the result was made, not by what it says", () => {
    expect(isTimedOutResult(timedOutResult({ status: "Done" }))).toBe(true);
    expect(isTimedOutResult(textResult({ timedOut: true, status: "Done" }))).toBe(false);
    expect(isTimedOutResult(undefined)).toBe(false);
  });
});

describe("calls served at the same time", () => {
  test("are numbered in the order they started and say how many were in flight", async () => {
    const { log, at } = logOnManualClock();
    const first = deferred<string>();
    const second = deferred<string>();
    const third = deferred<string>();

    const calls = [
      log.run("list_projects", {}, () => first.promise),
      log.run("get_block_state", {}, () => second.promise),
      log.run("ping", undefined, () => third.promise),
    ];
    // Finished out of order: a line is written when its call ends.
    second.resolve("second");
    await calls[1];
    third.resolve("third");
    await calls[2];
    first.resolve("first");
    expect(await Promise.all(calls)).toEqual(["first", "second", "third"]);
    await log.run("ping", undefined, async () => "alone");

    expect(at("info").map(parse)).toMatchObject([
      { call: "mcp-1a2b3c4d#2", tool: "get_block_state", inflight: "1" },
      { call: "mcp-1a2b3c4d#3", tool: "ping", inflight: "2" },
      { call: "mcp-1a2b3c4d#1", tool: "list_projects", inflight: "0" },
      { call: "mcp-1a2b3c4d#4", tool: "ping", inflight: "0" },
    ]);
  });

  test("a call that threw no longer counts as in flight", async () => {
    const { log, at, throwing } = logOnManualClock();

    await expect(log.run("ping", undefined, throwing(new Error("no")))).rejects.toThrow("no");
    await log.run("ping", undefined, async () => "ok");

    expect(parse(at("info")[1] ?? "")).toMatchObject({ call: "mcp-1a2b3c4d#2", inflight: "0" });
  });
});

describe("commit conflicts of the backend client", () => {
  /** A client whose conflict counter the test sets. */
  function backend() {
    const state = { client: {}, conflicts: 0 };
    const txCounters = (): TxCounters => ({ client: state.client, conflicts: state.conflicts });
    return { state, txCounters };
  }

  test("that happened during the call are counted", async () => {
    const { state, txCounters } = backend();
    state.conflicts = 7;
    const { log, at } = logOnManualClock({ txCounters });

    await log.run("add_block", {}, async () => {
      state.conflicts += 3;
      return textResult(1);
    });
    await log.run("list_projects", {}, async () => textResult(1));

    expect(at("info").map(parse)).toMatchObject([
      { tool: "add_block", txConflictsDuring: "3" },
      { tool: "list_projects", txConflictsDuring: "0" },
    ]);
  });

  test("are counted for every call in flight at the time", async () => {
    const { state, txCounters } = backend();
    const { log, at } = logOnManualClock({ txCounters });
    const reading = deferred<string>();

    const read = log.run("get_block_state", {}, () => reading.promise);
    await log.run("add_block", {}, async () => {
      state.conflicts += 2;
      return textResult(1);
    });
    reading.resolve("state");
    await read;

    expect(at("info").map(parse)).toMatchObject([
      { tool: "add_block", txConflictsDuring: "2" },
      { tool: "get_block_state", txConflictsDuring: "2" },
    ]);
  });

  test("are left out when there is no backend, or it changed during the call", async () => {
    const { state, txCounters } = backend();
    let connected = false;
    const { log, at } = logOnManualClock({
      txCounters: () => (connected ? txCounters() : undefined),
    });

    await log.run("ping", undefined, async () => textResult(1));
    await log.run("connect_to_server", {}, async () => {
      connected = true;
      return textResult(1);
    });
    await log.run("connect_to_server", {}, async () => {
      state.client = {};
      return textResult(1);
    });
    await log.run("ping", undefined, async () => textResult(1));

    const lines = at("info").map(parse);
    expect(lines[0]).not.toHaveProperty("txConflictsDuring");
    expect(lines[1]).not.toHaveProperty("txConflictsDuring");
    expect(lines[2]).not.toHaveProperty("txConflictsDuring");
    expect(lines[3]).toMatchObject({ txConflictsDuring: "0" });
  });
});

describe("argument values", () => {
  const password = "correct-horse-battery-staple";
  const sampleName = "patient-4711-relapse";
  const nestedKey = "donorKeyZurich";
  const path = "/Users/someone/secret-study/reads_R1.fastq.gz";
  const args = {
    projectId: "p-1",
    blockId: "b-1",
    addr: "https://pl.example.org:6345",
    login: "someone@example.org",
    password,
    data: { [nestedKey]: { name: sampleName, files: [path] } },
    code: `window.reveal("${sampleName}")`,
  };

  test("never reach the log, whatever the outcome", async () => {
    const { log, lines, everything, returning, throwing } = logOnManualClock({ slowCallMs: 1 });

    await log.run("connect_to_server", args, returning(textResult({ status: "connected" }), 5));
    // Without `wait: false`, a long set_block_data is a wait, not a slow call.
    const write = { ...args, wait: false };
    await log.run("set_block_data", write, returning(errorResult("Block is not ready."), 5));
    await expect(
      log.run("set_block_data", write, throwing(new Error("Not connected to a server."), 5)),
    ).rejects.toThrow("Not connected");
    await log.run("await_block_done", args, returning(timedOutResult({ status: "Running" }), 5));

    // Every kind of line was written: one per call, two failures, three slow calls, one timeout.
    expect(lines.map((line) => line.level).toSorted()).toEqual([
      ...Array<string>(2).fill("error"),
      ...Array<string>(4).fill("info"),
      ...Array<string>(4).fill("warn"),
    ]);
    const written = everything();
    for (const value of [password, sampleName, nestedKey, path, args.addr, args.login, "reveal"])
      expect(written).not.toContain(value);
    // What is written about the arguments: the two ids, the size and the top-level names.
    expect(written).toContain("project=p-1 block=b-1");
    expect(written).toContain(`argsBytes=${Buffer.byteLength(JSON.stringify(args))}`);
    expect(written).toContain("argKeys=projectId,blockId,addr,login,password,data,code,wait");
  });

  test("an id that is not a plain token is quoted and cut, so the line stays one line", async () => {
    const { log, at, returning } = logOnManualClock();
    const odd = 'p 1"\noutcome=ok';

    await log.run("get_project_overview", { projectId: odd }, returning(textResult(1)));
    await log.run(
      "get_project_overview",
      { projectId: "x".repeat(5000) },
      returning(textResult(1)),
    );

    const [quoted, long] = at("info");
    expect(quoted).not.toContain("\n");
    expect(parse(quoted ?? "")).toMatchObject({ project: odd, outcome: "ok" });
    expect(parse(long ?? "").project).toBe(`${"x".repeat(200)}…`);
  });
});

describe("argument values in the text of a failure", () => {
  /** What a tool with a `transform` does: runs it on `context`, and on failure says so. */
  const transforming =
    (transform: string, context: Record<string, unknown>, timeout = 5000) =>
    async () => {
      try {
        return textResult(await safeEval(transform, context, timeout));
      } catch (e: unknown) {
        return transformFailedResult(e, "Check your JS expression syntax.");
      }
    };

  /** The text of the first content item of a result: what the agent reads. */
  const agentText = (result: { content: { text: string }[] }): string =>
    result.content[0]?.text ?? "";

  test("of a transform are not written: only that it failed and the class of the error", async () => {
    const { log, at, everything } = logOnManualClock();
    const blockData = { donors: { "donor-zurich-17": { file: "/data/secret-study/R1.fastq.gz" } } };
    const call = (transform: string, timeout?: number) =>
      log.run(
        "get_block_state",
        { projectId: "p-1", blockId: "b-1", transform, transformTimeout: 5000 },
        transforming(transform, { data: blockData }, timeout),
      );

    const typeError = await call("data.samples.patient_4711_relapse.file");
    const referenceError = await call("unknownSampleZurich + 1");
    const thrownData = await call("(() => { throw data })()");
    await call("(() => { while (true) {} })()", 10);

    // The agent reads the whole error, the log does not.
    expect(agentText(typeError)).toContain("'patient_4711_relapse'");
    expect(agentText(referenceError)).toContain("unknownSampleZurich");
    expect(agentText(thrownData)).toContain("donor-zurich-17");
    expect(at("error")).toEqual(
      ["TypeError", "ReferenceError", "Thrown value", "timeout"].map(
        (errorClass, i) =>
          `mcp-call-failed call=mcp-1a2b3c4d#${i + 1} tool=get_block_state project=p-1 block=b-1 ` +
          "outcome=error argKeys=projectId,blockId,transform,transformTimeout " +
          `error="Transform failed: ${errorClass}"\nTransform failed: ${errorClass}`,
      ),
    );
    for (const value of ["patient_4711_relapse", "unknownSampleZurich", "donor-zurich-17", "R1."])
      expect(everything()).not.toContain(value);
  });

  test("of a transform are recognised by how the result was made, not by what it says", async () => {
    const { log, at } = logOnManualClock();
    const named = await safeEval(
      "(() => { const e = new Error('x'); e.name = 'donor_17'; throw e })()",
      {},
      5000,
    ).catch((e: unknown) => e);

    expect(transformFailureClass(transformFailedResult(named, "hint"))).toBe("Error");
    expect(transformFailureClass(transformFailedResult(new SyntaxError("bad JSON"), "hint"))).toBe(
      "SyntaxError",
    );
    expect(transformFailureClass(transformFailedResult("a string", "hint"))).toBe("Thrown value");
    expect(transformFailureClass(errorResult("Transform failed: TypeError: x"))).toBeUndefined();

    // A result that only says it is a failed transform is written as any other error, redacted.
    await log.run("get_block_state", { transform: "data.sampleZurich" }, async () =>
      errorResult("Transform failed: TypeError: no sampleZurich"),
    );
    expect(at("error")[0]).toContain("\nTransform failed: TypeError: no <arg>");
  });

  test("thrown by a handler are replaced, in the message, the stack and every cause", async () => {
    const { log, at, everything, throwing } = logOnManualClock();
    const folder = "/Users/someone/blocks/missing-dev-block";
    const password = "correct-horse-battery-staple";
    const error = new Error(`Block folder ${folder} does not exist`, {
      cause: new Error(`login with ${password} refused`),
    });

    await expect(
      log.run(
        "add_block",
        { projectId: "p-1", label: "Enter", spec: { type: "dev-v2", folder }, password },
        throwing(error),
      ),
    ).rejects.toBe(error);

    const written = everything();
    expect(written).not.toContain(folder);
    expect(written).not.toContain(password);
    const [head, ...rest] = (at("error")[0] ?? "").split("\n");
    // `folder` goes too: the key of a nested object is removed like a value, as block data can
    // be keyed by sample names.
    expect(parse(head ?? "").error).toBe("Block <arg> <arg> does not exist");
    const details = rest.join("\n");
    expect(details).toMatch(/^Error: Block <arg> <arg> does not exist\n\s+at /);
    expect(details).toMatch(/\nCaused by: Error: login with <arg> refused\n\s+at /);
    // The stacks are kept.
    expect(details.match(/server-log\.test\.ts/g)?.length).toBeGreaterThanOrEqual(2);
  });

  test("returned in an error result are replaced, the ids are not", async () => {
    const { log, at, returning } = logOnManualClock();
    const password = "correct-horse-battery-staple";

    await log.run(
      "connect_to_server",
      { projectId: "p-17", blockId: "b-17", login: "someone", password },
      returning(errorResult(`p-17/b-17: login someone with ${password} failed`)),
    );

    expect(at("error")).toEqual([
      "mcp-call-failed call=mcp-1a2b3c4d#1 tool=connect_to_server project=p-17 block=b-17 " +
        'outcome=error argKeys=projectId,blockId,login,password error="p-17/b-17: login <arg> with <arg> failed"\n' +
        "p-17/b-17: login <arg> with <arg> failed",
    ]);
  });

  test("are replaced before the text is cut, so no part of a value is left", async () => {
    const { log, at, everything, returning } = logOnManualClock();
    const value = `sample-${"q".repeat(40)}`;

    await log.run(
      "set_block_data",
      { data: { name: value } },
      returning(errorResult(`${"z".repeat(290)}${value}`)),
    );

    expect(everything()).not.toContain("sample-");
    expect(parse(at("error")[0] ?? "").error).toBe(`${"z".repeat(290)}<arg>`);
  });

  test("are found at any depth, as values and as keys", async () => {
    const { log, everything, returning } = logOnManualClock();
    const args = {
      data: { donors: [{ "donor-key-zurich": { files: [["/deep/reads_R1.fastq.gz"]] } }] },
    };

    await log.run(
      "set_block_data",
      args,
      returning(errorResult("no file /deep/reads_R1.fastq.gz under donor-key-zurich")),
    );

    expect(everything()).toContain("no file <arg> under <arg>");
  });

  test("that contain one another are replaced whole", async () => {
    const { log, everything, returning } = logOnManualClock();

    await log.run(
      "set_block_data",
      { data: { inner: "zurich", outer: "donor-zurich-17" } },
      returning(errorResult("bad value donor-zurich-17, and zurich")),
    );

    expect(everything()).toContain("bad value <arg>, and <arg>");
  });

  test("of code are replaced name by name, but the words of JavaScript", async () => {
    const { log, everything, throwing } = logOnManualClock();
    const code = 'window.revealSample("donor 17 relapse", null)';

    await expect(
      log.run(
        "execute_js",
        { code },
        throwing(
          new TypeError(
            "window.revealSample is not a function, called with donor 17 relapse and null",
          ),
        ),
      ),
    ).rejects.toThrow();

    expect(everything()).toContain(
      "TypeError: <arg>.<arg> is not a function, called with <arg> and null",
    );
  });

  test("that are paths are replaced in the forms a tool turns them into", async () => {
    const { log, everything, throwing } = logOnManualClock();
    const savePath = "/private-study//patient-4711/./result.png";
    const relative = "study-zurich/donor-17.png";

    await expect(
      log.run(
        "capture_screenshot",
        { savePath, other: relative },
        throwing(
          new Error(
            `EACCES: permission denied, open '${resolve(savePath)}' or '${resolve(relative)}'`,
          ),
        ),
      ),
    ).rejects.toThrow();

    const written = everything();
    expect(written).toContain("EACCES: permission denied, open '<arg>' or '<arg>'");
    for (const value of ["patient-4711", "study-zurich", "donor-17"])
      expect(written).not.toContain(value);
  });

  test("shorter than three characters are left, they would hit ordinary words", async () => {
    const { log, everything, returning } = logOnManualClock();

    await log.run(
      "set_block_data",
      { data: { a: "in", b: 17 } },
      returning(errorResult("not in range")),
    );

    expect(everything()).toContain("\nnot in range");
  });
});

describe("a secret given to the log", () => {
  test("is replaced in every line, wherever it came from", async () => {
    const secret = "0123456789abcdef0123456789abcdef";
    const { log, lines, everything, returning, throwing } = logOnManualClock({
      secrets: [secret],
    });

    await log.run(
      "get_project_overview",
      { projectId: secret },
      returning(errorResult(`at /${secret}/`)),
    );
    await expect(
      log.run("ping", undefined, throwing(new Error(`http://127.0.0.1:1/${secret}/mcp`))),
    ).rejects.toThrow(secret);
    log.sdkError(new Error(`bad request to /${secret}/mcp`));
    log.requestFailed("POST", 500, new Error(`cannot serve /${secret}/mcp`));

    expect(lines).toHaveLength(6);
    expect(everything()).not.toContain(secret);
    expect(everything()).toContain("<secret>");
  });

  test("is replaced before a text or an id is cut, so no part of it is left", async () => {
    const secret = "5ec7e75ec7e75ec7e75ec7e75ec7e7aa";
    const { log, everything, returning, throwing } = logOnManualClock({ secrets: [secret] });
    const message = `${"x".repeat(280)} /${secret}/mcp`;

    log.sdkError(new Error(message));
    log.requestFailed("POST", 500, new Error(message));
    await expect(log.run("ping", undefined, throwing(new Error(message)))).rejects.toThrow();
    await log.run(
      "get_project_overview",
      { projectId: `${"y".repeat(190)}${secret}` },
      returning(textResult(1)),
    );

    expect(everything()).not.toContain(secret.slice(0, 8));
    expect(everything()).toContain(`${"x".repeat(280)} /<secret>/mcp`);
  });
});

describe("a logger that returns a promise", () => {
  test("that rejects does not make a rejection nobody handles", async () => {
    const unhandled: unknown[] = [];
    const record = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", record);
    try {
      const rejecting = async () => {
        throw new Error("the log file is gone");
      };
      const log = new ServerLog({
        logger: { info: rejecting, warn: rejecting, error: rejecting },
        instanceId,
        slowCallMs: -1,
      });

      const ok = textResult({ ok: true });
      expect(await log.run("ping", undefined, async () => ok)).toBe(ok);
      await log.run("ping", undefined, async () => errorResult("no"));
      log.sdkError(new Error("no"));
      // Node reports an unhandled rejection after the microtasks of the turn have run.
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", record);
    }
  });
});

describe("a logger that throws", () => {
  const broken: MiLogger = {
    info: () => {
      throw new Error("the log file is gone");
    },
    warn: () => {
      throw new Error("the log file is gone");
    },
    error: () => {
      throw new Error("the log file is gone");
    },
  };

  test("changes neither what a call returns nor what it throws", async () => {
    const log = new ServerLog({ logger: broken, instanceId, slowCallMs: -1 });
    const ok = textResult({ ok: true });
    const failed = errorResult("no");
    const thrown = new Error("thrown by the handler");

    expect(await log.run("ping", undefined, async () => ok)).toBe(ok);
    expect(await log.run("ping", undefined, async () => failed)).toBe(failed);
    await expect(
      log.run("ping", undefined, async () => {
        throw thrown;
      }),
    ).rejects.toBe(thrown);
    expect(
      await log.run("await_block_done", {}, async () => timedOutResult({ status: "Running" })),
    ).toEqual(timedOutResult({ status: "Running" }));
  });

  test("does not stop the lines of the other levels", async () => {
    const recorded = recordingLogger();
    const log = new ServerLog({
      logger: { ...recorded.logger, info: broken.info },
      instanceId,
    });

    expect(await log.run("ping", undefined, async () => errorResult("no"))).toEqual(
      errorResult("no"),
    );

    expect(recorded.lines.map((line) => line.level)).toEqual(["error"]);
  });

  test("does not make the server's own lines throw", () => {
    const log = new ServerLog({ logger: broken, instanceId });

    expect(() => {
      log.serverStarted(4200, "1.0.0");
      log.sdkError(new Error("no"));
      log.requestFailed("POST", 500, new Error("no"));
      log.serverStopped(4200);
    }).not.toThrow();
  });
});

describe("what cannot be measured", () => {
  test("costs a field, not the call", async () => {
    const loop: Record<string, unknown> = { projectId: "p-1" };
    loop.self = loop;
    const { log, at } = logOnManualClock({
      txCounters: () => {
        throw new Error("the client is closed");
      },
    });

    const returned = await log.run("set_block_data", loop, async () => ({ size: 10n }));

    expect(returned).toEqual({ size: 10n });
    expect(at("info")).toEqual([
      "mcp-call call=mcp-1a2b3c4d#1 tool=set_block_data project=p-1 ms=0 outcome=ok inflight=0",
    ]);
  });

  test("counters that fail when the call ends cost only their field", async () => {
    let reads = 0;
    const { log, at } = logOnManualClock({
      txCounters: () => {
        if (reads++ > 0) throw new Error("the client is closed");
        return { client: {}, conflicts: 0 };
      },
    });

    await log.run("disconnect", {}, async () => "done");

    expect(at("info")).toEqual([
      "mcp-call call=mcp-1a2b3c4d#1 tool=disconnect argsBytes=2 ms=0 outcome=ok inflight=0",
    ]);
  });

  test("a clock that fails leaves the duration out", async () => {
    const recorded = recordingLogger();
    const log = new ServerLog({
      logger: recorded.logger,
      instanceId,
      now: () => {
        throw new Error("no clock");
      },
    });

    expect(await log.run("ping", undefined, async () => "pong")).toBe("pong");

    expect(recorded.at("info")).toEqual([
      "mcp-call call=mcp-1a2b3c4d#1 tool=ping argsBytes=0 outcome=ok inflight=0",
    ]);
  });
});

describe("the server's own lines", () => {
  test("say where it listens without the secret, and how many calls it served", async () => {
    const { log, lines } = logOnManualClock();

    log.serverStarted(4200, "49.0.0");
    await log.run("ping", undefined, async () => "pong");
    log.serverStopped(4200);

    expect(lines[0]).toEqual({
      level: "info",
      text: 'mcp-server-start id=mcp-1a2b3c4d port=4200 url="http://127.0.0.1:4200/<secret>/mcp" version=49.0.0',
    });
    expect(lines[2]).toEqual({
      level: "info",
      text: "mcp-server-stop id=mcp-1a2b3c4d port=4200 calls=1 inflight=0",
    });
  });

  test("write a failure outside a tool handler with its causes", () => {
    const { log, lines } = logOnManualClock();
    const error = new Error("Cannot serve", { cause: new Error("stream closed") });

    log.requestFailed("POST", 500, error);
    log.requestFailed("POST", undefined, "torn down");
    log.sdkError(error);

    expect(lines.map((line) => line.level)).toEqual(["error", "error", "error"]);
    expect(lines[0]?.text).toMatch(
      /^mcp-request-failed id=mcp-1a2b3c4d method=POST status=500 error="Cannot serve"\nError: Cannot serve\n\s+at [^]*\nCaused by: Error: stream closed\n\s+at /,
    );
    expect(lines[1]?.text).toBe(
      'mcp-request-failed id=mcp-1a2b3c4d method=POST error="torn down"\ntorn down',
    );
    expect(lines[2]?.text).toMatch(
      /^mcp-sdk-error id=mcp-1a2b3c4d error="Cannot serve"\nError: Cannot serve\n[^]*\nCaused by: Error: stream closed\n/,
    );
  });
});

describe("fields", () => {
  test("are written in order, without the undefined ones, quoted only when needed", () => {
    expect(
      fields({
        call: "mcp-1a2b3c4d#57",
        project: "NG:0x35B1EB",
        block: undefined,
        ms: 0,
        error: 'not "found"\there',
        keys: "",
      }),
    ).toBe('call=mcp-1a2b3c4d#57 project=NG:0x35B1EB ms=0 error="not \\"found\\"\\there" keys=""');
  });
});

describe("projects the server holds", () => {
  test("a hold kept past the idle time and a hold given back write their lines", () => {
    const { log, at } = logOnManualClock();
    log.projectKept(P1, "imports", 3);
    log.projectReleased(P1, "idle");
    const [kept, released] = at("info");
    expect(kept.split(" ", 1)[0]).toBe("mcp-project-keep");
    expect(parse(kept)).toEqual({
      id: instanceId,
      project: "p-1",
      reason: "imports",
      pending: "3",
    });
    expect(released.split(" ", 1)[0]).toBe("mcp-project-release");
    expect(parse(released)).toEqual({ id: instanceId, project: "p-1", reason: "idle" });
  });
});
