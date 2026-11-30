import { expect, test } from "vitest";
import { authorMarkerSource } from "./types";

test("author markers keep the id and count the version up from 1", () => {
  const next = authorMarkerSource("mcp-1a2b3c4d");
  expect([next(), next(), next()]).toEqual([
    { authorId: "mcp-1a2b3c4d", localVersion: 1 },
    { authorId: "mcp-1a2b3c4d", localVersion: 2 },
    { authorId: "mcp-1a2b3c4d", localVersion: 3 },
  ]);
});

test("two sources count separately", () => {
  const first = authorMarkerSource("mcp-aaaaaaaa");
  const second = authorMarkerSource("mcp-bbbbbbbb");
  first();
  expect(second()).toEqual({ authorId: "mcp-bbbbbbbb", localVersion: 1 });
  expect(first()).toEqual({ authorId: "mcp-aaaaaaaa", localVersion: 2 });
});
