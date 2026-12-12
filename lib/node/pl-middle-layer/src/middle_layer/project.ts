import type { MiddleLayerEnvironment } from "./middle_layer";
import type {
  FieldData,
  Filter,
  OptionalAnyResourceId,
  SignedResourceId,
} from "@milaboratories/pl-client";
import {
  DefaultRetryOptions,
  ensureSignedResourceIdNotNull,
  field,
  isNotFoundError,
  isPermissionDenied,
  isTimeoutOrCancelError,
  isUnauthenticated,
  parseSignedResourceId,
  Pl,
  resourceIdToString,
  treeFilter,
  TreeFinality,
} from "@milaboratories/pl-client";
import { finalityStopRules } from "./finality_stop_rules";
import type { ComputableStableDefined, ComputableValueOrErrors } from "@milaboratories/computable";
import { Computable } from "@milaboratories/computable";
import { projectOverview } from "./project_overview";
import { blockDependencies, blockDependents, labelBlockColumnLinks } from "./column_links";
import type { BlockPackSpecAny } from "../model";
import { randomUUID } from "node:crypto";
import { withProject, withProjectAuthored } from "../mutator/project";
import type {
  ExtendedResourceData,
  PlTreeNodeAccessor,
  PruningFunction,
} from "@milaboratories/pl-tree";
import {
  SynchronizedTreeState,
  treeDumpStats,
  TreeStateUpdateError,
} from "@milaboratories/pl-tree";
import type { TreeSnapshotStore } from "./tree_snapshot_store";
import { setTimeout } from "node:timers/promises";
import { frontendData } from "./frontend_path";
import type { NavigationState } from "@milaboratories/pl-model-common";
import { getBlockParameters, blockOutputs, blockReadiness } from "./block";
import type { BlockReadiness } from "../model/args_derivation";
import type { BlockActionContextMode, BlockActionContextNode } from "./block_action_context";
import { readBlockActionContextTree } from "./block_action_context";
import { getBlockPackInfo } from "./util";
import { BlockStatusWatch } from "./block_status_tree";
import type { BlockStatusSummary, BlockStatusTree } from "@milaboratories/pl-model-middle-layer";
import type { FrontendData } from "../model/frontend";
import type { ProjectId, ProjectStructure } from "../model/project_model";
import {
  projectFieldName,
  ProjectStatusFieldPattern,
  projectStatusFieldRegex,
  ProjectStructureKey,
} from "../model/project_model";
import { allBlocks } from "../model/project_model_util";
import {
  cachedDeserialize,
  notEmpty,
  type MiLogger,
  createInfiniteRetryState,
  nextInfiniteRetryState,
  type InfiniteRetryState,
} from "@milaboratories/ts-helpers";
import type { BlockPackInfo } from "../model/block_pack";
import type {
  ProjectOverview,
  AuthorMarker,
  BlockSettings,
  BlockStateInternalV3,
} from "@milaboratories/pl-model-middle-layer";
import {
  asBlockId,
  type BlockId,
  type ColumnLink,
  type ColumnUniversalId,
  type PTableDefV2,
} from "@milaboratories/pl-model-common";
import { activeConfigs } from "./active_cfg";
import {
  poolColumns,
  poolColumnsById,
  type PoolColumn,
  type PoolColumns,
  type PoolColumnsQuery,
} from "./pool_columns";
import { poolFrame, type PoolFrame } from "./pool_frame";
import { poolTable, type PoolTable } from "./pool_table";
import { NavigationStates } from "./navigation_states";
import {
  checkBlockFlag,
  extractConfig,
  BLOCK_STORAGE_FACADE_VERSION,
  type BlockConfig,
  type BlockKindReference,
} from "@platforma-sdk/model";
import {
  BlockInitParamsRejectedError,
  ModelAPIVersionMismatchError,
} from "@milaboratories/pl-errors";
import fs from "node:fs/promises";
import canonicalize from "canonicalize";
import type { ProjectOverviewLight } from "./project_overview_light";
import { projectOverviewLight } from "./project_overview_light";
import { applyProjectMigrations } from "../mutator/migration";
import { requireBlockParamsModel, storedBlockData } from "../model/block_params_model";
import {
  setBlockParams as putParamsOntoBlock,
  type NewBlockParams,
  type SetBlockParamsResult,
} from "../model/set_block_params";
import { constructBlockContextArgsOnly } from "./block_ctx";
import { cacheBlockPackTemplate } from "../mutator/template/template_cache";
import { throwIfMissingServerCapabilities } from "../mutator/block-pack/required_capabilities";

type BlockStateComputables = {
  readonly fullState: Computable<BlockStateInternalV3>;
  /** Lazy: the block's model runs only when the readiness is asked for. Not in the full state. */
  readonly readiness: Computable<BlockReadiness | undefined>;
  /** Column links of the block, nested into its full state. */
  readonly dependencies: Computable<ColumnLink[] | undefined>;
  readonly dependents: Computable<ColumnLink[] | undefined>;
};

function stringifyForDump(object: unknown): string {
  return JSON.stringify(object, (key, value) => {
    if (typeof value === "bigint") return resourceIdToString(value as OptionalAnyResourceId);
    else if (
      ArrayBuffer.isView(value) ||
      value instanceof Int8Array ||
      value instanceof Uint8Array ||
      value instanceof Uint8ClampedArray ||
      value instanceof Int16Array ||
      value instanceof Uint16Array ||
      value instanceof Int32Array ||
      value instanceof Uint32Array ||
      value instanceof Float32Array ||
      value instanceof Float64Array ||
      value instanceof BigInt64Array ||
      value instanceof BigUint64Array
    )
      return Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString("base64");
    else if (Buffer.isBuffer(value)) return value.toString("base64");

    return value;
  });
}

/** Releases what the computables of a block hold. */
function resetBlockState(computables: BlockStateComputables): void {
  computables.fullState.resetState();
  computables.readiness.resetState();
  computables.dependencies.resetState();
  computables.dependents.resetState();
}

/** Options of {@link Project.addBlock}. */
export type AddBlockOps = {
  /**
   * Start the block from initialization params instead of the model's default state. The block's
   * model checks the params against its kind and builds its initial storage from them. Only a
   * block with model API version 2 whose SDK has the params initializer can be created this way.
   */
  init?: {
    /** The kind's initialization params, as a template entry holds them. */
    params: unknown;
    /**
     * Ids used inside `params` in place of block ids, each mapped to the id of a block of this
     * project. The block's model replaces them in every reference it recognizes. An id that is
     * not listed is left as it is, so params that already hold real block ids need no map.
     */
    blockIds?: Readonly<Record<string, BlockId>>;
  };
  /** Refuse to add a block whose model API version differs from this one. */
  requireModelAPIVersion?: number;
};

/** Options of {@link Project.updateBlockPack}. */
export type UpdateBlockPackOps = {
  /** Refuse a block pack whose model API version differs from this one. */
  requireModelAPIVersion?: number;
};

/** Options of {@link Project.setBlockParams}. */
export type SetBlockParamsOps = {
  /** The author marker the write carries. */
  author?: AuthorMarker;
  /**
   * Runs on the current data and the new data before the new data is written, outside the write
   * transaction. An error it throws propagates, and nothing is written.
   */
  check?: (current: unknown, next: unknown) => Promise<void>;
};

