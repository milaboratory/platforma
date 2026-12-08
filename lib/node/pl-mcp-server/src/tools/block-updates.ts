import { asBlockId, type BlockId, type ProjectId } from "@milaboratories/pl-model-common";
import type {
  BlockPackSpec,
  BlockPackSpecAny,
  BlockStateOverview,
  VersionLock,
} from "@milaboratories/pl-middle-layer";
import { z } from "zod";
import type { Tool } from "./define";
import { errorMessage, refusal } from "./errors";
import { defineTool } from "./define";
import { readinessOf, type ReadinessProject } from "./readiness";
import { applyBlockPack, type BlockPackProject } from "./block-write";
import { updateBlockSpecInput } from "./block-packs";
import { changed, changeResult, type ChangeOutcome, refusedChange } from "./change";
import { blockIdInput, projectIdInput } from "./ids";
import { DETAIL_PAGE, page, pagingArgs } from "./paging";
import { type BlockStatus, type Readiness, type ReadinessBlocker } from "./readiness";
import { overviewNotReady, unknownBlock } from "./block-lookup";
import { progressReporter, RUN_WAIT, timeoutArg, waitTimeout, withDeadline } from "./settle";
import { clip } from "./tokens";
import type { AuthorMarker, ToolContext } from "./context";
import { hints } from "./hints";
import { refusalResult, textResult } from "./results";

/** The most characters of the reason of a block's outcome in the answer of update_blocks. */
export const UPDATE_REASON_CHARS = 300;

/** The most characters of a block's label in the answer of update_blocks. */
export const UPDATE_LABEL_CHARS = 80;

/** The most blockers of an updated block's readiness the answer of update_blocks lists. */
export const UPDATE_READINESS_BLOCKERS = 3;

/** The most characters of one such blocker's message. */
export const UPDATE_BLOCKER_CHARS = 200;

/** The most characters of a registry URL, folder or pack URL in `from` and `to`. */
const UPDATE_SOURCE_CHARS = 300;

/** The release line of an update the registry offers, against the block's current version. */
export type UpdateLevel = "major" | "minor" | "patch";

/**
 * Where a block pack comes from: a registry (with the version), a local dev folder, or a block
 * pack folder of an installed package.
 */
export type PackSource =
  | { source: "registry"; registry: string; version: string; channel?: string }
  | { source: "dev"; folder: string }
  | { source: "pack"; packUrl: string };

/** One version a block can be updated to. */
export type UpdateCandidate = {
  version: string;
  level: UpdateLevel;
  /** The block pack spec to update to, as update_block takes it. */
  spec: BlockPackSpec;
};

/**
 * The update the application recommends: the newest the block's `versionLock` allows, or for a
 * block from a local folder, the newer build in that folder (`rebuilt`).
 */
export type RecommendedUpdate = UpdateCandidate | { level: "rebuilt"; spec: BlockPackSpec };

/** The updates of one block, as list_block_updates gives them. */
export type BlockUpdates = {
  blockId: BlockId;
  label: string | undefined;
  /** Where the block's pack comes from now; absent while the pack is not loaded. */
  current?: PackSource;
  recommended?: RecommendedUpdate;
  /** Every update the registry offers, newest release line first. */
  available: UpdateCandidate[];
  versionLock?: VersionLock;
  /** Updates up to this version are not recommended (the user skipped them). */
  skipVersion?: string;
  /** The block does not work with this application version. */
  incompatible?: true;
};

/** What the update tools read of a block of the project overview. */
export type UpdatesOverviewBlock = Pick<
  BlockStateOverview,
  | "id"
  | "title"
  | "label"
  | "currentBlockPack"
  | "updatedBlockPack"
  | "updateSuggestions"
  | "settings"
  | "isIncompatibleWithRuntime"
>;

/** What the update tools read of a project. */
export type UpdatesProject = {
  overview: {
    getValue(): Promise<{ blocks: UpdatesOverviewBlock[] } | undefined>;
    /**
     * Resolves once every source of the overview was read again, the application's check of the
     * registries for updates included (a middle-layer `Computable`).
     */
    refreshState(): Promise<void>;
  };
};

