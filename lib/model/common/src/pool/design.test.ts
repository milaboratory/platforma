import { describe, expect, test } from "vitest";
import {
  designAnalyses,
  designFactors,
  designGroupName,
  designLabelTag,
  designPositionKey,
  designSamples,
  designTensor,
  designTensorLabel,
  experimentDesignId,
  experimentDesignSampleAxis,
  designTensorId,
  designTensorKeys,
  designTensorSamples,
  isDesignTensorId,
  isDesignTensorKey,
  isDesignTensorLocalKey,
  parseDesignTensorId,
  type DesignLabelColumn,
  type DesignTensorId,
  type DesignTensorLocalKey,
  type DesignTensorLabel,
  type ExperimentDesignData,
} from "./design";
import { createGlobalPObjectId } from "./spec";
import { Annotation, Domain } from "../drivers/pframe/spec/spec";

const design = createGlobalPObjectId("b1", "design.d1");

const trajectory: DesignTensorLocalKey = { type: "trajectory", tensor: "S1+S2" };

describe("designTensorId", () => {
  test("an id parses back into the design and the key it was made of", () => {
    const parsed = parseDesignTensorId(designTensorId(design, trajectory));
    expect(parsed).toEqual({ ...trajectory, __isDesignTensor: true, design });
  });

  test("the same tensor written two ways gives one id", () => {
    const other: DesignTensorLocalKey = { tensor: "S1+S2", type: "trajectory" };
    expect(designTensorId(design, other)).toBe(designTensorId(design, trajectory));
  });

  test("the same tensor of two designs gives two ids", () => {
    const another = createGlobalPObjectId("b2", "design.d1");
    expect(designTensorId(another, trajectory)).not.toBe(designTensorId(design, trajectory));
  });

  test("recurrence is a design's only one, so it carries no tensor", () => {
    expect(isDesignTensorLocalKey({ type: "recurrence" })).toBe(true);
    expect(isDesignTensorLocalKey({ type: "recurrence", tensor: "S1" })).toBe(false);
  });

  test("a design is named by its pool address, not by the id its publisher gave it", () => {
    expect(isDesignTensorKey({ __isDesignTensor: true, design: "d1", ...trajectory })).toBe(false);
  });
});

describe("parseDesignTensorId", () => {
  test("throws on text that is not a design tensor id", () => {
    const local = JSON.stringify(trajectory) as DesignTensorId;
    expect(() => parseDesignTensorId(local)).toThrow(/not a valid DesignTensorId/);
    expect(() => parseDesignTensorId("trajectory-1" as DesignTensorId)).toThrow();
  });
});

describe("isDesignTensorId", () => {
  test("an id this module made is one", () => {
    expect(isDesignTensorId(designTensorId(design, trajectory))).toBe(true);
  });

  test("a tensor key of another kind is not", () => {
    const id = { __isDesignTensor: true, design, ...trajectory };
    expect(isDesignTensorId(JSON.stringify(id))).toBe(true);
    expect(isDesignTensorId(JSON.stringify({ ...id, type: "panels" }))).toBe(false);
    expect(isDesignTensorId(JSON.stringify({ design, type: "panel", tensor: "S1" }))).toBe(false);
  });

  test("text that is not json is not", () => {
    expect(isDesignTensorId("trajectory-1")).toBe(false);
  });
});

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
    const ids = designTensorKeys(data);
    expect(ids).toEqual([
      { type: "trajectory", tensor: "trajectory:R2" },
      { type: "trajectory", tensor: "trajectory:NEG" },
      { type: "panel", tensor: "panel:Rep1" },
    ]);
  });
});

describe("designSamples", () => {
  test("names every sample of every section once", () => {
    expect(designSamples(data)).toEqual(["Rep1", "Rep2", "R1", "R2", "NEG"]);
  });

  test("partitions and the recurrence count too", () => {
    const more: ExperimentDesignData = {
      ...data,
      partitions: { "partition:P": { material: "R2", positions: [["P1"], ["P2"]] } },
      recurrence: { positions: [["R1"], ["R3"]] },
    };
    expect(designSamples(more)).toEqual(["Rep1", "Rep2", "R1", "R2", "NEG", "P1", "P2", "R3"]);
  });

  test("a design with no tensors names no samples", () => {
    expect(designSamples({ ...data, trajectories: {}, panels: {} })).toEqual([]);
  });
});

