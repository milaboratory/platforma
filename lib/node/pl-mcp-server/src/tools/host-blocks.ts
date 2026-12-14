import type { BlockId, ProjectId } from "@milaboratories/pl-model-common";
import { z } from "zod";
import type { PlMcpServerCallbacks } from "../host";
import type { Tool } from "./define";
import { defineTool } from "./define";
import { requireCallback } from "./errors";
import { blockIdInput, projectIdInput } from "./ids";
import type { ToolContext } from "./context";
import { hints } from "./hints";
import { refusalResult, textResult } from "./results";
import { type BlockLookupProject, findBlock } from "./block-lookup";
import { LIST_PAGE, page, type PagingInput, pagingArgs } from "./paging";

/** Where an agent turns when the application gives no block listing or block info. */
const REGISTRY_FREE_HINT =
  "The block list and block info come from the registries of the desktop application. " +
  "add_block with a `kind` spec, and get_block_contract, resolve blocks without them.";

/**
 * One page of the blocks the application lists (list_available_blocks), narrowed by `query` as the
 * application narrows them.
 */
export async function availableBlocksResult(
  listAvailableBlocks: NonNullable<PlMcpServerCallbacks["listAvailableBlocks"]>,
  query: string | undefined,
  paging: PagingInput,
) {
  const blocks = await listAvailableBlocks(query);
  const { items, ...listed } = page(blocks, paging, LIST_PAGE);
  return textResult(
    { blocks: items, ...listed },
    {
      hint:
        "Ask for fewer blocks: a smaller `limit` with `offset` to page, or `query` to narrow " +
        "by name.",
    },
  );
}

/** The info the application gives of a block package (get_block_info). */
export async function blockInfoResult(
  getBlockInfo: NonNullable<PlMcpServerCallbacks["getBlockInfo"]>,
  input: {
    registryId?: string;
    registryUrl?: string;
    organization: string;
    name: string;
    version: string;
  },
) {
  const { registryId, registryUrl, organization, name, version } = input;
  const registry = registryId ?? registryUrl;
  if (registry === undefined) {
    return refusalResult(
      "invalid-arguments",
      "Give `registryId`: the registry of the block.",
      "list_available_blocks gives each block's `registryId`.",
    );
  }
  const info = await getBlockInfo(registry, organization, name, version);
  return textResult(info);
}

/** What select_block needs: the application's way to show a block, and the project it is in. */
export type SelectBlockDeps = {
  show: NonNullable<PlMcpServerCallbacks["selectBlock"]>;
  /** Runs `fn` on the project, as the server's `withProject` does. */
  inProject: <T>(
    projectId: ProjectId,
    fn: (project: BlockLookupProject<{ id: string }>) => Promise<T>,
  ) => Promise<T>;
};

/** Shows a block of the project to the user (select_block), once it is found in the project. */
export async function selectBlockResult(
  deps: SelectBlockDeps,
  projectId: ProjectId,
  blockId: BlockId,
) {
  const found = await deps.inProject(
    projectId,
    async (project) => await findBlock(project, projectId, blockId),
  );
  if (found.refusal) return refusalResult(found.refusal);
  await deps.show(projectId, blockId);
  return textResult({ ok: true });
}

export function hostBlockTools(ctx: ToolContext): Tool[] {
  return [
    defineTool({
      name: "list_available_blocks",
      title: "List Available Blocks",
      hints: hints.read,
      description:
        "List available blocks from configured registries, " +
        `${LIST_PAGE.defaultLimit} at a time. Optional query to filter by name. ` +
        "Result: `{ blocks, total, offset, hasMore }`; page with `offset` and `limit`.",
      input: z.object({
        query: z
          .string()
          .optional()
          .describe("Filter blocks by name (case-insensitive substring match)"),
        ...pagingArgs("blocks", LIST_PAGE),
      }),
      handler: async ({ query, ...paging }) =>
        await availableBlocksResult(
          requireCallback(
            ctx.callbacks,
            "listAvailableBlocks",
            "Block listing",
            REGISTRY_FREE_HINT,
          ),
          query,
          paging,
        ),
    }),
    defineTool({
      name: "get_block_info",
      title: "Get Block Info",
      hints: hints.read,
      description:
        "Get detailed info about a specific block package from the registry. Use list_available_blocks first to find the block.",
      input: z.object({
        registryId: z
          .string()
          .optional()
          .describe("The registry id of the block, `registryId` from list_available_blocks"),
        registryUrl: z
          .string()
          .optional()
          .describe(
            "Deprecated, accepted for one release: the old name of `registryId`. " +
              "When both are given, `registryId` is used.",
          ),
        organization: z.string().describe("Organization name"),
        name: z.string().describe("Block package name"),
        version: z.string().describe("Block version"),
      }),
      handler: async (input) =>
        await blockInfoResult(
          requireCallback(ctx.callbacks, "getBlockInfo", "Block info", REGISTRY_FREE_HINT),
          input,
        ),
    }),
    defineTool({
      name: "select_block",
      title: "Show Block in the Application",
      hints: hints.idempotent,
      description:
        "Show a block to the user in the application: the application's window opens the block. " +
        "Use it only when the user asks to be shown something; working with blocks does not need it.",
      input: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID to display"),
      }),
      handler: async ({ projectId, blockId }) =>
        await selectBlockResult(
          {
            show: requireCallback(ctx.callbacks, "selectBlock", "Showing a block"),
            inProject: ctx.withProject,
          },
          projectId,
          blockId,
        ),
    }),
  ];
}