/**
 * How long the update tools wait for the application's check of the registries for updates. The
 * check runs in the background; until its answer is in, the overview offers no update for a
 * block, as on a project just opened.
 */
export const UPDATE_CHECK_WAIT_MS = 15_000;

/** What the update tools say when the check of the registries is not in. */
export const UPDATE_CHECK_PENDING_NOTE =
  "The application's check of the registries for updates has not finished: some blocks may " +
  "have updates that are not shown yet. Call again in a moment.";

/** What the update tools say when the check of the registries failed. */
export const UPDATE_CHECK_FAILED_NOTE =
  "The application's check of the registries for updates failed (`updateCheckError` says " +
  "why): some blocks may have updates that are not shown. Call again; if it fails again, the " +
  "registries cannot be reached from the application.";

/**
 * How the application's check of the registries for updates went: `done`, `pending` (not in yet)
 * or `failed`, with `error`, its error.
 */
export type UpdateCheck =
  | { state: "done" }
  | { state: "pending" }
  | { state: "failed"; error: string };

/**
 * The project overview with the application's update check fresh: asks for a new check and
 * waits for it, at most `timeoutMs` or until `signal`. A check that is not in by then, or failed,
 * says so (see {@link UpdateCheck}): the updates the overview gives may then miss some.
 */
export async function overviewWithUpdates(
  project: UpdatesProject,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ overview: { blocks: UpdatesOverviewBlock[] } | undefined; check: UpdateCheck }> {
  // Read once first: the overview knows its sources only once it was computed.
  const first = await project.overview.getValue();
  if (first === undefined) return { overview: undefined, check: { state: "pending" } };
  const check = await withDeadline(
    timeoutMs,
    signal,
    (deadline) =>
      new Promise<UpdateCheck>((resolve) => {
        if (deadline.aborted) return resolve({ state: "pending" });
        deadline.addEventListener("abort", () => resolve({ state: "pending" }), { once: true });
        project.overview.refreshState().then(
          () => resolve({ state: "done" }),
          (e: unknown) => resolve({ state: "failed", error: errorMessage(e) }),
        );
      }),
  );
  return { overview: await project.overview.getValue(), check };
}

/** The fields of an answer that say the update check is not done: its state, why, a note. */
function updateCheckFields(check: UpdateCheck) {
  switch (check.state) {
    case "done":
      return {};
    case "pending":
      return { updateCheck: "pending" as const, note: UPDATE_CHECK_PENDING_NOTE };
    case "failed":
      return {
        updateCheck: "failed" as const,
        updateCheckError: clip(check.error, UPDATE_REASON_CHARS),
        note: UPDATE_CHECK_FAILED_NOTE,
      };
  }
}

/** Where `spec` comes from. */
export function packSource(spec: BlockPackSpec): PackSource {
  switch (spec.type) {
    case "from-registry-v2":
      return {
        source: "registry",
        registry: spec.registryUrl,
        version: spec.id.version,
        ...(spec.channel !== undefined ? { channel: spec.channel } : {}),
      };
    case "from-registry-v1":
      return { source: "registry", registry: spec.registryUrl, version: spec.id.version };
    case "dev-v1":
    case "dev-v2":
      return { source: "dev", folder: spec.folder };
    case "from-pack-v2":
      return { source: "pack", packUrl: spec.packUrl };
  }
}

/** The version of a registry pack; `undefined` for a pack from a folder. */
function versionOf(spec: BlockPackSpec): string | undefined {
  return spec.type === "from-registry-v1" || spec.type === "from-registry-v2"
    ? spec.id.version
    : undefined;
}

