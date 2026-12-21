import type {
  ColumnUniversalId,
  PTableColumnId,
  PTableColumnSpec,
  PTableHandle,
  PTableSorting,
  PlDataTableStateV2,
  PlDataTableStateV2CacheEntry,
} from "@platforma-sdk/model";
import { mount } from "@vue/test-utils";
import type { GridApi } from "ag-grid-enterprise";
import { delay } from "es-toolkit";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, shallowRef } from "vue";
import type { PlAgDataTableV2Row, PlDataTableSettingsV2 } from "../types";

const hoisted = vi.hoisted(() => ({ driver: {} }));

// The CSV exporter reaches the pf-spec WASM module, which cannot initialize
// under jsdom; nothing here exercises export.
vi.mock("@milaboratories/pf-spec-driver", () => ({ SpecDriver: class {} }));
vi.mock("@milaboratories/columns-collection-driver", () => ({
  ColumnsCollectionDriverImpl: class {},
}));
vi.mock("@platforma-sdk/model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@platforma-sdk/model")>()),
  getRawPlatformaInstance: () => ({ pFrameDriver: hoisted.driver }),
}));

const { activateAgGrid } = await import("../../../composition/AgGrid");
const { canonicalizeJson, createPlDataTableStateV2, upgradePlDataTableStateV2 } =
  await import("@platforma-sdk/model");
const PlAgDataTableV2 = (await import("../PlAgDataTableV2.vue")).default;
const { PlAgGridColumnManager } = await import("../../PlAgGridColumnManager");

const SOURCE = "src-1";
/** How long the specs of a slow source take: less than `settle` waits. */
const SLOW_SPECS_MS = 100;

beforeAll(() => activateAgGrid());
afterEach(() => {
  document.body.innerHTML = "";
});

