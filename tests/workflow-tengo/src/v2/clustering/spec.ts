/**
 * A spec function like the one in the example of platforma2's `@milaboratory/spec-function`: the column this block
 * announces is keyed by the sample axis of the abundance column a person chose and by a cluster axis.
 * `spec.sandbox.ts` beside it gives it to the workflow, as the library `:v2.clustering.spec`.
 */

/** A reference to an item that a run above exports. */
type Ref = {
  /** The run workflow that exports it. */
  readonly workflow: { readonly block: string; readonly workflow: string };
  /** The names from the root of its exports to the item. */
  readonly path: readonly string[];
};

/** The run workflow's args. */
type Args = {
  /** The abundance column a person chose. */
  readonly abundance: Ref;
  /** The identity threshold of the clustering. */
  readonly identity: number;
};

/** A spec, as the spec function gets and gives it. */
type Spec = { readonly [field: string]: unknown };

/** The specs of the references that `refs` returned. */
type Resolved = {
  /** The spec of a reference that `refs` returned. */
  spec(ref: Ref): Spec;
};

/** The spec function of the run workflow `v2.clustering`. */
export const spec = {
  refs: (args: Args): Ref[] => [args.abundance],
  specs: (args: Args, resolved: Resolved, blockId: string) => {
    const axes = resolved.spec(args.abundance)["axes"];
    const sampleAxis = Array.isArray(axes)
      ? axes.find(
          (axis) =>
            typeof axis === "object" &&
            axis !== null &&
            "name" in axis &&
            axis.name === "pl7.app/sampleId",
        )
      : undefined;
    if (sampleAxis === undefined) throw new Error("the abundance column has no sample axis");
    return {
      clusters: {
        abundance: {
          kind: "PColumn",
          name: "pl7.app/vdj/clusterAbundance",
          type: "Long",
          domain: {
            "pl7.app/blockId": blockId,
            "pl7.app/vdj/clustering/identity": String(args.identity),
          },
          axes: [sampleAxis, { name: "pl7.app/vdj/clusterId", type: "String" }],
        },
      },
    };
  },
};