/**
 * @throws ModelAPIVersionMismatchError when `required` is given and differs from the model API
 *   version of `config`
 */
function requireModelAPIVersion(
  blockId: string,
  config: BlockConfig,
  required: number | undefined,
): void {
  if (required !== undefined && config.modelAPIVersion !== required)
    throw new ModelAPIVersionMismatchError(blockId, required, config.modelAPIVersion);
}

/** Data access object, to manipulate and read single opened (!) project data. */
export class Project {
  /** Data for the left panel, contain basic information about block status. */
  public readonly overview: ComputableStableDefined<ProjectOverview>;
  private readonly overviewLight: Computable<ProjectOverviewLight>;

  private readonly navigationStates = new NavigationStates();
  // null is set for deleted blocks
  private readonly blockComputables = new Map<string, BlockStateComputables | null>();

  private readonly blockFrontends = new Map<string, ComputableStableDefined<FrontendData>>();

  /** Live status watches, keyed by {@link blockStatusKey}. One per block whose status is shown;
   * each owns a synchronized tree, so they are started and terminated explicitly. */
  private readonly blockStatusWatches = new Map<string, Promise<BlockStatusWatch>>();
  private readonly activeConfigs: Computable<unknown[]>;
  private readonly refreshLoopResult: Promise<void>;

  private readonly abortController = new AbortController();

  /** Tree change generation as of the snapshot currently on disk, or -1 when this session has
   * not written one. Compared against the tree's current generation to skip writing a mirror
   * that has not moved, which is what makes a project left open and idle go quiet. */
  private snapshotGeneration: number;

  /** When a snapshot was last attempted, for the periodic write's wall-clock gate.
   *
   * Zero, not the construction time, so the first write lands on the first maintenance pass
   * after the tree has settled rather than a full interval later. Sessions shorter than one
   * interval are the common case for a desktop app that is quit with a project still open, and
   * seeding this to now would leave every one of them with nothing on disk. Set on every
   * attempt, successful or not, so a persistently failing write retries at the interval rather
   * than on every pass of the loop. */
  private lastSnapshotAt = 0;

  private get destroyed() {
    return this.abortController.signal.aborted;
  }

  constructor(
    private readonly env: MiddleLayerEnvironment,
    public readonly id: ProjectId /* Project ID, exposed to outer consumers, who work with ML */,
    readonly rid: SignedResourceId /* Contains signature, not exposed outside middle layer. */,
    private readonly projectTree: SynchronizedTreeState,
    /** Whether this tree was seeded from a snapshot. When it was, the file on disk already
     * holds generation 0, so an idle warm reopen writes nothing at all. */
    restoredFromSnapshot: boolean = false,
    /** Called once, from the maintenance loop, when the loop finds the project was deleted
     * elsewhere. The loop has stopped by then; the owner is expected to destroy the project. */
    private readonly onGone?: (project: Project) => void,
  ) {
    this.snapshotGeneration = restoredFromSnapshot ? 0 : -1;
    this.overview = projectOverview(
      projectTree.entry(),
      this.navigationStates,
      env,
    ).withPreCalculatedValueTree();
    this.overviewLight = projectOverviewLight(projectTree.entry()).withPreCalculatedValueTree();
    this.refreshLoopResult = this.refreshLoop();
    this.refreshLoopResult.catch((err) => {
      env.logger.warn(new Error("Error during refresh loop", { cause: err })); // TODO (safe voiding for now)
    });
    this.activeConfigs = activeConfigs(projectTree.entry(), env);
  }

  get projectLockId(): string {
    return "project:" + this.id.toString();
  }

  /**
   * Periodic snapshot write, carried on the maintenance loop rather than a timer of its own.
   *
   * Gated on the tree having changed since the last snapshot, so a project left open and idle
   * writes once and then goes quiet, and on wall clock, so a project changing continuously
   * writes at most once per interval.
   */
  private async maybeWriteSnapshot(): Promise<void> {
    const store = this.env.treeSnapshots;
    if (store === undefined) return;

    const generation = this.projectTree.changeGeneration;
    if (generation === this.snapshotGeneration) return;
    if (Date.now() - this.lastSnapshotAt < this.env.ops.treeSnapshotOps.writeInterval) return;

    await this.writeSnapshot(store, generation);
  }

  /**
   * Starts the close-boundary snapshot and returns without waiting for the write.
   *
   * On top of the periodic write, since closing is a natural point to persist. Change-gated but
   * not interval-gated: rewriting a mirror that has not moved is pure waste, but a mirror that
   * has moved is worth keeping however recently the last write happened.
   *
   * The **capture is synchronous and happens here**, before the caller destroys the tree,
   * because destroying it invalidates it and a later capture would be refused. Only the encode
   * and the write are deferred: they are up to ten megabytes of work, and project switching
   * should not wait for them. Deferring is safe only because a capture is a copy rather than a
   * view of the tree.
   *
   * The returned promise never rejects. The caller is expected to keep it so it can be drained
   * at shutdown, not to await it here.
   */
  public snapshotOnClose(): Promise<void> {
    const store = this.env.treeSnapshots;
    if (store === undefined) return Promise.resolve();

    const generation = this.projectTree.changeGeneration;
    if (generation === this.snapshotGeneration) return Promise.resolve();

    let snapshot;
    try {
      snapshot = this.projectTree.capture(parseSignedResourceId(this.rid).signature);
    } catch (e: unknown) {
      this.env.logger.warn(
        new Error(`failed to capture tree snapshot for project ${this.id} on close`, { cause: e }),
      );
      return Promise.resolve();
    }

    this.lastSnapshotAt = Date.now();

    // Queued behind any in-flight periodic write rather than racing it. Both would land
    // atomically, but the loser would be a wasted encode of the same mirror.
    const previous = this.snapshotInFlight ?? Promise.resolve();
    const write = previous.then(async () => {
      if (this.snapshotGeneration >= generation) return; // the in-flight write covered it
      if (await store.write(this.rid, snapshot)) this.snapshotGeneration = generation;
    });

    this.snapshotInFlight = write.finally(() => {
      this.snapshotInFlight = undefined;
    });
    return this.snapshotInFlight;
  }

  /** In-flight snapshot write, if any. Both triggers can fire close together (the close write
   *  lands while the loop is mid-write), and encoding ten megabytes twice for the same mirror
   *  is worth avoiding. */
  private snapshotInFlight: Promise<void> | undefined;

  /** Serializes writes, and skips one that the in-flight write has already made redundant. */
  private async writeSnapshot(store: TreeSnapshotStore, generation: number): Promise<void> {
    // A loop, not a single check: with three or more callers, re-checking only once would let
    // a waiter install its own promise over another's and clear the field while that write is
    // still running. Two callers is the most that can happen today, so this is a guard against
    // the next caller rather than a live fix.
    while (this.snapshotInFlight !== undefined) {
      await this.snapshotInFlight;
      if (this.snapshotGeneration >= generation) return;
    }

    this.snapshotInFlight = this.captureAndWrite(store, generation).finally(() => {
      this.snapshotInFlight = undefined;
    });
    await this.snapshotInFlight;
  }

