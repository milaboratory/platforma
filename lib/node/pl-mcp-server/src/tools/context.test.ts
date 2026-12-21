import { expect, test } from "vitest";
import type { McpInstanceId } from "../instance-id";
import { authorMarkerSource } from "./context";

test("author markers keep the id and count the version up from 1", () => {
  const next = authorMarkerSource("mcp-1a2b3c4d" as McpInstanceId);
  expect([next(), next(), next()]).toEqual([
    { authorId: "mcp-1a2b3c4d", localVersion: 1 },
    { authorId: "mcp-1a2b3c4d", localVersion: 2 },
    { authorId: "mcp-1a2b3c4d", localVersion: 3 },
  ]);
});

test("two sources count separately", () => {
  const first = authorMarkerSource("mcp-aaaaaaaa" as McpInstanceId);
  const second = authorMarkerSource("mcp-bbbbbbbb" as McpInstanceId);
  first();
  expect(second()).toEqual({ authorId: "mcp-bbbbbbbb", localVersion: 1 });
  expect(first()).toEqual({ authorId: "mcp-aaaaaaaa", localVersion: 2 });
});
