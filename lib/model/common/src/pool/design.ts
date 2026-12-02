import type { AxisId } from "../drivers/pframe/spec/spec";
import { CanonicalizedJson, canonicalizeJson, parseJson, parseJsonSafely } from "../json";
import { isGlobalPObjectId, type GlobalPObjectId, type PObjectSpec } from "./spec";
import { Branded } from "@milaboratories/helpers";

/**
 * An experiment design as a block publishes it: one pool object per design, holding the tensors
 * derived from the design graph and the names meant for a reader. The object is not a column and
 * has no axes; `positions` name samples on the axis the spec's `sampleAxis` annotation carries, so
 * an analysis block finds the data that covers a design by matching that axis.
 */

/** Kind of the pool object one design is published as. */
export const EXPERIMENT_DESIGN_KIND = "ExperimentDesign";

/** Name of the pool object one design is published as. */
export const EXPERIMENT_DESIGN_NAME = "pl7.app/design";

/**
 * The axis whose values are the sample ids used in positions, as a JSON-encoded `AxisId`.
 * A consumer compares it with the first axis of a candidate abundance column.
 */
export const EXPERIMENT_DESIGN_SAMPLE_AXIS_ANNOTATION = "pl7.app/design/sampleAxis";

/**
 * Domain key the publishing block files a design's own id under, to tell its designs apart. It is
 * unique only inside that block, so a reader identifies a design by its pool address instead.
 */
export const EXPERIMENT_DESIGN_ID_DOMAIN = "pl7.app/design/designId";

/** The only {@link ExperimentDesignData.schemaVersion} readers understand. */
export const EXPERIMENT_DESIGN_SCHEMA_VERSION = 1;

/** Spec of the pool object. The sample axis and the sample list are annotations, not fields. */
export interface ExperimentDesignSpec extends PObjectSpec {
  readonly kind: typeof EXPERIMENT_DESIGN_KIND;
  readonly name: typeof EXPERIMENT_DESIGN_NAME;
}

/** One position of a design: the samples that make up a single point of it. */
export type DesignPosition = string[];

/** A path through the design, from its root to one end. */
export type DesignTrajectory = {
  positions: DesignPosition[];
  /** Per position, the id in `partitions` it is a piece of, where it is one. */
  pieceOf: (string | null)[];
};

/** Material split into pieces that are read side by side. */
export type DesignPartition = {
  /** The material that was split, as `anchor.material` is. Its name is in the labels. */
  material: string;
  positions: DesignPosition[];
};

/** One arm of a panel, naming the trajectories that pass through it. */
export type DesignPanelArm = {
  /** The material this arm was cut from, as `anchor.material` is. Its name is in the labels. */
  material: string;
  positions: DesignPosition[];
  trajectories: string[];
};

/**
 * Arms read against one anchor. A panel holds no samples of its own: its sample set is collected
 * through the trajectories of its arms.
 */
export type DesignPanel = {
  anchor: { material: string; reads: DesignPosition };
  /** Sorted by the material each arm was cut from. */
  arms: DesignPanelArm[];
};

/** Positions of one material revisited over the design. */
export type DesignRecurrence = { positions: DesignPosition[] };

/**
 * One label column set: the metadata columns read together, one value tuple per group, null for
 * a group with no reads.
 */
export type DesignLabelColumn = { cols: string[]; values: (string[] | null)[] };

/** The name of one tensor. Its groups are the tensor's positions, or for a panel its arms. */
export type DesignTensorLabel = {
  /** The columns whose values differ across groups, which is what names each group. */
  axes: DesignLabelColumn[];
  /** The columns with one value per group that differ across groups but are in no axis. */
  mixed: DesignLabelColumn[];
  /** The columns read inside the tensor, by name. */
  within: string[];
  /** The columns holding one value over the whole tensor, as name and value. */
  constant: [string, string][];
  /** Trajectories only: the columns that name the last position, which the axes do not. */
  end?: [string, string][];
};

