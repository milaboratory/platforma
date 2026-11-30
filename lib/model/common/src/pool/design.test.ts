import { describe, expect, test } from "vitest";
import {
  designTensorId,
  designTensorIds,
  designTensorSamples,
  isDesignTensorId,
  isDesignTensorKey,
  parseDesignTensorId,
  type DesignTensorKey,
  type ExperimentDesignData,
} from "./design";

const trajectory: DesignTensorKey = {
  __isDesignTensor: true,
  design: "D5GESBNYMLGPUIEO2LUJAUI4",
  type: "trajectory",
  tensor: "S1+S2",
};

describe("designTensorId", () => {
  test("an id parses back into the key it was made of", () => {
    expect(parseDesignTensorId(designTensorId(trajectory))).toEqual(trajectory);
  });

  test("the same tensor written two ways gives one id", () => {
    const other: DesignTensorKey = {
      tensor: "S1+S2",
      type: "trajectory",
      design: "D5GESBNYMLGPUIEO2LUJAUI4",
      __isDesignTensor: true,
    };
    expect(designTensorId(other)).toBe(designTensorId(trajectory));
  });

  test("recurrence is a design's only one, so it carries no tensor", () => {
    const recurrence: DesignTensorKey = {
      __isDesignTensor: true,
      design: "D",
      type: "recurrence",
    };
    expect(isDesignTensorKey(recurrence)).toBe(true);
    expect(isDesignTensorKey({ ...recurrence, tensor: "S1" })).toBe(false);
  });
});

describe("isDesignTensorId", () => {
  test("an id this module made is one", () => {
    expect(isDesignTensorId(designTensorId(trajectory))).toBe(true);
  });

  test("a tensor key of another kind is not", () => {
    expect(isDesignTensorId(JSON.stringify({ ...trajectory, type: "panels" }))).toBe(false);
    expect(isDesignTensorId(JSON.stringify({ design: "D", type: "panel", tensor: "S1" }))).toBe(
      false,
    );
  });

  test("text that is not json is not", () => {
    expect(isDesignTensorId("trajectory-1")).toBe(false);
  });
});

const design = "D5GESBNYMLGPUIEO2LUJAUI4";

/** Two arms off one pool: a panning line and a control, as the canvas draws them. */
const data: ExperimentDesignData = {
  schemaVersion: 1,
  trajectories: {
    "trajectory:R2": { positions: [["Rep1", "Rep2"], ["R1"], ["R2"]], pieceOf: [null, null, null] },
    "trajectory:NEG": { positions: [["Rep1", "Rep2"], ["NEG"]], pieceOf: [null, null] },
  },
  partitions: {},
  panels: {
    "panel:Rep1": {
      anchor: { material: "Rep1", reads: ["Rep1", "Rep2"] },
      arms: [
        { material: "n1", positions: [["R1"]], trajectories: ["trajectory:R2"] },
        { material: "n2", positions: [["NEG"]], trajectories: ["trajectory:NEG"] },
      ],
    },
  },
  recurrence: null,
  labels: { materials: {}, trajectories: {}, partitions: {}, panels: {} },
};

describe("designTensorIds", () => {
  test("names every tensor the design has, and no recurrence when it has none", () => {
    const ids = designTensorIds(design, data).map((id) => parseDesignTensorId(id));
    expect(ids).toEqual([
      { __isDesignTensor: true, design, type: "trajectory", tensor: "trajectory:R2" },
      { __isDesignTensor: true, design, type: "trajectory", tensor: "trajectory:NEG" },
      { __isDesignTensor: true, design, type: "panel", tensor: "panel:Rep1" },
    ]);
  });
});

describe("designTensorSamples", () => {
  const samples = (key: DesignTensorKey) => designTensorSamples(data, designTensorId(key));

  test("a trajectory gives its positions in order", () => {
    expect(
      samples({ __isDesignTensor: true, design, type: "trajectory", tensor: "trajectory:R2" }),
    ).toEqual(["Rep1", "Rep2", "R1", "R2"]);
  });

  test("a panel is collected through the trajectories of its arms, each sample once", () => {
    // the arms name only R1 and NEG; R2 is reached through the panning trajectory
    expect(
      samples({ __isDesignTensor: true, design, type: "panel", tensor: "panel:Rep1" }),
    ).toEqual(["Rep1", "Rep2", "R1", "R2", "NEG"]);
  });

  test("a tensor the design does not have is undefined", () => {
    expect(samples({ __isDesignTensor: true, design, type: "recurrence" })).toBeUndefined();
    expect(
      samples({ __isDesignTensor: true, design, type: "panel", tensor: "nope" }),
    ).toBeUndefined();
  });
});