/** The updates of one block, from its overview entry alone. */
export function blockUpdatesOf(block: UpdatesOverviewBlock): BlockUpdates {
  const available: UpdateCandidate[] = [];
  for (const { type, update } of block.updateSuggestions) {
    const version = versionOf(update);
    if (version !== undefined) available.push({ version, level: type, spec: update });
  }

  let recommended: RecommendedUpdate | undefined;
  const main = block.updatedBlockPack;
  if (main !== undefined) {
    const version = versionOf(main);
    const level = available.find((c) => c.version === version)?.level;
    recommended =
      version !== undefined && level !== undefined
        ? { version, level, spec: main }
        : { level: "rebuilt", spec: main };
  }

  const { versionLock, skipVersion } = block.settings;
  return {
    blockId: asBlockId(block.id),
    label: block.title ?? block.label,
    ...(block.currentBlockPack !== undefined
      ? { current: packSource(block.currentBlockPack) }
      : {}),
    ...(recommended !== undefined ? { recommended } : {}),
    available,
    ...(versionLock !== undefined ? { versionLock } : {}),
    ...(skipVersion !== undefined ? { skipVersion } : {}),
    ...(block.isIncompatibleWithRuntime === true ? { incompatible: true } : {}),
  };
}

/** Whether the block has anything to update to. */
function hasUpdate(updates: BlockUpdates): boolean {
  return updates.recommended !== undefined || updates.available.length > 0;
}

/** The input of list_block_updates. */
export type ListBlockUpdatesInput = {
  projectId: ProjectId;
  blockIds?: BlockId[];
  all?: boolean;
  limit?: number;
  offset?: number;
};

/**
 * The blocks of a project with their updates, filtered and paged (list_block_updates). Waits for
 * the application's update check first (at most `updateCheckMs`); when it is not in, or failed, the
 * answer says so (`updateCheck: "pending"` or `"failed"`) rather than showing no updates.
 */
export async function listBlockUpdates(
  project: UpdatesProject,
  input: ListBlockUpdatesInput,
  options: { updateCheckMs?: number; signal?: AbortSignal } = {},
) {
  const { overview, check } = await overviewWithUpdates(
    project,
    options.updateCheckMs ?? UPDATE_CHECK_WAIT_MS,
    options.signal,
  );
  if (overview === undefined) return refusalResult(overviewNotReady());
  const wanted = input.blockIds === undefined ? undefined : new Set<string>(input.blockIds);
  const known = new Set(overview.blocks.map((b) => b.id));
  const notFound = (input.blockIds ?? []).filter((id) => !known.has(id));
  const selected = overview.blocks
    .filter((b) => wanted === undefined || wanted.has(b.id))
    .map(blockUpdatesOf)
    .filter((u) => input.all === true || hasUpdate(u));
  const { items, ...paging } = page(selected, input, DETAIL_PAGE);
  return textResult(
    {
      blocks: items,
      ...paging,
      ...(notFound.length > 0 ? { notFound } : {}),
      ...updateCheckFields(check),
    },
    {
      hint:
        "Ask for fewer blocks: a smaller `limit` with `offset` to page, or `blockIds` for the " +
        "blocks you need.",
    },
  );
}

/** The pack spec an update target names explicitly. */
export type UpdateSpec = z.infer<typeof updateBlockSpecInput>;

/** What a block is updated to: the recommended update, the newest of a release line, or a pack. */
export type UpdateTarget = "recommended" | UpdateLevel | UpdateSpec;

/** How the update of one block ended. */
export type UpdateStatus = "done" | "failed" | "skipped" | "unchanged";

/** The outcome of one block of update_blocks. */
export type BlockUpdateOutcome = {
  blockId: BlockId;
  label: string | undefined;
  from?: PackSource;
  to?: PackSource;
  status: UpdateStatus;
  reason?: string;
  /** The block's readiness after the update: a new version may need its data changed. */
  readiness?: Readiness;
  /** Why the readiness after the update could not be read; the block was updated. */
  readinessError?: string;
};

/**
 * An updated block's readiness as the answer of update_blocks gives it: its status and at most
 * {@link UPDATE_READINESS_BLOCKERS} blockers, or only its status in an answer cut to size.
 * get_block_state gives it in full.
 */