  /** Captures and writes, never throwing: a snapshot is an optimisation and must not fail
   *  whatever triggered it. */
  private async captureAndWrite(store: TreeSnapshotStore, generation: number): Promise<void> {
    // Recorded before the attempt and regardless of its outcome, so a failing disk is retried
    // once per interval instead of on every pass of the maintenance loop.
    this.lastSnapshotAt = Date.now();
    try {
      // The root's signature is the session witness a later open compares against.
      const snapshot = this.projectTree.capture(parseSignedResourceId(this.rid).signature);

      // Only a real write advances the change gate. Marking the generation persisted after a
      // failed write would tell both triggers the tree is already on disk, so one transient
      // I/O error would cost the rest of the session, close write included.
      if (await store.write(this.rid, snapshot)) this.snapshotGeneration = generation;
    } catch (e: unknown) {
      this.env.logger.warn(
        new Error(`failed to capture tree snapshot for project ${this.id}`, { cause: e }),
      );
    }
  }

  /**
   * Brings the project tree up to the backend after a transaction of this project: a write that
   * has just committed, or a write refused because the stored data had changed since the tree
   * last saw it.
   *
   * What the transaction found or did is already on the backend when this runs, so a project
   * destroyed meanwhile (closed by its last holder, or deleted) must not turn it into a failure: a
   * caller told a write failed would retry it and apply it twice. `destroy` marks the project
   * destroyed before it terminates the tree, so a refresh failing on a terminated tree always
   * finds the mark set.
   */
  private async refreshAfterWrite(): Promise<void> {
    if (this.destroyed) return;
    try {
      await this.projectTree.refreshState();
    } catch (e: unknown) {
      if (this.destroyed) return;
      throw e;
    }
  }

  private async refreshLoop(): Promise<void> {
    let retryState: InfiniteRetryState | undefined;
    let gone = false;
    while (!this.destroyed) {
      try {
        await withProject(
          this.env.projectHelper,
          this.env.pl,
          this.rid,
          (prj) => {
            prj.doRefresh();
          },
          {
            name: "doRefresh",
            lockId: this.projectLockId,
            abortSignal: this.abortController.signal,
          },
        );
        await this.activeConfigs.getValue();
        await setTimeout(this.env.ops.projectRefreshInterval, undefined, {
          signal: this.abortController.signal,
        });

        await this.maybeWriteSnapshot();

        // Block computables housekeeping
        const overviewLight = await this.overviewLight.getValue();
        const existingBlocks = new Set(overviewLight.listOfBlocks);
        // Doing cleanup for deleted blocks
        for (const blockId of this.blockComputables.keys()) {
          if (!existingBlocks.has(blockId)) {
            const computables = this.blockComputables.get(blockId);
            if (computables !== undefined && computables !== null) resetBlockState(computables);
            this.blockComputables.set(blockId, null);
          }
        }
        retryState = undefined;
      } catch (error: unknown) {
        // If we're destroyed, exit gracefully regardless of error type
        if (this.destroyed) break;

        if (isNotFoundError(error)) {
          this.env.logger.warn(
            "project refresh routine terminated, because project was externally deleted",
          );
          gone = true;
          break;
        } else if (isTimeoutOrCancelError(error)) {
          // Timeout during normal operation, continue the loop
        } else {
          retryState = retryState
            ? nextInfiniteRetryState(retryState)
            : createInfiniteRetryState({
                type: "exponentialWithMaxDelayBackoff",
                initialDelay: 1000,
                maxDelay: 60_000,
                backoffMultiplier: 2,
                jitter: 0,
              });
          this.env.logger.error(
            new Error(`[refreshLoop] unexpected exception, retrying in ${retryState.nextDelay}ms`, {
              cause: error,
            }),
          );
          try {
            await setTimeout(retryState.nextDelay, undefined, {
              signal: this.abortController.signal,
            });
          } catch {
            // Aborted during retry delay, will exit via while condition or destroyed check
            break;
          }
        }
      }
    }
    if (gone) this.onGone?.(this);
  }

  /**
   * Adds new block to the project.
   *
   * @param blockLabel block label / title visible to the user
   * @param blockPackSpec object describing the "block type", read more in the type docs
   * @param before id of the block to insert new block before
   * @param blockId internal id to be assigned for the block, this arg can be omitted
   *                 then, randomly generated UUID will be assigned automatically
   * @param ops see {@link AddBlockOps}
   *
   * @return returns newly created block id
   * @throws ModelAPIVersionMismatchError when `ops.requireModelAPIVersion` differs from the
   *   block's model API version; nothing is created
   * @throws BlockInitParamsRejectedError when the block does not accept `ops.init.params`;
   *   nothing is created
   * */
  public async addBlock(
    blockLabel: string,
    blockPackSpec: BlockPackSpecAny,
    before?: string,
    author: AuthorMarker | undefined = undefined,
    blockId: string = randomUUID(),
    ops: AddBlockOps = {},
  ): Promise<string> {
    const preparedBp = await this.env.bpPreparer.prepare(blockPackSpec);
    const blockCfg = extractConfig(preparedBp.config);

    requireModelAPIVersion(blockId, blockCfg, ops.requireModelAPIVersion);
    this.env.runtimeCapabilities.throwIfIncompatible(blockCfg.featureFlags);
    throwIfMissingServerCapabilities(this.env.pl, preparedBp.requiredCapabilities);

    // The block's own model turns the params into its initial storage, and may decline them.
    // Asked before the template is cached and before the transaction, so a refusal changes
    // nothing on the backend.
    let initialStorage: string | undefined;
    if (ops.init !== undefined) {
      const model = requireBlockParamsModel(this.env.projectHelper, blockId, blockCfg);
      if (!model.createsFromParams)
        throw new BlockInitParamsRejectedError(
          "this version of the block was built before blocks could be created from " +
            "initialization params; use a newer version of the block",
        );
      const storage = model.initialStorage(
        ops.init.params,
        new Map(Object.entries(ops.init.blockIds ?? {})),
      );
      if (storage.error !== undefined)
        throw new BlockInitParamsRejectedError(storage.error.message);
      initialStorage = storage.value;
    }

    // Pre-materialize template via cache (separate transaction(s))
    const cachedBp = await cacheBlockPackTemplate(this.env.pl, preparedBp, {
      preparer: this.env.bpPreparer,
      signer: this.env.signer,
      logger: this.env.logger,
    });

    // Build NewBlockSpec based on model API version
    const newBlockSpec =
      blockCfg.modelAPIVersion === BLOCK_STORAGE_FACADE_VERSION
        ? { storageMode: "fromModel" as const, blockPack: cachedBp, initialStorage }
        : {
            storageMode: "legacy" as const,
            blockPack: cachedBp,
            legacyState: canonicalize({
              args: blockCfg.initialArgs,
              uiState: blockCfg.initialUiState,
            })!,
          };

    await withProjectAuthored(
      this.env.projectHelper,
      this.env.pl,
      this.rid,
      author,
      (mut) => {
        return mut.addBlock(
          {
            id: blockId,
            label: blockLabel,
            renderingMode: blockCfg.renderingMode,
          },
          newBlockSpec,
          before,
        );
      },
      {
        retryOptions: {
          ...DefaultRetryOptions,
          backoffMultiplier: DefaultRetryOptions.backoffMultiplier * 1.1,
        },
        name: "addBlock",
        lockId: this.projectLockId,
      },
    );

    await this.refreshAfterWrite();

    return blockId;
  }

