import { asBlockId, type BlockId, type ProjectId } from "@milaboratories/pl-model-common";
import type { BlockPackSpecAny, Project } from "@milaboratories/pl-middle-layer";
import { BlockKindRef, CentralBlockRegistry } from "@milaboratories/pl-middle-layer";
import type { BlockKindReference } from "@platforma-sdk/model";
import { z } from "zod";
import { projectIdInput, blockIdInput } from "./ids";
import type { AuthorMarker, ToolContext, ToolRegistrar } from "./types";
import { errorResult, hints, textResult } from "./types";
import {
  readinessOf,
  type ReadinessProject,
  settleAfterChange,
  WRITE_WAIT_DEFAULT_MS,
  WRITE_WAIT_MAX_MS,
  WRITE_WAIT_MIN_MS,
} from "./block-state";
import { blockStatus, type BlockLookupProject, findBlock, unknownBlockResult } from "./readiness";
import { clampWait } from "./settle";
import { page, pagingArgs } from "./paging";
import { writeQueueOf } from "./write-queue";
import { isBlockInitParamsRejectedError } from "./errors";
import { SUPPORTED_BLOCK_API, unsupportedBlockApiResult } from "./block-api";

/** How many blocks list_available_blocks returns when the caller does not say. */
export const AVAILABLE_BLOCKS_DEFAULT_LIMIT = 100;
/** The most blocks one list_available_blocks call returns. */
export const AVAILABLE_BLOCKS_MAX_LIMIT = 500;

