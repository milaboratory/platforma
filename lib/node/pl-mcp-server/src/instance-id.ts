import { randomUUID } from "node:crypto";
import type { Branded } from "@milaboratories/pl-model-common";

/**
 * Id of one server instance, `mcp-<8 hex>`: the author id of every write the instance makes and the
 * first part of every call id in its log.
 */
export type McpInstanceId = Branded<string, "McpInstanceId">;

/** Makes the id of a new server instance. */
export function newMcpInstanceId(): McpInstanceId {
  return `mcp-${randomUUID().slice(0, 8)}` as McpInstanceId;
}
