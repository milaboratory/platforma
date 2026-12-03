import {
  asBlockId,
  type BlockCodeFeatureFlags,
  type BlockId,
  type ProjectId,
} from "@milaboratories/pl-model-common";
import type {
  BlockPackSpec,
  BlockPackSpecAny,
  BlockStateOverview,
  MiddleLayer,
  VersionLock,
} from "@milaboratories/pl-middle-layer";
import { z } from "zod";
import { AWAIT_DEFAULT_MS, AWAIT_MAX_MS, AWAIT_MIN_MS } from "./await";
import { isOnSupportedBlockApi, UNSUPPORTED_BLOCK_API_TEXT } from "./block-api";
import { readinessOf, type ReadinessProject } from "./block-state";
import { applyBlockPack, type BlockPackProject, updateBlockSpecInput } from "./blocks";
import { blockIdInput, projectIdInput } from "./ids";
import { page, pagingArgs } from "./paging";
import {
  type BlockStatus,
  type Readiness,
  type ReadinessBlocker,
  unknownBlockResult,
} from "./readiness";
import { clampWait, type WaitContext, withDeadline } from "./settle";
import { clip } from "./tokens";
import type { AuthorMarker, ToolContext, ToolRegistrar } from "./types";
import { errorResult, hints, RESULT_CHAR_LIMIT, textResult } from "./types";
import { jsonChars } from "./value-outline";

/** How many blocks list_block_updates returns when the caller does not say. */
export const BLOCK_UPDATES_DEFAULT_LIMIT = 50;
/** The most blocks one list_block_updates call returns. */
export const BLOCK_UPDATES_MAX_LIMIT = 200;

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

/**
 * The most characters of the answer of update_blocks. Well under {@link RESULT_CHAR_LIMIT}, so the
 * answer is never replaced by an outline: a call that changed the project always says how.
 */
export const UPDATE_ANSWER_CHARS = Math.floor((RESULT_CHAR_LIMIT * 2) / 3);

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

/**
 * Whether the application can run a block pack, by the pack's feature flags:
 * - `ok`: it meets every requirement of the pack;
 * - `needs-newer-app`: it does not meet every requirement, and refuses the pack;
 * - `unknown`: the flags are not known without downloading the pack (the registry's listing
 *   gives them only for the newest version of each channel; a pack from a folder has none there).
 */
export type Compatibility = "ok" | "needs-newer-app" | "unknown";

/** What is known of whether a block pack can be updated to, before it is downloaded. */
export type CandidateCheck = {
  compatibility: Compatibility;
  /**
   * `unsupported`: the pack is on block API 1, which this server refuses to write (the
   * application itself may still run it). Only stated where the flags are known.
   */
  blockApi?: "unsupported";
};

/** One version a block can be updated to. */
export type UpdateCandidate = {
  version: string;
  level: UpdateLevel;
  /** The block pack spec to update to, as update_block takes it. */
  spec: BlockPackSpec;
} & Partial<CandidateCheck>;

/**
 * The update the application recommends: the newest the block's `versionLock` allows, or for a
 * block from a local folder, the newer build in that folder (`rebuilt`).
 */
export type RecommendedUpdate =
  | UpdateCandidate
  | ({ level: "rebuilt"; spec: BlockPackSpec } & Partial<CandidateCheck>);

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

/**
 * The project overview with the application's update check fresh: asks for a new check and
 * waits for it, at most `timeoutMs` or until `signal`. `checked: false` when the check was not in
 * by then: the updates the overview gives may then miss some.
 */
