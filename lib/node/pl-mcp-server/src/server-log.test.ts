import type { MiLogger } from "@milaboratories/helpers";
import type { ProjectId } from "@milaboratories/pl-model-common";
import { inspect } from "node:util";
import { describe, expect, test } from "vitest";
import type { McpInstanceId } from "./instance-id";
import type { ServerLogOptions, TxCounters } from "./server-log";
import { fields, ServerLog } from "./server-log";
import { recordingLogger } from "./test/recording-logger";
import { ToolError } from "./tools/errors";
import { safeEval } from "./tools/sandbox";
import {
  errorResult,
  RESULT_CHAR_LIMIT,
  refusalResult,
  textResult,
  timedOutResult,
  transformFailedResult,
} from "./tools/results";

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

    await log.run("read_file", {}, returning(result));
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
        'argKeys=projectId error="Failed to add block: transaction failed: socket hang up"',
    );
    // The whole message first, then the error as Node writes it.
    expect(rest[0]).toBe("Failed to add block: transaction failed: socket hang up");
    const details = rest.slice(1).join("\n");
    expect(details).toMatch(/^Error: Failed to add block\n\s+at /);
    expect(details).toMatch(/\n\s+\[cause\]: Error: transaction failed\n\s+at /);
    expect(details).toMatch(/\n\s+\[cause\]: TypeError: socket hang up\n\s+at /);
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
      'mcp-call-failed call=mcp-1a2b3c4d#2 tool=ping outcome=thrown argKeys="" error="{\\"code\\":7}"\n{"code":7}\n{ code: 7 }',
    ]);
  });

  test("stops at a cause chain that loops", async () => {
    const { log, at, throwing } = logOnManualClock();
    const a = new Error("a");
    const b = new Error("b", { cause: a });
    a.cause = b;

    await expect(log.run("ping", undefined, throwing(a))).rejects.toBe(a);

    expect(at("error")[0]).toMatch(/\[Circular \*1\]/);
  });

  test("stops at a cause chain that is too long", async () => {
    const { log, at, throwing } = logOnManualClock();
    let error = new Error("cause 00");
    for (let i = 1; i <= 20; i++)
      error = new Error(`cause ${String(i).padStart(2, "0")}`, { cause: error });

    await expect(log.run("ping", undefined, throwing(error))).rejects.toBe(error);

    const written = at("error")[0] ?? "";
    // The first line keeps the outermost messages and the root cause.
    expect(written.split("\n", 1)[0]).toContain(
      'error="cause 20: cause 19: cause 18: cause 17: cause 16: [15 more causes]: cause 00"',
    );
    // The stacks below are cut deeper: they are for finding where the error came from.
    expect(written).not.toContain("Error: cause 00\n");
  });

  test("keeps the root cause of a long chain of long messages", async () => {
    const { log, at, throwing } = logOnManualClock();
    const root = `the root cause ${"r".repeat(85)}`;
    let error = new Error(root);
    for (let i = 1; i <= 10; i++)
      error = new Error(`link ${String(i).padStart(2, "0")} ${"m".repeat(92)}`, { cause: error });

    await expect(log.run("ping", undefined, throwing(error))).rejects.toBe(error);

    const written = at("error")[0] ?? "";
    const [head = "", message = ""] = written.split("\n");
    // The first line is cut before the root cause, and the stacks stop before it: only the whole
    // message, on the line after the first, holds it.
    expect(head).not.toContain(root);
    expect(written.split(root).length).toBe(2);
    expect(message).toMatch(/^link 10 m+: link 09 m+: .*\[5 more causes\]: the root cause r+$/);
    expect(message.endsWith(root)).toBe(true);
  });
});

