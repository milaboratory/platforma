import type { BlockId } from "@milaboratories/pl-model-common";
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
 * A block's model as functions between its kind's initialization params and its data: the data
 * model's `init(params)`, its inverse `templateParams(data)` and, when the block declares it,
 * `applyParams(data, params)`. Each runs the block's own model code in the VM, each call on its
 * own; no block is created and nothing is read from or written to the project.
 */
export interface BlockParamsModel {
  /**
   * Whether the model has both functions. A model built before blocks gave params has neither
   * callback; its calls answer with an error.
   */
  readonly givesParams: boolean;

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
   * Whether the block's data model declares `applyParams`, putting its params onto live data
   * itself. For such a block {@link dataOf} is `applyParams(defaults, params)`.
   */
  readonly appliesParams: boolean;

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
 * The {@link BlockParamsModel} of block `blockId` with model `config`.
 *
 * @throws {ModelAPIVersionMismatchError} when the block is not on BlockModelV3: such a model has
 *   no storage facade and no params
 */
export function blockParamsModel(
  helper: ProjectHelper,
  blockId: BlockId,
  config: BlockConfig,
): BlockParamsModel {
  if (config.modelAPIVersion !== BLOCK_STORAGE_FACADE_VERSION)
    throw new ModelAPIVersionMismatchError(
      blockId,
      BLOCK_STORAGE_FACADE_VERSION,
      config.modelAPIVersion,
    );
  const callbacks = config.blockLifecycleCallbacks;
  return {
    givesParams:
      callbacks[BlockStorageFacadeCallbacks.InitializationParamsDerive] !== undefined &&
      callbacks[BlockStorageFacadeCallbacks.StorageInitialFromParams] !== undefined,

    paramsOf: ({ dataVersion, data }) =>
      helper.deriveTemplateParamsFromStorage(
        config,
        JSON.stringify(createBlockStorage(data, dataVersion)),
      ),

    dataOf: (params) => {
      const storage = helper.getInitialStorageFromParamsInVM(config, params, NO_BLOCK_IDS);
      if (storage.error !== undefined) return storage;
      return parseVersionedData(storage.value);
    },

    appliesParams: callbacks[BlockStorageFacadeCallbacks.StorageApplyParams] !== undefined,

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