export async function overviewWithUpdates(
  project: UpdatesProject,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ overview: { blocks: UpdatesOverviewBlock[] } | undefined; checked: boolean }> {
  // Read once first: the overview knows its sources only once it was computed.
  const first = await project.overview.getValue();
  if (first === undefined) return { overview: undefined, checked: false };
  const checked = await withDeadline(
    timeoutMs,
    signal,
    (deadline) =>
      new Promise<boolean>((resolve) => {
        if (deadline.aborted) return resolve(false);
        deadline.addEventListener("abort", () => resolve(false), { once: true });
        project.overview.refreshState().then(
          () => resolve(true),
          () => resolve(false),
        );
      }),
  );
  return { overview: await project.overview.getValue(), checked };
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

/**
 * The feature flags of a block pack, when they are known without downloading the pack;
 * `undefined` otherwise.
 */
export type PackFlagsLookup = (
  spec: BlockPackSpecAny,
) => Promise<BlockCodeFeatureFlags | undefined>;

/** Whether the application meets every requirement among `flags`. */
export type RunsFlags = (flags: BlockCodeFeatureFlags) => boolean;

/** Checks a block pack before it is downloaded: see {@link CandidateCheck}. */
export type CandidateChecker = (spec: BlockPackSpecAny) => Promise<CandidateCheck>;

/**
 * Whether the middle layer runs a pack with these flags, by its own check
 * (`MiddleLayer.checkBlockCompatibility`): the capabilities it enforces when it loads a pack,
 * those the application added included.
 */
export function mlRunsFlags(ml: Pick<MiddleLayer, "checkBlockCompatibility">): RunsFlags {
  return (flags) => ml.checkBlockCompatibility(flags);
}

/** A {@link CandidateChecker} from the flags `flagsOf` knows and whether `runs` meets them. */
export function candidateChecker(flagsOf: PackFlagsLookup, runs: RunsFlags): CandidateChecker {
  return async (spec) => {
    const flags = await flagsOf(spec);
    if (flags === undefined) return { compatibility: "unknown" };
    return {
      compatibility: runs(flags) ? "ok" : "needs-newer-app",
      ...(isOnSupportedBlockApi(flags) ? {} : { blockApi: "unsupported" }),
    };
  };
}

/** The refusal of an update to a version the application cannot run. */
export const NEEDS_NEWER_APP_TEXT =
  "This version needs a newer version of the application; nothing was changed.";

/** Why an update to a pack with `check` is refused; `undefined` when it is not. */
export function refusalOf(check: CandidateCheck): string | undefined {
  if (check.compatibility === "needs-newer-app") return NEEDS_NEWER_APP_TEXT;
  if (check.blockApi === "unsupported") return UNSUPPORTED_BLOCK_API_TEXT;
  return undefined;
}

/** Adds to the candidates of `updates` what `check` knows of them. */
async function checkCandidates(
  updates: BlockUpdates,
  check: CandidateChecker,
): Promise<BlockUpdates> {
  const withCheck = async <C extends { spec: BlockPackSpec }>(candidate: C): Promise<C> => ({
    ...candidate,
    ...(await check(candidate.spec)),
  });
  const available = await Promise.all(updates.available.map(withCheck));
  const recommended =
    updates.recommended === undefined ? undefined : await withCheck(updates.recommended);
  return { ...updates, available, ...(recommended !== undefined ? { recommended } : {}) };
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
 * the application's update check first (at most `updateCheckMs`); when it is not in, the answer
 * says so (`updateCheck: "pending"`) rather than showing no updates.
 */
export async function listBlockUpdates(
  project: UpdatesProject,
  input: ListBlockUpdatesInput,
  check: CandidateChecker,
  options: { updateCheckMs?: number; signal?: AbortSignal } = {},
) {
  const { overview, checked } = await overviewWithUpdates(
    project,
    options.updateCheckMs ?? UPDATE_CHECK_WAIT_MS,
    options.signal,
  );
  if (overview === undefined) return errorResult("Project overview not available yet. Try again.");
  const wanted = input.blockIds === undefined ? undefined : new Set<string>(input.blockIds);
  const known = new Set(overview.blocks.map((b) => b.id));
  const notFound = (input.blockIds ?? []).filter((id) => !known.has(id));
  const selected = overview.blocks
    .filter((b) => wanted === undefined || wanted.has(b.id))
    .map(blockUpdatesOf)
    .filter((u) => input.all === true || hasUpdate(u));
  const { items, ...paging } = page(
    selected,
    input.offset,
    input.limit ?? BLOCK_UPDATES_DEFAULT_LIMIT,
  );
  const blocks = await Promise.all(items.map((u) => checkCandidates(u, check)));
  return textResult(
    {
      blocks,
      ...paging,
      ...(notFound.length > 0 ? { notFound } : {}),
      ...(checked ? {} : { updateCheck: "pending", note: UPDATE_CHECK_PENDING_NOTE }),
    },
    {
      hint:
        "Ask for fewer blocks: a smaller `limit` with `offset` to page, or `blockIds` for the " +
        "blocks you need.",
    },
  );
}

/**
 * The flags of registry packs from the registry's block listing (the listing the application's
 * update check reads, cached by the registry reader): known for a version that is the newest of
 * one of the registry's channels, `undefined` for any other version, a pack from a folder, or a
 * registry that cannot be read (an address it cannot read from included). Listings are read once
 * per registry for one lookup function.
 */
export function registryFlagsLookup(ml: RegistryListings): PackFlagsLookup {
  const listings = new Map<string, Promise<RegistryListing | undefined>>();
  const listingOf = (registryUrl: string) => {
    let listing = listings.get(registryUrl);
    if (listing === undefined) {
      // Making the reader throws for an address it cannot read (`ftp://…`): unknown flags too.
      listing = (async () =>
        await ml.blockRegistryProvider.getRegistry(registryUrl).listBlockPacks())().catch(
        () => undefined,
      );
      listings.set(registryUrl, listing);
    }
    return listing;
  };
  return async (spec) => {
    if (spec.type !== "from-registry-v2") return undefined;
    const listing = await listingOf(spec.registryUrl);
    const pack = listing?.find(
      (p) => p.id.organization === spec.id.organization && p.id.name === spec.id.name,
    );
    if (pack === undefined) return undefined;
    for (const latest of Object.values(pack.latestByChannel))
      if (latest.id.version === spec.id.version) return latest.featureFlags;
    return undefined;
  };
}

type RegistryListing = Awaited<
  ReturnType<ReturnType<MiddleLayer["blockRegistryProvider"]["getRegistry"]>["listBlockPacks"]>
>;

/** The registry readers {@link registryFlagsLookup} reads listings with; a middle layer has them. */
export type RegistryListings = {
  blockRegistryProvider: {
    getRegistry(registryUrl: string): { listBlockPacks(): Promise<RegistryListing> };
  };
};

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
  /** Checks each target before it is applied; a target known to be refused fails its block. */
  check: CandidateChecker;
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

/**
 * Updates blocks of a project, one at a time, top to bottom, each through {@link applyBlockPack}.
 * Each target is resolved from the project overview first, once the application's update check
 * is in (see {@link overviewWithUpdates}); a target the block does not have, or that cannot be
 * checked, fails that block only. While the update check is not in, `all: "recommended"` changes
 * nothing and says so, and a block named with `recommended` or a release line is skipped. Stops
 * starting blocks on `signal` or after `timeoutMs`, checked again when a block's turn
 * starts: the blocks still waiting are `skipped`. Runs nothing. The answer is bounded
 * (see {@link boundedAnswer}).
 */
export async function updateBlocks(
  project: UpdateBlocksProject,
  input: UpdateBlocksInput,
  options: UpdateBlocksOptions,
) {
  const start = Date.now();
  const { projectId, updates, all } = input;
  if ((updates === undefined) === (all === undefined))
    return errorResult(
      "Give either `updates` or `all`, not both and not neither. Nothing was changed.",
      'updates: [{ blockId, to }] names the blocks; all: "recommended" takes every block with ' +
        "a recommended update.",
    );
  if (updates !== undefined) {
    if (updates.length === 0)
      return errorResult("`updates` is empty. Nothing was changed.", "Name at least one block.");
    const seen = new Set<string>();
    for (const { blockId } of updates) {
      if (seen.has(blockId))
        return errorResult(
          `Block ${blockId} is named twice in \`updates\`. Nothing was changed.`,
          "Name each block once, with the one version to update it to.",
        );
      seen.add(blockId);
    }
  }

  const { overview, checked } = await overviewWithUpdates(
    project,
    Math.min(options.updateCheckMs ?? UPDATE_CHECK_WAIT_MS, options.timeoutMs),
    options.signal,
  );
  if (overview === undefined) return errorResult("Project overview not available yet. Try again.");
  const known = new Set(overview.blocks.map((b) => b.id));
  const unknown = updates?.find((u) => !known.has(u.blockId));
  if (unknown !== undefined) return unknownBlockResult(projectId, unknown.blockId, true);
  if (!checked && all !== undefined)
    return errorResult(
      "The application's check of the registries for updates has not finished, so which " +
        "blocks have a recommended update is not known yet. Nothing was changed.",
      'Call update_blocks with all: "recommended" again in a moment.',
    );

  const targets = new Map<string, UpdateTarget>(
    updates !== undefined
      ? updates.map((u) => [u.blockId, u.to])
      : overview.blocks.filter(isInUpdateAll).map((b) => [b.id, "recommended"]),
  );
  // Top to bottom, whatever order the caller named the blocks in.
  const plan = await Promise.all(
    overview.blocks.flatMap((b): Promise<PlannedUpdate>[] => {
      const to = targets.get(b.id);
      if (to === undefined) return [];
      if (!checked && typeof to === "string") return [Promise.resolve(checkPending(b))];
      return [planUpdate(b, to, options.check)];
    }),
  );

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
        outcome.reason = refused.content[0].text;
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
        outcome.reason = `The block was not updated: ${e instanceof Error ? e.message : String(e)}`;
      }
    }
    if (outcome.status === "done") {
      // The block is updated by now: a failure to read it afterwards only leaves the readiness out.
      const readiness = await readinessOf(project, outcome.blockId).catch(() => undefined);
      if (readiness !== undefined) outcome.readiness = readiness;
    }
    report(`${nameOf(outcome)}: ${outcome.status}`);
  }

  return textResult(
    boundedAnswer(
      plan.map((s) => s.outcome),
      stoppedBy,
    ),
  );
}