  /**
   * Duplicates an existing block by copying all its fields and state.
   * This method works at the mutator level for efficient block copying.
   *
   * @param originalBlockId id of the block to duplicate
   * @param before id of the block to insert new block before
   * @param author author marker for the duplication operation
   * @param newBlockId internal id to be assigned for the duplicated block,
   *                   if omitted, a randomly generated UUID will be assigned
   *
   * @return returns newly created block id
   * */
  public async duplicateBlock(
    originalBlockId: string,
    before?: string,
    author: AuthorMarker | undefined = undefined,
    newBlockId: string = randomUUID(),
  ): Promise<string> {
    await withProjectAuthored(
      this.env.projectHelper,
      this.env.pl,
      this.rid,
      author,
      (mut) => mut.duplicateBlock(originalBlockId, newBlockId, before),
      { name: "duplicateBlock", lockId: this.projectLockId },
    );
    await this.refreshAfterWrite();

    return newBlockId;
  }

  /**
   * Update block to new block pack, optionally resetting args and ui state to
   * initial values
   *
   * @throws ModelAPIVersionMismatchError when `ops.requireModelAPIVersion` differs from the
   *   model API version of the new block pack; nothing is changed
   * */
  public async updateBlockPack(
    blockId: string,
    blockPackSpec: BlockPackSpecAny,
    resetArgs: boolean = false,
    author?: AuthorMarker,
    ops: UpdateBlockPackOps = {},
  ): Promise<void> {
    const preparedBp = await this.env.bpPreparer.prepare(blockPackSpec);
    const blockCfg = extractConfig(preparedBp.config);

    requireModelAPIVersion(blockId, blockCfg, ops.requireModelAPIVersion);
    this.env.runtimeCapabilities.throwIfIncompatible(blockCfg.featureFlags);
    throwIfMissingServerCapabilities(this.env.pl, preparedBp.requiredCapabilities);

    // Pre-materialize template via cache (separate transaction(s))
    const cachedBp = await cacheBlockPackTemplate(this.env.pl, preparedBp, {
      preparer: this.env.bpPreparer,
      signer: this.env.signer,
      logger: this.env.logger,
    });

    // resetState signals to mutator to reset storage
    // For v2+ blocks: mutator gets initial storage directly via getInitialStorageInVM
    // For v1 blocks: we pass the legacy state format
    const resetState = resetArgs
      ? {
          state:
            blockCfg.modelAPIVersion === 1
              ? { args: blockCfg.initialArgs, uiState: blockCfg.initialUiState }
              : {},
        }
      : undefined;
    await withProjectAuthored(
      this.env.projectHelper,
      this.env.pl,
      this.rid,
      author,
      (mut) => mut.migrateBlockPack(blockId, cachedBp, resetState),
      { name: "updateBlockPack", lockId: this.projectLockId },
    );
    await this.refreshAfterWrite();
  }

  /** Deletes a block with all associated data. */
  public async deleteBlock(blockId: string, author?: AuthorMarker): Promise<void> {
    await withProjectAuthored(
      this.env.projectHelper,
      this.env.pl,
      this.rid,
      author,
      (mut) => mut.deleteBlock(blockId),
      { name: "deleteBlock", lockId: this.projectLockId },
    );
    this.navigationStates.deleteBlock(blockId);
    await this.refreshAfterWrite();
  }

  /**
   * Updates block order according to the given array of block ids.
   *
   * Provided array must contain exactly the same set of ids current project cosists of,
   * an error will be thrown instead.
   */
  public async reorderBlocks(blocks: string[], author?: AuthorMarker): Promise<void> {
    await withProjectAuthored(
      this.env.projectHelper,
      this.env.pl,
      this.rid,
      author,
      (mut) => {
        const currentStructure = mut.structure;
        if (currentStructure.groups.length !== 1)
          throw new Error("Unexpected project structure, non-singular block group");
        const currentGroup = currentStructure.groups[0];
        if (currentGroup.blocks.length !== blocks.length)
          throw new Error(`Length mismatch: ${currentGroup.blocks.length} !== ${blocks.length}`);
        if (new Set<string>(blocks).size !== blocks.length) throw new Error(`Repeated block ids`);
        const newStructure: ProjectStructure = {
          groups: [
            {
              id: currentGroup.id,
              label: currentGroup.label,
              blocks: blocks.map((blockId) => {
                const block = currentGroup.blocks.find((b) => b.id === blockId);
                if (block === undefined) throw new Error(`Can't find block: ${blockId}`);
                return block;
              }),
            },
          ],
        };
        mut.updateStructure(newStructure);
      },
      { name: "reorderBlocks", lockId: this.projectLockId },
    );
    await this.refreshAfterWrite();
  }

  /**
   * Renders production part of the block starting all connected heavy computations.
   * Upstream blocks of the specified block will be started automatically if in
   * stale state.
   *
   * @returns the ids of the blocks whose production was started, in project order; empty when
   *   the block and the blocks above it were up to date and nothing was started
   * */
  public async runBlock(blockId: string): Promise<BlockId[]> {
    const started = await withProject(
      this.env.projectHelper,
      this.env.pl,
      this.rid,
      (mut) => [...mut.renderProduction([blockId], true)].map(asBlockId),
      { name: "runBlock", lockId: this.projectLockId },
    );
    await this.refreshAfterWrite();
    return started;
  }

  /**
   * Stops the block if it is running by destroying its production state. All
   * its downstreams will also be destroyed or moved to limbo if already
   * calculated.
   * */
  public async stopBlock(blockId: string): Promise<void> {
    await withProject(
      this.env.projectHelper,
      this.env.pl,
      this.rid,
      (mut) => mut.stopProduction(blockId),
      { name: "stopBlock", lockId: this.projectLockId },
    );
    await this.refreshAfterWrite();
  }

  /**
   * @deprecated Use mutateBlockStorage() for V3 blocks.
   * Sets block args, and changes whole project state accordingly.
   * Along with setting arguments one can specify author marker, that will be
   * transactionally associated with the block, to facilitate conflict resolution
   * in collaborative editing scenario.
   * */
  public async setBlockArgs(blockId: string, args: unknown, author?: AuthorMarker) {
    await withProjectAuthored(
      this.env.projectHelper,
      this.env.pl,
      this.rid,
      author,
      (mut) => {
        const state = mut.mergeBlockState(blockId, { args });
        mut.setStates([{ modelAPIVersion: 1, blockId, state }]);
      },
      { name: "setBlockArgs", lockId: this.projectLockId },
    );
    await this.refreshAfterWrite();
  }

  /**
   * @deprecated Use mutateBlockStorage() for V3 blocks.
   * Sets ui block state associated with the block.
   * Along with setting arguments one can specify author marker, that will be
   * transactionally associated with the block, to facilitate conflict resolution
   * in collaborative editing scenario.
   * */
  public async setUiState(blockId: string, uiState: unknown, author?: AuthorMarker) {
    await withProjectAuthored(
      this.env.projectHelper,
      this.env.pl,
      this.rid,
      author,
      (mut) => {
        const state = mut.mergeBlockState(blockId, { uiState });
        mut.setStates([{ modelAPIVersion: 1, blockId, state }]);
      },
      { name: "setUiState", lockId: this.projectLockId },
    );
    await this.refreshAfterWrite();
  }

