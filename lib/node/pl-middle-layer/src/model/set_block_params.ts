import { isDeepStrictEqual } from "node:util";
import { isPlainObject } from "@milaboratories/helpers";
import type {
  BlockParamsModel,
  StoredBlockData,
  StoredDataVersion,
  VersionedBlockData,
} from "./block_params_model";
import { mergeThreeWay } from "./params_merge";
import { forEachDifference } from "./value_paths";

/** The new params of a block: given whole, or computed from its current params. */
export type NewBlockParams =
  | { params: unknown }
  | {
      /**
       * Gives the whole new params from a copy of the current ones. An error it throws is the
       * caller's: it propagates, and nothing is written.
       */
      update: (current: unknown) => unknown;
    };

/** Why params were not put onto a block; each refusal writes nothing. */
export type BlockParamsRefusalCode =
  /** The block's model was built before blocks gave params. */
  | "gives-no-params"
  /** The block keeps no versioned data yet. */
  | "unversioned-data"
  /** The block keeps its data in the format of an early SDK release. */
  | "early-data-format"
  /** The model could not derive the current params from the current data. */
  | "params-not-derived"
  /** The model could not build data from the current params. */
  | "own-params-not-built"
  /** The data is at another version than the model builds: it waits for a migration. */
  | "data-awaits-migration"
  /** The kind rejects the new params (block without `applyParams`). */
  | "params-rejected"
  /** The current data is an object and the new data is not. */
  | "data-not-object"
  /** The new params change parts of the data that also hold changes the params do not describe. */
  | "merge-conflict"
  /** The merged data would not give the new params back. */
  | "merge-not-given-back"
  /** The block's `applyParams` refused the params or the data. */
  | "apply-failed"
  /** The model could not build data from the new params (block with `applyParams`). */
  | "params-not-built"
  /** The data `applyParams` built does not give the new params back. */
  | "apply-not-given-back"
  /** The model could not derive params from the new data. */
  | "new-params-not-derived"
  /** The stored data changed version between the read and the write. */
  | "data-version-changed";

/** A refusal to put params onto a block. Nothing was written. */
export type BlockParamsRefusal = {
  kind: "refused";
  code: BlockParamsRefusalCode;
  /** What was refused and why, naming the paths it is about. */
  message: string;
};

/** What putting params onto a block did. */
export type SetBlockParamsResult =
  | {
      kind: "written";
      /** The new data equals the current data: nothing was written. */
      unchanged: boolean;
    }
  | BlockParamsRefusal;

/** The block as one write transaction of the project sees it. */
export type BlockDataInTransaction = {
  /** The version of the block's data as stored now. */
  readonly dataVersion: StoredDataVersion;
  /** Writes `data` as the block's data, kept at its stored version. */
  write(data: unknown): void;
};

/** The arguments of {@link setBlockParams}. */
export type SetBlockParamsArgs = {
  blockId: string;
  /** The model of the block's current pack. */
  model: BlockParamsModel;
  /** The block's data as last read. */
  stored: StoredBlockData;
  params: NewBlockParams;
  /**
   * Runs on the current data and the new data before the new data is written. An error it throws
   * is the caller's: it propagates, and nothing is written.
   */
  check?: (current: unknown, next: unknown) => Promise<void>;
  /** Runs `fn` in one write transaction of the project. */
  transact: (
    fn: (block: BlockDataInTransaction) => SetBlockParamsResult,
  ) => Promise<SetBlockParamsResult>;
};

/**
 * Puts new params onto a block's live data and writes the result. The new data is computed from
 * `stored` outside any transaction ({@link paramsOntoData}); a value equal to the current data
 * is not written. The write happens in one transaction, and only when the stored data is still at
 * the version the new data was computed for: a block pack migration landing in between is refused
 * with `data-version-changed`. A change of the data at the same version in between is overwritten:
 * the last writer wins.
 *
 * The block pack needs no comparison in the transaction: a pack change that changes the data
 * model migrates the data, so its version changes, and the transaction re-derives the args from
 * the written data with the config of the pack it holds.
 */
export async function setBlockParams({
  blockId,
  model,
  stored,
  params,
  check,
  transact,
}: SetBlockParamsArgs): Promise<SetBlockParamsResult> {
  const computed = await paramsOntoData(model, blockId, stored, params);
  if (computed.kind === "refused") return computed;
  const next = computed.data;
  if (isDeepStrictEqual(stored.data, next.data)) return { kind: "written", unchanged: true };
  if (check !== undefined) await check(stored.data, next.data);

  return await transact((block) => {
    if (block.dataVersion !== next.dataVersion)
      return refuse(
        "data-version-changed",
        `The block's data moved from version ${next.dataVersion} to ${String(block.dataVersion)} ` +
          "while the params were put onto it.",
      );
    block.write(next.data);
    return { kind: "written", unchanged: false };
  });
}

/** The most paths a refusal message names. */
const MAX_NAMED_PATHS = 20;

/**
 * The data block `blockId` gets when `params` are put onto its data `stored`, or why it gets
 * none. A block whose model declares `applyParams` puts the new params `p1` onto its data
 * itself. For any other block the new data is a three-way merge ({@link mergeThreeWay}): base
 * `init(p0)` from the current params `p0 = templateParams(data)`, theirs `init(p1)` from the new
 * params, ours the current data. Either way the new data must give back the params `init(p1)`
 * gives: params put onto any data project back as they do onto the defaults; and data that is an
 * object must stay one. Nothing is written.
 */
