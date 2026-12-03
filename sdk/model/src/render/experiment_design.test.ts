import type { ExperimentDesignData, PObjectSpec, PlRef } from "@milaboratories/pl-model-common";
import {
  EXPERIMENT_DESIGN_SCHEMA_VERSION,
  createGlobalPObjectId,
} from "@milaboratories/pl-model-common";
import { afterEach, describe, expect, test } from "vitest";
import {
  deriveExperimentDesignOptions,
  experimentDesign,
  listExperimentDesigns,
} from "./experiment_design";

const ref = (name: string): PlRef => ({ __isRef: true, blockId: "b1", name });

/** As the workflow helper writes it: the design id is in the domain. */
const designSpec = (label: string, id = label): PObjectSpec => ({
  kind: "ExperimentDesign",
  name: "pl7.app/design",
  domain: { "pl7.app/blockId": "b1", "pl7.app/design/designId": id },
  annotations: { "pl7.app/label": label },
});

const columnSpec: PObjectSpec = { kind: "PColumn", name: "pl7.app/abundance" };

/**
 * One pool entry: its spec, plus its content or the error its export failed with, and the ctx
 * that holds it (production unless said otherwise).
 */
type Entry = { ref: PlRef; obj: PObjectSpec; data?: unknown; ctx?: "prod" | "staging" };

/**
 * The pool as a block model sees it: specs by ref and the whole list, and each block's ctx to
 * read one export's data from. No pool-wide data read, so a call to one fails the test.
 */
function pool(entries: Entry[]) {
  (globalThis as { cfgRenderCtx?: unknown }).cfgRenderCtx = {
    getSpecsFromResultPool: () => ({ entries, isComplete: true }),
    getSpecFromResultPoolByRef: (blockId: string, name: string) =>
      entries.find((entry) => entry.ref.blockId === blockId && entry.ref.name === name)?.obj,
    // a ctx handle here is "<blockId>/<prod|staging>"
    getUpstreamBlockCtx: () =>
      [...new Set(entries.map((entry) => entry.ref.blockId))].map((blockId) => ({
        blockId,
        prodCtx: `${blockId}/prod`,
        stagingCtx: `${blockId}/staging`,
      })),
    listInputFields: (handle: string) =>
      entries
        .filter((entry) => `${entry.ref.blockId}/${entry.ctx ?? "prod"}` === handle)
        .flatMap((entry) => [`${entry.ref.name}.spec`, `${entry.ref.name}.data`]),
    // a traversal throws a field's error and is undefined for a field not set yet
    resolveWithCommon: (handle: string, _: unknown, step: { field: string }) => {
      const data = entries.find(
        (entry) =>
          `${entry.ref.blockId}/${entry.ctx ?? "prod"}` === handle &&
          `${entry.ref.name}.data` === step.field,
      )?.data;
      if (data instanceof Error) throw data;
      return data === undefined ? undefined : JSON.stringify(data);
    },
    // the accessor over a ready export: its handle here is the JSON itself
    getIsReadyOrError: () => true,
    getError: () => undefined,
    getDataAsString: (handle: string) => handle,
  };
}

const emptyDesign: ExperimentDesignData = {
  schemaVersion: EXPERIMENT_DESIGN_SCHEMA_VERSION,
  trajectories: {},
  partitions: {},
  panels: {},
  recurrence: null,
  labels: { materials: {}, trajectories: {}, partitions: {}, panels: {} },
};

afterEach(() => {
  delete (globalThis as { cfgRenderCtx?: unknown }).cfgRenderCtx;
});

describe("listExperimentDesigns", () => {
  test("keeps the designs and drops everything else in the pool", () => {
    pool([
      { ref: ref("design.d1"), obj: designSpec("Campaign 1") },
      { ref: ref("abundance"), obj: columnSpec },
      { ref: ref("design.d2"), obj: designSpec("Campaign 2") },
    ]);
    expect(listExperimentDesigns().map((design) => design.ref.name)).toEqual([
      "design.d1",
      "design.d2",
    ]);
  });

  test("an empty pool is no designs, not an error", () => {
    pool([]);
    expect(listExperimentDesigns()).toEqual([]);
  });
});