export type ReadinessSummary = {
  status: BlockStatus;
  blockers?: ReadinessBlocker[];
  /** How many blockers were left out. */
  moreBlockers?: number;
  /** Why the block's model could not tell its readiness. */
  modelError?: string;
};

/** One block in the answer of update_blocks: its outcome with every text cut to a bound. */
export type BlockUpdateEntry = Omit<BlockUpdateOutcome, "readiness"> & {
  readiness?: ReadinessSummary;
};

/** The input of update_blocks. */
export type UpdateBlocksInput = {
  projectId: ProjectId;
  updates?: { blockId: BlockId; to: UpdateTarget }[];
  all?: "recommended";
};

/** What update_blocks needs of a project; a middle-layer `Project` has it. */
export type UpdateBlocksProject = UpdatesProject & BlockPackProject & ReadinessProject;

/** How update_blocks runs. */
export type UpdateBlocksOptions = {
  /** The marker of the next write; one per block updated. */
  author: () => AuthorMarker;
  /**
   * No block starts updating after this long, a block waiting for an earlier change of it
   * included; the one under way finishes.
   */
  timeoutMs: number;
  /** The call was cancelled: no block starts updating after it, a waiting one included. */
  signal?: AbortSignal;
  /** Called after each block with how many of the `total` blocks are over. */
  onProgress?: (done: number, total: number, message: string) => void;
  /**
   * The longest wait for the application's update check (default {@link UPDATE_CHECK_WAIT_MS},
   * never past `timeoutMs`).
   */
  updateCheckMs?: number;
};

/** One block of the plan of update_blocks. */
type PlannedUpdate = {
  outcome: BlockUpdateOutcome;
  /** The pack to move to; `undefined` once the outcome is decided without an update. */
  spec?: BlockPackSpecAny;
};

/** Why update_blocks stopped starting blocks. */
type StopReason = "timeout" | "aborted";

/** Thrown in a block's turn (see {@link applyBlockPack}) when the call stopped while the block waited. */
class StoppedWhileWaiting extends Error {
  constructor(readonly stoppedBy: StopReason) {
    super(`update_blocks stopped (${stoppedBy}) before the block's turn`);
  }
}

/** What update_blocks did: each block's outcome and their counts. */
export type UpdateBlocksChange = {
  blocks: BlockUpdateEntry[];
  done: number;
  failed: number;
  skipped: number;
  unchanged: number;
  stoppedBy?: StopReason;
  note?: string;
};

/**
 * Updates blocks of a project, one at a time, top to bottom, each through {@link applyBlockPack}.
 * Each target is resolved from the project overview first, once the application's update check
 * is in (see {@link overviewWithUpdates}); a target the block does not have fails that block
 * only. While the update check is not in, or when it failed, `all: "recommended"` changes nothing
 * and says so, and a block named with `recommended` or a release line is skipped. Stops starting
 * blocks on `signal` or after `timeoutMs`, checked again when a block's turn starts: the blocks
 * still waiting are `skipped`. Runs nothing.
 */