describe("a call refused by its handler", () => {
  test("is written as a refusal: the message and the hint, without a stack", async () => {
    const { log, lines, at, throwing } = logOnManualClock();
    const refusal = new ToolError(
      "not-available",
      "Block listing is not available in this host.",
      "Use add_block with a kind.",
    );

    await expect(
      log.run("list_available_blocks", { password: "hunter2" }, throwing(refusal, 30)),
    ).rejects.toBe(refusal);

    expect(lines.map((line) => line.level)).toEqual(["info", "warn"]);
    expect(at("info")[0]).toBe(
      "mcp-call call=mcp-1a2b3c4d#1 tool=list_available_blocks argsBytes=22 ms=30 " +
        "outcome=refused resultBytes=0 inflight=0",
    );
    expect(at("warn")[0]).toBe(
      "mcp-call-failed call=mcp-1a2b3c4d#1 tool=list_available_blocks outcome=refused " +
        'code=not-available argKeys=password error="Block listing is not available in this host."\n' +
        "Block listing is not available in this host.\nHint: Use add_block with a kind.",
    );
  });

  test("is written the same whether the handler threw it or returned it", async () => {
    const thrown = logOnManualClock();
    const returned = logOnManualClock();
    const args = { projectId: "p-1", blockId: "b-9" };
    const message = "Block b-9 is not in project p-1.";
    const hint = "Use get_project_overview to list the block ids of the project.";

    await expect(
      thrown.log.run(
        "get_block_state",
        args,
        thrown.throwing(new ToolError("block-not-found", message, hint)),
      ),
    ).rejects.toBeInstanceOf(ToolError);
    await returned.log.run(
      "get_block_state",
      args,
      returned.returning(refusalResult("block-not-found", message, hint)),
    );

    const expected =
      "mcp-call-failed call=mcp-1a2b3c4d#1 tool=get_block_state project=p-1 block=b-9 " +
      'outcome=refused code=block-not-found argKeys=projectId,blockId error="Block b-9 is not in project p-1."\n' +
      `${message}\nHint: ${hint}`;
    expect(thrown.lines.map((line) => line.level)).toEqual(["info", "warn"]);
    expect(returned.lines.map((line) => line.level)).toEqual(["info", "warn"]);
    expect(thrown.at("warn")).toEqual([expected]);
    expect(returned.at("warn")).toEqual([expected]);
    expect(returned.at("info")[0]).toContain(" outcome=refused ");
  });

  test("is written cut at the result limit, as the agent was told it, whether thrown or returned", async () => {
    const thrown = logOnManualClock();
    const returned = logOnManualClock();
    const args = { projectId: "p-1", blockId: "b-9" };
    const message = "m".repeat(RESULT_CHAR_LIMIT + 10);
    const hint = "Use get_project_overview to list the block ids of the project.";
    const told = refusalResult("block-not-found", message, hint).structuredContent;

    await expect(
      thrown.log.run(
        "get_block_state",
        args,
        thrown.throwing(new ToolError("block-not-found", message, hint)),
      ),
    ).rejects.toBeInstanceOf(ToolError);
    await returned.log.run(
      "get_block_state",
      args,
      returned.returning(refusalResult("block-not-found", message, hint)),
    );

    expect(told.message.length).toBeLessThan(message.length);
    expect(told.message).toContain("[cut: ");
    expect(thrown.at("warn")).toEqual(returned.at("warn"));
    expect(thrown.at("warn")[0]).toContain(`\n${told.message}\nHint: ${hint}`);
    expect(thrown.at("warn")[0]).not.toContain(message);
  });

  test("has its secret arguments removed from the message and the hint", async () => {
    const { log, everything, throwing } = logOnManualClock();
    const refusal = new ToolError("not-connected", "Login hunter2 refused.", "Not hunter2 again.");

    await expect(
      log.run("connect_to_server", { password: "hunter2" }, throwing(refusal)),
    ).rejects.toBe(refusal);

    expect(everything()).not.toContain("hunter2");
    expect(everything()).toContain("Login <secret> refused.\nHint: Not <secret> again.");
  });

  test("is told from a crash by its class, not by what it says", async () => {
    const { log, at, throwing } = logOnManualClock();
    const crash = new Error("Block listing is not available in this host.");

    await expect(log.run("list_available_blocks", {}, throwing(crash))).rejects.toBe(crash);

    expect(at("info")[0]).toContain(" outcome=thrown ");
    expect(at("error")[0]).toMatch(/ outcome=thrown [^]*\n\s+at /);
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

  test("of a call that waits by design is not reported; one that does not is", async () => {
    const { log, lines, returning } = logOnManualClock();
    const waiting = { waits: () => true };
    const notWaiting = { waits: () => false };

    await log.run(
      "await_block_done",
      { projectId: "p-1" },
      returning(textResult(1), 120_000),
      waiting,
    );
    expect(lines.map((line) => line.level)).toEqual(["info"]);

    await log.run(
      "set_block_data",
      { projectId: "p-1" },
      returning(textResult(1), 30_000),
      notWaiting,
    );
    await log.run("run_block", { projectId: "p-1" }, returning(textResult(1), 30_000));
    expect(lines.map((line) => line.level)).toEqual(["info", "info", "warn", "info", "warn"]);
  });

  test("is reported when telling whether it waits fails", async () => {
    const { log, lines, returning } = logOnManualClock();

    await log.run("await_block_done", {}, returning(textResult(1), 30_000), {
      waits: () => {
        throw new Error("no traits");
      },
    });

    expect(lines.map((line) => line.level)).toEqual(["info", "warn"]);
  });
});

describe("a wait that ran out of time", () => {
  test("is reported with a warning, and its text is the plain JSON", async () => {
    const { log, lines, returning } = logOnManualClock();
    const result = timedOutResult({ status: "Running", hint: "Call again." });

    await log.run(
      "await_block_done",
      { projectId: "p-1", blockId: "b-1" },
      returning(result, 120_004),
      { waits: () => true },
    );

    expect(result).toEqual({
      content: [
        { type: "text", text: '{"timedOut":true,"status":"Running","hint":"Call again."}' },
      ],
      timedOut: true,
    });
    expect(lines.map((line) => line.level)).toEqual(["info", "warn"]);
    expect(lines[0]?.text).toContain("outcome=ok");
    expect(lines[1]?.text).toBe(
      "mcp-call-timeout call=mcp-1a2b3c4d#1 tool=await_block_done project=p-1 block=b-1 ms=120004",
    );
  });

  test("is recognised by the mark of the result, not by what it says", async () => {
    const { log, at, returning } = logOnManualClock();

    await log.run("await_block_done", {}, returning(textResult({ timedOut: true })));
    await log.run("await_block_done", {}, returning(timedOutResult({ status: "Running" })));

    expect(at("warn")).toEqual([expect.stringMatching(/^mcp-call-timeout call=mcp-1a2b3c4d#2 /)]);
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
  const args = {
    projectId: "p-1",
    blockId: "b-1",
    addr: "https://pl.example.org:6345",
    login: "someone@example.org",
    password: "correct-horse-battery-staple",
    data: { name: "sample-a", files: ["/data/reads_R1.fastq.gz"] },
  };

  test("are not written in the line of a call: only the ids, the size and the names", async () => {
    const { log, everything, returning } = logOnManualClock();

    await log.run("connect_to_server", args, returning(textResult({ status: "connected" }), 5));

    const written = everything();
    for (const value of [args.password, args.addr, args.login, "sample-a", "reads_R1"])
      expect(written).not.toContain(value);
    expect(written).toContain("project=p-1 block=b-1");
    expect(written).toContain(`argsBytes=${Buffer.byteLength(JSON.stringify(args))}`);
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

describe("the text of a failure", () => {
  test("is written as it is, argument values included", async () => {
    const { log, at, returning, throwing } = logOnManualClock();
    const folder = "/Users/someone/blocks/missing-dev-block";

    await log.run(
      "set_block_data",
      { data: { name: "sample-a" } },
      returning(errorResult("No sample sample-a in the block.")),
    );
    await expect(
      log.run(
        "add_block",
        { spec: { type: "dev-v2", folder } },
        throwing(new Error(`Block folder ${folder} does not exist`)),
      ),
    ).rejects.toThrow();

    const [returned, thrown] = at("error");
    expect(returned).toBe(
      'mcp-call-failed call=mcp-1a2b3c4d#1 tool=set_block_data outcome=error argKeys=data error="No sample sample-a in the block."\n' +
        "No sample sample-a in the block.",
    );
    expect(parse(thrown ?? "").error).toBe(`Block folder ${folder} does not exist`);
    expect(thrown).toContain(`\nError: Block folder ${folder} does not exist\n`);
  });

  test("of a transform is written whole, as a refusal, as the agent gets it", async () => {
    const { log, at } = logOnManualClock();
    const transform = "data.samples.sample_a.file";
    let agentText = "";

    await log.run("get_block_state", { projectId: "p-1", blockId: "b-1", transform }, async () => {
      try {
        return textResult(await safeEval(transform, { data: {} }, 5000));
      } catch (e: unknown) {
        const result = transformFailedResult(e, "Check your JS expression syntax.");
        agentText = result.content[0]?.text ?? "";
        return result;
      }
    });

    expect(agentText).toMatch(/^\[expression-failed\] Transform failed: TypeError: .*sample_a/);
    // The agent reads the code first; the log has it in its own field, then the message and hint.
    const message = agentText.slice("[expression-failed] ".length).split("\n\nHint: ")[0] ?? "";
    expect(at("error")).toEqual([]);
    expect(at("warn")[0]).toContain(" outcome=refused code=expression-failed ");
    expect(at("warn")[0]).toContain(`\n${message}\nHint: Check your JS expression syntax.`);
    expect(parse(at("warn")[0] ?? "").error).toBe(message);
  });
});

describe("a secret argument", () => {
  const password = "correct-horse-battery-staple";

  test("never reaches any line, whatever the outcome", async () => {
    const { log, lines, everything, returning, throwing } = logOnManualClock({ slowCallMs: 1 });
    const args = { projectId: "p-1", login: "someone", password };

    await log.run("connect_to_server", args, returning(textResult({ status: "connected" }), 5));
    await log.run(
      "connect_to_server",
      args,
      returning(errorResult(`login someone with ${password} failed`), 5),
    );
    await expect(
      log.run(
        "connect_to_server",
        args,
        throwing(
          new Error(`Cannot connect with ${password}`, {
            cause: new Error(`refused: ${password}`),
          }),
          5,
        ),
      ),
    ).rejects.toThrow();
    await log.run("await_block_done", args, returning(timedOutResult({ status: password }), 5), {
      waits: () => true,
    });

    // Every kind of line was written: one per call, two failures, three slow calls, one timeout.
    expect(lines.map((line) => line.level).toSorted()).toEqual([
      ...Array<string>(2).fill("error"),
      ...Array<string>(4).fill("info"),
      ...Array<string>(4).fill("warn"),
    ]);
    const written = everything();
    expect(written).not.toContain(password);
    expect(written).toContain("login someone with <secret> failed");
    expect(written).toContain("Cannot connect with <secret>");
    expect(written).toContain("refused: <secret>");
    expect(written).toContain("argKeys=projectId,login,password");
  });

  test("is removed before the text is cut, so no part of it is left", async () => {
    const { log, at, everything, returning } = logOnManualClock();

    await log.run(
      "connect_to_server",
      { password },
      returning(errorResult(`${"z".repeat(290)}${password}`)),
    );

    expect(everything()).not.toContain(password.slice(0, 8));
    expect(parse(at("error")[0] ?? "").error).toBe(`${"z".repeat(290)}<secret>`);
  });

  test("is found by its name; other arguments and nested keys are left", async () => {
    const { log, everything, returning } = logOnManualClock();

    await log.run(
      "set_block_data",
      { token: "tok-123456", data: { password: "nested-value" }, password: 17 },
      returning(errorResult("tok-123456 nested-value 17")),
    );

    expect(everything()).toContain("\n<secret> nested-value 17");
  });
});

describe("a call refused before its handler", () => {
  test("is written with the names of the arguments and what did not fit, without secrets", () => {
    const password = "correct-horse-battery-staple";
    const { log, lines } = logOnManualClock();

    log.refused(
      "connect_to_server",
      { addr: 5, password },
      `addr: expected string near ${password}`,
    );

    expect(lines).toEqual([
      {
        level: "warn",
        text:
          "mcp-call-refused id=mcp-1a2b3c4d tool=connect_to_server argKeys=addr,password " +
          'error="addr: expected string near <secret>"',
      },
    ]);
  });
});

describe("a secret with a backslash or a quote", () => {
  const passwords = ["back\\sl\\ash-pass", "it's-a-pass", 'say-"hi"-pass', `a\\b'c"d\`e-pass`];

  test.each(passwords)(
    "%s never reaches any line, escaped or not, from an error's properties and its cause",
    async (password) => {
      const { log, everything, returning, throwing } = logOnManualClock();
      const args = { login: "someone", password };

      await log.run(
        "connect_to_server",
        args,
        returning(errorResult(JSON.stringify({ login: "someone", password }))),
      );
      await expect(
        log.run(
          "connect_to_server",
          args,
          throwing(
            Object.assign(
              new Error(`Cannot connect with ${password}`, {
                cause: Object.assign(new Error(`refused: ${password}`), {
                  request: { password },
                }),
              }),
              { password, details: { password } },
            ),
          ),
        ),
      ).rejects.toThrow();

      const written = everything();
      for (const form of [
        password,
        JSON.stringify(password).slice(1, -1),
        inspect(password).slice(1, -1),
      ])
        expect(written).not.toContain(form);
      // No part of it is left either.
      expect(written).not.toContain("-pass");
      expect(written).toContain("Cannot connect with <secret>");
      expect(written).toContain("refused: <secret>");
    },
  );

  test("given to the log is replaced in an error's properties too", () => {
    const secret = "se\\cr'et\"value";
    const { log, everything } = logOnManualClock({ secrets: [secret] });

    log.sdkError(Object.assign(new Error(`bad /${secret}/mcp`), { url: `/${secret}/mcp` }));

    expect(everything()).not.toContain("value");
    expect(everything()).toContain("/<secret>/mcp");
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
      /^mcp-request-failed id=mcp-1a2b3c4d method=POST status=500 error="Cannot serve: stream closed"\nError: Cannot serve\n\s+at [^]*\n\s+\[cause\]: Error: stream closed\n\s+at /,
    );
    expect(lines[1]?.text).toBe(
      'mcp-request-failed id=mcp-1a2b3c4d method=POST error="torn down"\ntorn down',
    );
    expect(lines[2]?.text).toMatch(
      /^mcp-sdk-error id=mcp-1a2b3c4d error="Cannot serve: stream closed"\nError: Cannot serve\n[^]*\n\s+\[cause\]: Error: stream closed\n/,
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
