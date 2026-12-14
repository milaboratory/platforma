import type { PoolColumn } from "@milaboratories/pl-middle-layer";
import {
  asBlockId,
  createColumnDiscoveredId,
  createGlobalPObjectId,
  type AxisSpec,
  type ColumnUniversalId,
  type PColumnSpec,
} from "@milaboratories/pl-model-common";

export const SAMPLE: AxisSpec = { name: "sample", type: "String" };
export const CLONE: AxisSpec = { name: "clone", type: "Long" };

export function column(
  blockId: string,
  name: string,
  axes: AxisSpec[],
  label?: string,
): PoolColumn {
  const spec: PColumnSpec = {
    kind: "PColumn",
    name,
    valueType: "Double",
    axesSpec: axes,
    ...(label !== undefined ? { annotations: { "pl7.app/label": label } } : {}),
  };
  return {
    columnId: createGlobalPObjectId(blockId, name),
    ref: { __isRef: true, blockId, name },
    exportName: name,
    producedBy: asBlockId(blockId),
    spec,
  };
}

export const READS = column("qc", "reads", [SAMPLE], "Reads");
export const QUALITY = column("qc", "quality", [SAMPLE], "Quality");
export const COUNT = column("clones", "count", [SAMPLE, CLONE], "Count");
export const OTHER = column("other", "other", [
  { name: "sample", type: "String", domain: { d: "x" } },
]);
export const POOL = [READS, QUALITY, COUNT, OTHER];

// A column of a second block with the same spec as READS: the pool listing leaves it out.
export const HIDDEN = column("qc2", "reads", [SAMPLE], "Reads");

// `description` is over `donor`, which a linker column maps to `sample`; the discovered id of
// `description` reached through the linker joins onto columns over `sample`.
export const DONOR: AxisSpec = { name: "donor", type: "String" };
export const LINK = column("meta", "link", [SAMPLE, DONOR]);
export const DESCRIPTION = column("meta", "description", [DONOR], "Description");
export const DISCOVERED: PoolColumn = {
  columnId: createColumnDiscoveredId({
    column: DESCRIPTION.columnId,
    path: [{ type: "linker", column: LINK.columnId }],
  }),
  exportName: "description",
  path: [LINK.columnId],
  producedBy: DESCRIPTION.producedBy,
  spec: DESCRIPTION.spec,
};

// `regionName` is over `region`, reached from `name` through two linkers: name -> group, then
// group -> region. Each linker join projects out the side it joins on, so the rows of its
// discovered id are over `name`, not over `region`.
export const NAME: AxisSpec = { name: "name", type: "String" };
export const GROUP: AxisSpec = { name: "group", type: "String" };
export const REGION: AxisSpec = { name: "region", type: "String" };
export const VALUE = column("t", "value", [NAME], "Value");
export const NAME_GROUP = column("t", "nameGroup", [NAME, GROUP]);
export const GROUP_REGION = column("t", "groupRegion", [GROUP, REGION]);
export const REGION_NAME = column("t", "regionName", [REGION], "Region name");
export const REGION_SIZE = column("t", "regionSize", [REGION], "Region size");
export const REGION_BY_NAME: PoolColumn = {
  columnId: createColumnDiscoveredId({
    column: REGION_NAME.columnId,
    path: [
      { type: "linker", column: NAME_GROUP.columnId },
      { type: "linker", column: GROUP_REGION.columnId },
    ],
  }),
  exportName: "regionName",
  path: [NAME_GROUP.columnId, GROUP_REGION.columnId],
  producedBy: REGION_NAME.producedBy,
  spec: REGION_NAME.spec,
};

/** Every column the fake project finds by id, those the listing leaves out included. */
export const BY_ID = [
  ...POOL,
  HIDDEN,
  LINK,
  DESCRIPTION,
  DISCOVERED,
  VALUE,
  NAME_GROUP,
  GROUP_REGION,
  REGION_NAME,
  REGION_SIZE,
  REGION_BY_NAME,
];
export const lookUp = (id: ColumnUniversalId) => BY_ID.find((c) => c.columnId === id);

export const colEntry = (c: PoolColumn) => ({ entry: { type: "column", column: c.columnId } });