/** Where a kind is resolved when the caller names no registry. */
export function centralBlockRegistryUrl(): string {
  if (CentralBlockRegistry.type !== "remote-v2")
    throw new Error("The central block registry is expected to be a v2 remote registry.");
  return CentralBlockRegistry.url;
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** The ways a tool input names a block: by kind, as an exact registry block, or a dev folder. */
export const blockSpecInput = z.union([
  z.object({
    type: z.literal("kind"),
    kind: z
      .string()
      .describe(
        'Block kind reference "<package name>@<version or range>", ' +
          'e.g. "@platforma-open/milaboratories.samples-and-data.kind@1.2.0"',
      ),
    registryUrl: z
      .string()
      .optional()
      .describe("Registry to resolve the kind in (default: the central block registry)"),
    allowUnstable: z
      .boolean()
      .optional()
      .describe("Also consider blocks not published to the stable channel"),
  }),
  z.object({
    type: z.literal("from-registry-v2"),
    registryUrl: z.string().describe("Registry URL"),
    id: z.object({
      organization: z.string(),
      name: z.string(),
      version: z.string(),
    }),
  }),
  z.object({
    type: z.literal("dev-v2"),
    folder: z.string().describe("Path to block folder"),
  }),
]);

const addBlockInput = z.object({
  projectId: projectIdInput.describe("Project ID"),
  label: z.string().describe("Block label"),
  spec: blockSpecInput.describe("Which block to add"),
  params: z
    .record(z.string(), z.unknown())
    .optional()
    .describe("Initialization params of the block's kind. Omit for the default state."),
  blockIds: z
    .record(z.string(), blockIdInput)
    .optional()
    .describe(
      "Ids used inside `params` in place of block ids, each mapped to a block id of this " +
        "project. Needed only when `params` do not already hold ids of this project.",
    ),
  before: blockIdInput
    .optional()
    .describe("ID of the block to insert the new block before (default: add at the end)"),
  wait: z
    .boolean()
    .optional()
    .describe("Wait for the new block's outputs to settle before answering (default false)."),
  timeout: z
    .number()
    .optional()
    .describe(
      `The longest wait in ms with \`wait\` (default ${WRITE_WAIT_DEFAULT_MS}, at most ` +
        `${WRITE_WAIT_MAX_MS}).`,
    ),
});

/** Input of the `add_block` tool. */
export type AddBlockInput = z.infer<typeof addBlockInput>;

/** What `add_block` needs from the application. */
export type AddBlockDeps = {
  project: Pick<Project, "addBlock">;
  /** Resolves a kind reference to the block implementing it; throws when there is none. */
  resolveKind: (
    kind: BlockKindReference,
    registryUrl: string | undefined,
    allowUnstable: boolean,
  ) => Promise<BlockPackSpecAny>;
  author: AuthorMarker;
};

/**
 * Adds the block the input describes, started from its params when it carries them, and returns
 * the result of the tool without waiting for the block: {@link addNewBlock}.
 */
export async function addBlock(deps: AddBlockDeps, input: Omit<AddBlockInput, "wait" | "timeout">) {
  const added = await addNewBlock(deps, input);
  return "result" in added ? added.result : textResult({ blockId: added.blockId });
}

/**
 * Adds the block the input describes, started from its params when it carries them. Every way the
 * block can be refused comes back as an error result saying nothing was created.
 */
export async function addNewBlock(
  deps: AddBlockDeps,
  input: Omit<AddBlockInput, "wait" | "timeout">,
): Promise<{ blockId: BlockId } | { result: ReturnType<typeof errorResult> }> {
  const { label, spec, params, blockIds, before } = input;
  const refuse = (message: string, hint: string) => ({ result: errorResult(message, hint) });

  let blockPackSpec: BlockPackSpecAny;
  if (spec.type === "kind") {
    try {
      blockPackSpec = await deps.resolveKind(
        BlockKindRef.parse(spec.kind),
        spec.registryUrl,
        spec.allowUnstable ?? false,
      );
    } catch (e: unknown) {
      return refuse(
        `Kind "${spec.kind}" was not resolved to a block: ${errorMessage(e)}. Nothing was created.`,
        "Check the kind name and version. Pass allowUnstable: true if the block is not " +
          "published to the stable channel, or registryUrl if it lives in another registry.",
      );
    }
  } else {
    blockPackSpec = spec;
  }

  try {
    const blockId = await deps.project.addBlock(
      label,
      blockPackSpec,
      before,
      deps.author,
      undefined,
      {
        init: params === undefined ? undefined : { params, blockIds },
        requireModelAPIVersion: SUPPORTED_BLOCK_API,
      },
    );
    return { blockId: asBlockId(blockId) };
  } catch (e: unknown) {
    const unsupported = unsupportedBlockApiResult(e);
    if (unsupported) return { result: unsupported };
    if (isBlockInitParamsRejectedError(e))
      return refuse(
        `The block did not accept the params: ${e.reason}. Nothing was created.`,
        "Fix the params and call add_block again. get_block_contract on the kind shows the " +
          "params it accepts.",
      );
    throw e;
  }
}

/** What `run_block` needs of a project; a middle-layer `Project` has it. */
export type RunProject = ReadinessProject & {
  /**
   * Starts the block and the stale blocks above it; the middle layer answers with the ids of the
   * blocks it started (older middle layers answer nothing).
   */
  runBlock(blockId: BlockId): Promise<readonly BlockId[] | void>;
};

/**
 * Runs a block, unless it cannot run: the readiness is computed first, and a block with blockers
 * is refused with them, nothing started. The result names the blocks started, or says there was
 * nothing to run (the block and the blocks above it are up to date).
 */
export async function runBlockResult(project: RunProject, projectId: ProjectId, blockId: BlockId) {
  const { block, error } = await findBlock(project, projectId, blockId, { nothingChanged: true });
  if (error) return error;
  const readiness = await readinessOf(project, blockId);
  if (readiness !== undefined && readiness.blockers.length > 0)
    return errorResult(
      `Block ${blockId} cannot run; nothing was started. ` +
        readiness.blockers
          .map((b) => `[${b.kind}${b.blockId !== undefined ? ` ${b.blockId}` : ""}] ${b.message}`)
          .join(" "),
      "Fix what the blockers name: set_block_params changes the block's params, " +
        "set_block_data its data; get_block_state shows its readiness. A blocker of a block " +
        "above is fixed on that block.",
    );
  const started = await project.runBlock(blockId);
  const nothingToRun = Array.isArray(started)
    ? started.length === 0
    : blockStatus(block) === "up-to-date";
  if (nothingToRun)
    return textResult({
      ok: true,
      nothingToRun: true,
      note:
        "The block and the blocks above it are up to date: nothing was started. Its results " +
        "follow its current data; get_block_outputs reads them.",
    });
  return textResult(Array.isArray(started) ? { ok: true, started } : { ok: true, started: true });
}

/** The block packs `update_block` and `update_blocks` move a block to: a registry block or a dev folder. */
export const updateBlockSpecInput = z.union([
  z.object({
    type: z.literal("from-registry-v2"),
    registryUrl: z.string().describe("Registry URL"),
    id: z.object({
      organization: z.string(),
      name: z.string(),
      version: z.string(),
    }),
    channel: z
      .string()
      .optional()
      .describe(
        "The registry channel the block follows for its updates; keep the one of the spec " +
          "list_block_updates gives.",
      ),
  }),
  z.object({
    type: z.literal("dev-v2"),
    folder: z.string().describe("Path to block folder"),
  }),
]);

/** What {@link applyBlockPack} needs of a project; a middle-layer `Project` has it. */
export type BlockPackProject = Pick<Project, "updateBlockPack">;

/**
 * The one way this server moves a block to another block pack (`update_block`, `update_blocks`):
 * in the block's turn of the project's write queue, asking the middle layer for a pack on the
 * current block API. Answers the error result of the shared block API guard when the pack is
 * refused for its block API (nothing is changed), `undefined` when the block was moved; any other
 * failure is thrown.
 *
 * `beforeWrite` runs when the block's turn starts, right before the write: what it throws is
 * thrown here and nothing is changed. A caller that waited in the queue checks there whether it
 * still wants the write.
 */
export async function applyBlockPack(
  project: BlockPackProject,
  blockId: BlockId,
  spec: BlockPackSpecAny,
  options: { resetArgs: boolean; author: AuthorMarker; beforeWrite?: () => void },
): Promise<ReturnType<typeof errorResult> | undefined> {
  try {
    await writeQueueOf(project).run({ blockId }, async () => {
      options.beforeWrite?.();
      await project.updateBlockPack(blockId, spec, options.resetArgs, options.author, {
        requireModelAPIVersion: SUPPORTED_BLOCK_API,
      });
    });
  } catch (e: unknown) {
    const unsupported = unsupportedBlockApiResult(e);
    if (unsupported) return unsupported;
    throw e;
  }
  return undefined;
}

/** What `update_block` needs of a project; a middle-layer `Project` has it. */
export type UpdateProject = BlockLookupProject<{ id: string }> & BlockPackProject;

/**
 * Moves a block to another block pack. Nothing is changed when the block is not in the project or
 * the pack is refused (the shared block API guard included).
 */
export async function updateBlockResult(
  project: UpdateProject,
  input: { projectId: ProjectId; blockId: BlockId; spec: BlockPackSpecAny; resetArgs?: boolean },
  author: AuthorMarker,
) {
  const { projectId, blockId } = input;
  const { error } = await findBlock(project, projectId, blockId, { nothingChanged: true });
  if (error) return error;
  const refused = await applyBlockPack(project, blockId, input.spec, {
    resetArgs: input.resetArgs ?? false,
    author,
  });
  return refused ?? textResult({ ok: true });
}

export function registerBlockTools(server: ToolRegistrar, ctx: ToolContext): void {
  server.registerTool(
    "add_block",
    {
      title: "Add Block",
      annotations: hints.additive,
      description:
        "Add a block to a project, optionally configured from initialization params.\n\n" +
        "`spec` names the block: `kind` (a block kind reference, resolved to the newest block " +
        "implementing it), `from-registry-v2` (an exact published block) or `dev-v2` (a local dev " +
        "block folder).\n\n" +
        "`params` are the initialization params of the block's kind: the block's own model checks " +
        "them and builds its initial state from them. Without `params` the block starts in its " +
        "default state. get_block_contract shows the params a kind accepts, get_block_params the " +
        "params of an existing block. Without params, configure the block afterwards: read its " +
        "options outputs (get_block_outputs; references to results of blocks above come from " +
        "there), then write them into its params with set_block_params, or into its data with " +
        "set_block_data for what params do not cover. Params and data can name the same thing " +
        "differently: read the data with get_block_state before writing it. A block offers results " +
        "of blocks above only once they exist, and some blocks publish results only from their " +
        "run: if an option is missing and the block above has not run, run it first (run_block, " +
        "await_block_done).\n\n" +
        "References to other blocks inside `params` must hold real block ids of this project, " +
        "copied from tool results. Params copied from another project or a template hold other " +
        "ids: map each of them to a block of this project with `blockIds`.\n\n" +
        "Only blocks on the current block API can be added. On any error nothing is created.\n\n" +
        "Result: `{ blockId, readiness, settled, waitedMs, outputs, ... }`; `readiness` as " +
        "get_block_state gives it: whether the block can run and, if not, the block's own " +
        "messages on why. With `wait: true` the call waits for the outputs to settle; the first " +
        "settle of a new block can take one refresh cycle (about 2 s). A wait that runs out is " +
        "not an error: the block was added, and `settled: false` says what is still pending.",
      inputSchema: addBlockInput,
    },
    async ({ wait, timeout, ...input }, call) => {
      const ml = ctx.requireMl();
      return await ctx.withProject(input.projectId, async (project) => {
        if (input.before !== undefined) {
          const { error } = await findBlock(project, input.projectId, input.before, {
            nothingChanged: true,
          });
          if (error) return error;
        }
        const added = await addNewBlock(
          {
            // A new block changes the block list: the add runs alone among this server's
            // changes of the project (the kind is resolved before, outside the queue).
            project: {
              addBlock: (...args) =>
                writeQueueOf(project).run("project", () => project.addBlock(...args)),
            },
            resolveKind: (kind, registryUrl, allowUnstable) =>
              ml.blockRegistryProvider
                .getRegistry(registryUrl ?? centralBlockRegistryUrl())
                .resolveKind(kind, { allowUnstable }),
            author: ctx.getAuthorMarker(),
          },
          input,
        );
        if ("result" in added) return added.result;
        return textResult({
          blockId: added.blockId,
          // No marker to wait for: the block's storage was created, not written by a call.
          ...(await settleAfterChange(project, added.blockId, {
            wait: wait ?? false,
            timeoutMs: clampWait(
              timeout,
              WRITE_WAIT_DEFAULT_MS,
              WRITE_WAIT_MIN_MS,
              WRITE_WAIT_MAX_MS,
            ),
            call,
            notePrerun: false,
          })),
        });
      });
    },
  );

  server.registerTool(
    "update_block",
    {
      title: "Update Block",
      annotations: hints.destructive,
      description:
        "Update an existing block's pack (reload from registry or dev folder). Use after " +
        "rebuilding a dev block to pick up changes without removing/re-adding it. Only block " +
        "packs on the current block API are taken; on any error nothing is changed. To upgrade " +
        "the blocks of a project to newer versions, use list_block_updates and update_blocks.",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID to update"),
        spec: updateBlockSpecInput.describe("Block pack specification"),
        resetArgs: z
          .boolean()
          .optional()
          .describe(
            "Start the block over from its initial state: its data and the data of its plugins " +
              "are discarded (default: false, the data is kept and migrated).",
          ),
      }),
    },
    async ({ projectId, blockId, spec, resetArgs }) => {
      return await ctx.withProject(projectId, (project) =>
        updateBlockResult(
          project,
          { projectId, blockId, spec: spec as BlockPackSpecAny, resetArgs },
          ctx.getAuthorMarker(),
        ),
      );
    },
  );

  server.registerTool(
    "remove_block",
    {
      title: "Remove Block",
      annotations: hints.destructive,
      description:
        "Remove a block from a project, with its configuration and results. Blocks below that refer to it are left with a missing reference.",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID to remove"),
      }),
    },
    async ({ projectId, blockId }) => {
      return await ctx.withProject(projectId, async (project) => {
        const { error } = await findBlock(project, projectId, blockId, { nothingChanged: true });
        if (error) return error;
        await writeQueueOf(project).run({ blockId }, () =>
          project.deleteBlock(blockId, ctx.getAuthorMarker()),
        );
        return textResult({ ok: true });
      });
    },
  );

  server.registerTool(
    "run_block",
    {
      title: "Run Block",
      // Starts work like an additive tool, but replaces results and stops blocks computing below.
      annotations: { ...hints.additive, destructiveHint: true },
      description:
        "Run a block. Stale upstream blocks are started automatically. A run replaces the " +
        "previous results of each block it starts; downstream blocks that are still computing " +
        "are stopped and their unfinished work is lost.\n\n" +
        "A block that cannot run (its readiness has blockers) is refused with the blockers, and " +
        "nothing is started. Result: `{ ok, started }`, the ids of the blocks started (or " +
        "`true` when the application does not say which), or `{ ok, nothingToRun: true }` when " +
        "the block and the blocks above it are up to date. await_block_done waits for the run.",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID to run"),
      }),
    },
    async ({ projectId, blockId }) => {
      return await ctx.withProject(projectId, (project) =>
        runBlockResult(project, projectId, blockId),
      );
    },
  );

  server.registerTool(
    "stop_block",
    {
      title: "Stop Block",
      annotations: hints.destructive,
      description: "Stop the computation of a running block. Use run_block to start it again.",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID to stop"),
      }),
    },
    async ({ projectId, blockId }) => {
      return await ctx.withProject(projectId, async (project) => {
        const { error } = await findBlock(project, projectId, blockId, { nothingChanged: true });
        if (error) return error;
        await project.stopBlock(blockId);
        return textResult({ ok: true });
      });
    },
  );

  server.registerTool(
    "reorder_blocks",
    {
      title: "Reorder Blocks",
      annotations: hints.destructive,
      description: "Reorder blocks in a project. Must provide ALL block IDs in the desired order.",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockIds: z.array(blockIdInput).describe("All block IDs in the desired order"),
      }),
    },
    async ({ projectId, blockIds }) => {
      return await ctx.withProject(projectId, async (project) => {
        const overview = await project.overview.getValue();
        const known = new Set(overview?.blocks.map((b) => b.id));
        const unknown = blockIds.find((id) => !known.has(id));
        if (unknown !== undefined) return unknownBlockResult(projectId, unknown, true);
        await writeQueueOf(project).run("project", () =>
          project.reorderBlocks(blockIds, ctx.getAuthorMarker()),
        );
        return textResult({ ok: true });
      });
    },
  );

  server.registerTool(
    "list_available_blocks",
    {
      title: "List Available Blocks",
      annotations: hints.read,
      description:
        "List available blocks from configured registries, " +
        `${AVAILABLE_BLOCKS_DEFAULT_LIMIT} at a time. Optional query to filter by name. ` +
        "Result: `{ blocks, total, offset, hasMore }`; page with `offset` and `limit`.",
      inputSchema: z.object({
        query: z
          .string()
          .optional()
          .describe("Filter blocks by name (case-insensitive substring match)"),
        ...pagingArgs("blocks", AVAILABLE_BLOCKS_DEFAULT_LIMIT, AVAILABLE_BLOCKS_MAX_LIMIT),
      }),
    },
    async ({ query, limit, offset }) => {
      if (!ctx.callbacks.listAvailableBlocks) {
        return errorResult(
          "Block listing is not available in this environment.",
          "The block list comes from the registries of the desktop application, and the " +
            "application running this server did not provide block listing. add_block with a " +
            "`kind` spec, and get_block_contract, resolve blocks without it.",
        );
      }
      const blocks = await ctx.callbacks.listAvailableBlocks(query);
      const { items, ...paging } = page(blocks, offset, limit ?? AVAILABLE_BLOCKS_DEFAULT_LIMIT);
      return textResult(
        { blocks: items, ...paging },
        {
          hint:
            "Ask for fewer blocks: a smaller `limit` with `offset` to page, or `query` to narrow " +
            "by name.",
        },
      );
    },
  );

  server.registerTool(
    "get_block_info",
    {
      title: "Get Block Info",
      annotations: hints.read,
      description:
        "Get detailed info about a specific block package from the registry. Use list_available_blocks first to find the block.",
      inputSchema: z.object({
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
    },
    async ({ registryId, registryUrl, organization, name, version }) => {
      if (!ctx.callbacks.getBlockInfo) {
        return errorResult(
          "Block info is not available in this environment.",
          "Block info comes from the registries of the desktop application, and this server " +
            "is not running inside it. add_block with a `kind` spec, and get_block_contract, " +
            "resolve blocks without it.",
        );
      }
      const registry = registryId ?? registryUrl;
      if (registry === undefined) {
        return errorResult(
          "Give `registryId`: the registry of the block.",
          "list_available_blocks gives each block's `registryId`.",
        );
      }
      const info = await ctx.callbacks.getBlockInfo(registry, organization, name, version);
      return textResult(info);
    },
  );

  server.registerTool(
    "select_block",
    {
      title: "Show Block in the Application",
      annotations: hints.idempotent,
      description:
        "Show a block to the user in the application: the application's window opens the block. " +
        "Use it only when the user asks to be shown something; working with blocks does not need it.",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID to display"),
      }),
    },
    async ({ projectId, blockId }) => {
      if (!ctx.callbacks.selectBlock) {
        return errorResult(
          "Failed to show the block: this server is not running inside the desktop application.",
        );
      }
      const found = await ctx.withProject(
        projectId,
        async (project) => await findBlock(project, projectId, blockId),
      );
      if (found.error) return found.error;
      await ctx.callbacks.selectBlock(projectId, blockId);
      return textResult({ ok: true });
    },
  );
}