  /**
   * @deprecated Use mutateBlockStorage() for V3 blocks.
   * Sets block args and ui state, and changes the whole project state accordingly.
   * Along with setting arguments one can specify author marker, that will be
   * transactionally associated with the block, to facilitate conflict resolution
   * in collaborative editing scenario.
   * */
  public async setBlockArgsAndUiState(
    blockId: string,
    args: unknown, // keep for v1/v2 compatibility
    uiState: unknown, // keep for v1/v2 compatibility
    author?: AuthorMarker,
  ) {
    // Normalize to unified state format { args, uiState } for v1/v2 blocks
    const state = { args, uiState };
    await withProjectAuthored(
      this.env.projectHelper,
      this.env.pl,
      this.rid,
      author,
      (mut) => {
        mut.setStates([{ modelAPIVersion: 1, blockId, state }]);
      },
      { name: "setBlockArgsAndUiState", lockId: this.projectLockId },
    );
    await this.refreshAfterWrite();
  }

  /**
   * Sets navigation state.
   * */
  //
  public async setNavigationState(blockId: string, state: NavigationState): Promise<void> {
    this.navigationStates.setState(blockId, state);
  }

  /**
   * Mutates block storage for Model API v3 blocks.
   * Applies a storage operation (e.g., 'update-data') which triggers
   * args derivation (args(data) and prerunArgs(data)).
   * The derived args are stored atomically with the data.
   *
   * @param blockId - The block ID
   * @param payload - Storage mutation payload with operation and value
   * @param author - Optional author marker for collaborative editing
   */
  public async mutateBlockStorage(
    blockId: string,
    payload: { operation: string; value: unknown },
    author?: AuthorMarker,
  ) {
    await withProjectAuthored(
      this.env.projectHelper,
      this.env.pl,
      this.rid,
      author,
      (mut) => mut.setStates([{ modelAPIVersion: 2, blockId, payload }]),
      { name: "mutateBlockStorage", lockId: this.projectLockId },
    );
    await this.refreshAfterWrite();
  }

  /**
   * Reads the block's initialization params as its own model projects them from the current
   * storage, with the kind the block declares: the entry a template export writes for this block.
   * Passing the result as {@link AddBlockOps.init} to {@link addBlock} with the same block pack
   * recreates the block's configuration. Read from the project tree; nothing is written.
   *
   * @returns `kind` is undefined for a block that declares none; `params` is undefined when the
   *   block has no storage yet
   * @throws when the project has no such block, or the block's model fails to project its params
   */
  public async getBlockInitializationParams(
    blockId: BlockId,
  ): Promise<{ kind: BlockKindReference | undefined; params: unknown }> {
    const { config, kind, storageJson } = await this.readBlock(blockId);
    if (storageJson === undefined) return { kind, params: undefined };
    const derived = this.env.projectHelper.deriveTemplateParamsFromStorage(config, storageJson);
    if (derived.error !== undefined)
      throw new Error(
        `Block ${blockId} failed to derive its initialization params: ${derived.error.message}`,
      );
    return { kind, params: derived.value };
  }

  /**
   * Puts new params of the block's kind onto its live data and writes the result as the block's
   * data, which re-derives its args. A block whose model declares `applyParams` puts them on
   * itself; for any other block the data its model builds from the new params is merged into the
   * current data, so what the params do not drive (view state) stays. The new data must give the
   * new params back.
   *
   * The block's model runs outside the write transaction, on the block as the project tree holds
   * it; the write happens only while the stored data is still at the version the new data was
   * computed for. What that check lets through, and why the block pack needs none, is told at
   * `setBlockParams` of `model/set_block_params.ts`. After a `data-version-changed` refusal the
   * project tree is refreshed, so a retry reads the new data.
   *
   * @returns written, or unchanged when the new data equals the current data (nothing is written
   *   then); or refused with a code and a message, nothing written
   * @throws when the project has no such block; an error `params.update` or `ops.check` throws
   * @throws {ModelAPIVersionMismatchError} when the block is not on BlockModelV3
   */
  public async setBlockParams(
    blockId: BlockId,
    params: NewBlockParams,
    ops: SetBlockParamsOps = {},
  ): Promise<SetBlockParamsResult> {
    const { config, storageJson } = await this.readBlock(blockId);
    const result = await putParamsOntoBlock({
      blockId,
      model: requireBlockParamsModel(this.env.projectHelper, blockId, config),
      stored: storedBlockData(storageJson),
      params,
      check: ops.check,
      transact: (fn) =>
        withProjectAuthored(
          this.env.projectHelper,
          this.env.pl,
          this.rid,
          ops.author,
          (mut) =>
            fn({
              dataVersion: mut.getBlockDataVersion(blockId),
              write: (value) =>
                mut.setStates([
                  {
                    modelAPIVersion: BLOCK_STORAGE_FACADE_VERSION,
                    blockId,
                    payload: { operation: "update-block-data", value },
                  },
                ]),
            }),
          { name: "setBlockParams", lockId: this.projectLockId },
        ),
    });
    const wrote = result.kind === "written" && !result.unchanged;
    const stale = result.kind === "refused" && result.code === "data-version-changed";
    if (wrote || stale) await this.refreshAfterWrite();
    return result;
  }

  /**
   * The model of the block's current pack, the kind it declares and its storage as JSON text, as
   * the project tree holds them. Nothing is run or written.
   *
   * @throws when the project has no such block
   */
  private async readBlock(blockId: BlockId): Promise<{
    config: BlockConfig;
    kind: BlockKindReference | undefined;
    storageJson: string | undefined;
  }> {
    const entry = this.projectTree.entry();
    const block = await Computable.make((c) => {
      const prj = c.accessor(entry).node();
      // Checked first: reading the fields of a block the project does not have fails.
      const structure = notEmpty(prj.getKeyValueAsJson<ProjectStructure>(ProjectStructureKey));
      if (![...allBlocks(structure)].some((b) => b.id === blockId)) return undefined;
      const bp = getBlockPackInfo(prj, blockId);
      if (bp === undefined) return undefined;
      return {
        config: bp.cfg,
        kind: bp.info.config.kind,
        storageJson: constructBlockContextArgsOnly(entry, blockId).blockStorage(c),
      };
    }).getValue();
    if (block === undefined) throw new Error(`No such block: ${blockId}`);
    return block;
  }

  /** Update block settings */
  public async setBlockSettings(blockId: string, newValue: BlockSettings) {
    await withProjectAuthored(
      this.env.projectHelper,
      this.env.pl,
      this.rid,
      undefined,
      (mut) => {
        mut.setBlockSettings(blockId, newValue);
      },
      { name: "setBlockSettings" },
    );
    await this.refreshAfterWrite();
  }

  /**
   * Sets raw block storage content directly.
   * This bypasses all normalization and VM transformations.
   *
   * @param blockId The block to set storage for
   * @param rawStorageJson Raw storage as JSON string
   */
  public async setBlockStorageRaw(blockId: string, rawStorageJson: string): Promise<void> {
    await withProjectAuthored(
      this.env.projectHelper,
      this.env.pl,
      this.rid,
      undefined,
      (mut) => {
        mut.setBlockStorageRaw(blockId, rawStorageJson);
      },
      { name: "setBlockStorageRaw" },
    );
    await this.refreshAfterWrite();
  }