/** Everything meant for a reader. Nothing here changes a number, so a rename stops at this section. */
export type DesignLabels = {
  /** Material id to the name the design gives it, where it has one. */
  materials: Record<string, string>;
  trajectories: Record<string, DesignTensorLabel>;
  partitions: Record<string, DesignTensorLabel>;
  panels: Record<string, DesignTensorLabel>;
  recurrence?: DesignTensorLabel;
};

/** One experiment design, the whole of it, as it lives in the result pool. */
export type ExperimentDesignData = {
  schemaVersion: typeof EXPERIMENT_DESIGN_SCHEMA_VERSION;
  trajectories: Record<string, DesignTrajectory>;
  partitions: Record<string, DesignPartition>;
  panels: Record<string, DesignPanel>;
  recurrence: DesignRecurrence | null;
  labels: DesignLabels;
};

/** Which section of a design a tensor belongs to. */
export type DesignTensorType = "trajectory" | "partition" | "panel" | "recurrence";

/**
 * One tensor with the section it came from carried on it, which is how a reader that holds an
 * id works with a design: the sections are how it is published, not how it is read.
 */
export type DesignTensor =
  | ({ type: "trajectory" } & DesignTrajectory)
  | ({ type: "partition" } & DesignPartition)
  | ({ type: "panel" } & DesignPanel)
  | ({ type: "recurrence" } & DesignRecurrence);

/**
 * A position as a string, so it can key a map or compare with `===`.
 *
 * A position is the samples read together at one point, as a set: two positions naming the same
 * samples in a different order are the same position. Blocks store choices under these keys, so
 * the string a position gives has to be the same one everywhere and over time.
 */
export function designPositionKey(position: DesignPosition): string {
  return JSON.stringify([...position].sort());
}

/**
 * One tensor of one design, as a block stores a choice of it. The design is addressed by its
 * pool address (`createGlobalPObjectId` of its ref), the tensor by the key it has inside that design; recurrence is a design's only one
 * and so carries no tensor key. Tensor keys are opaque: they are never parsed.
 */
export type DesignTensorKey =
  | {
      readonly __isDesignTensor: true;
      readonly design: GlobalPObjectId;
      readonly type: Exclude<DesignTensorType, "recurrence">;
      readonly tensor: string;
    }
  | {
      readonly __isDesignTensor: true;
      readonly design: GlobalPObjectId;
      readonly type: "recurrence";
    };

/**
 * Canonically serialized {@link DesignTensorKey}. Canonical form makes two ids of the same tensor
 * equal as strings, so an id works as a map key and compares with `===`.
 */
export type DesignTensorId = Branded<CanonicalizedJson<DesignTensorKey>, "DesignTensorId">;

export function isDesignTensorKey(obj: unknown): obj is DesignTensorKey {
  if (typeof obj !== "object" || obj === null) return false;
  if (!("__isDesignTensor" in obj) || obj.__isDesignTensor !== true) return false;
  if (!("design" in obj) || !isGlobalPObjectId(obj.design)) return false;
  if (!("type" in obj)) return false;
  if (obj.type === "recurrence") return !("tensor" in obj);
  if (obj.type !== "trajectory" && obj.type !== "partition" && obj.type !== "panel") return false;
  return "tensor" in obj && typeof obj.tensor === "string";
}

export function isDesignTensorId(value: unknown): value is DesignTensorId {
  if (typeof value !== "string") return false;
  return isDesignTensorKey(parseJsonSafely(value));
}

/** The id of one tensor of one design. */
export function designTensorId(key: DesignTensorKey): DesignTensorId {
  return canonicalizeJson<DesignTensorKey>(key) as DesignTensorId;
}

/** The design and the tensor an id was made of. */
export function parseDesignTensorId(id: DesignTensorId): DesignTensorKey {
  return parseJson<DesignTensorKey>(id);
}

/**
 * The tensor an id names, or undefined when the design does not have it. Saves every reader the
 * switch over the four sections, and the flattened map most of them build to avoid it.
 */
