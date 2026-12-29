import type {
  ColumnUniversalId,
  PTableColumnId,
  PlDataTableColumnChanges,
  PlTableColumnIdJson,
} from "@platforma-sdk/model";
import { canonicalizeJson } from "@platforma-sdk/model";
import { describe, expect, it } from "vitest";
import type { ColumnLayout, DefaultColumnLayout } from "./column-changes";
import { applyColumnChanges, diffColumnLayout, readColumnChanges } from "./column-changes";

describe("diffColumnLayout", () => {
  const defaults = defaultLayout("label a b c d", "c d");
  const diff = (changed: ColumnLayout, previous: null | PlDataTableColumnChanges) =>
    diffColumnLayout({ defaults, layout: changed, previous });

  it("finds nothing in the default layout", () => {
    expect(diff(defaults, null)).toBeNull();
  });

  it("names only the columns the user shows and hides", () => {
    expect(diff(layout("label a b c d", "a d"), null)).toEqual(
      changes({ shown: ["c"], hidden: ["a"] }),
    );
  });

  it("stores one move for one moved column, wherever it went", () => {
    expect(diff(layout("label d a b c", "c d"), null)).toEqual(changes({ moved: [["d", null]] }));
    expect(diff(layout("label b c d a", "c d"), null)).toEqual(changes({ moved: [["a", "d"]] }));
  });

  it("stores one move less than the columns for a reversed order", () => {
    expect(diff(layout("label d c b a", "c d"), null)?.moved).toHaveLength(3);
  });

  it("forgets a change the user took back", () => {
    const previous = changes({ shown: ["c"], moved: [["d", null]] });
    expect(diff(defaults, previous)).toBeNull();
  });

  it("keeps what the user showed and hid while the defaults agree with it", () => {
    const previous = changes({ shown: ["b"], hidden: ["d"] });
    expect(diff(defaults, previous)).toEqual(previous);
  });

  it("forgets a choice that the user reverses while the defaults agree with it", () => {
    const previous = changes({ shown: ["b"], hidden: ["d"] });
    expect(diff(layout("label a b c d", "b c"), previous)).toEqual(
      changes({ shown: ["d"], hidden: ["b"] }),
    );
  });

  it("keeps the changes of columns the table lacks now", () => {
    const previous = changes({ shown: ["gone"], hidden: ["lost"], moved: [["gone", "a"]] });
    expect(diff(layout("label b a c d", "c d"), previous)).toEqual(
      changes({
        shown: ["gone"],
        hidden: ["lost"],
        moved: [
          ["gone", "a"],
          ["b", null],
        ],
      }),
    );
  });

  describe("while the column that a moved one follows is absent", () => {
    const all = defaultLayout("label a b c d e", "");
    const withoutA = defaultLayout("label b c d e", "");
    const orderOnceBack = ({
      previous,
      order,
    }: {
      previous: PlDataTableColumnChanges;
      order: string;
    }) => {
      const stored = diffColumnLayout({
        defaults: withoutA,
        layout: layout(order, ""),
        previous,
      });
      expect(applyColumnChanges(withoutA, stored).order, "order without the column").toEqual(
        ids(order),
      );
      return applyColumnChanges(all, stored).order;
    };

    it("keeps the move when the user moves another column", () => {
      const previous = changes({ moved: [["d", "a"]] });
      expect(orderOnceBack({ previous, order: "label c b d e" })).toEqual(ids("label c a d b e"));
    });

    it("keeps the moves that build on it", () => {
      const previous = changes({
        moved: [
          ["d", "a"],
          ["e", "d"],
        ],
      });
      expect(orderOnceBack({ previous, order: "label c b d e" })).toEqual(ids("label c a d e b"));
      expect(orderOnceBack({ previous, order: "label b d e c" })).toEqual(ids("label a d e c b"));
    });

    it("forgets the move when the user moves the same column, left or right", () => {
      const previous = changes({ moved: [["d", "a"]] });
      expect(orderOnceBack({ previous, order: "label b d c e" })).toEqual(ids("label a b d c e"));
      expect(orderOnceBack({ previous, order: "label b c e d" })).toEqual(ids("label a b c e d"));
    });

    it("keeps what the user hides and shows", () => {
      const previous = changes({ shown: ["a"], hidden: ["b"], moved: [["d", "a"]] });
      expect(
        diffColumnLayout({ defaults: withoutA, layout: layout("label c b d e", "b"), previous }),
      ).toEqual(
        changes({
          shown: ["a"],
          hidden: ["b"],
          moved: [
            ["d", "a"],
            ["c", null],
          ],
        }),
      );
    });
  });

  it("keeps a column moved to the front there when a locked column goes away", () => {
    const withSample: DefaultColumnLayout = {
      ...defaultLayout("label sample a b c", ""),
      locked: new Set(ids("label sample")),
    };
    const stored = diffColumnLayout({
      defaults: withSample,
      layout: layout("label sample c a b", ""),
      previous: null,
    });
    expect(applyColumnChanges(withSample, stored).order).toEqual(ids("label sample c a b"));
    expect(applyColumnChanges(defaultLayout("label a b c", ""), stored).order).toEqual(
      ids("label c a b"),
    );
  });

  it("reads a list that has a locked column in the middle", () => {
    const threeColumns = defaultLayout("label a b c", "");
    const stored = readColumnChanges(threeColumns, {
      gridState: { columnOrder: { orderedColIds: ids("a label c b") } },
      hiddenColIds: null,
      columnChanges: null,
    });
    expect(applyColumnChanges(threeColumns, stored).order).toEqual(ids("label a c b"));
  });

  it("brings a column back next to a neighbor that was moved itself", () => {
    const previous = changes({
      moved: [
        ["a", "c"],
        ["z", "a"],
      ],
    });
    const stored = diffColumnLayout({
      defaults: defaultLayout("label a b c d", ""),
      layout: layout("label d b c a", ""),
      previous,
    });
    expect(applyColumnChanges(defaultLayout("label a b c d z", ""), stored).order).toEqual(
      ids("label d b c a z"),
    );
  });

  it("restores any layout it was given", () => {
    // Taking every `step`-th of a prime number of columns, round and round, visits each once.
    const names = Array.from({ length: 13 }, (_, index) => `c${index}`);
    const manyDefaults = defaultLayout(`label ${names.join(" ")}`, "c1 c5 c9");
    const steps = names.keys().filter((step) => step > 0);
    for (const step of steps) {
      const shuffled = names.map((_, index) => names[(index * step + 5) % names.length]);
      const hidden = names.filter((name) => shuffled.indexOf(name) % 3 === 0).join(" ");
      const wanted = layout(`label ${shuffled.join(" ")}`, hidden);
      const restored = applyColumnChanges(
        manyDefaults,
        diffColumnLayout({ defaults: manyDefaults, layout: wanted, previous: null }),
      );
      expect(restored.order).toEqual(wanted.order);
      expect(new Set(restored.hidden)).toEqual(new Set(wanted.hidden));
    }
  });
});