export async function updateBlocks(
  project: UpdateBlocksProject,
  input: UpdateBlocksInput,
  options: UpdateBlocksOptions,
): Promise<ChangeOutcome<UpdateBlocksChange>> {
  const start = Date.now();
  const { projectId, updates, all } = input;
  if ((updates === undefined) === (all === undefined))
    return refusedChange(
      refusal(
        "invalid-arguments",
        "Give either `updates` or `all`, not both and not neither. Nothing was changed.",
        'updates: [{ blockId, to }] names the blocks; all: "recommended" takes every block with ' +
          "a recommended update.",
      ),
    );
  if (updates !== undefined) {
    if (updates.length === 0)
      return refusedChange(
        refusal(
          "invalid-arguments",
          "`updates` is empty. Nothing was changed.",
          "Name at least one block.",
        ),
      );
    const seen = new Set<string>();
    for (const { blockId } of updates) {
      if (seen.has(blockId))
        return refusedChange(
          refusal(
            "invalid-arguments",
            `Block ${blockId} is named twice in \`updates\`. Nothing was changed.`,
            "Name each block once, with the one version to update it to.",
          ),
        );
      seen.add(blockId);
    }
  }

  const { overview, check } = await overviewWithUpdates(
    project,
    Math.min(options.updateCheckMs ?? UPDATE_CHECK_WAIT_MS, options.timeoutMs),
    options.signal,
  );
  if (overview === undefined) return refusedChange(overviewNotReady());
  const known = new Set(overview.blocks.map((b) => b.id));
  const unknown = updates?.find((u) => !known.has(u.blockId));
  if (unknown !== undefined) return refusedChange(unknownBlock(projectId, unknown.blockId, true));
  if (check.state === "pending" && all !== undefined)
    return refusedChange(
      refusal(
        "update-check-pending",
        "The application's check of the registries for updates has not finished, so which " +
          "blocks have a recommended update is not known yet. Nothing was changed.",
        'Call update_blocks with all: "recommended" again in a moment.',
      ),
    );
  if (check.state === "failed" && all !== undefined)
    return refusedChange(
      refusal(
        "update-check-failed",
        "The application's check of the registries for updates failed, so which blocks have a " +
          `recommended update is not known: ${check.error}. Nothing was changed.`,
        'Call update_blocks with all: "recommended" again; if the check fails again, the ' +
          "registries cannot be reached from the application.",
      ),
    );

  const targets = new Map<string, UpdateTarget>(
    updates !== undefined
      ? updates.map((u) => [u.blockId, u.to])
      : overview.blocks.filter(isInUpdateAll).map((b) => [b.id, "recommended"]),
  );
  // Top to bottom, whatever order the caller named the blocks in.
  const plan = overview.blocks.flatMap((b): PlannedUpdate[] => {
    const to = targets.get(b.id);
    if (to === undefined) return [];
    return [
      check.state !== "done" && typeof to === "string" ? checkNotIn(b, check) : planUpdate(b, to),
    ];
  });

  const total = plan.length;
  let over = 0;
  const report = (message: string) => options.onProgress?.(++over, total, message);
  const stopNow = (): StopReason | undefined =>
    options.signal?.aborted
      ? "aborted"
      : Date.now() - start >= options.timeoutMs
        ? "timeout"
        : undefined;
  let stoppedBy: StopReason | undefined;
  for (const step of plan) {
    const { outcome, spec } = step;
    if (spec === undefined) {
      report(`${nameOf(outcome)}: ${outcome.status}`);
      continue;
    }
    stoppedBy ??= stopNow();
    if (stoppedBy !== undefined) {
      outcome.status = "skipped";
      outcome.reason =
        stoppedBy === "aborted"
          ? "The call was cancelled before this block's turn."
          : "The time ran out before this block's turn; call update_blocks again for it.";
      report(`${nameOf(outcome)}: skipped`);
      continue;
    }
    try {
      const refused = await applyBlockPack(project, outcome.blockId, spec, {
        resetArgs: false,
        author: options.author(),
        // The block may have waited behind an earlier change of it: check again at its turn.
        beforeWrite: () => {
          const stop = stopNow();
          if (stop !== undefined) throw new StoppedWhileWaiting(stop);
        },
      });
      if (refused !== undefined) {
        outcome.status = "failed";
        outcome.reason = refused.message;
      } else {
        outcome.status = "done";
      }
    } catch (e: unknown) {
      if (e instanceof StoppedWhileWaiting) {
        stoppedBy = e.stoppedBy;
        outcome.status = "skipped";
        outcome.reason =
          stoppedBy === "aborted"
            ? "The call was cancelled while this block waited for an earlier change of it; " +
              "it was not updated."
            : "The time ran out while this block waited for an earlier change of it; it was " +
              "not updated. Call update_blocks again for it.";
      } else {
        outcome.status = "failed";
        outcome.reason = `The block was not updated: ${errorMessage(e)}`;
      }
    }
    if (outcome.status === "done") {
      // The block is updated by now: a failure to read it afterwards is said, not thrown.
      try {
        const readiness = await readinessOf(project, outcome.blockId);
        if (readiness !== undefined) outcome.readiness = readiness;
      } catch (e: unknown) {
        outcome.readinessError = errorMessage(e);
      }
    }
    report(`${nameOf(outcome)}: ${outcome.status}`);
  }

  const outcomes = plan.map((s) => s.outcome);
  const count = (status: UpdateStatus) => outcomes.filter((o) => o.status === status).length;
  return changed({
    blocks: outcomes.map(entryOf),
    done: count("done"),
    failed: count("failed"),
    skipped: count("skipped"),
    unchanged: count("unchanged"),
    ...(stoppedBy !== undefined ? { stoppedBy } : {}),
    ...(outcomes.length === 0 ? { note: "No block of the project has a recommended update." } : {}),
  });
}