export function designTensor(
  data: ExperimentDesignData,
  id: DesignTensorId,
): DesignTensor | undefined {
  const key = parseDesignTensorId(id);
  if (key.type === "recurrence") {
    return data.recurrence === null ? undefined : { type: "recurrence", ...data.recurrence };
  }
  if (key.type === "trajectory") {
    const trajectory = data.trajectories[key.tensor];
    return trajectory === undefined ? undefined : { type: "trajectory", ...trajectory };
  }
  if (key.type === "partition") {
    const partition = data.partitions[key.tensor];
    return partition === undefined ? undefined : { type: "partition", ...partition };
  }
  const panel = data.panels[key.tensor];
  return panel === undefined ? undefined : { type: "panel", ...panel };
}

/** Whether a pool object is a published experiment design. */
export function isExperimentDesignSpec(spec: PObjectSpec): spec is ExperimentDesignSpec {
  return spec.kind === EXPERIMENT_DESIGN_KIND && spec.name === EXPERIMENT_DESIGN_NAME;
}

/**
 * The axis whose values the design's positions name, or undefined when the annotation is
 * missing or unreadable. A consumer compares it with the first axis of a candidate column.
 *
 * No caller yet: the coverage check that needs it stays in Enrichment until a second block
 * wants it, so that its assumptions about abundance columns get settled against real specs.
 */
export function experimentDesignSampleAxis(spec: ExperimentDesignSpec): AxisId | undefined {
  const raw = spec.annotations?.[EXPERIMENT_DESIGN_SAMPLE_AXIS_ANNOTATION];
  return raw === undefined ? undefined : parseJsonSafely<AxisId, undefined>(raw);
}

/** The id the publisher gave this design, or undefined when it gave none. */
export function experimentDesignId(spec: ExperimentDesignSpec): string | undefined {
  return spec.domain?.[EXPERIMENT_DESIGN_ID_DOMAIN];
}

/** Every tensor of a design, as the ids a block stores a choice of. In section order. */
export function designTensorIds(
  design: GlobalPObjectId,
  data: ExperimentDesignData,
): DesignTensorId[] {
  const of = (type: Exclude<DesignTensorType, "recurrence">, tensors: Record<string, unknown>) =>
    Object.keys(tensors).map((tensor) =>
      designTensorId({ __isDesignTensor: true, design, type, tensor }),
    );
  return [
    ...of("trajectory", data.trajectories),
    ...of("partition", data.partitions),
    ...of("panel", data.panels),
    ...(data.recurrence === null
      ? []
      : [designTensorId({ __isDesignTensor: true, design, type: "recurrence" })]),
  ];
}

/** Every sample the design names, in the order its sections give them, each listed once. */
export function designSamples(data: ExperimentDesignData): string[] {
  const out = new Set<string>();
  const add = (positions: DesignPosition[]) => {
    for (const position of positions) for (const sample of position) out.add(sample);
  };
  for (const trajectory of Object.values(data.trajectories)) add(trajectory.positions);
  for (const partition of Object.values(data.partitions)) add(partition.positions);
  for (const panel of Object.values(data.panels)) {
    add([panel.anchor.reads]);
    for (const arm of panel.arms) add(arm.positions);
  }
  if (data.recurrence !== null) add(data.recurrence.positions);
  return [...out];
}

/**
 * Every sample of one tensor, in the order the tensor gives them, each listed once.
 *
 * A panel holds no samples of its own beyond its anchor: each arm names only the material it
 * starts from, so the arm's samples are collected through the trajectories that pass through
 * it. Returns undefined when the id names a tensor this design does not have.
 */
