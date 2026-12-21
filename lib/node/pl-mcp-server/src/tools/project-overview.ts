import { asBlockId, type BlockId } from "@milaboratories/pl-model-common";
import type { BlockStateOverview } from "@milaboratories/pl-middle-layer";
import { z } from "zod";
import type { Tool } from "./define";
import { defineTool } from "./define";
import { blockIdInput, projectIdInput } from "./ids";
import type { ToolContext } from "./context";
import { hints } from "./hints";
import { RESULT_CHAR_LIMIT, refusalResult, textResult } from "./results";
import { clip } from "./tokens";
import {
  blockStatus,
  buildReadiness,
  modelReadinessOf,
  type Readiness,
  type ReadinessOverviewBlock,
  type ReadinessProject,
} from "./readiness";
import { overviewNotReady } from "./block-lookup";
import { DETAIL_PAGE, page, pagingArgs } from "./paging";
import { jsonChars } from "./value-outline";

/** The most characters of an output or exports error the project overview carries per block. */
const OVERVIEW_ERROR_CHARS = 300;

/** What {@link projectOverview} reads of a block of the project overview. */
export type OverviewBlock = ReadinessOverviewBlock &
  Pick<
    BlockStateOverview,
    "subtitle" | "inputsValid" | "outputsError" | "exportsError" | "downstreams"
  >;

/** What {@link projectOverview} reads of a project; a middle-layer `Project` has it. */
export type OverviewProject = {
  overview: {
    getValue(): Promise<{ meta: { label: string }; blocks: OverviewBlock[] } | undefined>;
  };
  getBlockReadiness: ReadinessProject["getBlockReadiness"];
};

/** The note of an overview whose readiness messages were cut to fit the result. */
const READINESS_CLIPPED_NOTE =
  `Readiness messages are cut at ${OVERVIEW_ERROR_CHARS} characters to fit the result; ` +
  "get_block_state on a block gives them whole.";

/**
 * The result of get_project_overview: the project's blocks in order, or those of `blockIds`, one
 * page of them, each with its status, its readiness (as `readinessOf` in `readiness.ts` gives it) and the
 * blocks it depends on. When the page is over {@link RESULT_CHAR_LIMIT} characters, the readiness
 * messages are cut at {@link OVERVIEW_ERROR_CHARS} characters, so every block keeps its fields.
 */
export async function projectOverview(
  project: OverviewProject,
  input: { blockIds?: readonly BlockId[]; limit?: number; offset?: number },
) {
  const overview = await project.overview.getValue();
  if (!overview) return refusalResult(overviewNotReady());
  const { blockIds } = input;
  const wanted = blockIds === undefined ? undefined : new Set<string>(blockIds);
  const selected =
    wanted === undefined ? overview.blocks : overview.blocks.filter((b) => wanted.has(b.id));
  const known = new Set(overview.blocks.map((b) => b.id));
  const notFound = (blockIds ?? []).filter((id) => !known.has(id));
  const { items, total, ...paging } = page(selected, input, DETAIL_PAGE);
  const readiness = await Promise.all(
    items.map(async (b) =>
      buildReadiness(b, overview.blocks, await modelReadinessOf(project, asBlockId(b.id))),
    ),
  );
  const result = (clipAt?: number) => ({
    label: overview.meta.label,
    totalBlocks: total,
    ...paging,
    ...(notFound.length > 0 ? { notFound } : {}),
    ...(clipAt !== undefined ? { readinessClipped: true, note: READINESS_CLIPPED_NOTE } : {}),
    blocks: items.map((b, i) => ({
      id: b.id,
      title: b.title ?? b.label,
      subtitle: b.subtitle,
      status: blockStatus(b),
      calculationStatus: b.calculationStatus,
      canRun: b.canRun,
      stale: b.stale,
      inputsValid: b.inputsValid,
      missingReference: b.missingReference,
      outputErrors: b.outputErrors,
      outputsError:
        b.outputsError === undefined ? undefined : clip(b.outputsError, OVERVIEW_ERROR_CHARS),
      exportsError:
        b.exportsError === undefined ? undefined : clip(b.exportsError, OVERVIEW_ERROR_CHARS),
      readiness: clipAt === undefined ? readiness[i] : clipReadiness(readiness[i], clipAt),
      upstreams: b.upstreams,
      downstreams: b.downstreams,
    })),
  });
  const whole = result();
  return textResult(jsonChars(whole) <= RESULT_CHAR_LIMIT ? whole : result(OVERVIEW_ERROR_CHARS), {
    hint:
      "Ask for fewer blocks: a smaller `limit` with `offset` to page, or `blockIds` for " +
      "the blocks you need.",
  });
}

/** `readiness` with each of its messages cut at `max` characters. */
function clipReadiness(readiness: Readiness, max: number): Readiness {
  return {
    ...readiness,
    blockers: readiness.blockers.map((b) => ({ ...b, message: clip(b.message, max) })),
    warnings: readiness.warnings.map((w) => clip(w, max)),
    ...(readiness.prerunReason !== undefined
      ? { prerunReason: clip(readiness.prerunReason, max) }
      : {}),
    ...(readiness.modelError !== undefined ? { modelError: clip(readiness.modelError, max) } : {}),
  };
}

export function projectOverviewTools(ctx: ToolContext): Tool[] {
  return [
    defineTool({
      name: "get_project_overview",
      title: "Get Project Overview",
      hints: hints.read,
      description:
        "Get the project's blocks in order, each with its status, its readiness and what it " +
        "depends on. " +
        "`status`: running, limbo (results from before an upstream changed: it failed, was " +
        "stopped or ran again), failed (the last run ended with errors in its outputs; " +
        "`outputsError` holds the error, get_block_state reads each output's), up-to-date, " +
        "ready (can run), blocked (cannot run: invalid inputs, an invalid upstream or a " +
        "missing reference; `readiness.blockers` says why). " +
        "`readiness`: `{ status, blockers: [{ kind, message, blockId? }], warnings, prerun, " +
        "prerunReason?, modelError? }`, the same as get_block_state gives: why the block can or " +
        "cannot run, in the words of its own model, and whether its pre-run follows the current " +
        "data; `modelError` says why the model could not tell: then `status` and `blockers` " +
        "rest on the project's stored facts alone, and `ready` does not mean the model accepts " +
        "the data.\n\n" +
        `Result: \`{ label, blocks, totalBlocks, offset, hasMore, notFound?, readinessClipped?, ` +
        `note? }\`: at most ${DETAIL_PAGE.defaultLimit} blocks unless \`limit\` says otherwise; ` +
        "page with `offset`, or ask for some blocks by id with `blockIds`. When the blocks with " +
        `their whole readiness are too large for one result, readiness messages are cut at ` +
        `${OVERVIEW_ERROR_CHARS} characters and \`readinessClipped\` is true.`,
      input: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockIds: z
          .array(blockIdInput)
          .optional()
          .describe(
            "Only these blocks, in project order; `notFound` lists the ids the project lacks.",
          ),
        ...pagingArgs("blocks", DETAIL_PAGE),
      }),
      handler: async ({ projectId, blockIds, limit, offset }) =>
        await ctx.withProject(projectId, (project) =>
          projectOverview(project, { blockIds, limit, offset }),
        ),
    }),
  ];
}