  /** Resets arguments and ui state of the block to initial state */
  public async resetBlockArgsAndUiState(blockId: string, author?: AuthorMarker): Promise<void> {
    await this.env.pl.withWriteTx("BlockInputsReset", async (tx) => {
      // reading default arg values from block pack
      const bpHolderRid = ensureSignedResourceIdNotNull(
        (await tx.getField(field(this.rid, projectFieldName(blockId, "blockPack")))).value,
      );
      const bpRid = ensureSignedResourceIdNotNull(
        (await tx.getField(field(bpHolderRid, Pl.HolderRefField))).value,
      );
      const bpData = await tx.getResourceData(bpRid, false);
      const config = extractConfig(cachedDeserialize<BlockPackInfo>(notEmpty(bpData.data)).config);

      await withProjectAuthored(
        this.env.projectHelper,
        tx,
        this.rid,
        author,
        (prj) => {
          if (config.modelAPIVersion === BLOCK_STORAGE_FACADE_VERSION) {
            // V2+: Reset to initial storage via VM
            prj.resetToInitialStorage(blockId);
          } else {
            // V1: Use legacy state format
            const initialState = { args: config.initialArgs, uiState: config.initialUiState };
            prj.setStates([{ modelAPIVersion: 1, blockId, state: initialState }]);
          }
        },
        { name: "resetBlockArgsAndUiState", lockId: this.projectLockId },
      );
      await tx.commit();
    });
    await this.refreshAfterWrite();
  }

  private getBlockComputables(blockId: string): BlockStateComputables {
    const cached = this.blockComputables.get(blockId);
    if (cached === null) throw new Error(`Block ${blockId} is deleted`);
    if (cached === undefined) {
      // state consists of inputs (args + ui state) and outputs
      const outputs = blockOutputs(this.projectTree.entry(), blockId, this.env);
      const dependencies = blockDependencies(this.projectTree.entry(), blockId, this.env);
      const dependents = blockDependents(this.projectTree.entry(), blockId, this.env);
      const fullState = Computable.make(
        (ctx) => {
          // Links are computed only for a block whose UI reads them.
          const linked = readsColumnLinks(ctx.accessor(this.projectTree.entry()).node(), blockId);
          return {
            parameters: getBlockParameters(this.projectTree.entry(), blockId, ctx),
            outputs,
            navigationState: this.navigationStates.getState(blockId),
            overview: this.overview,
            dependencies: linked ? dependencies : undefined,
            dependents: linked ? dependents : undefined,
          };
        },
        {
          postprocessValue: (v) => {
            const blockOverview = v.overview?.blocks?.find((b) => b.id == blockId);
            const sdkVersion = blockOverview?.sdkVersion;
            const toString = sdkVersion && shouldStillUseStringErrors(sdkVersion);
            const newOutputs =
              toString && v.outputs !== undefined ? convertErrorsToStrings(v.outputs) : v.outputs;

            return {
              ...v.parameters,
              outputs: newOutputs,
              navigationState: v.navigationState,
              // The block state already nests the overview, so labelling by its titles adds
              // nothing to watch.
              columnLinks: labelBlockColumnLinks({ ...v, blockId }, v.overview?.blocks ?? []),
            } as BlockStateInternalV3;
          },
        },
      );

      const computables: BlockStateComputables = {
        fullState: fullState.withPreCalculatedValueTree(),
        readiness: blockReadiness(this.projectTree.entry(), asBlockId(blockId), this.env),
        dependencies,
        dependents,
      };

      this.blockComputables.set(blockId, computables);

      return computables;
    }
    return cached;
  }

  /**
   * Returns a computable, that can be used to retrieve and watch full block state,
   * including outputs, arguments, ui state.
   * */
  /**
   * Reads the block action context tree of a block render (see readBlockActionContextTree): current state, not
   * watched. Undefined when the block has no action context.
   */
  public async getBlockActionContext(
    blockId: string,
    mode: BlockActionContextMode = "prod",
  ): Promise<BlockActionContextNode | undefined> {
    return await readBlockActionContextTree(this.env.pl, this.rid, blockId, mode);
  }

  /**
   * Starts watching the live status of a block render, and returns the folded summary.
   *
   * One watch per block and mode: calling it again while a watch is open returns the same
   * computable. The watch owns a synchronized tree, so the caller must call
   * {@link unwatchBlockStatus} once it stops showing the status; {@link destroy} terminates
   * whatever is left.
   *
   * The summary survives a re-run of the block: a new render gets a new status context, and the
   * watch re-seeds itself onto it.
   */
  public async watchBlockStatus(
    blockId: string,
    mode: BlockActionContextMode = "prod",
  ): Promise<Computable<BlockStatusSummary>> {
    return (await this.retainBlockStatusWatch(blockId, mode)).summary;
  }

  /**
   * Starts watching the action-context tree of a block render, context by context. Takes the same
   * hold as {@link watchBlockStatus}, released by {@link unwatchBlockStatus}, and shares its
   * synchronized tree.
   */
  public async watchBlockStatusTree(
    blockId: string,
    mode: BlockActionContextMode = "prod",
  ): Promise<Computable<BlockStatusTree>> {
    return (await this.retainBlockStatusWatch(blockId, mode)).tree;
  }

  /**
   * Sets which contexts of {@link watchBlockStatusTree} show their children. A no-op while nobody
   * watches the block: the expansion lives with the watch.
   */
  public async setBlockStatusTreeExpanded(
    blockId: string,
    contextIds: readonly string[],
    mode: BlockActionContextMode = "prod",
  ): Promise<void> {
    const pending = this.blockStatusWatches.get(blockStatusKey(blockId, mode));
    if (pending === undefined) return;
    (await pending).setExpanded(contextIds);
  }

  private async retainBlockStatusWatch(
    blockId: string,
    mode: BlockActionContextMode,
  ): Promise<BlockStatusWatch> {
    if (this.destroyed)
      throw new Error(`cannot watch the status of ${blockId}: the project is closed`);

    const key = blockStatusKey(blockId, mode);
    const existing = this.blockStatusWatches.get(key);
    if (existing !== undefined) {
      const watch = await existing;
      watch.retain();
      return watch;
    }

    const started = BlockStatusWatch.start({
      env: this.env,
      projectRid: this.rid,
      blockId,
      mode,
      projectGeneration: () => (this.destroyed ? -1 : this.projectTree.changeGeneration),
    });
    this.blockStatusWatches.set(key, started);
    // A failed start must not leave a rejected promise in the map for every later caller. Only
    // this start's own entry is dropped: by the time a late rejection lands, the key may already
    // hold a newer, live watch.
    started.catch(() => {
      if (this.blockStatusWatches.get(key) === started) this.blockStatusWatches.delete(key);
    });
    return await started;
  }

  /**
   * Releases one hold taken by {@link watchBlockStatus}. The tree is terminated when the last
   * holder lets go, so two callers watching one block do not cut each other off.
   */
  public async unwatchBlockStatus(
    blockId: string,
    mode: BlockActionContextMode = "prod",
  ): Promise<void> {
    const key = blockStatusKey(blockId, mode);
    const pending = this.blockStatusWatches.get(key);
    if (pending === undefined) return;

    let watch: BlockStatusWatch;
    try {
      watch = await pending;
    } catch {
      // The start failed; its own catch handler drops the entry. Nothing to release, and a
      // caller letting go must not see that failure again.
      return;
    }

    if (await watch.release()) {
      if (this.blockStatusWatches.get(key) === pending) this.blockStatusWatches.delete(key);
    }
  }