describe("PlAgDataTableV2 column state", () => {
  it("stores nothing about the columns of a table the user did not touch", async () => {
    const table = await mountTable(createPlDataTableStateV2(), ["a", "b", "opt1?"]);
    expect(table.shownColumns()).toEqual(["sample", "a", "b"]);
    expect(table.entry()).toMatchObject({ gridState: {}, hiddenColIds: null, columnChanges: null });
    // The one write points the state at the source on screen.
    expect(table.writes).toHaveLength(1);
    table.unmount();
  });

  it("stores what the user changes, and brings it back", async () => {
    const table = await mountTable(createPlDataTableStateV2(), ["a", "b", "opt1?", "opt2?"]);
    table.api().setColumnsVisible([colId("a")], false);
    table.api().setColumnsVisible([colId("opt2")], true);
    table.api().moveColumns([colId("opt2")], 2);
    await settle();
    expect(table.entry()).toMatchObject({
      gridState: {},
      hiddenColIds: null,
      columnChanges: {
        shown: [ref("opt2")],
        hidden: [ref("a")],
        moved: [{ column: ref("opt2"), after: null }],
      },
    });
    const stored = table.state();
    table.unmount();

    const reopened = await mountTable(stored, ["a", "b", "opt1?", "opt2?"]);
    expect(reopened.shownColumns()).toEqual(["sample", "opt2", "b"]);
    expect(reopened.writes).toHaveLength(0);
    reopened.unmount();
  });

  it("reopens a sorted table in one grid, with its row count and hidden columns", async () => {
    const table = await mountTable(createPlDataTableStateV2(), ["a", "opt1?"]);
    table.api().applyColumnState({ state: [{ colId: colId("a"), sort: "desc" }] });
    await settle();
    const grid = Number(table.api().getGridId());
    const stored = table.state();
    table.unmount();

    const reopened = await mountTable(stored, ["a", "opt1?"]);
    expect(reopened.sortedBy()).toEqual([colId("a")]);
    expect(reopened.shownColumns()).toEqual(["sample", "a"]);
    expect(reopened.rowCount()).toMatch(/^\d+ rows?$/);
    expect(Number(reopened.api().getGridId())).toBe(grid + 1);
    reopened.unmount();
  });

  it("keeps a saved sorting on a column that the table lacks, without a write", async () => {
    const table = await mountTable(createPlDataTableStateV2(), ["a"]);
    table.writeEntryAsAnotherAuthor({ sorting: [ascendingBy("gone")] });
    const stored = table.state();
    table.unmount();

    const reopened = await mountTable(stored, ["a"]);
    expect(reopened.sortedBy()).toEqual([]);
    expect(reopened.entry().sorting).toEqual([ascendingBy("gone")]);
    expect(reopened.writes).toHaveLength(0);
    reopened.unmount();

    const returned = await mountTable(stored, ["a", "gone"]);
    expect(returned.sortedBy()).toEqual([colId("gone")]);
    returned.unmount();
  });

  it("shows the row count of a source with another sorting than the one before", async () => {
    const table = await mountTable(createPlDataTableStateV2(), ["a", "b"]);
    table.api().applyColumnState({ state: [{ colId: colId("a"), sort: "desc" }] });
    await settle();
    table.writeEntryOfSource("src-2", { sorting: [ascendingBy("b")] });
    table.showSlowSource("src-2", ["a", "b"]);
    await settle();
    expect(table.sortedBy()).toEqual([colId("b")]);
    expect(table.rowCount()).toMatch(/^\d+ rows?$/);
    table.unmount();
  });

  it("gives columns that appear later their default place and visibility, without a write", async () => {
    const table = await mountTable(createPlDataTableStateV2(), ["a", "c", "opt1?"]);
    table.api().setColumnsVisible([colId("c")], false);
    await settle();
    const writes = table.writes.length;

    await table.setColumns(["a", "b", "c", "opt1?", "opt2?"]);
    expect(table.allColumns()).toEqual(["sample", "a", "b", "c", "opt1", "opt2"]);
    expect(table.shownColumns()).toEqual(["sample", "a", "b"]);
    expect(table.writes).toHaveLength(writes);
    table.unmount();
  });

  it("keeps a move that the model updates right after", async () => {
    const table = await mountTable(createPlDataTableStateV2(), ["a", "b", "c"]);
    const grid = table.api().getGridId();
    table.api().moveColumns([colId("c")], 2);
    await table.setColumns(["a", "b", "c", "d"]);
    expect(table.allColumns()).toEqual(["sample", "c", "a", "b", "d"]);
    expect(table.entry().columnChanges?.moved).toMatchObject([{ column: ref("c") }]);
    expect(table.api().getGridId()).toBe(grid);
    table.unmount();
  });

  it("shows and keeps the order and visibility that another author writes", async () => {
    const table = await mountTable(createPlDataTableStateV2(), ["a", "b", "c", "opt1?"]);
    const columnChanges = {
      shown: [ref("opt1")],
      hidden: [ref("a")],
      moved: [{ column: ref("c"), after: ref("a") }],
    };
    table.writeEntryAsAnotherAuthor({ columnChanges });
    await settle();
    expect(table.allColumns()).toEqual(["sample", "a", "c", "b", "opt1"]);
    expect(table.shownColumns()).toEqual(["sample", "c", "b", "opt1"]);
    expect(table.entry()).toMatchObject({ columnChanges });

    table.writeEntryAsAnotherAuthor({ hiddenColIds: [ref("b")] });
    await settle();
    expect(table.shownColumns()).toEqual(["sample", "a", "c", "opt1"]);
    expect(table.entry()).toMatchObject({
      hiddenColIds: null,
      columnChanges: { ...columnChanges, hidden: [ref("b")] },
    });
    table.unmount();
  });

  it("keeps what another author writes to a source the table is leaving", async () => {
    const table = await mountTable(createPlDataTableStateV2(), ["a", "b"]);
    table.showSlowSource("src-2", ["x"]);
    await nextTick();
    const written = {
      sorting: [ascendingBy("a")],
      columnChanges: { shown: [], hidden: [ref("b")], moved: [] },
    };
    table.writeEntryAsAnotherAuthor(written);
    await settle();
    expect(table.allColumns()).toEqual(["sample", "x"]);
    expect(table.entry()).toMatchObject({ sourceId: SOURCE, ...written });
    table.unmount();
  });

  it("turns the full lists of an earlier version into changes with one write", async () => {
    const order = ["b", "a", "opt1", "opt2"].map(colId);
    const hidden = ["opt2"];
    const state: PlDataTableStateV2 = {
      ...createPlDataTableStateV2(),
      stateCache: [
        {
          sourceId: SOURCE,
          gridState: {
            columnOrder: { orderedColIds: order },
            columnVisibility: { hiddenColIds: hidden.map(colId) },
          },
          sorting: null,
          hiddenColIds: hidden.map(ref),
          sheetsState: [],
          filtersState: null,
          defaultFiltersState: null,
        },
      ],
      pTableParams: { ...createPlDataTableStateV2().pTableParams, sourceId: SOURCE },
    };
    const table = await mountTable(state, ["a", "b", "opt1?", "opt2?", "opt3?"]);
    expect(table.shownColumns()).toEqual(["sample", "b", "a", "opt1"]);
    expect(table.entry()).toMatchObject({ gridState: {}, hiddenColIds: null });
    expect(table.entry().columnChanges).toMatchObject({ shown: [ref("opt1")], hidden: [] });
    expect(table.entry().columnChanges?.moved).toHaveLength(1);
    expect(table.writes).toHaveLength(1);
    table.unmount();
  });
});