export async function paramsOntoData(
  model: BlockParamsModel,
  blockId: string,
  stored: StoredBlockData,
  params: NewBlockParams,
): Promise<BlockParamsRefusal | { kind: "data"; data: VersionedBlockData }> {
  const { dataVersion, data: current } = stored;
  if (!model.givesParams)
    return refuse(
      "gives-no-params",
      `Block ${blockId} gives no params: this version of the block was built before blocks ` +
        "had them.",
    );
  if (dataVersion === undefined)
    return refuse(
      "unversioned-data",
      `Block ${blockId} keeps no versioned data yet, so its params cannot be merged into it.`,
    );
  if (typeof dataVersion !== "string")
    return refuse(
      "early-data-format",
      `Block ${blockId} keeps its data in the format of an early SDK release, so its params ` +
        "cannot be merged into it.",
    );

  const p0 = model.paramsOf({ dataVersion, data: current });
  if (p0.error !== undefined)
    return refuse(
      "params-not-derived",
      `The block's model could not derive its params from its data: ${p0.error.message}.`,
    );

  const p1 = "params" in params ? params.params : await params.update(structuredClone(p0.value));

  if (model.appliesParams) return appliedParams(model, current, dataVersion, p1);

  const base = model.dataOf(p0.value);
  if (base.error !== undefined)
    return refuse(
      "own-params-not-built",
      "The block's model cannot build its data from its own current params: " +
        `${base.error.message}.`,
    );
  if (base.value.dataVersion !== dataVersion)
    return refuse(
      "data-awaits-migration",
      `The block's data is at version ${dataVersion}; its model builds version ` +
        `${base.value.dataVersion}, so the data waits for a migration.`,
    );

  const theirs = model.dataOf(p1);
  if (theirs.error !== undefined)
    return refuse(
      "params-rejected",
      `The block does not accept these params: ${theirs.error.message}.`,
    );

  const { merged, conflicts } = mergeThreeWay(base.value.data, theirs.value.data, current);
  if (conflicts.length > 0)
    return refuse(
      "merge-conflict",
      "The new params change parts of the block's data that also hold changes the params do " +
        `not describe: ${named(conflicts)}.`,
    );

  // The merged data must give back what the new params alone give: otherwise the merge kept
  // something of the current data that overrides the new params.
  const next = { dataVersion, data: merged };
  const refused =
    staysObject(current, next) ??
    givesParamsBack(model, theirs.value, next, (paths) =>
      refuse(
        "merge-not-given-back",
        "The block's data merged with the new params would not give these params back; they " +
          `differ at ${named(paths)}.`,
      ),
    );
  if (refused !== undefined) return refused;

  return { kind: "data", data: next };
}

/**
 * The data a block that declares `applyParams` gets: `applyParams(current, p1)`, by the block's
 * own model, which refuses params the kind rejects and data waiting for a migration.
 * Refused too when the new data does not give back the params `init(p1)` gives.
 */
function appliedParams(
  model: BlockParamsModel,
  current: unknown,
  dataVersion: string,
  p1: unknown,
): BlockParamsRefusal | { kind: "data"; data: VersionedBlockData } {
  const next = model.applyParams({ dataVersion, data: current }, p1);
  if (next.error !== undefined)
    return refuse(
      "apply-failed",
      `The block's applyParams could not put these params onto its data: ${next.error.message}.`,
    );

  // A block that breaks the law would write data that does not say what was asked.
  const theirs = model.dataOf(p1);
  if (theirs.error !== undefined)
    return refuse(
      "params-not-built",
      `The block's model cannot build its data from these params: ${theirs.error.message}.`,
    );
  const refused =
    staysObject(current, next.value) ??
    givesParamsBack(model, theirs.value, next.value, (paths) =>
      refuse(
        "apply-not-given-back",
        "The block's applyParams does not give its params back: the data it builds from the " +
          `current data and these params gives other params than these, at ${named(paths)}.`,
      ),
    );
  if (refused !== undefined) return refused;

  return { kind: "data", data: next.value };
}

/**
 * Nothing when `current` is no object or `next`, the data the block's model built from the new
 * params, is one too; otherwise the refusal.
 */
function staysObject(current: unknown, next: VersionedBlockData): BlockParamsRefusal | undefined {
  if (!isPlainObject(current) || isPlainObject(next.data)) return undefined;
  return refuse(
    "data-not-object",
    "The block's model built data that is not an object from these params; the current data " +
      "is one.",
  );
}

/**
 * Nothing when `next` gives back the params `theirs` (the data of the new params alone) gives;
 * otherwise the refusal `differ` makes of the paths where they differ, or one naming why params
 * could not be derived.
 */
function givesParamsBack(
  model: BlockParamsModel,
  theirs: VersionedBlockData,
  next: VersionedBlockData,
  differ: (paths: string[]) => BlockParamsRefusal,
): BlockParamsRefusal | undefined {
  const wanted = model.paramsOf(theirs);
  const got = model.paramsOf(next);
  if (wanted.error !== undefined || got.error !== undefined)
    return refuse(
      "new-params-not-derived",
      "The block's model could not derive params from the new data: " +
        `${(wanted.error ?? got.error)?.message}.`,
    );
  const paths: string[] = [];
  forEachDifference(wanted.value, got.value, (path) => paths.push(path));
  return paths.length === 0 ? undefined : differ(paths);
}

function refuse(code: BlockParamsRefusalCode, message: string): BlockParamsRefusal {
  return { kind: "refused", code, message };
}

/** The first {@link MAX_NAMED_PATHS} of `paths`, and how many more there are. */
function named(paths: string[]): string {
  const shown = paths.slice(0, MAX_NAMED_PATHS).join(", ");
  return paths.length > MAX_NAMED_PATHS
    ? `${shown} and ${paths.length - MAX_NAMED_PATHS} more`
    : shown;
}