  private async terminateBlockStatusWatches(): Promise<void> {
    const watches = [...this.blockStatusWatches.values()];
    this.blockStatusWatches.clear();
    await Promise.all(
      watches.map(async (watch) => {
        try {
          await (await watch).terminate();
        } catch (e: unknown) {
          // A watch whose start rejected has nothing to terminate; anything else is logged.
          this.env.logger.warn(new Error("block status watch termination failed", { cause: e }));
        }
      }),
    );
  }

  public getBlockState(blockId: string): Computable<BlockStateInternalV3> {
    return this.getBlockComputables(blockId).fullState;
  }

  /**
   * Returns a computable of what keeps the block from running or from being staged: the issues
   * its model finds in its current data and the references to blocks it cannot read from (see
   * {@link BlockReadiness}). The block's model runs when the value is asked for, not before, and
   * again only after the project changed. `undefined` for a block not on model API version 2.
   */
  public getBlockReadiness(blockId: BlockId): Computable<BlockReadiness | undefined> {
    return this.getBlockComputables(blockId).readiness;
  }

  /**
   * Returns a computable of the project's result-pool columns, specs and refs with no data: as the
   * block `query.viewAs` sees them (the block and the blocks above it), or as the last block sees
   * them, which is every block's, and filtered by the selectors a block model passes to
   * `ColumnsCollection.filter`. Nothing is computed before the value is asked for, and the
   * computable is not kept by the project: each call makes a new one.
   */
  public getPoolColumns(query: PoolColumnsQuery = {}): Computable<PoolColumns> {
    return poolColumns(this.projectTree.entry(), query, this.env);
  }

  /**
   * Returns a computable of the result-pool columns `ids` stand for, in their order, as the block
   * `viewAs` sees the pool (default: every block's); `undefined` for an id that is no column of
   * it. Each id is looked up directly, so it finds a column {@link getPoolColumns} leaves out for
   * having the same spec as another (see {@link poolColumnsById}). Not kept by the project.
   */
  public getPoolColumnsById(
    ids: readonly ColumnUniversalId[],
    viewAs?: BlockId,
  ): Computable<(PoolColumn | undefined)[]> {
    return poolColumnsById(this.projectTree.entry(), ids, viewAs);
  }

  /**
   * Returns a computable of a PFrame over result-pool columns of the project, by their ids (see
   * {@link poolFrame}): what the values of a pool column are read from. A column that is unknown,
   * not ready, without data or failed, or whose id filters an axis, is refused, and nothing is
   * built. The frame is built when the value is asked for and released by the computable's
   * `resetState()`; the computable is not kept by the project, so its owner must reset it.
   */
  public createPoolFrame(ids: readonly ColumnUniversalId[]): Computable<PoolFrame> {
    return poolFrame(this.projectTree.entry(), ids, this.env);
  }

  /**
   * Returns a computable of a table over result-pool columns of the project, built by the PFrame
   * driver from `def`, whose columns are the ids {@link getPoolColumns} lists, discovered ones
   * included (see {@link poolTable}): the query of a rich id is built on the host. An unknown
   * column, or one whose data is missing or not ready, is refused, and nothing is built. The table is built when the value is asked for and released by the
   * computable's `resetState()`; the computable is not kept by the project, so its owner must
   * reset it.
   */
  public createPoolTable(def: PTableDefV2<ColumnUniversalId>): Computable<PoolTable> {
    return poolTable(this.projectTree.entry(), def, this.env);
  }

  /**
   * Returns a computable, that can be used to retrieve and watch path of the
   * folder containing frontend code.
   * */
  public getBlockFrontend(blockId: string): ComputableStableDefined<FrontendData> {
    const cached = this.blockFrontends.get(blockId);
    if (cached === undefined) {
      const fd = frontendData(
        this.projectTree.entry(),
        blockId,
        this.env,
      ).withPreCalculatedValueTree();
      this.blockFrontends.set(blockId, fd);
      return fd;
    }
    return cached;
  }

  /** Called by middle layer on close */
  public async destroy(): Promise<void> {
    // terminating the project service loop
    this.abortController.abort();
    try {
      await this.refreshLoopResult;
    } catch (e: unknown) {
      // Error was already logged in the constructor's catch handler, but log again for context
      this.env.logger.warn(
        new Error("Refresh loop had terminated with error before destroy", { cause: e }),
      );
    }

    // terminating the status trees before the project tree: they are seeded from it
    await this.terminateBlockStatusWatches();

    // terminating the synchronized project tree
    try {
      await this.projectTree.terminate();
    } catch (e: unknown) {
      // TODO: SynchronizedTreeState.terminate() can throw if mainLoop had an error before termination
      // Log error but continue cleanup - we must clean up remaining resources
      this.env.logger.warn(new Error("Project tree termination failed", { cause: e }));
    }

    // the following will deregister all external resource holders, like
    // downloaded files, running uploads and alike
    this.overview.resetState();
    this.blockFrontends.forEach((c) => c.resetState());
    this.blockComputables.forEach((c) => {
      if (c !== null) resetBlockState(c);
    });
    this.activeConfigs.resetState();
  }

  /** @deprecated */
  public async destroyAndAwaitTermination(): Promise<void> {
    await this.destroy();
  }

  public dumpState(): ExtendedResourceData[] {
    return this.projectTree.dumpState();
  }

  public static async init(
    env: MiddleLayerEnvironment,
    id: ProjectId,
    rid: SignedResourceId,
    onGone?: (project: Project) => void,
  ): Promise<Project> {
    // Applying migrations to the project resource, if needed
    await applyProjectMigrations(env.pl, rid);

    // Doing a no-op mutation to apply all migration and schema fixes
    await withProject(env.projectHelper, env.pl, rid, (_) => {}, { name: "init" });

    // Loading project tree, warm from a persisted mirror when one is usable
    const { tree: projectTree, restored } = await loadProjectTree(env, rid);

    if (env.ops.debugOps.dumpInitialTreeState) {
      const state = projectTree.dumpState();
      state.sort((a, b) => (b.data?.byteLength ?? 0) - (a.data?.byteLength ?? 0));
      const stats = treeDumpStats(state);
      await fs.writeFile(`${resourceIdToString(rid)}.json`, stringifyForDump(state));
      await fs.writeFile(`${resourceIdToString(rid)}.stats.json`, stringifyForDump(stats));
    }

    return new Project(env, id, rid, projectTree, restored, onGone);
  }
}

/**
 * Opens the project tree, seeded from a persisted mirror when there is a usable one.
 *
 * Carries the fail-safe: if the restored tree fails its first refresh on authentication,
 * permission or an inconsistency, the snapshot is deleted and the open is retried cold. Once,
 * and only for that first refresh, so a genuinely dead session still surfaces as itself rather
 * than being masked as a slow open.
 *
 * The fail-safe is what bounds every case the cache key does not cover: a rotated master
 * secret, a revoked grant, a snapshot valid in itself but no longer matching what the backend
 * will serve. Without it, an explicit-root tree propagates the refresh failure rather than
 * healing, so the project would fail to open on every attempt until someone deleted the cache
 * directory by hand.
 */