/** What an answer cut to size says of the blocks it leaves out. */
export const OMITTED_NOTE =
  "The answer is cut to size: `omitted` blocks, done or unchanged first, are left out. " +
  "list_block_updates and get_block_state show the current state of every block.";

/** What an answer that cut the readiness of updated blocks to their status says. */
const READINESS_CUT_NOTE =
  "The readiness of updated blocks is cut to its status; get_block_state gives it in full.";

/**
 * The answer of update_blocks, bounded by {@link UPDATE_ANSWER_CHARS} whatever the batch: the
 * counts always; each block as a {@link BlockUpdateEntry} with its texts cut. When the entries
 * still do not fit, the updated blocks lose their readiness but its status, and then entries are
 * left out, the failed and skipped kept first, and counted in `omitted`.
 */
function boundedAnswer(outcomes: BlockUpdateOutcome[], stoppedBy: StopReason | undefined) {
  const count = (status: UpdateStatus) => outcomes.filter((o) => o.status === status).length;
  const head = {
    done: count("done"),
    failed: count("failed"),
    skipped: count("skipped"),
    unchanged: count("unchanged"),
    ...(stoppedBy !== undefined ? { stoppedBy } : {}),
  };
  if (outcomes.length === 0)
    return { blocks: [], ...head, note: "No block of the project has a recommended update." };

  const entries = outcomes.map(entryOf);
  const fits = (blocks: BlockUpdateEntry[], extra: object = {}) =>
    jsonChars({ blocks, ...head, ...extra }) <= UPDATE_ANSWER_CHARS;
  if (fits(entries)) return { blocks: entries, ...head };

  const lean = entries.map((e): BlockUpdateEntry =>
    e.readiness === undefined ? e : { ...e, readiness: { status: e.readiness.status } },
  );
  const leanNote = { note: READINESS_CUT_NOTE };
  if (fits(lean, leanNote)) return { blocks: lean, ...head, ...leanNote };

  const cutNote = {
    omitted: lean.length,
    note: `${OMITTED_NOTE} ${READINESS_CUT_NOTE}`,
  };
  const urgent = (e: BlockUpdateEntry) => e.status === "failed" || e.status === "skipped";
  const byPriority = [
    ...lean.flatMap((e, i) => (urgent(e) ? [i] : [])),
    ...lean.flatMap((e, i) => (urgent(e) ? [] : [i])),
  ];
  let chars = jsonChars({ blocks: [], ...head, ...cutNote });
  const kept = new Set<number>();
  for (const i of byPriority) {
    const size = jsonChars(lean[i]) + 1;
    if (chars + size > UPDATE_ANSWER_CHARS) continue;
    chars += size;
    kept.add(i);
  }
  const blocks = lean.filter((_, i) => kept.has(i));
  return { blocks, ...head, ...cutNote, omitted: lean.length - blocks.length };
}