describe("designTensorSamples", () => {
  const samples = (key: DesignTensorLocalKey) => designTensorSamples(data, key);

  test("a trajectory gives its positions in order", () => {
    expect(samples({ type: "trajectory", tensor: "trajectory:R2" })).toEqual([
      "Rep1",
      "Rep2",
      "R1",
      "R2",
    ]);
  });

  test("a panel is collected through the trajectories of its arms, each sample once", () => {
    // the arms name only R1 and NEG; R2 is reached through the panning trajectory
    expect(samples({ type: "panel", tensor: "panel:Rep1" })).toEqual([
      "Rep1",
      "Rep2",
      "R1",
      "R2",
      "NEG",
    ]);
  });

  test("a tensor the design does not have is undefined", () => {
    expect(samples({ type: "recurrence" })).toBeUndefined();
    expect(samples({ type: "panel", tensor: "nope" })).toBeUndefined();
  });
});

describe("designAnalyses", () => {
  const of = (analyses: ReturnType<typeof designAnalyses>) =>
    analyses.map((analysis) =>
      analysis.tensors.map((key) => (key.type === "recurrence" ? "recurrence" : key.tensor)),
    );

  test("a panel runs with the trajectories through its arms, as one analysis", () => {
    // a panning line and a control off one pool, one click
    expect(of(designAnalyses(data))).toEqual([["panel:Rep1", "trajectory:R2", "trajectory:NEG"]]);
    expect(designAnalyses(data)[0]!.panel).toEqual({ type: "panel", tensor: "panel:Rep1" });
  });

  test("an arm that holds no trajectory still gives the panel its analysis", () => {
    // ten one-sample arms under an unsequenced anchor: the arms are the whole comparison
    const arms: ExperimentDesignData = {
      ...data,
      trajectories: {},
      panels: {
        "panel:IMM": {
          anchor: { material: "IMM", reads: [] },
          arms: [{ material: "M2", positions: [["M2"]], trajectories: [] }],
        },
      },
    };
    expect(of(designAnalyses(arms))).toEqual([["panel:IMM"]]);
  });

  test("separate roots of one design stay separate", () => {
    // a ratio across them would compare two libraries
    const roots: ExperimentDesignData = {
      ...data,
      trajectories: { "trajectory:A": { positions: [["A"]], pieceOf: [null] } },
      panels: {
        "panel:IMM": {
          anchor: { material: "IMM", reads: [] },
          arms: [{ material: "a", positions: [["A"]], trajectories: ["trajectory:A"] }],
        },
        "panel:NAIVE": { anchor: { material: "NAIVE", reads: [] }, arms: [] },
      },
    };
    expect(of(designAnalyses(roots))).toEqual([["panel:IMM", "trajectory:A"], ["panel:NAIVE"]]);
  });

  test("a trajectory the arms of two panels name is a member of both", () => {
    // a panel below another on one path: each compares its own arms over the same trajectory
    const twice: ExperimentDesignData = {
      ...data,
      trajectories: { "trajectory:A": { positions: [["A"], ["B"]], pieceOf: [null, null] } },
      panels: {
        "panel:1": {
          anchor: { material: "LIB", reads: ["LIB"] },
          arms: [{ material: "a", positions: [["A"]], trajectories: ["trajectory:A"] }],
        },
        "panel:2": {
          anchor: { material: "A", reads: ["A"] },
          arms: [{ material: "b", positions: [["B"]], trajectories: ["trajectory:A"] }],
        },
      },
    };
    expect(of(designAnalyses(twice))).toEqual([
      ["panel:1", "trajectory:A"],
      ["panel:2", "trajectory:A"],
    ]);
  });

  test("a partition, and a trajectory no panel covers, each stand alone", () => {
    // the fork-and-merge shape: nothing published links the fork to the line it hangs off
    const fork: ExperimentDesignData = {
      ...data,
      trajectories: { "trajectory:R3": { positions: [["R1"], ["R3"]], pieceOf: [null, null] } },
      partitions: { "partition:R1": { material: "R1", positions: [["dep"], ["str"]] } },
      panels: {},
      recurrence: { positions: [["R1"], ["R3"]] },
    };
    expect(of(designAnalyses(fork))).toEqual([["trajectory:R3"], ["partition:R1"], ["recurrence"]]);
    expect(designAnalyses(fork).every((analysis) => analysis.panel === undefined)).toBe(true);
  });
});

