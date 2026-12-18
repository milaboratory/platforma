import type {
  PColumnSpec,
  PlRef,
  PObjectId,
  RelaxedColumnSelector,
} from "@milaboratories/pl-model-common";
import { PColumnName, hasColumnSplitLayer } from "@milaboratories/pl-model-common";
import { uniq } from "es-toolkit";
import type { RenderCtxBase } from "../../../render";
import type { ColumnRecipe, ColumnsSource } from "../../../columns";
import { ColumnsCollection, hasSingleDataColumn } from "../../../columns";
import type { ColumnsSelectorConfig } from "./createPlDataTableV3";

export type DiscoverTableColumnOptions = {
  sources?: ColumnsSource[];
  anchors: Record<string, PlRef | PObjectId | PColumnSpec | RelaxedColumnSelector>;
  selector: ColumnsSelectorConfig;
};

/** Split of discovered columns into anchor-matching (primary) and the rest. */
export type DiscoveredTableColumns = {
  readonly primary: ColumnRecipe[];
  readonly secondary: ColumnRecipe[];
};

/**
 * Discover columns from sources/anchors and split them into primary
 * (direct anchor hits — zero-hop, query is a bare column) and secondary
 * (reached via a linker chain, query carries a join).
 */
export function discoverTableColumns(
  ctx: RenderCtxBase,
  options: DiscoverTableColumnOptions,
): DiscoveredTableColumns {
  const discoveredColumns = ColumnsCollection(options.sources, { ctx: ctx.ctx })
    .discover({ ...options.selector, anchors: options.anchors })
    .getColumns();

  const primary: ColumnRecipe[] = [];
  const secondary: ColumnRecipe[] = [];
  for (const col of discoveredColumns) {
    if (hasSingleDataColumn(col)) primary.push(col);
    else secondary.push(col);
  }
  return { primary, secondary };
}

/**
 * Discover label columns matching the axes of the given value columns from
 * ctx providers. Returns a list of label {@link ColumnRecipe}s.
 *
 * Primary columns are used as anchors for axis-aware label discovery.
 * `maxHops` is taken from the longest linker chain present in `columns`.
 */
export function discoverLabelColumns(
  ctx: Pick<RenderCtxBase, "ctx">,
  primary: ColumnRecipe[],
): ColumnRecipe[] {
  // A split column is in no source, so its spec never resolves as an anchor.
  const anchorSpecs = primary
    .filter(({ id }) => !hasColumnSplitLayer(id))
    .map((column) => column.getSpec());
  if (anchorSpecs.length === 0) {
    return [];
  }
  const axisNames = uniq(
    primary.flatMap((column) => column.getSpec().axesSpec.map(({ name }) => name)),
  );
  return ColumnsCollection(undefined, { ctx: ctx.ctx })
    .discover({
      include: axisNames.map((axisName) => ({
        name: { type: "exact", value: PColumnName.Label },
        axes: [{ name: { type: "exact", value: axisName } }],
      })),
      anchors: Object.fromEntries(anchorSpecs.map((spec, index) => [`anchor_${index}`, spec])),
      maxHops: 0,
    })
    .getColumns();
}