export function designTensorSamples(
  data: ExperimentDesignData,
  id: DesignTensorId,
): string[] | undefined {
  const key = parseDesignTensorId(id);
  const out = new Set<string>();
  const add = (positions: DesignPosition[]) => {
    for (const position of positions) for (const sample of position) out.add(sample);
  };
  if (key.type === "recurrence") {
    if (data.recurrence === null) return undefined;
    add(data.recurrence.positions);
  } else if (key.type === "trajectory") {
    const trajectory = data.trajectories[key.tensor];
    if (trajectory === undefined) return undefined;
    add(trajectory.positions);
  } else if (key.type === "partition") {
    const partition = data.partitions[key.tensor];
    if (partition === undefined) return undefined;
    add(partition.positions);
  } else {
    const panel = data.panels[key.tensor];
    if (panel === undefined) return undefined;
    add([panel.anchor.reads]);
    for (const arm of panel.arms) {
      add(arm.positions);
      for (const through of arm.trajectories) add(data.trajectories[through]?.positions ?? []);
    }
  }
  return [...out];
}

/**
 * The tensors an analysis block runs in one pass: a panel and the trajectories through its arms,
 * or a single tensor that no panel covers.
 *
 * A block filters these to the ones it can run; it does not regroup them. Enrichment keeps the
 * panels and the lone trajectories, a sort block wants the partitions.
 */
export type DesignAnalysis = {
  /** The panel the members hang off, where one covers them. First in `tensors`. */
  panel?: DesignTensorId;
  /** Members, the panel first where there is one. Never empty. */
  tensors: DesignTensorId[];
};

/**
 * Every analysis of one design, panels first, then the trajectories no panel covers, then the
 * partitions, then the recurrence.
 *
 * Grouping goes no further than a panel's own arms. Two tensors that belong together through the
 * design graph alone, such as a fork whose branches were pooled again, come out apart: the graph
 * is not published, and widening this rule later needs no schema change.
 *
 * Separate roots of one design never join, which is what keeps a ratio from crossing two
 * libraries. A trajectory named by the arms of two panels joins the first of them.
 */
export function designAnalyses(
  design: GlobalPObjectId,
  data: ExperimentDesignData,
): DesignAnalysis[] {
  const id = (type: Exclude<DesignTensorType, "recurrence">, tensor: string) =>
    designTensorId({ __isDesignTensor: true, design, type, tensor });
  const out: DesignAnalysis[] = [];
  const covered = new Set<string>();
  for (const tensor of Object.keys(data.panels)) {
    const panel = id("panel", tensor);
    const through: DesignTensorId[] = [];
    for (const arm of data.panels[tensor]!.arms) {
      for (const trajectory of arm.trajectories) {
        if (data.trajectories[trajectory] === undefined) continue;
        if (covered.has(trajectory)) continue;
        covered.add(trajectory);
        through.push(id("trajectory", trajectory));
      }
    }
    out.push({ panel, tensors: [panel, ...through] });
  }
  for (const tensor of Object.keys(data.trajectories)) {
    if (!covered.has(tensor)) out.push({ tensors: [id("trajectory", tensor)] });
  }
  for (const tensor of Object.keys(data.partitions)) {
    out.push({ tensors: [id("partition", tensor)] });
  }
  if (data.recurrence !== null) {
    out.push({ tensors: [designTensorId({ __isDesignTensor: true, design, type: "recurrence" })] });
  }
  return out;
}

/**
 * What a design calls group `group` of one tensor: the values of every axis at that group.
 *
 * A value that is a bare number does not name itself, so it is shown with the column it came
 * from ("selection 2"): a results row reading "2" says nothing. Columns read together as one
 * axis are joined by spaces, and separate axes by a middle dot, so a confound reads as two
 * names rather than one. Undefined when the tensor has no axis, or the group no values, and a
 * caller then falls back to the sample labels.
 */
export function designGroupName(
  label: DesignTensorLabel | undefined,
  group: number,
): string | undefined {
  if (label === undefined || label.axes.length === 0) return undefined;
  const named = label.axes
    .map((axis) =>
      (axis.values[group] ?? [])
        .map((value, at) =>
          value === "" ? "" : /^-?\d+(\.\d+)?$/.test(value) ? `${axis.cols[at]} ${value}` : value,
        )
        .filter((value) => value !== "")
        .join(" "),
    )
    .filter((value) => value !== "");
  return named.length > 0 ? named.join(" · ") : undefined;
}

