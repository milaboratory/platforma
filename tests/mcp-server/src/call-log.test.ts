import { test, expect } from "vitest";
import { withMcpServer } from "./with-mcp";
import { expectToolError, parseResult } from "./tool-call";
import path from "node:path";

const enterNumbersBlockFolder = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "etc",
  "blocks",
  "enter-numbers",
  "block",
);

/** Reads the `key=value` fields of the first line of a log entry. */
function fields(entry: string): Record<string, string> {
  const firstLine = entry.split("\n", 1)[0] ?? "";
  const parsed: Record<string, string> = {};
  for (const match of firstLine.matchAll(/(\w+)=("(?:[^"\\]|\\.)*"|\S*)/g)) {
    const [, key, value] = match;
    if (key === undefined || value === undefined) continue;
    parsed[key] = value.startsWith('"') ? String(JSON.parse(value)) : value;
  }
  return parsed;
}

/**
 * The lines the log writes after the first of a refusal the agent read as `text`
 * (`[code] message\n\nHint: hint`): its message, then `Hint: hint`.
 */
function loggedRefusal(text: string): string {
  const message = text.replace(/^\[[\w-]+\] /, "");
  const hintAt = message.lastIndexOf("\n\nHint: ");
  return hintAt < 0 ? message : `${message.slice(0, hintAt)}\n${message.slice(hintAt + 2)}`;
}

test("the server logs every call of a session", { timeout: 60_000 }, async () => {
  await withMcpServer(async ({ client, log, serverUrl }) => {
    const { projectId } = parseResult(
      await client.callTool({ name: "create_project", arguments: { label: "Call Log Test" } }),
    ) as { projectId: string };
    const { blockId } = parseResult(
      await client.callTool({
        name: "add_block",
        arguments: {
          projectId,
          label: "Enter Numbers",
          spec: { type: "dev-v2", folder: enterNumbersBlockFolder },
        },
      }),
    ) as { blockId: string };
    parseResult(
      await client.callTool({
        name: "set_block_data",
        arguments: { projectId, blockId, update: "({ ...data, numbers: [4711, 4712, 4713] })" },
      }),
    );
    // A call that throws: the block pack of a folder that does not exist cannot be loaded.
    const missingFolder = path.resolve(enterNumbersBlockFolder, "no-such-folder");
    const failure = expectToolError(
      await client.callTool({
        name: "update_block",
        arguments: { projectId, blockId, spec: { type: "dev-v2", folder: missingFolder } },
      }),
    );
    // Two transforms that fail: one quotes a name from the expression, one throws the block data.
    // The agent reads both errors whole, and so does the log.
    const failTransform = async (transform: string) =>
      expectToolError(
        await client.callTool({
          name: "get_block_state",
          arguments: { projectId, blockId, transform },
        }),
      );
    const quotingName = await failTransform("data.samples.patient_4711_relapse.file");
    const throwingData = await failTransform("(() => { throw data })()");
    expect(quotingName).toContain("patient_4711_relapse");
    expect(throwingData).toContain("4711");
    await client.callTool({ name: "delete_project", arguments: { projectId } });

    // One info line per call, in the order the calls were made.
    const calls = log.filter((line) => line.text.startsWith("mcp-call "));
    expect(calls.map((line) => line.level)).toEqual(Array(7).fill("info"));
    const instance = /^mcp-[0-9a-f]{8}$/.exec(
      fields(calls[0]?.text ?? "").call?.split("#")[0] ?? "",
    );
    expect(instance).not.toBeNull();
    expect(calls.map((line) => fields(line.text))).toMatchObject([
      { call: `${instance?.[0]}#1`, tool: "create_project", outcome: "ok" },
      { call: `${instance?.[0]}#2`, tool: "add_block", project: projectId, outcome: "ok" },
      {
        call: `${instance?.[0]}#3`,
        tool: "set_block_data",
        project: projectId,
        block: blockId,
        outcome: "ok",
      },
      {
        call: `${instance?.[0]}#4`,
        tool: "update_block",
        project: projectId,
        block: blockId,
        outcome: "thrown",
        resultBytes: "0",
      },
      ...[5, 6].map((n) => ({
        call: `${instance?.[0]}#${n}`,
        tool: "get_block_state",
        project: projectId,
        block: blockId,
        outcome: "refused",
      })),
      { call: `${instance?.[0]}#7`, tool: "delete_project", project: projectId, outcome: "ok" },
    ]);
    // The project did not exist yet when `create_project` was called.
    expect(fields(calls[0]?.text ?? "")).not.toHaveProperty("project");
    for (const line of calls) {
      const call = fields(line.text);
      expect(call.inflight).toBe("0");
      for (const size of [call.argsBytes, call.ms, call.resultBytes]) expect(size).toMatch(/^\d+$/);
      // With a backend connected every call says how many commit conflicts happened meanwhile.
      // How many there are depends on what else the backend client was doing, so only the
      // presence of the number is checked.
      expect(call.txConflictsDuring).toMatch(/^\d+$/);
    }

    // Every call that failed has a second line. The one that threw is an error, with the error the
    // client saw and where it was thrown. A failed transform is a refusal: a warning with its code
    // and the whole error the agent read, its message and its hint.
    const refusals = log.filter(
      (line) => line.level === "warn" && line.text.startsWith("mcp-call-failed "),
    );
    expect(refusals.map((line) => fields(line.text))).toMatchObject(
      [5, 6].map((n) => ({
        call: `${instance?.[0]}#${n}`,
        tool: "get_block_state",
        outcome: "refused",
        code: "expression-failed",
        argKeys: "projectId,blockId,transform",
      })),
    );
    expect(refusals.map((line) => line.text.split("\n").slice(1).join("\n"))).toEqual(
      [quotingName, throwingData].map(loggedRefusal),
    );
    const errors = log.filter((line) => line.level === "error");
    expect(errors).toHaveLength(1);
    const [head, ...details] = (errors[0]?.text ?? "").split("\n");
    expect(head?.startsWith("mcp-call-failed ")).toBe(true);
    expect(fields(head ?? "")).toEqual({
      call: `${instance?.[0]}#4`,
      tool: "update_block",
      project: projectId,
      block: blockId,
      outcome: "thrown",
      argKeys: "projectId,blockId,spec",
      error: failure,
    });
    // The class of the thrown error, then the error the client saw.
    expect(details[0]).toMatch(/^\w*Error: /);
    expect(details[0]?.endsWith(`Error: ${failure}`)).toBe(true);
    expect(details.slice(1).join("\n")).toMatch(/^\s+at .*\n\s+at /);

    // Nothing else was worth a line, and the secret got into none. The call lines hold no argument
    // values. A call can take over 5 s on a slow machine, so a slow call is the one warning allowed.
    expect(
      log.filter(
        (line) =>
          line.level === "warn" &&
          !line.text.startsWith("mcp-call-slow ") &&
          !refusals.includes(line),
      ),
    ).toEqual([]);
    const callLines = calls.map((line) => line.text).join("\n");
    for (const value of ["4711", "4714", "Call Log Test", "Enter Numbers", "enter-numbers"])
      expect(callLines).not.toContain(value);
    const written = log.map((line) => line.text).join("\n");
    const secret = new URL(serverUrl).pathname.split("/")[1] ?? "";
    expect(secret).toHaveLength(32);
    expect(written).not.toContain(secret);
    expect(log[0]?.text).toMatch(
      new RegExp(`^mcp-server-start id=${instance?.[0]} port=${new URL(serverUrl).port} `),
    );
  });
});