/** What update_blocks says, besides its answer, when the answer is over the size limit. */
const UPDATE_BLOCKS_HINT =
  "The updates were applied as far as they went; list_block_updates and get_block_state " +
  "show the current state of each block.";

/** One outcome with its texts cut and its readiness summed up. */
function entryOf(outcome: BlockUpdateOutcome): BlockUpdateEntry {
  const { readiness, readinessError, label, from, to, reason, ...rest } = outcome;
  return {
    ...rest,
    label: label === undefined ? undefined : clip(label, UPDATE_LABEL_CHARS),
    ...(from !== undefined ? { from: clipSource(from) } : {}),
    ...(to !== undefined ? { to: clipSource(to) } : {}),
    ...(reason !== undefined ? { reason: clip(reason, UPDATE_REASON_CHARS) } : {}),
    ...(readiness !== undefined ? { readiness: summaryOf(readiness) } : {}),
    ...(readinessError !== undefined
      ? { readinessError: clip(readinessError, UPDATE_REASON_CHARS) }
      : {}),
  };
}

function summaryOf(readiness: Readiness): ReadinessSummary {
  const blockers = readiness.blockers
    .slice(0, UPDATE_READINESS_BLOCKERS)
    .map((b) => ({ ...b, message: clip(b.message, UPDATE_BLOCKER_CHARS) }));
  const more = readiness.blockers.length - blockers.length;
  return {
    status: readiness.status,
    blockers,
    ...(more > 0 ? { moreBlockers: more } : {}),
    ...(readiness.modelError !== undefined
      ? { modelError: clip(readiness.modelError, UPDATE_BLOCKER_CHARS) }
      : {}),
  };
}

function clipSource(source: PackSource): PackSource {
  switch (source.source) {
    case "registry":
      return { ...source, registry: clip(source.registry, UPDATE_SOURCE_CHARS) };
    case "dev":
      return { ...source, folder: clip(source.folder, UPDATE_SOURCE_CHARS) };
    case "pack":
      return { ...source, packUrl: clip(source.packUrl, UPDATE_SOURCE_CHARS) };
  }
}

function nameOf(outcome: BlockUpdateOutcome): string {
  return outcome.label === undefined ? outcome.blockId : `"${outcome.label}" (${outcome.blockId})`;
}

/**
 * Whether `all: "recommended"` takes the block, as the application's "Update All" does: a
 * recommended update from a registry (a new release) of a block that works with this
 * application. A dev block or a block from a local pack is offered its rebuild, not a release,
 * and is left out. A version lock or a skipped version already leaves the recommendation out.
 */
function isInUpdateAll(block: UpdatesOverviewBlock): boolean {
  const type = block.updatedBlockPack?.type;
  return (
    (type === "from-registry-v1" || type === "from-registry-v2") &&
    block.isIncompatibleWithRuntime !== true
  );
}

/** A block whose target needs the update check, which is not in or failed: skipped. */
function checkNotIn(block: UpdatesOverviewBlock, check: UpdateCheck): PlannedUpdate {
  const updates = blockUpdatesOf(block);
  return {
    outcome: {
      blockId: updates.blockId,
      label: updates.label,
      ...(updates.current !== undefined ? { from: updates.current } : {}),
      status: "skipped",
      reason:
        check.state === "failed"
          ? `The application's check of the registries for updates failed: ${check.error}. ` +
            "Call update_blocks again for this block."
          : "The application's check of the registries for updates has not finished; call " +
            "update_blocks again for this block in a moment.",
    },
  };
}

