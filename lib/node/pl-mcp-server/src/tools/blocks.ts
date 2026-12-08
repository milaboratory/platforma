import { asBlockId, type BlockId, type ProjectId } from "@milaboratories/pl-model-common";
import type { BlockPackSpecAny, Project } from "@milaboratories/pl-middle-layer";
import { BlockKindRef } from "@milaboratories/pl-middle-layer";
import { z } from "zod";
import type { Tool } from "./define";
import { defineTool } from "./define";
import { blockIdInput, projectIdInput } from "./ids";
import type { AuthorMarker, ToolContext } from "./context";
import { hints } from "./hints";
import {
  applyBlockPack,
  type BlockPackProject,
  type ChangeProject,
  oneAtATime,
  settleAfterChange,
} from "./block-write";
import { blockStatus, readinessOf, type ReadinessProject } from "./readiness";
import { type BlockLookupProject, findBlock, overviewNotReady, unknownBlock } from "./block-lookup";
import { type WaitContext, writeWait, writeWaitArgs } from "./settle";
import { clip } from "./tokens";
import { errorMessage, isBlockInitParamsRejectedError, refusal } from "./errors";
import { SUPPORTED_BLOCK_API, unsupportedBlockApi } from "./block-api";
import {
  changed,
  changeResult,
  type ChangeOutcome,
  type RefusedChange,
  refusedChange,
} from "./change";
import {
  blockSpecInput,
  kindResolver,
  type KindResolver,
  updateBlockSpecInput,
} from "./block-packs";

/** What a change of a block adds to its answer: how its outputs settled (see {@link settleAfterChange}). */
type SettledChange = Awaited<ReturnType<typeof settleAfterChange>>;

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
  ...writeWaitArgs(false, "the new block's outputs to settle"),
});

/** Input of the `add_block` tool. */
export type AddBlockInput = z.infer<typeof addBlockInput>;

/** What `add_block` needs from the application. */
export type AddBlockDeps = {
  project: Pick<Project, "addBlock">;
  /** Resolves a kind reference to the block implementing it; throws when there is none. */
  resolveKind: KindResolver;
  author: AuthorMarker;
};

/**
 * Adds the block the input describes, started from its params when it carries them. Every way the
 * block can be refused comes back as a refusal saying nothing was created.
 */
