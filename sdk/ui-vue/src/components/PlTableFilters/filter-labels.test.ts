import type {
  ColumnUniversalId,
  PTableColumnSpec,
  PlDataTableColumnsMeta,
} from "@platforma-sdk/model";
import { Annotation } from "@platforma-sdk/model";
import { describe, expect, it } from "vitest";
import { filterColumnLabels } from "./filter-labels";

describe("filterColumnLabels", () => {
  it("tells the columns of a split apart by the model's labels", () => {
    const columns = [
      axis("Clonotype"),
      column("s1", { label: "Reads" }),
      column("s2", { label: "Reads" }),
    ];
    const meta = metaOf({ s1: "Reads / sample-0001", s2: "Reads / sample-0002" });
    expect(filterColumnLabels(columns, meta)).toEqual([
      "Clonotype",
      "Reads / sample-0001",
      "Reads / sample-0002",
    ]);
  });

  it("derives distinct labels where the model gives none", () => {
    const trace = (label: string) => JSON.stringify([{ type: "step", label }]);
    const columns = [
      column("a", { label: "Reads", trace: trace("First") }),
      column("b", { label: "Reads", trace: trace("Second") }),
    ];
    expect(filterColumnLabels(columns)).toEqual(["First", "Second"]);
  });

  it("names an axis without a label by its place", () => {
    expect(filterColumnLabels([axis("Clonotype"), axis()])).toEqual([
      "Clonotype",
      "Unlabeled axis 1",
    ]);
  });
});

function axis(label?: string): PTableColumnSpec {
  const id = { name: "key", type: "String" } as const;
  return {
    type: "axis",
    id,
    spec: { ...id, annotations: { ...(label !== undefined && { [Annotation.Label]: label }) } },
  };
}

function column(id: string, { label, trace }: { label: string; trace?: string }): PTableColumnSpec {
  return {
    type: "column",
    id: id as ColumnUniversalId,
    spec: {
      kind: "PColumn",
      name: "reads",
      valueType: "Int",
      axesSpec: [{ name: "key", type: "String" }],
      annotations: {
        [Annotation.Label]: label,
        ...(trace !== undefined && { [Annotation.Trace]: trace }),
      },
    },
  };
}

function metaOf(labels: Record<string, string>): PlDataTableColumnsMeta<string> {
  return {
    columns: Object.fromEntries(Object.entries(labels).map(([id, label]) => [id, { label }])),
    axes: {},
  };
}
