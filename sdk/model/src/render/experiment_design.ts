// Reading experiment designs out of the result pool from a block model.
//
// A design is published as one pool object per design, not as a column, so the column access
// API does not see it: it drops exports that are not columns. These accessors therefore go to
// the render ctx primitives directly rather than through `ResultPool`, whose class is
// deprecated and whose `ctx.*` successors do not exist yet.
import type {
  ExperimentDesignData,
  ExperimentDesignSpec,
  PObjectSpec,
  PlRef,
} from "@milaboratories/pl-model-common";
import {
  EXPERIMENT_DESIGN_SCHEMA_VERSION,
  isExperimentDesignSpec,
} from "@milaboratories/pl-model-common";
import { getCfgRenderCtx } from "../internal";
import { deriveDistinctLabels, type DeriveLabelsOptions } from "../labels/derive_distinct_labels";
import { TreeNodeAccessor } from "./accessor";

/** One experiment design in the result pool, and the way to read it. */
export type ExperimentDesign = {
  /** What a block stores to remember this choice. */
  readonly ref: PlRef;
  readonly spec: ExperimentDesignSpec;
  /**
   * The design itself, or undefined while the object is still being computed. Throws when the
   * object errored, and when its content is not a design this SDK understands.
   */
  getData(): ExperimentDesignData | undefined;
};

function readData(ref: PlRef): ExperimentDesignData | undefined {
  const object = getCfgRenderCtx().getDataFromResultPoolByRef(ref.blockId, ref.name);
  if (object === undefined) return undefined;
  const accessor = new TreeNodeAccessor(object.data, [ref.blockId, ref.name]);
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
  return { ref, spec, getData: () => readData(ref) };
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

/** A design and the label a dropdown shows for it. */
export type ExperimentDesignOption = { ref: PlRef; label: string };

/**
 * Designs as a dropdown takes them. Labels come from each object's own annotations, the same
 * way a dataset's do, so two designs with the same name are still told apart.
 */
export function deriveExperimentDesignOptions(
  designs: ExperimentDesign[],
  labelOptions: DeriveLabelsOptions = {},
): ExperimentDesignOption[] {
  const labels = deriveDistinctLabels(
    designs.map((design) => design.spec),
    labelOptions,
  );
  return designs.map((design, at) => ({ ref: design.ref, label: labels[at]! }));
}
