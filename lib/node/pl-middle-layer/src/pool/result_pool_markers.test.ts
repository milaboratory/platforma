import { describe, expect, it } from "vitest";
import type { RawPObjectCollection } from "./p_object_collection";
import { ResultPool } from "./result_pool";

/**
 * The instability markers the result pool puts on a computable are read outside the middle layer:
 * the MCP server parses `prod_not_locked:<blockId>` and `no_data:<blockId>:<export>` to tell which
 * block above an output waits for (pl-mcp-server `upstreamOfMarker`). These tests pin both
 * strings, so a rename fails here and not, silently, in the server's waits.
 */

/**
 * A pool over `blocks` (block id → its prod context) whose computable context records the markers.
 * The constructor is private; the pool reads only `markUnstable` of the context and the contexts
 * of the blocks, so that is all it is given.
 */
function poolOver(blocks: Record<string, RawPObjectCollection>) {
  const markers: string[] = [];
  const ctx = { markUnstable: (marker: string) => markers.push(marker) };
  const poolBlocks = new Map(Object.entries(blocks).map(([id, prod]) => [id, { prod }]));
  const pool: ResultPool = Reflect.construct(ResultPool, [ctx, poolBlocks]);
  return { pool, markers };
}

describe("result pool instability markers", () => {
  it("marks an export of an unlocked prod as prod_not_locked:<blockId>", () => {
    const { pool, markers } = poolOver({ up: { locked: false, results: new Map() } });
    expect(pool.getSpecByRef("up", "main")).toBeUndefined();
    expect(markers).toEqual(["prod_not_locked:up"]);
  });

  it("marks an export without data yet as no_data:<blockId>:<export>", () => {
    const { pool, markers } = poolOver({
      up: { locked: true, results: new Map([["main", { hasData: true, data: () => undefined }]]) },
    });
    expect(pool.getDataOrErrorByRef("up", "main")).toBeUndefined();
    expect(markers).toEqual(["no_data:up:main"]);
  });

  it("gives both markers for an export without data in an unlocked prod", () => {
    const { pool, markers } = poolOver({
      up: { locked: false, results: new Map([["main", { hasData: true, data: () => undefined }]]) },
    });
    pool.getDataOrErrorByRef("up", "main");
    expect(markers).toEqual(["no_data:up:main", "prod_not_locked:up"]);
  });
});