/** One outcome with its texts cut and its readiness summed up. */
function entryOf(outcome: BlockUpdateOutcome): BlockUpdateEntry {
  const { readiness, label, from, to, reason, ...rest } = outcome;
  return {
    ...rest,
    label: label === undefined ? undefined : clip(label, UPDATE_LABEL_CHARS),
    ...(from !== undefined ? { from: clipSource(from) } : {}),
    ...(to !== undefined ? { to: clipSource(to) } : {}),
    ...(reason !== undefined ? { reason: clip(reason, UPDATE_REASON_CHARS) } : {}),
    ...(readiness !== undefined ? { readiness: summaryOf(readiness) } : {}),
  };
}

function summaryOf(readiness: Readiness): ReadinessSummary {
  const blockers = readiness.blockers
    .slice(0, UPDATE_READINESS_BLOCKERS)
    .map((b) => ({ ...b, message: clip(b.message, UPDATE_BLOCKER_CHARS) }));
  const more = readiness.blockers.length - blockers.length;
  return { status: readiness.status, blockers, ...(more > 0 ? { moreBlockers: more } : {}) };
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

/** A block whose target needs the update check, which is not in: skipped. */
function checkPending(block: UpdatesOverviewBlock): PlannedUpdate {
  const updates = blockUpdatesOf(block);
  return {
    outcome: {
      blockId: updates.blockId,
      label: updates.label,
      ...(updates.current !== undefined ? { from: updates.current } : {}),
      status: "skipped",
      reason:
        "The application's check of the registries for updates has not finished; call " +
        "update_blocks again for this block in a moment.",
    },
  };
}

/**
 * Resolves what one block is updated to, from its overview entry, and fails it when the target is
 * known to be refused or cannot be checked.
 */
async function planUpdate(
  block: UpdatesOverviewBlock,
  to: UpdateTarget,
  check: CandidateChecker,
): Promise<PlannedUpdate> {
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
  let refused: string | undefined;
  try {
    refused = refusalOf(await check(spec));
  } catch (e: unknown) {
    refused = `The target could not be checked: ${e instanceof Error ? e.message : String(e)}`;
  }
  if (refused !== undefined) {
    outcome.status = "failed";
    outcome.reason = refused;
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

/**
 * A progress callback for {@link UpdateBlocksOptions.onProgress} that sends a progress
 * notification for every count it is given, when the request asked for progress (carries a
 * `progressToken`); `undefined` otherwise. A count that is not above the last one sent sends
 * nothing, so the progress a client sees only grows.
 */
export function countProgressReporter(
  ctx: WaitContext | undefined,
): ((done: number, total: number, message: string) => void) | undefined {
  const token = ctx?.mcpReq._meta?.progressToken;
  if (ctx === undefined || token === undefined) return undefined;
  let lastSent = -1;
  return (done, total, message) => {
    if (done <= lastSent) return;
    lastSent = done;
    ctx.mcpReq
      .notify({
        method: "notifications/progress",
        params: { progressToken: token, progress: done, total, message },
      })
      .catch(() => {
        // the client went away; the call ends on the abort signal
      });
  };
}

/**
 * The {@link CandidateChecker} of the tools: flags from the registry's listing, judged by the
 * middle layer's own capabilities. One per call, so each registry's listing is read once a call.
 */
function mlCandidateChecker(
  ml: Pick<MiddleLayer, "blockRegistryProvider" | "checkBlockCompatibility">,
): CandidateChecker {
  return candidateChecker(registryFlagsLookup(ml), mlRunsFlags(ml));
}

export const updateTargetInput = z.union([
  z.enum(["recommended", "patch", "minor", "major"]),
  updateBlockSpecInput,
]);

export function registerBlockUpdateTools(server: ToolRegistrar, ctx: ToolContext): void {
  server.registerTool(
    "list_block_updates",
    {
      title: "List Block Updates",
      annotations: hints.read,
      description:
        "List the updates of a project's blocks, to upgrade a project. Per block: `current` " +
        "(where its pack comes from: registry and version, or a local folder), `available` " +
        "(every update its registry offers: the newest patch, minor and major version, each " +
        "with the `spec` update_block takes) and `recommended` (the update the application " +
        "suggests: the newest the block's `versionLock` allows, unless the user skipped it; " +
        '`level: "rebuilt"` for a block from a local folder that holds a newer build). ' +
        "`incompatible: true`: the block's current version does not work with this application. " +
        "Each candidate has `compatibility`: `ok`, `needs-newer-app` (the application cannot run " +
        "that version: it needs a newer version of the application) or `unknown` (the " +
        "registry tells it only for the newest version of each channel). " +
        '`blockApi: "unsupported"` marks a version on block API 1, which the update tools ' +
        "refuse though the application may run it. update_blocks refuses both. Facts only: " +
        "nothing is changed and no block is downloaded.\n\n" +
        "By default only blocks with an update are listed; `all: true` lists every block. " +
        "update_blocks applies updates to a project's blocks; update_block moves one block to " +
        "a given pack (a dev block after a rebuild, too).\n\n" +
        "The application checks the registries in the background; the call waits for that " +
        'check, and when it is not in yet says so with `updateCheck: "pending"` and a `note`: ' +
        "some updates may not be shown yet, call again.\n\n" +
        "Result: `{ blocks, total, offset, hasMore, notFound?, updateCheck?, note? }`, blocks " +
        "in project order.",
      inputSchema: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockIds: z
          .array(blockIdInput)
          .optional()
          .describe("Only these blocks; `notFound` lists the ids the project lacks."),
        all: z
          .boolean()
          .optional()
          .describe("Also list blocks with nothing to update (default false)."),
        ...pagingArgs("blocks", BLOCK_UPDATES_DEFAULT_LIMIT, BLOCK_UPDATES_MAX_LIMIT),
      }),
    },
    async (input, call) => {
      const check = mlCandidateChecker(ctx.requireMl());
      return await ctx.withProject(input.projectId, (project) =>
        listBlockUpdates(project, input, check, { signal: call.mcpReq.signal }),
      );
    },
  );

  server.registerTool(
    "update_blocks",
    {
      title: "Update Blocks",
      annotations: { ...hints.destructive, idempotentHint: false },
      description:
        "Upgrade blocks of a project to newer versions. `updates` names the blocks and what " +
        "to move each to: `recommended`, the newest `patch`, `minor` or `major` version " +
        '(list_block_updates shows them), or a block pack spec; or `all: "recommended"` takes ' +
        "every block with a recommended registry update, as the application's Update All: not " +
        "dev blocks, blocks from a local pack, or incompatible blocks. Blocks are updated one at a time, top to " +
        "bottom, the same way update_block updates one; their data is kept and migrated by the " +
        "new version. A block whose target is not available, is known not to run in this " +
        "application (`needs-newer-app`) or is on block API 1, or whose new pack is refused, " +
        "fails with the reason and is left as it was; the others go on. Compatibility is known " +
        "only for the newest version of each channel: an older target is applied, and the " +
        "application still refuses it at load if it cannot run it.\n\n" +
        "Updates run nothing: results of the old version stay until the block runs again. " +
        "Each updated block comes back with its readiness: a new version may need data " +
        "changes, and the readiness says what to fix (set_block_params, set_block_data) before " +
        "run_block. The " +
        "application's open views of an updated block reload.\n\n" +
        `The call stops at \`timeout\` (default ${AWAIT_DEFAULT_MS} ms, at most ${AWAIT_MAX_MS}) ` +
        "or when cancelled: the block being updated finishes, the blocks still waiting are " +
        "`skipped`; call again for them. The call first waits for the application's check of " +
        'the registries; when it is not in yet, all: "recommended" changes nothing and says so, ' +
        "and blocks named with `recommended` or a release line are `skipped`. Progress " +
        "notifications count the blocks.\n\n" +
        "Result: `{ blocks: [{ blockId, label, from, to, status, reason?, readiness? }], done, " +
        "failed, skipped, unchanged, stoppedBy?, omitted?, note? }`; status is done, failed, " +
        "skipped or unchanged (already on that version, or nothing recommended). Labels and " +
        "reasons are cut short; `readiness` is the status and at most " +
        `${UPDATE_READINESS_BLOCKERS} blockers (get_block_state gives it in full). A large ` +
        "batch's answer leaves blocks out, done and unchanged first, and counts them in " +
        "`omitted`; list_block_updates and get_block_state show the current state.",
      inputSchema: z.object({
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
        timeout: z
          .number()
          .optional()
          .describe(
            `No block starts updating after this many ms (default ${AWAIT_DEFAULT_MS}, at most ` +
              `${AWAIT_MAX_MS}).`,
          ),
      }),
    },
    async ({ timeout, ...input }, call) => {
      return await ctx.withProject(input.projectId, (project) =>
        updateBlocks(project, input, {
          check: mlCandidateChecker(ctx.requireMl()),
          author: ctx.getAuthorMarker,
          timeoutMs: clampWait(timeout, AWAIT_DEFAULT_MS, AWAIT_MIN_MS, AWAIT_MAX_MS),
          signal: call.mcpReq.signal,
          onProgress: countProgressReporter(call),
        }),
      );
    },
  );
}