export async function addNewBlock(
  deps: AddBlockDeps,
  input: Omit<AddBlockInput, "wait" | "timeout">,
): Promise<{ kind: "added"; blockId: BlockId } | RefusedChange> {
  const { label, spec, params, blockIds, before } = input;

  let blockPackSpec: BlockPackSpecAny;
  if (spec.type === "kind") {
    try {
      blockPackSpec = await deps.resolveKind(
        BlockKindRef.parse(spec.kind),
        spec.registryUrl,
        spec.allowUnstable ?? false,
      );
    } catch (e: unknown) {
      return refusedChange(
        refusal(
          "kind-not-resolved",
          `Kind "${spec.kind}" was not resolved to a block: ${errorMessage(e)}. Nothing was created.`,
          "Check the kind name and version. Pass allowUnstable: true if the block is not " +
            "published to the stable channel, or registryUrl if it lives in another registry.",
        ),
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
    return { kind: "added", blockId: asBlockId(blockId) };
  } catch (e: unknown) {
    const unsupported = unsupportedBlockApi(e);
    if (unsupported) return refusedChange(unsupported);
    if (isBlockInitParamsRejectedError(e))
      return refusedChange(
        refusal(
          "params-rejected",
          `The block did not accept the params: ${e.reason}. Nothing was created.`,
          "Fix the params and call add_block again. get_block_contract on the kind shows the " +
            "params it accepts.",
        ),
      );
    throw e;
  }
}

/** What add_block needs of a project; a middle-layer `Project` has it. */
export type AddBlockProject = AddBlockDeps["project"] & ChangeProject;

/** What {@link addBlock} needs: the project, the kinds' resolver, and the marker of the write. */
export type AddBlockToProjectDeps = Omit<AddBlockDeps, "project" | "author"> & {
  project: AddBlockProject;
  /** The marker of the write, taken once the block is to be added. */
  author: () => AuthorMarker;
};

/**
 * add_block on one project: the block `before` names must be in the project; the new block is
 * added ({@link addNewBlock}) and its outputs are given time to settle ({@link settleAfterChange}),
 * or looked at once.
 */
export async function addBlock(
  deps: AddBlockToProjectDeps,
  input: AddBlockInput,
  call?: WaitContext,
): Promise<ChangeOutcome<{ blockId: BlockId } & SettledChange>> {
  const { wait, timeout, ...block } = input;
  const { project } = deps;
  if (block.before !== undefined) {
    const found = await findBlock(project, block.projectId, block.before, {
      nothingChanged: true,
    });
    if (found.refusal) return refusedChange(found.refusal);
  }
  const added = await addNewBlock(
    { project, resolveKind: deps.resolveKind, author: deps.author() },
    block,
  );
  if (added.kind === "refused") return added;
  return changed({
    blockId: added.blockId,
    // No marker to wait for: the block's storage was created, not written by a call.
    ...(await settleAfterChange(project, added.blockId, {
      ...writeWait({ wait, timeout }, false),
      call,
      notePrerun: false,
    })),
  });
}

/** What `run_block` needs of a project; a middle-layer `Project` has it. */
export type RunProject = ReadinessProject & {
  /**
   * Starts the block and the stale blocks above it; the middle layer answers with the ids of the
   * blocks it started (older middle layers answer nothing).
   */
  runBlock(blockId: BlockId): Promise<readonly BlockId[] | void>;
};

/** The most characters of `modelError` run_block gives; get_block_state gives it whole. */
export const RUN_MODEL_ERROR_CHARS = 300;

/**
 * What run_block did: the blocks it started, or nothing to run; `modelError` when the block's
 * model could not tell its readiness, so the block was run without the model's check, cut at
 * {@link RUN_MODEL_ERROR_CHARS} characters.
 */
export type RunChange = (
  | { ok: true; started: readonly BlockId[] | true }
  | { ok: true; nothingToRun: true; note: string }
) & { modelError?: string };

/**
 * Runs a block, unless it cannot run: the readiness is computed first, and a block with blockers
 * is refused with them, nothing started. The change names the blocks started, or says there was
 * nothing to run (the block and the blocks above it are up to date).
 */
export async function runBlock(
  project: RunProject,
  projectId: ProjectId,
  blockId: BlockId,
): Promise<ChangeOutcome<RunChange>> {
  const found = await findBlock(project, projectId, blockId, { nothingChanged: true });
  if (found.refusal) return refusedChange(found.refusal);
  const { block } = found;
  const readiness = await readinessOf(project, blockId);
  if (readiness !== undefined && readiness.blockers.length > 0)
    return refusedChange(
      refusal(
        "block-cannot-run",
        `Block ${blockId} cannot run; nothing was started. ` +
          readiness.blockers
            .map((b) => `[${b.kind}${b.blockId !== undefined ? ` ${b.blockId}` : ""}] ${b.message}`)
            .join(" "),
        "Fix what the blockers name: set_block_params changes the block's params, " +
          "set_block_data its data; get_block_state shows its readiness. A blocker of a block " +
          "above is fixed on that block.",
      ),
    );
  const started = await project.runBlock(blockId);
  const nothingToRun = Array.isArray(started)
    ? started.length === 0
    : blockStatus(block) === "up-to-date";
  const modelError =
    readiness?.modelError !== undefined
      ? { modelError: clip(readiness.modelError, RUN_MODEL_ERROR_CHARS) }
      : {};
  if (nothingToRun)
    return changed({
      ok: true,
      nothingToRun: true,
      note:
        "The block and the blocks above it are up to date: nothing was started. Its results " +
        "follow its current data; get_block_outputs reads them.",
      ...modelError,
    });
  return changed({ ok: true, started: Array.isArray(started) ? started : true, ...modelError });
}

/** What `update_block` needs of a project; a middle-layer `Project` has it. */
export type UpdateProject = BlockLookupProject<{ id: string }> & BlockPackProject;

/**
 * Moves a block to another block pack. Nothing is changed when the block is not in the project or
 * the pack is refused (the shared block API guard included).
 */
export async function updateBlock(
  project: UpdateProject,
  input: { projectId: ProjectId; blockId: BlockId; spec: BlockPackSpecAny; resetArgs?: boolean },
  author: AuthorMarker,
): Promise<ChangeOutcome<{ ok: true }>> {
  const { projectId, blockId } = input;
  const found = await findBlock(project, projectId, blockId, { nothingChanged: true });
  if (found.refusal) return refusedChange(found.refusal);
  const refused = await applyBlockPack(project, blockId, input.spec, {
    resetArgs: input.resetArgs ?? false,
    author,
  });
  return refused !== undefined ? refusedChange(refused) : changed({ ok: true });
}

/** What a tool that removes or stops a block needs of a project. */
type BlockActionProject = BlockLookupProject<{ id: string }>;

/**
 * Does `act` to a block of the project, unless the project has no such block: the change of
 * remove_block and stop_block.
 */
async function onBlock(
  project: BlockActionProject,
  projectId: ProjectId,
  blockId: BlockId,
  act: () => Promise<void>,
): Promise<ChangeOutcome<{ ok: true }>> {
  const found = await findBlock(project, projectId, blockId, { nothingChanged: true });
  if (found.refusal) return refusedChange(found.refusal);
  await act();
  return changed({ ok: true });
}

/** What remove_block needs of a project; a middle-layer `Project` has it. */
export type RemoveProject = BlockActionProject & Pick<Project, "deleteBlock">;

/**
 * Removes a block from the project, in the block's turn among this server's changes of it
 * ({@link oneAtATime}). Nothing is changed when the project has no such block. `author` gives the
 * marker of the write, taken just before the block is deleted.
 */
export async function removeBlock(
  project: RemoveProject,
  projectId: ProjectId,
  blockId: BlockId,
  author: () => AuthorMarker,
): Promise<ChangeOutcome<{ ok: true }>> {
  return await onBlock(project, projectId, blockId, () =>
    oneAtATime(project, blockId, () => project.deleteBlock(blockId, author())),
  );
}

/** What stop_block needs of a project; a middle-layer `Project` has it. */
export type StopProject = BlockActionProject & Pick<Project, "stopBlock">;

/** Stops the computation of a block. Nothing is changed when the project has no such block. */
export async function stopBlock(
  project: StopProject,
  projectId: ProjectId,
  blockId: BlockId,
): Promise<ChangeOutcome<{ ok: true }>> {
  return await onBlock(project, projectId, blockId, () => project.stopBlock(blockId));
}

/** What reorder_blocks needs of a project; a middle-layer `Project` has it. */
export type ReorderProject = BlockLookupProject<{ id: string }> & Pick<Project, "reorderBlocks">;

/**
 * Puts the blocks of the project in the order of `blockIds`. Nothing is changed while the project
 * overview is not computed, or when an id is not a block of the project. `author` gives the marker
 * of the write, taken just before the blocks are reordered.
 */
export async function reorderBlocks(
  project: ReorderProject,
  projectId: ProjectId,
  blockIds: BlockId[],
  author: () => AuthorMarker,
): Promise<ChangeOutcome<{ ok: true }>> {
  const overview = await project.overview.getValue();
  if (overview === undefined) return refusedChange(overviewNotReady(true));
  const known = new Set(overview.blocks.map((b) => b.id));
  const unknown = blockIds.find((id) => !known.has(id));
  if (unknown !== undefined) return refusedChange(unknownBlock(projectId, unknown, true));
  await project.reorderBlocks(blockIds, author());
  return changed({ ok: true });
}

/**
 * The fields of an add_block result an outline over the limit gives whole: the new block's id, so
 * that the agent reaches it rather than adding it again, and whether its outputs settled.
 */
const ADDED_BLOCK_KEPT_FIELDS = ["blockId", "settled", "settleError", "waitingOn", "note"] as const;

export function blockTools(ctx: ToolContext): Tool[] {
  return [
    defineTool({
      name: "add_block",
      title: "Add Block",
      hints: hints.additive,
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
      input: addBlockInput,
      // Waits for the outputs to settle only when asked to.
      traits: { waits: (input) => writeWait(input, false).wait },
      handler: async (input, call) => {
        const ml = ctx.requireMl();
        return await ctx.withProject(input.projectId, async (project) =>
          changeResult(
            await addBlock(
              { project, resolveKind: kindResolver(ml), author: ctx.getAuthorMarker },
              input,
              call,
            ),
            {
              keep: ADDED_BLOCK_KEPT_FIELDS,
              hint:
                "The block was added, `blockId` names it: do not add it again. get_block_state " +
                "reads it; its `transform` asks for a part.",
            },
          ),
        );
      },
    }),
    defineTool({
      name: "update_block",
      title: "Update Block",
      hints: hints.destructive,
      description:
        "Update an existing block's pack (reload from registry or dev folder). Use after " +
        "rebuilding a dev block to pick up changes without removing/re-adding it. Only block " +
        "packs on the current block API are taken; on any error nothing is changed. To upgrade " +
        "the blocks of a project to newer versions, use list_block_updates and update_blocks.",
      input: z.object({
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
      handler: async ({ projectId, blockId, spec, resetArgs }) => {
        return await ctx.withProject(projectId, async (project) =>
          changeResult(
            await updateBlock(
              project,
              { projectId, blockId, spec: spec as BlockPackSpecAny, resetArgs },
              ctx.getAuthorMarker(),
            ),
          ),
        );
      },
    }),
    defineTool({
      name: "remove_block",
      title: "Remove Block",
      hints: hints.destructive,
      description:
        "Remove a block from a project, with its configuration and results. Blocks below that refer to it are left with a missing reference.",
      input: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID to remove"),
      }),
      handler: async ({ projectId, blockId }) =>
        await ctx.withProject(projectId, async (project) =>
          changeResult(await removeBlock(project, projectId, blockId, ctx.getAuthorMarker)),
        ),
    }),
    defineTool({
      name: "run_block",
      title: "Run Block",
      // Starts work like an additive tool, but replaces results and stops blocks computing below.
      hints: { ...hints.additive, destructiveHint: true },
      description:
        "Run a block. Stale upstream blocks are started automatically. A run replaces the " +
        "previous results of each block it starts; downstream blocks that are still computing " +
        "are stopped and their unfinished work is lost.\n\n" +
        "A block that cannot run (its readiness has blockers) is refused with the blockers, and " +
        "nothing is started. Result: `{ ok, started }`, the ids of the blocks started (or " +
        "`true` when the application does not say which), or `{ ok, nothingToRun: true }` when " +
        "the block and the blocks above it are up to date. await_block_done waits for the run. " +
        "`modelError`, when present, says why the block's model could not check its data: the " +
        `block was run without that check. It is cut at ${RUN_MODEL_ERROR_CHARS} characters; ` +
        "get_block_state gives it whole.",
      input: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID to run"),
      }),
      handler: async ({ projectId, blockId }) => {
        return await ctx.withProject(projectId, async (project) =>
          changeResult(await runBlock(project, projectId, blockId)),
        );
      },
    }),
    defineTool({
      name: "stop_block",
      title: "Stop Block",
      hints: hints.destructive,
      description: "Stop the computation of a running block. Use run_block to start it again.",
      input: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID to stop"),
      }),
      handler: async ({ projectId, blockId }) =>
        await ctx.withProject(projectId, async (project) =>
          changeResult(await stopBlock(project, projectId, blockId)),
        ),
    }),
    defineTool({
      name: "reorder_blocks",
      title: "Reorder Blocks",
      hints: hints.destructive,
      description: "Reorder blocks in a project. Must provide ALL block IDs in the desired order.",
      input: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockIds: z.array(blockIdInput).describe("All block IDs in the desired order"),
      }),
      handler: async ({ projectId, blockIds }) =>
        await ctx.withProject(projectId, async (project) =>
          changeResult(await reorderBlocks(project, projectId, blockIds, ctx.getAuthorMarker)),
        ),
    }),
  ];
}