describe("designFactors", () => {
  /** A label as STEP 3 writes it, with only the parts a factor is read from. */
  const label = (
    constant: [string, string][],
    extra: { axes?: DesignLabelColumn[]; mixed?: DesignLabelColumn[] } = {},
  ): DesignTensorLabel => ({
    axes: extra.axes ?? [],
    mixed: extra.mixed ?? [],
    within: [],
    constant,
  });

  const panelOf = (
    labels: Record<string, DesignTensorLabel>,
    panels: Record<string, DesignTensorLabel> = {},
  ): ExperimentDesignData => ({
    ...data,
    labels: { ...data.labels, trajectories: labels, panels },
  });

  const factors = (design_: ExperimentDesignData) =>
    designFactors(design_, designAnalyses(design_)[0]!);

  test("names the column the trajectories disagree on", () => {
    expect(
      factors(
        panelOf({
          "trajectory:R2": label([
            ["Antigen", "A"],
            ["Species", "mouse"],
          ]),
          "trajectory:NEG": label([
            ["Antigen", "none"],
            ["Species", "mouse"],
          ]),
        }),
      ),
    ).toEqual(["Antigen"]);
  });

  test("a column every trajectory shares names nothing, so it is no factor", () => {
    const shared: [string, string][] = [["Species", "mouse"]];
    expect(
      factors(panelOf({ "trajectory:R2": label(shared), "trajectory:NEG": label(shared) })),
    ).toEqual([]);
  });

  test("a column one trajectory has and another leaves blank tells them apart", () => {
    expect(
      factors(panelOf({ "trajectory:R2": label([["Gate", "high"]]), "trajectory:NEG": label([]) })),
    ).toEqual(["Gate"]);
  });

  test("a column that changes along a trajectory says where on it you are, not which it is", () => {
    // R2 goes on to round 2 past the fork; a ladder filled for one line changes the same way
    expect(
      factors(
        panelOf({
          "trajectory:R2": label([["Antigen", "A"]], {
            axes: [{ cols: ["Round"], values: [["0"], ["1"], ["2"]] }],
            mixed: [{ cols: ["Ladder"], values: [[""], ["1-R1"], ["2-R2"]] }],
          }),
          "trajectory:NEG": label([["Antigen", "none"]], {
            axes: [{ cols: ["Round"], values: [["0"], ["1"]] }],
          }),
        }),
      ),
    ).toEqual(["Antigen"]);
  });

  test("the panel is not compared with the trajectories through it", () => {
    const species: [string, string] = ["Species", "mouse"];
    expect(
      factors(
        panelOf(
          {
            "trajectory:R2": label([["Antigen", "A"], species]),
            "trajectory:NEG": label([["Antigen", "none"], species]),
          },
          // the panel names its arms by the column the trajectories end on, and holds none of the trunk
          {
            "panel:Rep1": label([["Population", "sorted"]], {
              axes: [{ cols: ["Antigen"], values: [["A"], ["none"]] }],
            }),
          },
        ),
      ),
    ).toEqual(["Antigen"]);
  });

  test("where nothing holds still past the fork, the first position past it names them", () => {
    expect(
      factors(
        panelOf({
          "trajectory:R2": label([], { mixed: [{ cols: ["nM"], values: [[""], ["5"], ["1"]] }] }),
          "trajectory:NEG": label([], { mixed: [{ cols: ["nM"], values: [[""], ["250"]] }] }),
        }),
      ),
    ).toEqual(["nM"]);
  });

  test("fewer than two trajectories have nothing to tell apart", () => {
    const alone = designAnalyses({ ...data, panels: {}, trajectories: {} });
    expect(alone).toEqual([]);
    expect(designFactors(data, { tensors: [] })).toEqual([]);
    const one = panelOf({ "trajectory:R2": label([["Antigen", "A"]]) });
    expect(factors(one)).toEqual([]);
  });
});

describe("designLabelTag", () => {
  test("says every value the columns took, each once", () => {
    expect(designLabelTag({ cols: ["Antigen"], values: [["A"], ["B"], ["A"], null] })).toEqual([
      "Antigen",
      "A \u00b7 B",
    ]);
  });

  test("names a column set by its columns, and reads a blank as no value", () => {
    expect(designLabelTag({ cols: ["Round", "Gate"], values: [["R1", ""]] })).toEqual([
      "Round+Gate",
      "R1",
    ]);
  });
});

describe("designTensorLabel", () => {
  const labelled: ExperimentDesignData = {
    ...data,
    labels: {
      ...data.labels,
      trajectories: {
        "trajectory:R2": { axes: [], mixed: [], within: [], constant: [["A", "1"]] },
      },
    },
  };

  test("finds the label without the reader switching on the section", () => {
    const key: DesignTensorLocalKey = { type: "trajectory", tensor: "trajectory:R2" };
    expect(designTensorLabel(labelled, key)?.constant).toEqual([["A", "1"]]);
  });

  test("is undefined for a tensor the design does not name", () => {
    expect(designTensorLabel(labelled, { type: "panel", tensor: "nope" })).toBeUndefined();
  });
});

describe("experimentDesignId", () => {
  const spec = (domain?: Record<string, string>) => ({
    kind: "ExperimentDesign" as const,
    name: "pl7.app/design" as const,
    ...(domain !== undefined && { domain }),
  });

  test("reads the id the publisher filed the design under", () => {
    expect(experimentDesignId(spec({ [Domain.Design.Id]: "d1" }))).toBe("d1");
  });

  test("is undefined when the publisher gave none", () => {
    expect(experimentDesignId(spec({ "pl7.app/blockId": "b1" }))).toBeUndefined();
    expect(experimentDesignId(spec())).toBeUndefined();
  });
});