describe("experimentDesign", () => {
  test("reads the design a ref points at", () => {
    pool([{ ref: ref("design.d1"), obj: designSpec("Campaign 1") }]);
    expect(experimentDesign(ref("design.d1"))?.spec.kind).toBe("ExperimentDesign");
    expect(experimentDesign(ref("design.d1"))?.id).toBe(createGlobalPObjectId("b1", "design.d1"));
  });

  test("is undefined for a ref to something that is not a design", () => {
    pool([{ ref: ref("abundance"), obj: columnSpec }]);
    expect(experimentDesign(ref("abundance"))).toBeUndefined();
  });

  test("is undefined for a ref the pool does not know", () => {
    pool([]);
    expect(experimentDesign(ref("design.gone"))).toBeUndefined();
  });
});

describe("deriveExperimentDesignOptions", () => {
  test("labels each design and keeps its ref", () => {
    pool([
      { ref: ref("design.d1"), obj: designSpec("Campaign 1") },
      { ref: ref("design.d2"), obj: designSpec("Campaign 2") },
    ]);
    expect(deriveExperimentDesignOptions(listExperimentDesigns())).toEqual([
      { ref: ref("design.d1"), label: "Campaign 1" },
      { ref: ref("design.d2"), label: "Campaign 2" },
    ]);
  });

  test("gives two designs of the same name the same label", () => {
    // Known limit, pinned here so a fix is a deliberate change: labels are made distinct from
    // the trace, and a design carries none, so the domain's design id does not separate these.
    pool([
      { ref: ref("design.d1"), obj: designSpec("Campaign", "d1") },
      { ref: ref("design.d2"), obj: designSpec("Campaign", "d2") },
    ]);
    const labels = deriveExperimentDesignOptions(listExperimentDesigns()).map(
      (option) => option.label,
    );
    expect(labels).toEqual(["Campaign", "Campaign"]);
  });
});

describe("ExperimentDesign.getData", () => {
  const read = () => experimentDesign(ref("design.d1"))?.getData();

  test("reads the design a ready export carries", () => {
    pool([{ ref: ref("design.d1"), obj: designSpec("Campaign 1"), data: emptyDesign }]);
    expect(read()).toEqual(emptyDesign);
  });

  test("is undefined while the export has no data yet", () => {
    pool([{ ref: ref("design.d1"), obj: designSpec("Campaign 1") }]);
    expect(read()).toBeUndefined();
  });

  test("throws the error a failed export carries instead of reading as still loading", () => {
    pool([
      { ref: ref("design.d1"), obj: designSpec("Campaign 1"), data: new Error("export failed") },
    ]);
    expect(read).toThrow("export failed");
  });

  test("reads a design published only in staging", () => {
    pool([
      {
        ref: ref("design.d1"),
        obj: designSpec("Campaign 1"),
        data: emptyDesign,
        ctx: "staging",
      },
    ]);
    expect(read()).toEqual(emptyDesign);
  });

  test("reads production over staging once production has the export", () => {
    pool([
      { ref: ref("design.d1"), obj: designSpec("Campaign 1"), ctx: "staging", data: { x: 1 } },
      { ref: ref("design.d1"), obj: designSpec("Campaign 1"), data: emptyDesign },
    ]);
    expect(read()).toEqual(emptyDesign);
  });

  test("is undefined while the publishing block has no ctx yet", () => {
    pool([{ ref: ref("design.d1"), obj: designSpec("Campaign 1"), data: emptyDesign }]);
    const ctx = (globalThis as { cfgRenderCtx: { getUpstreamBlockCtx: () => unknown[] } })
      .cfgRenderCtx;
    ctx.getUpstreamBlockCtx = () => [{ blockId: "b1" }];
    expect(read()).toBeUndefined();
  });

  test("throws when the content is a design of a schema version this SDK does not know", () => {
    pool([{ ref: ref("design.d1"), obj: designSpec("Campaign 1"), data: { schemaVersion: 99 } }]);
    expect(read).toThrow(/schema version 99/);
  });
});
