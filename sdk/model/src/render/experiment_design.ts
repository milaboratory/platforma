// Reading experiment designs out of the result pool from a block model.
//
// A design is published as one pool object per design, not as a column, so the column access
// API does not see it: it drops exports that are not columns. These accessors therefore go to
// the render ctx primitives directly rather than through `ResultPool`, whose class is
// deprecated and whose `ctx.*` successors do not exist yet. Data is read one export at a time
// off its block's ctx, as `columns/data_column.ts` reads `<name>.data`.
import type {
  ExperimentDesignData,
  ExperimentDesignSpec,
  GlobalPObjectId,
  Option,
  PObjectSpec,
  PlRef,
} from "@milaboratories/pl-model-common";
import {
  EXPERIMENT_DESIGN_SCHEMA_VERSION,
  createGlobalPObjectId,
  isExperimentDesignSpec,
} from "@milaboratories/pl-model-common";
import { getCfgRenderCtx } from "../internal";
import { deriveDistinctLabels, type DeriveLabelsOptions } from "../labels/derive_distinct_labels";
import { TreeNodeAccessor } from "./accessor";

/** One experiment design in the result pool, and the way to read it. */
export type ExperimentDesign = {
  /** What a block stores to remember this choice. */
  readonly ref: PlRef;
  /** The same address as an id, which is what the design's tensor ids carry. */
  readonly id: GlobalPObjectId;
  readonly spec: ExperimentDesignSpec;
  /**
   * The design itself, or undefined while the object is still being computed. Throws when the
   * object errored, and when its content is not a design this SDK understands.
   */
  getData(): ExperimentDesignData | undefined;
};

function readData(ref: PlRef): ExperimentDesignData | undefined {
  // The by-ref pool read turns a failed export into undefined, which a caller cannot tell from
  // one still being computed. A traversal keeps the field's error and throws it.
  const block = getCfgRenderCtx()
    .getUpstreamBlockCtx()
    .find((b) => b.blockId === ref.blockId);
  if (block === undefined) return undefined;
  // As the pool does: production wins once it holds any field of the export, staging otherwise.
  const prod =
    block.prodCtx === undefined
      ? undefined
      : new TreeNodeAccessor(block.prodCtx, [ref.blockId, "prodCtx"]);
  const inProd = prod
    ?.listInputFields()
    .some((field) => field === `${ref.name}.spec` || field === `${ref.name}.data`);
  const ctx = inProd
    ? prod
    : block.stagingCtx === undefined
      ? prod
      : new TreeNodeAccessor(block.stagingCtx, [ref.blockId, "stagingCtx"]);
  if (ctx === undefined) return undefined;
  const accessor = ctx.traverse({
    field: `${ref.name}.data`,
    assertFieldType: "Input",
    allowPermanentAbsence: true,
  });
  if (accessor === undefined) return undefined;
  const data = accessor.getDataAsJsonOrUndefined<ExperimentDesignData>();
  if (data === undefined) return undefined;
  if (data.schemaVersion !== EXPERIMENT_DESIGN_SCHEMA_VERSION) {
    throw new Error(
      `experiment design ${ref.blockId}/${ref.name} has schema version ${String(
        data.schemaVersion,
      )}, and this block understands ${EXPERIMENT_DESIGN_SCHEMA_VERSION}`,
    );
  }
  return data;
}

function designOf(ref: PlRef, spec: PObjectSpec): ExperimentDesign | undefined {
  if (!isExperimentDesignSpec(spec)) return undefined;
  return {
    ref,
    id: createGlobalPObjectId(ref.blockId, ref.name),
    spec,
    getData: () => readData(ref),
  };
}

/**
 * The design a ref points at, or undefined when the spec is not readable yet or the object is
 * something else.
 */
export function experimentDesign(ref: PlRef): ExperimentDesign | undefined {
  const spec = getCfgRenderCtx().getSpecFromResultPoolByRef(ref.blockId, ref.name);
  return spec === undefined ? undefined : designOf(ref, spec);
}

/** Every experiment design in the result pool, in the order the pool lists them. */
export function listExperimentDesigns(): ExperimentDesign[] {
  return getCfgRenderCtx()
    .getSpecsFromResultPool()
    .entries.map((entry) => designOf(entry.ref, entry.obj))
    .filter((design): design is ExperimentDesign => design !== undefined);
}

/**
 * Designs as a dropdown takes them, labelled from each object's own annotations.
 *
 * Two designs the user gave the same name get the same label: disambiguation here works off
 * the trace, and a design carries none. Writing one in the export would fix it.
 */
export function deriveExperimentDesignOptions(
  designs: ExperimentDesign[],
  labelOptions: DeriveLabelsOptions = {},
): Option[] {
  const labels = deriveDistinctLabels(
    designs.map((design) => design.spec),
    labelOptions,
  );
  return designs.map((design, at) => ({ ref: design.ref, label: labels[at]! }));
}