describe("applyColumnChanges", () => {
  it("gives a new column its default place and visibility", () => {
    const stored = changes({ shown: ["opt1"], moved: [["b", null]] });
    expect(
      applyColumnChanges(defaultLayout("label a new b opt1 opt2", "opt1 opt2"), stored),
    ).toEqual(layout("label b a new opt1 opt2", "opt2"));
  });

  it("leaves a column in its default place when the one before it is gone", () => {
    expect(
      applyColumnChanges(defaultLayout("label a b", ""), changes({ moved: [["b", "gone"]] })),
    ).toEqual(layout("label a b", ""));
  });

  it("keeps the locked columns first when a column was moved to the very front", () => {
    expect(
      applyColumnChanges(defaultLayout("label a b", ""), changes({ moved: [["b", null]] })).order,
    ).toEqual(layout("label b a", "").order);
  });
});

describe("readColumnChanges", () => {
  const defaults = defaultLayout("label a b opt1 opt2", "opt1 opt2");
  const stored = (order: string, hidden: string) => ({
    gridState: {
      columnOrder: { orderedColIds: ids(order) },
      columnVisibility: { hiddenColIds: ids(hidden) },
    },
    hiddenColIds: null,
  });

  it("reads nothing from the lists an earlier version stored for an untouched table", () => {
    expect(readColumnChanges(defaults, stored("label a b opt1 opt2", "opt1 opt2"))).toBeNull();
  });

  it("hides an optional column that the stored order does not know", () => {
    expect(readColumnChanges(defaults, stored("label a b opt1", ""))).toEqual(
      changes({ shown: ["opt1"] }),
    );
  });

  it("keeps a hidden column the table lacks now", () => {
    expect(readColumnChanges(defaults, stored("label a b opt1 opt2", "gone opt1 opt2"))).toEqual(
      changes({ hidden: ["gone"] }),
    );
  });

  it("takes an exact hidden list without an order, as a block writes it", () => {
    expect(readColumnChanges(defaults, { gridState: {}, hiddenColIds: [ref("a")] })).toEqual(
      changes({ shown: ["opt1", "opt2"], hidden: ["a"] }),
    );
  });

  it("keeps the moved columns when a block writes only a hidden list", () => {
    const columnChanges = changes({ hidden: ["a"], moved: [["b", null]] });
    expect(
      readColumnChanges(defaults, { gridState: {}, hiddenColIds: [ref("opt1")], columnChanges }),
    ).toEqual(changes({ shown: ["opt2"], moved: [["b", null]] }));
  });

  it("restores an order list that lacks a column the stored changes move", () => {
    const manyDefaults = defaultLayout("label a b c d e f", "");
    const columnChanges = changes({
      moved: [
        ["c", "e"],
        ["b", "c"],
      ],
    });
    const listed = ids("label a e b d f");
    const read = readColumnChanges(manyDefaults, {
      gridState: { columnOrder: { orderedColIds: listed } },
      hiddenColIds: null,
      columnChanges,
    });
    const { order } = applyColumnChanges(manyDefaults, read);
    expect(order.filter((colId) => listed.includes(colId))).toEqual(listed);
  });

  it("reads the stored changes of an entry without such lists", () => {
    const columnChanges = changes({ hidden: ["a"] });
    expect(readColumnChanges(defaults, { gridState: {}, hiddenColIds: null, columnChanges })).toBe(
      columnChanges,
    );
    expect(readColumnChanges(defaults, { gridState: {}, hiddenColIds: null })).toBeNull();
  });
});

// Fixtures: columns are written as space-separated names; `label` is locked

function ref(name: string): PTableColumnId {
  return { type: "column", id: name as ColumnUniversalId };
}

function ids(names: string): PlTableColumnIdJson[] {
  return names
    .split(" ")
    .filter((name) => name !== "")
    .map((name) => canonicalizeJson<PTableColumnId>(ref(name)));
}

function layout(order: string, hidden: string): ColumnLayout {
  return { order: ids(order), hidden: ids(hidden) };
}

function defaultLayout(order: string, hidden: string): DefaultColumnLayout {
  return { ...layout(order, hidden), locked: new Set(ids("label")) };
}

function changes({
  shown = [],
  hidden = [],
  moved = [],
}: {
  shown?: string[];
  hidden?: string[];
  moved?: [column: string, after: null | string][];
}): PlDataTableColumnChanges {
  return {
    shown: shown.map(ref),
    hidden: hidden.map(ref),
    moved: moved.map(([column, after]) => ({
      column: ref(column),
      after: after === null ? null : ref(after),
    })),
  };
}