/**
 * Resolves what one block is updated to, from its overview entry.
 */
function planUpdate(block: UpdatesOverviewBlock, to: UpdateTarget): PlannedUpdate {
  const updates = blockUpdatesOf(block);
  const outcome: BlockUpdateOutcome = {
    blockId: updates.blockId,
    label: updates.label,
    ...(updates.current !== undefined ? { from: updates.current } : {}),
    status: "skipped",
  };
  const offered = () =>
    updates.available.length === 0
      ? "The registry offers no update for it."
      : `Available: ${updates.available.map((c) => `${c.level} ${c.version}`).join(", ")}.`;

  let spec: BlockPackSpecAny;
  if (to === "recommended") {
    if (updates.recommended === undefined) {
      outcome.status = "unchanged";
      outcome.reason =
        "The block has no recommended update" +
        (updates.versionLock !== undefined ? ` (its versionLock is ${updates.versionLock})` : "") +
        `. ${offered()}`;
      return { outcome };
    }
    spec = updates.recommended.spec;
  } else if (typeof to === "string") {
    const candidate = updates.available.find((c) => c.level === to);
    if (candidate === undefined) {
      outcome.status = "failed";
      outcome.reason = `No ${to} update is available for this block. ${offered()}`;
      return { outcome };
    }
    spec = candidate.spec;
  } else {
    spec = to;
  }

  const target = packSource(spec);
  outcome.to = target;
  if (isSameRegistryPack(block.currentBlockPack, spec)) {
    outcome.status = "unchanged";
    outcome.reason = "The block is already on this version.";
    return { outcome };
  }
  return { outcome, spec };
}

/** Whether two specs name the same version of the same registry block. */
function isSameRegistryPack(current: BlockPackSpec | undefined, target: BlockPackSpecAny): boolean {
  if (current?.type !== "from-registry-v2" || target.type !== "from-registry-v2") return false;
  return (
    current.registryUrl === target.registryUrl &&
    current.id.organization === target.id.organization &&
    current.id.name === target.id.name &&
    current.id.version === target.id.version
  );
}

export const updateTargetInput = z.union([
  z.enum(["recommended", "patch", "minor", "major"]),
  updateBlockSpecInput,
]);

