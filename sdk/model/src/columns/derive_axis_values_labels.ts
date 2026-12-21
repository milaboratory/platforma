import type { AxisId } from "@milaboratories/pl-model-common";
import { canonicalizeAxisId, getAxisId, PColumnName } from "@milaboratories/pl-model-common";
import type { ColumnRecipe } from "./column_recipes";
import type { ColumnsSource } from "./column_providers";
import { ColumnsCollection, isColumnsCollection } from "./columns_collection";
import type { GlobalCfgRenderCtx } from "../render/internal";
import { TreeNodeAccessor } from "../render";
import { hasReachableData } from "./utils";

const RT_JSON = "PColumnData/Json";
const RT_JSON_PARTITIONED = "PColumnData/JsonPartitioned";

type LabelColumnsSource = ColumnsCollection | (ColumnsCollection | ColumnsSource)[];

/** The `pl7.app/label` columns of the source that label one axis. Reads specs only. */
function axisLabelColumns(
  source: undefined | LabelColumnsSource,
  opts: undefined | { ctx?: GlobalCfgRenderCtx },
): ColumnRecipe[] {
  const collection =
    source === undefined
      ? ColumnsCollection(undefined, opts)
      : isColumnsCollection(source)
        ? source
        : ColumnsCollection(source, opts);

  return collection
    .filter({ include: { name: [{ type: "exact", value: PColumnName.Label }] } })
    .getColumns()
    .filter((column) => column.getSpec().axesSpec.length === 1);
}

/**
 * Finds the `pl7.app/label` columns of the given source and gives the one that labels an axis.
 *
 * Reads no data, so it finds a label column however its data is stored. Use it where the labels
 * are read later by a party that reads column data, such as the table UI through the PFrame
 * driver. {@link deriveAxisValuesLabels} reads the labels in the model and gets them only from
 * columns stored as inline JSON.
 *
 * Defaults to the ambient render ctx: current block outputs and the result pool.
 */
export function findAxisLabelColumns(
  source?: LabelColumnsSource,
  opts?: { ctx?: GlobalCfgRenderCtx },
): (axisId: AxisId) => ColumnRecipe | undefined {
  const byAxis = new Map(
    axisLabelColumns(source, opts).map((column) => [
      canonicalizeAxisId(getAxisId(column.getSpec().axesSpec[0])),
      column,
    ]),
  );
  return (axisId) => byAxis.get(canonicalizeAxisId(axisId));
}

/**
 * Build an `axisValuesLabels` callback by discovering `pl7.app/label` columns
 * from the given source, eagerly materialising their value→label maps, and
 * keying them by canonical axis id.
 *
 * Modern replacement for `ctx.resultPool.findLabels` — uses the new
 * column-access mechanism (filtered {@link ColumnsCollection}) instead of
 * walking the raw result pool.
 *
 * Pair with {@link splitByAxes} (or any consumer expecting the
 * `(axisId) => Record<axisValue, label>` shape).
 *
 * Skips:
 *  - recipes whose data is not directly readable (see `hasReachableData`);
 *  - label columns whose `axesSpec.length !== 1`;
 *  - label columns whose data resource type isn't `PColumnData/Json` /
 *    `PColumnData/JsonPartitioned`.
 */
export function deriveAxisValuesLabels(
  source?: LabelColumnsSource,
  opts?: { ctx?: GlobalCfgRenderCtx },
): (axisId: AxisId) => Record<string | number, string> | undefined {
  const labelCols = axisLabelColumns(source, opts);

  const byAxis = labelCols.reduce<Map<string, Record<string | number, string>>>((map, col) => {
    if (!hasReachableData(col)) return map;
    const spec = col.getSpec();

    const data = col.getData();
    if (!(data instanceof TreeNodeAccessor)) return map;

    const labelMap = readLabelMap(data);
    if (!labelMap) return map;

    map.set(canonicalizeAxisId(getAxisId(spec.axesSpec[0])), labelMap);
    return map;
  }, new Map());

  return (axisId) => byAxis.get(canonicalizeAxisId(axisId));
}

function readLabelMap(acc: TreeNodeAccessor): undefined | Record<string | number, string> {
  const rt = acc.resourceType.name;

  if (rt === RT_JSON) {
    const json = acc.getDataAsJson<{ data?: Record<string, string> }>();
    return json?.data ? parseLabelKeys(json.data) : undefined;
  }

  if (rt === RT_JSON_PARTITIONED) {
    return acc.listInputFields().reduce<Record<string | number, string>>((merged, partKey) => {
      const part = acc.resolve({
        field: partKey,
        assertFieldType: "Input",
        ignoreError: true,
      });
      if (!part) return merged;
      const json = part.getDataAsJson<{ data?: Record<string, string> }>();
      if (!json?.data) return merged;
      return Object.assign(merged, parseLabelKeys(json.data));
    }, {});
  }

  return undefined;
}

function parseLabelKeys(raw: Record<string, string>): Record<string | number, string> {
  return Object.entries(raw).reduce<Record<string | number, string>>((acc, [k, v]) => {
    try {
      const parsed = JSON.parse(k);
      acc[Array.isArray(parsed) ? parsed[0] : parsed] = v;
    } catch {
      acc[k] = v;
    }
    return acc;
  }, {});
}