// Fixtures: columns are written as names, an optional one with a `?` at its end

function ref(name: string): PTableColumnId {
  return { type: "column", id: name as ColumnUniversalId };
}

function colId(name: string) {
  return canonicalizeJson<PTableColumnId>(ref(name));
}

function ascendingBy(name: string): PTableSorting {
  return { column: ref(name), ascending: true, naAndAbsentAreLeastValues: true };
}

function specs(columns: string[]): PTableColumnSpec[] {
  const axis = {
    name: "sample",
    type: "String",
    annotations: { "pl7.app/label": "sample" },
  } as const;
  return [
    { type: "axis", id: { name: "sample", type: "String" }, spec: axis },
    ...columns.map((column): PTableColumnSpec => {
      const name = column.replace("?", "");
      return {
        type: "column",
        id: name as ColumnUniversalId,
        spec: {
          kind: "PColumn",
          name,
          valueType: "Int",
          axesSpec: [axis],
          annotations: {
            "pl7.app/label": name,
            ...(column.endsWith("?") && { "pl7.app/table/visibility": "optional" }),
          },
        },
      };
    }),
  ];
}

/** Waits for the grid's debounced state reports and the writes that follow them. */
async function settle() {
  await delay(400);
}

/** Mounts the table over a state that a write reaches at once, and records the writes. */
async function mountTable(initial: PlDataTableStateV2, columns: string[]) {
  const columnsByHandle = new Map([["full-1", columns]]);
  hoisted.driver = {
    getSpec: async (handle: PTableHandle) => {
      if (String(handle) === "slow") {
        await delay(SLOW_SPECS_MS);
      }
      return specs(columnsByHandle.get(handle) ?? []);
    },
    getShape: async () => ({ rows: 0, columns: 0 }),
    getData: async () => [],
  };
  const settings = ({
    handle,
    sourceId = SOURCE,
  }: {
    handle: string;
    sourceId?: string;
  }): PlDataTableSettingsV2 => ({
    sourceId,
    sheets: [],
    pending: false,
    model: {
      sourceId,
      fullTableHandle: handle as PTableHandle,
      visibleTableHandle: handle as PTableHandle,
    },
  });
  const state = shallowRef(initial);
  const shown = shallowRef(settings({ handle: "full-1" }));
  const writes: PlDataTableStateV2[] = [];
  const wrapper = mount(
    defineComponent(
      () => () =>
        h(PlAgDataTableV2, {
          modelValue: state.value,
          "onUpdate:modelValue": (next: PlDataTableStateV2) => {
            writes.push(next);
            state.value = next;
          },
          settings: shown.value,
        }),
    ),
    { attachTo: document.body },
  );
  await settle();

  const api = (): GridApi<PlAgDataTableV2Row> =>
    wrapper.findComponent(PlAgGridColumnManager).props("api");
  const names = (gridColumns: { getColDef: () => { headerName?: string } }[]) =>
    gridColumns.map((column) => column.getColDef().headerName).slice(1);
  return {
    writes,
    api,
    state: () => state.value,
    entry: (): PlDataTableStateV2CacheEntry => upgradePlDataTableStateV2(state.value).stateCache[0],
    allColumns: () => names(api().getAllGridColumns()),
    shownColumns: () => names(api().getAllDisplayedColumns()),
    sortedBy: () =>
      api()
        .getColumnState()
        .filter(({ sort }) => sort)
        .map((column) => column.colId),
    rowCount: () => document.querySelector(".ag-status-bar")?.textContent?.trim(),
    setColumns: async (next: string[]) => {
      columnsByHandle.set("full-2", next);
      shown.value = settings({ handle: "full-2" });
      await settle();
    },
    showSlowSource: (sourceId: string, next: string[]) => {
      columnsByHandle.set("slow", next);
      shown.value = settings({ handle: "slow", sourceId });
    },
    writeEntryAsAnotherAuthor: (patch: Partial<PlDataTableStateV2CacheEntry>) => {
      const current = upgradePlDataTableStateV2(state.value);
      const [entry, ...others] = current.stateCache;
      state.value = { ...current, stateCache: [{ ...entry, ...patch }, ...others] };
    },
    writeEntryOfSource: (sourceId: string, patch: Partial<PlDataTableStateV2CacheEntry>) => {
      const current = upgradePlDataTableStateV2(state.value);
      const entry = { ...current.stateCache[0], sourceId, ...patch };
      state.value = { ...current, stateCache: [entry, ...current.stateCache] };
    },
    unmount: () => wrapper.unmount(),
  };
}