export function blockUpdateTools(ctx: ToolContext): Tool[] {
  return [
    defineTool({
      name: "list_block_updates",
      title: "List Block Updates",
      hints: hints.read,
      description:
        "List the updates of a project's blocks, to upgrade a project. Per block: `current` " +
        "(where its pack comes from: registry and version, or a local folder), `available` " +
        "(every update its registry offers: the newest patch, minor and major version, each " +
        "with the `spec` update_block takes) and `recommended` (the update the application " +
        "suggests: the newest the block's `versionLock` allows, unless the user skipped it; " +
        '`level: "rebuilt"` for a block from a local folder that holds a newer build). ' +
        "`incompatible: true`: the block's current version does not work with this application. " +
        "Facts only: nothing is changed and no block is downloaded.\n\n" +
        "By default only blocks with an update are listed; `all: true` lists every block. " +
        "update_blocks applies updates to a project's blocks; update_block moves one block to " +
        "a given pack (a dev block after a rebuild, too).\n\n" +
        "The application checks the registries in the background; the call waits for that " +
        'check, and when it is not in yet says so with `updateCheck: "pending"` and a `note`: ' +
        "some updates may not be shown yet, call again. A check that failed is `updateCheck: " +
        '"failed"` with `updateCheckError`, its error.\n\n' +
        "Result: `{ blocks, total, offset, hasMore, notFound?, updateCheck?, updateCheckError?, " +
        "note? }`, blocks in project order.",
      input: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockIds: z
          .array(blockIdInput)
          .optional()
          .describe("Only these blocks; `notFound` lists the ids the project lacks."),
        all: z
          .boolean()
          .optional()
          .describe("Also list blocks with nothing to update (default false)."),
        ...pagingArgs("blocks", DETAIL_PAGE),
      }),
      // Waits for the check of the registries, up to UPDATE_CHECK_WAIT_MS.
      traits: { waits: true },
      handler: async (input, call) => {
        return await ctx.withProject(input.projectId, (project) =>
          listBlockUpdates(project, input, { signal: call.mcpReq.signal }),
        );
      },
    }),
    defineTool({
      name: "update_blocks",
      title: "Update Blocks",
      hints: { ...hints.destructive, idempotentHint: false },
      description:
        "Upgrade blocks of a project to newer versions. `updates` names the blocks and what " +
        "to move each to: `recommended`, the newest `patch`, `minor` or `major` version " +
        '(list_block_updates shows them), or a block pack spec; or `all: "recommended"` takes ' +
        "every block with a recommended registry update, as the application's Update All: not " +
        "dev blocks, blocks from a local pack, or incompatible blocks. Blocks are updated one at a " +
        "time, top to bottom, the same way update_block updates one; their data is kept and " +
        "migrated by the new version. A block whose target is not available or whose new pack " +
        "is refused (it needs a newer application, or is on block API 1) fails with the reason " +
        "and is left as it was; the others go on.\n\n" +
        "Updates run nothing: results of the old version stay until the block runs again. " +
        "Each updated block comes back with its readiness: a new version may need data " +
        "changes, and the readiness says what to fix (set_block_params, set_block_data) before " +
        "run_block. The application's open views of an updated block reload.\n\n" +
        `The call stops at \`timeout\` (default ${RUN_WAIT.defaultMs} ms, at most ` +
        `${RUN_WAIT.maxMs}) ` +
        "or when cancelled: the block being updated finishes, the blocks still waiting are " +
        "`skipped`; call again for them. The call first waits for the application's check of " +
        'the registries; when it is not in yet or failed, all: "recommended" changes nothing ' +
        "and says so, and blocks named with `recommended` or a release line are `skipped`. " +
        "Progress notifications count the blocks.\n\n" +
        "Result: `{ blocks: [{ blockId, label, from, to, status, reason?, readiness?, " +
        "readinessError? }], done, failed, skipped, unchanged, stoppedBy?, note? }`; status is " +
        "done, failed, skipped or unchanged (already on that version, or nothing recommended). " +
        "Labels and reasons are cut short; `readiness` is the status and at most " +
        `${UPDATE_READINESS_BLOCKERS} blockers (get_block_state gives it in full); ` +
        "`readinessError` says why it could not be read after the update.",
      input: z.object({
        projectId: projectIdInput.describe("Project ID"),
        updates: z
          .array(
            z.object({
              blockId: blockIdInput.describe("Block ID"),
              to: updateTargetInput.describe(
                'What to update to: "recommended", "patch", "minor", "major", or a block pack spec.',
              ),
            }),
          )
          .optional()
          .describe("The blocks to update, each once. Give this or `all`."),
        all: z
          .literal("recommended")
          .optional()
          .describe(
            "Update every block with a recommended registry update, as Update All does. Give " +
              "this or `updates`.",
          ),
        timeout: timeoutArg(RUN_WAIT, "No block starts updating after this many ms"),
      }),
      // Waits for the check of the registries, then updates blocks until `timeout`.
      traits: { waits: true },
      handler: async ({ timeout, ...input }, call) => {
        return await ctx.withProject(input.projectId, async (project) =>
          changeResult(
            await updateBlocks(project, input, {
              author: ctx.getAuthorMarker,
              timeoutMs: waitTimeout(timeout, RUN_WAIT),
              signal: call.mcpReq.signal,
              onProgress: progressReporter(call, "Updating blocks", 1),
            }),
            { hint: UPDATE_BLOCKS_HINT },
          ),
        );
      },
    }),
  ];
}
