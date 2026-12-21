import { ModelAPIVersionMismatchError } from "@milaboratories/pl-errors";
import type { BlockConfig, ResultOrError } from "@platforma-sdk/model";
import {
  BLOCK_STORAGE_FACADE_VERSION,
  BlockStorageFacadeCallbacks,
  createBlockStorage,
  isBlockStorage,
} from "@platforma-sdk/model";
import type { ProjectHelper } from "./project_helper";

/** A block's data with the version of the block's data model it is written in. */
export type VersionedBlockData = {
  dataVersion: string;
  data: unknown;
};

/**
 * The version of a block's data as stored: a string; a number in storage written by early SDK
 * releases; none for storage not in the block storage format (a block that has written none yet).
 */
export type StoredDataVersion = string | number | undefined;

/** A block's data and its version as stored. */
export type StoredBlockData = {
  dataVersion: StoredDataVersion;
  data: unknown;
};

/**
 * The data and data version of a block's storage given as JSON text, read without running the
 * block's model. Storage in another format is read as the data itself, with no version, as the
 * SDK reads it.
 */
export function storedBlockData(storageJson: string | undefined): StoredBlockData {
  if (storageJson === undefined) return { dataVersion: undefined, data: undefined };
  const storage: unknown = JSON.parse(storageJson);
  if (!isBlockStorage(storage)) return { dataVersion: undefined, data: storage };
  const version: unknown = storage.__dataVersion;
  return {
    dataVersion: typeof version === "string" || typeof version === "number" ? version : undefined,
    data: storage.__data,
  };
}

/**
 * What a block's model can do with its kind's params: which of the params callbacks it has. Only a
 * model on the storage facade (BlockModelV3) has any.
 */
export type BlockParamsCapabilities = {
  /**
   * Whether the model builds data from params and derives params from data. A model built before
   * blocks gave params has neither callback.
   */
  readonly givesParams: boolean;
  /** Whether a block of this model can be created from params. */
  readonly createsFromParams: boolean;
  /** Whether the model puts params onto live data itself (`applyParams`). */
  readonly appliesParams: boolean;
};

/**
 * What the model `config` can do with params, or `undefined` for a model not on the storage facade
 * (BlockModelV3), which has no params at all. The one place that reads the params callbacks of a
 * model; callers word their own refusals.
 */
export function blockParamsCapabilities(config: BlockConfig): BlockParamsCapabilities | undefined {
  if (config.modelAPIVersion !== BLOCK_STORAGE_FACADE_VERSION) return undefined;
  const callbacks = config.blockLifecycleCallbacks;
  const createsFromParams =
    callbacks[BlockStorageFacadeCallbacks.StorageInitialFromParams] !== undefined;
  return {
    givesParams:
      createsFromParams &&
      callbacks[BlockStorageFacadeCallbacks.InitializationParamsDerive] !== undefined,
    createsFromParams,
    appliesParams: callbacks[BlockStorageFacadeCallbacks.StorageApplyParams] !== undefined,
  };
}

/**
 * A block's model as functions between its kind's initialization params and its data: the data
 * model's `init(params)`, its inverse `templateParams(data)` and, when the block declares it,
 * `applyParams(data, params)`. Each runs the block's own model code in the VM, each call on its
 * own; no block is created and nothing is read from or written to the project. A call the model
 * has no callback for ({@link BlockParamsCapabilities}) answers with an error.
 */
export interface BlockParamsModel extends BlockParamsCapabilities {
  /**
   * `templateParams(data)`: the params the block's model derives from `data`. The data is not
   * migrated first (the SDK does not), so it should be in the version {@link dataOf} produces.
   */
  paramsOf(data: VersionedBlockData): ResultOrError<unknown>;

  /**
   * `init(params)`: the data the block's model builds from `params`, after the kind's parser has
   * accepted them, with the version of the data model it is in. References in `params` are taken
   * as they are: they name blocks of this project.
   */
  dataOf(params: unknown): ResultOrError<VersionedBlockData>;

  /**
   * The storage, as JSON text, a new block starts with when created from `params`: the kind's
   * parser checks them, the model points the ids `blockIds` maps (template entry id → block id)
   * at their blocks and builds the storage. An id the map does not name is left as it is.
   */
  initialStorage(params: unknown, blockIds: ReadonlyMap<string, string>): ResultOrError<string>;

  /**
   * `applyParams(data, params)`: `data` with `params` put onto it by the block's own model, after
   * the kind's parser has accepted them, with the version of the data model it is in. The model
   * refuses data at another version than its current one, the version {@link dataOf} produces.
   * A model that does not apply params ({@link appliesParams} false) answers with an error.
   */
  applyParams(data: VersionedBlockData, params: unknown): ResultOrError<VersionedBlockData>;
}

/** No template entries: live params already name the blocks of the project. */
const NO_BLOCK_IDS: ReadonlyMap<string, string> = new Map();

/**
 * The {@link BlockParamsModel} of block `blockId` with model `config`; throws where
 * {@link blockParamsModelOf} gives `undefined`.
 *
 * @throws {ModelAPIVersionMismatchError} when the block is not on BlockModelV3: such a model has
 *   no storage facade and no params
 */
export function requireBlockParamsModel(
  helper: ProjectHelper,
  blockId: string,
  config: BlockConfig,
): BlockParamsModel {
  const model = blockParamsModelOf(helper, config);
  if (model === undefined)
    throw new ModelAPIVersionMismatchError(
      blockId,
      BLOCK_STORAGE_FACADE_VERSION,
      config.modelAPIVersion,
    );
  return model;
}

/**
 * The {@link BlockParamsModel} of model `config`, or `undefined` for a model not on the storage
 * facade (BlockModelV3), which has no params at all.
 */
export function blockParamsModelOf(
  helper: ProjectHelper,
  config: BlockConfig,
): BlockParamsModel | undefined {
  const capabilities = blockParamsCapabilities(config);
  if (capabilities === undefined) return undefined;
  const initialStorage = (params: unknown, blockIds: ReadonlyMap<string, string>) =>
    helper.getInitialStorageFromParamsInVM(config, params, blockIds);
  return {
    ...capabilities,

    paramsOf: ({ dataVersion, data }) =>
      helper.deriveTemplateParamsFromStorage(
        config,
        JSON.stringify(createBlockStorage(data, dataVersion)),
      ),

    dataOf: (params) => {
      const storage = initialStorage(params, NO_BLOCK_IDS);
      if (storage.error !== undefined) return storage;
      return parseVersionedData(storage.value);
    },

    initialStorage,

    applyParams: ({ dataVersion, data }, params) => {
      const storage = helper.applyParamsInVM(
        config,
        JSON.stringify(createBlockStorage(data, dataVersion)),
        params,
      );
      if (storage.error !== undefined) return storage;
      return parseVersionedData(storage.value);
    },
  };
}

/** The data and its version out of a block storage the model built, as JSON text. */
function parseVersionedData(storageJson: string): ResultOrError<VersionedBlockData> {
  const storage: unknown = JSON.parse(storageJson);
  if (!isBlockStorage(storage) || typeof storage.__dataVersion !== "string")
    return { error: new Error("The block's model built its data in an unknown storage format") };
  return { value: { dataVersion: storage.__dataVersion, data: storage.__data } };
}