describe("experimentDesignSampleAxis", () => {
  const spec = (axis: string) => ({
    kind: "ExperimentDesign" as const,
    name: "pl7.app/design" as const,
    annotations: { [Annotation.Design.SampleAxis]: axis },
  });

  test("reads the axis the publisher wrote", () => {
    const axis = { type: "String", name: "pl7.app/sampleId", domain: { "pl7.app/blockId": "b1" } };
    expect(experimentDesignSampleAxis(spec(JSON.stringify(axis)))).toEqual(axis);
  });

  test("is undefined for json that is not an axis id", () => {
    expect(experimentDesignSampleAxis(spec(JSON.stringify(["s1"])))).toBeUndefined();
    expect(experimentDesignSampleAxis(spec(JSON.stringify({ name: "x" })))).toBeUndefined();
    expect(experimentDesignSampleAxis(spec("not json"))).toBeUndefined();
  });
});

describe("designPositionKey", () => {
  test("a position is a set, so the order its samples are written in does not matter", () => {
    expect(designPositionKey(["Rep2", "Rep1"])).toBe(designPositionKey(["Rep1", "Rep2"]));
  });

  test("different samples are a different position", () => {
    expect(designPositionKey(["Rep1"])).not.toBe(designPositionKey(["Rep2"]));
    expect(designPositionKey(["Rep1"])).not.toBe(designPositionKey(["Rep1", "Rep2"]));
  });

  test("the key is this exact string, which stored choices are filed under", () => {
    // Blocks persist choices under these keys, so changing the text orphans saved state.
    expect(designPositionKey(["b", "a"])).toBe('["a","b"]');
    expect(designPositionKey([])).toBe("[]");
  });
});

describe("designTensor", () => {
  const of = (key: DesignTensorLocalKey) => designTensor(data, key);

  test("a section this SDK does not know is no tensor, not a panel", () => {
    expect(of({ type: "panels", tensor: "panel:Rep1" } as DesignTensorLocalKey)).toBeUndefined();
  });

  test("finds a tensor by key and says which section it came from", () => {
    expect(of({ type: "panel", tensor: "panel:Rep1" })?.type).toBe("panel");
    const trajectory = of({
      type: "trajectory",
      tensor: "trajectory:R2",
    });
    expect(trajectory).toEqual({
      type: "trajectory",
      positions: [["Rep1", "Rep2"], ["R1"], ["R2"]],
      pieceOf: [null, null, null],
    });
  });

  test("is undefined for a tensor the design does not have", () => {
    expect(of({ type: "recurrence" })).toBeUndefined();
    expect(of({ type: "partition", tensor: "nope" })).toBeUndefined();
  });

  test("names every tensor the design lists", () => {
    const found = designTensorKeys(data).map((key) => designTensor(data, key)?.type);
    expect(found).toEqual(["trajectory", "trajectory", "panel"]);
  });
});

describe("designGroupName", () => {
  const axis = (cols: string[], values: (string[] | null)[]) => ({
    axes: [{ cols, values }],
    mixed: [],
    within: [],
    constant: [] as [string, string][],
  });

  test("names a group by its axis values", () => {
    expect(designGroupName(axis(["Antigen"], [["A"], ["none"]]), 1)).toBe("none");
  });

  test("shows a bare number with the column it came from", () => {
    // "2" alone says nothing in a row the design graph is not beside
    expect(designGroupName(axis(["selection"], [["1"], ["2"]]), 1)).toBe("selection 2");
    expect(designGroupName(axis(["conc"], [["2.5"]]), 0)).toBe("conc 2.5");
    expect(designGroupName(axis(["round"], [["R1"]]), 0)).toBe("R1");
  });

  test("joins one axis's columns by space, and separate axes by a dot", () => {
    expect(designGroupName(axis(["Antigen", "conc"], [["A", "5"]]), 0)).toBe("A conc 5");
    const confounded = {
      ...axis(["Antigen"], [["A"]]),
      axes: [
        { cols: ["Antigen"], values: [["A"]] },
        { cols: ["Arm"], values: [["left"]] },
      ],
    };
    expect(designGroupName(confounded, 0)).toBe("A \u00b7 left");
  });

  test("is undefined when nothing names the group, so a caller can fall back", () => {
    expect(designGroupName(undefined, 0)).toBeUndefined();
    expect(designGroupName({ axes: [], mixed: [], within: [], constant: [] }, 0)).toBeUndefined();
    expect(designGroupName(axis(["Antigen"], [null]), 0)).toBeUndefined();
    expect(designGroupName(axis(["Antigen"], [[""]]), 0)).toBeUndefined();
    expect(designGroupName(axis(["Antigen"], [["A"]]), 7)).toBeUndefined();
  });
});