async function loadProjectTree(
  env: MiddleLayerEnvironment,
  rid: SignedResourceId,
): Promise<{ tree: SynchronizedTreeState; restored: boolean }> {
  const treeOps = {
    ...env.ops.defaultTreeOptions,
    pruning: projectTreePruning(env.logger),
    fieldFilter: projectTreeFieldFilter(),
    traverseStopRules: projectTreeTraverseStopRules(),
  };
  const cold = async () => ({
    tree: await SynchronizedTreeState.init(env.pl, rid, treeOps, env.logger),
    restored: false,
  });

  const store = env.treeSnapshots;
  if (store === undefined) return await cold();

  const snapshot = await store.read(rid);
  if (!snapshot.ok) {
    env.logger.info(`project tree opening cold, snapshot miss: ${snapshot.miss}`);
    return await cold();
  }

  try {
    const tree = await SynchronizedTreeState.init(
      env.pl,
      rid,
      { ...treeOps, restoreFrom: snapshot.tree },
      env.logger,
    );

    // Read from the tree rather than assumed: a snapshot can be handed over and still be
    // refused, in which case this open was cold and the file on disk does not describe the
    // tree we now hold.
    const restored = tree.wasRestoredFromSnapshot;
    if (restored) store.noteRestored();
    else env.logger.info("project tree opening cold: the snapshot was not applied");

    return { tree, restored };
  } catch (e: unknown) {
    // Retry cold on ANY failure of the warm open, not only on the classified ones. A cold open
    // is exactly what this code did before snapshots existed, so the retry cannot regress
    // anything, whereas rethrowing here leaves a project that fails to open on every attempt
    // until someone deletes the cache directory by hand: the snapshot stays on disk and the
    // next open restores it and fails the same way. That is the outcome this fail-safe exists
    // to prevent, and the error classes that can reach here are not a closed set.
    env.logger.warn(
      new Error("restored project tree failed its first refresh, opening cold", { cause: e }),
    );

    // Deleting is reserved for failures that implicate the snapshot itself. Anything else (a
    // timeout, a dropped connection) says nothing about the file, and throwing it away would
    // destroy a mirror that is still good, along with the evidence a later signature refresh
    // would repair.
    if (isSnapshotFailsafeError(e)) await store.discard(rid);

    return await cold();
  }
}

/** The failures that implicate the snapshot rather than the link or the session: a rotated
 *  master secret, a revoked grant, or state the tree cannot reconcile. Only these delete the
 *  file; every other failure still falls back to a cold open, it just keeps the file.
 *
 *  The cause chain is walked because a wrapper anywhere between the tree update and here would
 *  otherwise silently disarm the inconsistency arm. `isUnauthenticated` and `isPermissionDenied`
 *  do their own one-level unwrapping. */
export function isSnapshotFailsafeError(e: unknown): boolean {
  if (isUnauthenticated(e) || isPermissionDenied(e)) return true;
  for (let cause: unknown = e, depth = 0; cause !== undefined && depth < 8; depth++) {
    if (cause instanceof TreeStateUpdateError) return true;
    cause = (cause as { cause?: unknown } | null)?.cause;
  }
  return false;
}

/** Key of a status watch in {@link Project.blockStatusWatches}. */
function blockStatusKey(blockId: string, mode: BlockActionContextMode): string {
  return `${mode}:${blockId}`;
}

export function projectTreePruning(logger: MiLogger): PruningFunction {
  return (r: ExtendedResourceData): FieldData[] => {
    if (r.fields.length > 1000)
      logger.warn(
        `resource with excessive field count: type=${r.type.name} id=${r.id} fields=${r.fields.length}` +
          ` names=[${r.fields
            .slice(0, 10)
            .map((f) => f.name)
            .join(", ")}, ...]`,
      );
    if (r.type.name.startsWith("StreamWorkdir/")) return [];
    switch (r.type.name) {
      case "BlockPackCustom":
        return r.fields.filter((f) => f.name !== "template");
      case "UserProject":
        return r.fields.filter(
          (f) => !f.name.startsWith("__serviceTemplate") && !projectStatusFieldRegex.test(f.name),
        );
      case "Blob":
        return [];
      default:
        return r.fields;
    }
  };
}

/** ResourceTree analogue of projectTreePruning() used by modern backend path. */
export function projectTreeFieldFilter(): Filter {
  return treeFilter.not(
    treeFilter.or(
      // StreamWorkdir/* — pruned entirely
      treeFilter.resourceTypeMatch("^StreamWorkdir/"),
      // BlockPackCustom: drop `template`
      treeFilter.and(
        treeFilter.resourceTypeEq("BlockPackCustom"),
        treeFilter.fieldNameEq("template"),
      ),
      // UserProject: drop `__serviceTemplate*`
      treeFilter.and(
        treeFilter.resourceTypeEq("UserProject"),
        treeFilter.fieldNameMatch("^__serviceTemplate"),
      ),
      // UserProject: drop the status-context fields, see ProjectStatusFieldPattern
      treeFilter.and(
        treeFilter.resourceTypeEq("UserProject"),
        treeFilter.fieldNameMatch(ProjectStatusFieldPattern),
      ),
      // Blob — pruned entirely
      treeFilter.resourceTypeEq("Blob"),
    ),
  );
}

/** Stop rules for the project tree's ResourceTree walks: {@link TreeFinality}'s declared clauses,
 * which may stop before the predicate calls a resource final where an entry declares so. */
export function projectTreeTraverseStopRules(): Filter {
  return finalityStopRules(TreeFinality);
}

/** Whether the block's model declares that its UI reads the column links of the block state. */
function readsColumnLinks(prj: PlTreeNodeAccessor, blockId: string): boolean {
  const info = getBlockPackInfo(prj, blockId);
  return info !== undefined && checkBlockFlag(info.cfg.featureFlags, "supportsColumnLinks");
}

/** Returns true if sdk version of the block is old and we need to convert
 * ErrorLike errors to strings like it was.
 * We need it for keeping old blocks and new UI compatibility. */
function shouldStillUseStringErrors(sdkVersion: string): boolean {
  return !isVersionGreater(sdkVersion, "1.26.0");
}

/** Checks if sdk version is greater that a target version. */
function isVersionGreater(sdkVersion: string, targetVersion: string): boolean {
  const version = sdkVersion.split(".").map(Number);
  const target = targetVersion.split(".").map(Number);

  return (
    version[0] > target[0] ||
    (version[0] === target[0] && version[1] > target[1]) ||
    (version[0] === target[0] && version[1] === target[1] && version[2] > target[2])
  );
}

/** Converts ErrorLike errors to strings in the outputs like it was in old ML versions. */
function convertErrorsToStrings(
  outputs: Record<string, ComputableValueOrErrors<unknown>>,
): Record<string, ComputableValueOrErrors<unknown>> {
  const result: Record<string, ComputableValueOrErrors<unknown>> = {};
  for (const [key, val] of Object.entries(outputs)) {
    if (val.ok) {
      result[key] = val;
      continue;
    }

    result[key] = {
      ok: false,
      errors: val.errors.map((e) => {
        if (typeof e === "string") {
          return e;
        } else if (e.type == "PlError" && e.fullMessage !== undefined) {
          return e.fullMessage;
        }
        return e.message;
      }),
      moreErrors: val.moreErrors,
    };
  }

  return result;
}
