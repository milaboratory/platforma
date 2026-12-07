import type { InferHrefType, InferOutputsType } from "@platforma-sdk/model";
import {
  Annotation,
  BlockModelV3,
  DataModelBuilder,
  PlRef,
  readAnnotation,
} from "@platforma-sdk/model";
import { kind } from "@milaboratories/milaboratories.test-sum-numbers.kind";
import { z } from "zod";

export const BlockData = z.object({
  sources: z.array(PlRef).optional(),
});

export type BlockData = z.infer<typeof BlockData>;

// `init` gives the defaults only: the block declares `applyParams` below, so data from params
// is `applyParams(defaults, params)`. Enter Numbers keeps an `init(params)` alone, so both ways
// of writing params stay covered by the tests.
const dataModel = new DataModelBuilder({ kind })
  .from<BlockData>("v1")
  .init(() => ({ sources: undefined }));

export const platforma = BlockModelV3.create({ dataModel, kind })

  .args<BlockData>((data) => {
    if (data.sources === undefined || data.sources.length === 0) {
      throw new Error("Sources are required");
    }
    return { sources: data.sources };
  })

  .prerunArgs((data) => {
    return { sources: data.sources ?? [] };
  })

  .templateParams((data) => ({ sources: data.sources }))

  // The inverse of `templateParams`. The params describe one field, `sources`, a whole list of
  // references with nothing per item to keep, so it is written from the params as it is (an
  // absent `sources` unsets it); the rest of the data is kept.
  .applyParams((data, params) => ({ ...data, sources: params.sources }))

  .output("opts", (ctx) =>
    ctx.resultPool
      .getSpecs()
      .entries.filter((spec) => {
        if (spec.obj.annotations === undefined) return false;
        return readAnnotation(spec.obj, Annotation.Label) == "Numbers";
      })
      .map((opt, i) => ({
        label: `numbers_${i}`,
        value: opt.ref,
      })),
  )

  .output("optsWithEnrichments", (ctx) =>
    ctx.resultPool
      .getSpecs()
      .entries.filter((spec) => {
        if (spec.obj.annotations === undefined) return false;
        return readAnnotation(spec.obj, Annotation.Label) == "Numbers";
      })
      .map((opt, i) => ({
        label: `numbers_${i}`,
        value: { ...opt.ref, requireEnrichment: true },
      })),
  )

  .output("sum", (ctx) => ctx.outputs?.resolve("sum")?.getDataAsJson<number>())

  .output("prerunArgsJson", (ctx) =>
    ctx.prerun?.resolve("prerunArgsJson")?.getDataAsJson<Record<string, unknown>>(),
  )

  .enriches((args) =>
    args.sources !== undefined && args.sources.length > 0 ? [args.sources[0]] : [],
  )

  .sections((_ctx) => {
    return [{ type: "link", href: "/", label: "Main" }];
  })

  .subtitle((ctx) =>
    (ctx.data.sources ?? [])
      .map((ref) => readAnnotation(ctx.resultPool.getPColumnSpecByRef(ref), Annotation.Label))
      .filter((label) => label !== undefined)
      .join(", "),
  )

  .done();

export type BlockOutputs = InferOutputsType<typeof platforma>;
export type Href = InferHrefType<typeof platforma>;