/**
 * One column set of a label as a single tag: what the columns are called, and every value they
 * took over the tensor, each once. A set that varies inside a tensor says several things at
 * once, and this is how it reads as one.
 */
export function designLabelTag(column: DesignLabelColumn): [string, string] {
  const values = new Set(
    column.values.flatMap((cells) => cells ?? []).filter((cell) => cell !== ""),
  );
  return [column.cols.join("+"), [...values].join(" · ")];
}

/**
 * What a design calls one of its tensors, or undefined when the id names one it does not have.
 * Saves every reader the switch over the four sections.
 */
export function designTensorLabel(
  data: ExperimentDesignData,
  id: DesignTensorId,
): DesignTensorLabel | undefined {
  const key = parseDesignTensorId(id);
  if (key.type === "recurrence") return data.labels.recurrence;
  if (key.type === "trajectory") return data.labels.trajectories[key.tensor];
  if (key.type === "partition") return data.labels.partitions[key.tensor];
  return data.labels.panels[key.tensor];
}

/**
 * What a trajectory's label says `column` holds at each position: undefined where it differs
 * inside one position, null where a position has no reads, '' where it is blank.
 */
function columnAlong(
  label: DesignTensorLabel,
  column: string,
  positions: number,
): (string | null | undefined)[] {
  if (label.within.includes(column)) return Array<undefined>(positions).fill(undefined);
  const constant = label.constant.find(([name]) => name === column);
  if (constant !== undefined) return Array<string>(positions).fill(constant[1]);
  const set = [...label.axes, ...label.mixed].find((one) => one.cols.includes(column));
  if (set === undefined) return Array<string>(positions).fill("");
  const at = set.cols.indexOf(column);
  return Array.from({ length: positions }, (_, i) => set.values[i]?.[at] ?? null);
}

/** The one value a column holds over some positions, or undefined when it changes along them. */
function heldOver(values: (string | null | undefined)[]): string | undefined {
  const read = values.filter((value) => value !== null);
  if (read.length === 0 || read.includes(undefined)) return undefined;
  return new Set(read).size === 1 ? read[0] : undefined;
}

/**
 * The columns that tell the trajectories of one analysis apart: each holds one value along every
 * trajectory past the point they part, and not the same one on all of them.
 *
 * The trunk they share agrees with itself, so it is left out. A column that changes along a
 * trajectory, such as a round, says where on it you are rather than which one it is. Where no
 * column holds still that long, the first position past the fork names them, as it does for a
 * panel's arms. The panel itself is not compared: it is shaped differently from the trajectories
 * through it and would make them look apart on columns they agree on. An analysis with fewer than
 * two trajectories has nothing to tell apart.
 */
export function designFactors(data: ExperimentDesignData, analysis: DesignAnalysis): string[] {
  const members = analysis.tensors.flatMap((id) => {
    const key = parseDesignTensorId(id);
    if (key.type !== "trajectory") return [];
    const trajectory = data.trajectories[key.tensor];
    const label = data.labels.trajectories[key.tensor];
    if (trajectory === undefined || label === undefined) return [];
    return [{ positions: trajectory.positions.map(designPositionKey), label }];
  });
  const first = members[0];
  if (first === undefined || members.length < 2) return [];
  let fork = 0;
  while (
    members.every(
      ({ positions }) => fork < positions.length && positions[fork] === first.positions[fork],
    )
  )
    fork++;
  const columns = new Set(
    members.flatMap(({ label }) => [
      ...label.constant.map(([column]) => column),
      ...[...label.axes, ...label.mixed].flatMap((set) => set.cols),
      ...label.within,
    ]),
  );
  const tellApart = (end: (length: number) => number) =>
    [...columns].filter((column) => {
      const held = members.map(({ positions, label }) =>
        heldOver(columnAlong(label, column, positions.length).slice(fork, end(positions.length))),
      );
      return held.every((value) => value !== undefined) && new Set(held).size > 1;
    });
  const whole = tellApart((length) => length);
  return whole.length > 0 ? whole : tellApart(() => fork + 1);
}
