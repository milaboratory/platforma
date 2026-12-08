import { z } from "zod";
import type { Tool } from "./define";
import { defineTool } from "./define";
import { changed, changeResult } from "./change";
import { blockIdInput, pluginHandleInput, projectIdInput } from "./ids";
import type { AuthorMarker, ToolContext } from "./context";
import { hints } from "./hints";
import { expressionTimeoutArg } from "./sandbox";
import { type WaitContext, writeWait, writeWaitArgs } from "./settle";
import {
  type BlockDataProject,
  type ChangeProject,
  type ImportHandleChecker,
  settleAfterChange,
  writeBlockData,
  type WriteInput,
  type WriteOutcome,
} from "./block-write";

const setBlockDataInput = z.object({
  projectId: projectIdInput.describe("Project ID"),
  blockId: blockIdInput.describe("Block ID"),
  pluginId: pluginHandleInput
    .optional()
    .describe(
      "Write the data of this plugin of the block instead of the block's own data: a handle " +
        "listed under `plugins` by get_block_state.",
    ),
  data: z
    .unknown()
    .optional()
    .describe(
      "The whole new data (the block's, or the plugin's with `pluginId`): the value " +
        "get_block_state returned, changed. Not a patch: it replaces the stored value whole, " +
        "so a change made in between by someone else (the user in the application) is " +
        "overwritten. To change some fields of the current value, send `update` instead. " +
        "Give `data` or `update`, not both.",
    ),
  update: z
    .string()
    .optional()
    .describe(
      "Instead of `data`: a JS expression evaluated in the server against the current data, " +
        "available as `data`; its value is the whole new data. " +
        "Example: `({ ...data, numbers: [1, 2, 3] })`.",
    ),
  removeKeys: z
    .array(z.string())
    .optional()
    .describe(
      "Top-level keys of the current data the write removes on purpose. A write that leaves out " +
        "a top-level key not named here is refused.",
    ),
  updateTimeout: expressionTimeoutArg("the `update` expression"),
  ...writeWaitArgs(true, "the block's outputs to settle on the new data"),
});

/** Input of the `set_block_data` tool. */
export type SetBlockDataInput = z.infer<typeof setBlockDataInput>;

/** Whether `A` and `B` have the same keys. */
type SameKeys<A, B> = [keyof A] extends [keyof B]
  ? [keyof B] extends [keyof A]
    ? true
    : false
  : false;

// `WriteInput` is written by hand: it must name every field of the input but the project and the
// wait, so that a field added to the schema is not dropped on the way to the write. Its fields
// may be optional where the schema gives a default.
true satisfies SameKeys<WriteInput, Omit<SetBlockDataInput, "projectId" | "wait" | "timeout">>;

/**
 * The `set_block_data` tool on one project: {@link writeBlockData}, then the wait for the block's
 * outputs to settle on the new data ({@link settleAfterChange}). Once the value is written the
 * change is `ok`, whatever the wait finds.
 */
export async function writeAndSettle(
  project: BlockDataProject & ChangeProject,
  author: AuthorMarker,
  input: Omit<SetBlockDataInput, "projectId">,
  importHandles?: ImportHandleChecker,
  call?: WaitContext,
) {
  const { wait, timeout, ...write } = input;
  const outcome = await writeBlockData({ project, author, input: write, importHandles });
  if (outcome.kind === "refused") return outcome;
  return changed({
    ok: true as const,
    ...writeSummary(outcome),
    ...(await settleAfterChange(project, input.blockId, {
      ...writeWait({ wait, timeout }, true),
      call,
      notePrerun: true,
    })),
  });
}

/** The `unchanged` and `changes` part of the result of a write. */
function writeSummary(outcome: Extract<WriteOutcome, { kind: "written" }>) {
  return outcome.unchanged ? { unchanged: true, changes: [] } : outcome.changes;
}

export function blockDataTools(ctx: ToolContext): Tool[] {
  return [
    defineTool({
      name: "set_block_data",
      title: "Set Block Data",
      hints: hints.destructive,
      description:
        "Write the whole data of a block (its configuration), or of one of its plugins with " +
        "`pluginId`. For what a block's kind params describe, set_block_params is the way; " +
        "set_block_data is for what params do not cover: table filters, plot settings, plugin " +
        "data, blocks whose params are `{}` or that give none. " +
        "Read the data with get_block_state, change it, and send the whole object " +
        "back as `data` (it replaces the stored value, edits made since your read included); " +
        "or send `update`, an expression the server evaluates against the current data, " +
        "which is the way to edit some fields. Not a patch: a write that leaves out a top-level key of the current data " +
        "is refused unless the key is named in `removeKeys`. A write equal to the current data " +
        "is skipped (`unchanged: true`). Binary data reads as `{bytes: N}`, and a write stores " +
        "that stub as it is: change such data with `update`, which runs on the stored value. " +
        "The write re-derives the block's args; the block's results, and those of blocks " +
        "below it, become stale until they run again. Only blocks on the current block API can " +
        "be written.\n\n" +
        "By default the call then waits (up to `timeout`) for the block's outputs to settle on " +
        "the new data: the pre-run outputs (option lists, previews) recompute without run_block. " +
        "A wait that runs out is not an error: the write was made, and `settled: false` says " +
        "what is still pending.\n\n" +
        "Result: `{ ok, unchanged?, changes: [{ path, op, from?, to? }], moreChanges?, settled, " +
        "waitedMs, readiness, outputs, outputsNote?, note? }`: at most 50 changed paths; " +
        "`settled` false comes with `pendingOutputs`, `waitingOn` (a block above that is running " +
        "or has not run) and `runningUpstreams`, or with `settleError` when the block could not " +
        "be read after the write (the write was made: do not repeat it); `readiness` as " +
        "get_block_state gives it, the block's own messages " +
        "on what keeps it from running; `note` says when the pre-run outputs still show the " +
        "previous configuration.\n\n" +
        "Files are given to a block as import handles from get_file_handles: with " +
        "set_block_params when its kind takes the file in its params, otherwise written here " +
        "where the block's data takes a file. A handle the current data does not hold yet must " +
        "check out (a local file that exists unchanged since the handle was made), or the write " +
        "is refused; `imports` in the result and in get_block_state shows the upload progress.",
      input: setBlockDataInput,
      // Waits for the outputs to settle, unless asked not to.
      traits: { waits: (input) => writeWait(input, true).wait },
      handler: async ({ projectId, ...input }, call) => {
        return await ctx.withProject(projectId, async (project) =>
          changeResult(
            await writeAndSettle(
              project,
              ctx.getAuthorMarker(),
              input,
              ctx.requireMl().internalDriverKit.lsDriver,
              call,
            ),
          ),
        );
      },
    }),
  ];
}
