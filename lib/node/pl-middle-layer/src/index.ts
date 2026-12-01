export * from "@platforma-sdk/model";
export * from "@milaboratories/pl-model-middle-layer";

export * from "./block_registry";
export * from "./middle_layer";
export * from "./model";

export * from "./network_check/network_check";

// explicitly override ProjectListEntry from SDK
export { type ProjectId, type ProjectListEntry } from "./model";

// needed by users of middle-layer
export * from "@milaboratories/pl-client";
export type { FieldType, ResourceType } from "@milaboratories/pl-client";

export type { InternalLsDriver } from "@milaboratories/pl-drivers";

// for tests etc..
export * from "./mutator/template/template_loading";
export * from "./mutator/template/template_cache";
export * from "./mutator/template/render_template";
export * from "./model/template_spec";

// The params a block kind accepts, cut out of the declarations `MiddleLayer.describeBlockPack`
// returns (used by pl-mcp-server). The same cut is published beside a kind as `params.d.ts`.
// Re-exported so the cut and the generator check of `describeBlockPack` come from one copy of
// block-tools.
export {
  extractParamsContract,
  extractTypeDeclarations,
  PARAMS_CONTRACT_CAP_BYTES,
  type ParamsContract,
  type TypeDeclarations,
} from "@platforma-sdk/block-tools";

// project duplication (used by pl-cli and other consumers)
export { duplicateProject } from "./mutator/project";
export { parseFinalPObjectCollection } from "./pool/p_object_collection";
export { deriveGlobalPObjectId, deriveLocalPObjectId } from "./pool/data";
