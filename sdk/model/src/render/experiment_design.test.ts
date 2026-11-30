import type { PObjectSpec, PlRef } from "@milaboratories/pl-model-common";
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

/** The pool as a block model sees it: specs by ref, and the whole list. */
function pool(entries: { ref: PlRef; obj: PObjectSpec }[]) {
  (globalThis as { cfgRenderCtx?: unknown }).cfgRenderCtx = {
    getSpecsFromResultPool: () => ({ entries, isComplete: true }),
    getSpecFromResultPoolByRef: (blockId: string, name: string) =>
      entries.find((entry) => entry.ref.blockId === blockId && entry.ref.name === name)?.obj,
  };
}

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
