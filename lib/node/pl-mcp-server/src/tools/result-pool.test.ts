import type { PoolColumn, PoolColumns, PoolColumnsQuery } from "@milaboratories/pl-middle-layer";
import {
  asBlockId,
  asProjectId,
  createGlobalPObjectId,
  stringifyColumnDiscoveredId,
  type BlockId,
  type ColumnUniversalId,
  type PColumnSpec,
} from "@milaboratories/pl-model-common";
import { describe, expect, test } from "vitest";
import { columnIdInput } from "./ids";
import {
  columnSelectorInput,
  legacySelectorInput,
  listPoolColumnsResult,
  poolAnchorInput,
  poolColumnResult,
  type PoolProject,
} from "./result-pool";

/** The JSON of a tool result, or its error text prefixed with `ERROR: `. */
function out(result: { content: { text: string }[]; isError?: boolean }): any {
  const text = result.content[0].text;
  return result.isError ? `ERROR: ${text}` : JSON.parse(text);
}

const PROJECT = asProjectId("project-1");
const UPPER = asBlockId("upper");
const LOWER = asBlockId("lower");

function spec(name: string, valueType: PColumnSpec["valueType"], label?: string): PColumnSpec {
  return {
    kind: "PColumn",
    name,
    valueType,
    domain: { "pl7.app/blockId": "upper" },
    annotations: label !== undefined ? { "pl7.app/label": label } : {},
    axesSpec: [
      {
        name: "pl7.app/vdj/clonotypeKey",
        type: "String",
        domain: { "pl7.app/vdj/chain": "IGHeavy" },
        annotations: { "pl7.app/label": "Clonotype" },
      },
    ],
  };
}

function poolColumn(blockId: BlockId, name: string, s: PColumnSpec): PoolColumn {
  return {
    columnId: createGlobalPObjectId(blockId, name),
    ref: { __isRef: true, blockId, name },
    exportName: name,
    producedBy: blockId,
    spec: s,
  };
}

/** A column found from anchors: its discovered id over a column of `blockId`, reached via `linker`. */
function discoveredColumn(
  blockId: BlockId,
  name: string,
  linker: ColumnUniversalId,
  s: PColumnSpec,
): PoolColumn {
  return {
    columnId: stringifyColumnDiscoveredId({
      column: createGlobalPObjectId(blockId, name),
      path: [{ type: "linker", column: linker }],
    }),
    exportName: name,
    path: [linker],
    producedBy: blockId,
    spec: s,
  };
}

const COLUMNS: PoolColumn[] = [
  poolColumn(UPPER, "aa", spec("pl7.app/vdj/sequence", "String", "CDR3 aa")),
  poolColumn(UPPER, "reads", spec("pl7.app/vdj/readCount", "Long", "Reads")),
  ...Array.from({ length: 120 }, (_, i) =>
    poolColumn(UPPER, `extra${i}`, spec(`pl7.app/extra${i}`, "Double")),
  ),
  poolColumn(LOWER, "tableFrame.score", spec("pl7.app/score", "Double", "Score")),
];

/**
 * A project with two blocks; its pool is {@link COLUMNS}, the lower block's only as it sees it.
 * `hidden` columns are not listed, as a column with the spec of another is not, but are found by id.
 */
function fakeProject(
  options: {
    fail?: Error;
    isComplete?: boolean;
    columns?: PoolColumn[];
    hidden?: PoolColumn[];
  } = {},
) {
  const pool = options.columns ?? COLUMNS;
  const queries: PoolColumnsQuery[] = [];
  const byId: { ids: readonly ColumnUniversalId[]; viewAs?: BlockId }[] = [];
  const sees = (viewAs: BlockId | undefined) => (c: PoolColumn) =>
    viewAs !== UPPER || c.producedBy === UPPER;
  const project: PoolProject = {
    overview: {
      getValue: async () => ({
        blocks: [
          { id: UPPER, title: "Upper" },
          { id: LOWER, title: undefined },
        ],
      }),
    },
    getPoolColumns: (query) => ({
      getValue: async (): Promise<PoolColumns> => {
        queries.push(query);
        if (options.fail !== undefined) throw options.fail;
        return { columns: pool.filter(sees(query.viewAs)), isComplete: options.isComplete ?? true };
      },
    }),
    getPoolColumnsById: (ids, viewAs) => ({
      getValue: async () => {
        byId.push({ ids, viewAs });
        const all = [...pool, ...(options.hidden ?? [])].filter(sees(viewAs));
        return ids.map((id) => all.find((c) => c.columnId === id));
      },
    }),
  };
  return { project, queries, byId };
}

describe("list_pool_columns", () => {
  test("pages the whole pool with compact entries", async () => {
    const { project, queries } = fakeProject();
    const first = out(await listPoolColumnsResult(project, PROJECT, {}));
    expect(first).toMatchObject({ total: 123, offset: 0, hasMore: true, nextOffset: 50 });
    expect(first.columns).toHaveLength(50);
    expect(first.columns[0]).toEqual({
      columnId: createGlobalPObjectId(UPPER, "aa"),
      ref: { __isRef: true, blockId: UPPER, name: "aa" },
      exportName: "aa",
      producedBy: { blockId: UPPER, label: "Upper" },
      name: "pl7.app/vdj/sequence",
      label: "CDR3 aa",
      valueType: "String",
      axes: [
        {
          name: "pl7.app/vdj/clonotypeKey",
          type: "String",
          domain: { "pl7.app/vdj/chain": "IGHeavy" },
          label: "Clonotype",
        },
      ],
      domain: { "pl7.app/blockId": "upper" },
    });
    expect(queries).toEqual([{ viewAs: undefined, include: undefined, exclude: undefined }]);

    const last = out(await listPoolColumnsResult(project, PROJECT, { offset: 100, limit: 200 }));
    expect(last).toMatchObject({ total: 123, offset: 100, hasMore: false });
    expect(last.nextOffset).toBeUndefined();
    expect(last.columns.at(-1)).toMatchObject({
      name: "pl7.app/score",
      producedBy: { blockId: LOWER },
    });
    expect(last.columns.at(-1).producedBy.label).toBeUndefined();

    // A column found from anchors has its discovered id and the linkers it came through, no ref.
    const linker = createGlobalPObjectId(UPPER, "link");
    const linked = discoveredColumn(LOWER, "tableFrame.score", linker, COLUMNS[2].spec);
    const anchored = fakeProject({ columns: [linked] }).project;
    const [entry] = out(await listPoolColumnsResult(anchored, PROJECT, {})).columns;
    // Its export name is shown too: the `text` filter matches it.
    expect(entry).toMatchObject({
      columnId: linked.columnId,
      path: [linker],
      exportName: "tableFrame.score",
    });
    expect(entry).not.toHaveProperty("ref");
    const byExport = out(await listPoolColumnsResult(anchored, PROJECT, { text: "tableFrame" }));
    expect(byExport.columns.map((c: { columnId: string }) => c.columnId)).toEqual([
      linked.columnId,
    ]);
    expect(
      out(await poolColumnResult(anchored, PROJECT, { columnId: linked.columnId })),
    ).toMatchObject({
      columnId: linked.columnId,
      path: [linker],
      exportName: "tableFrame.score",
    });
  });

  test("full detail adds annotations of the column and its axes", async () => {
    const { project } = fakeProject();
    const res = out(
      await listPoolColumnsResult(project, PROJECT, { text: "cdr3", detail: "full" }),
    );
    expect(res).toMatchObject({ total: 1, inPool: 123 });
    expect(res.columns[0].annotations).toEqual({ "pl7.app/label": "CDR3 aa" });
    expect(res.columns[0].axes[0].annotations).toEqual({ "pl7.app/label": "Clonotype" });
  });

  test("plain filters: text, value type, axis name, domain, annotations", async () => {
    const { project } = fakeProject();
    const names = async (input: Parameters<typeof listPoolColumnsResult>[2]) =>
      out(await listPoolColumnsResult(project, PROJECT, { ...input, limit: 200 })).columns.map(
        (c: { name: string }) => c.name,
      );
    expect(await names({ text: "READS" })).toEqual(["pl7.app/vdj/readCount"]);
    // The export name matches too: neither the name nor the label of this column has it.
    expect(await names({ text: "tableframe" })).toEqual(["pl7.app/score"]);
    expect(await names({ valueType: "Long" })).toEqual(["pl7.app/vdj/readCount"]);
    expect(await names({ axisName: "clonotype", valueType: "String" })).toEqual([
      "pl7.app/vdj/sequence",
    ]);
    expect(await names({ domain: { "pl7.app/vdj/chain": "IGHeavy" }, text: "score" })).toEqual([
      "pl7.app/score",
    ]);
    expect(await names({ domain: { "pl7.app/vdj/chain": "IGLight" } })).toEqual([]);
    expect(await names({ annotations: { "pl7.app/label": "Score" } })).toEqual(["pl7.app/score"]);
    // A key a spec only inherits is no key of it.
    expect(await names({ domain: { constructor: "Object" } })).toEqual([]);
    expect(await names({ annotations: { toString: "" } })).toEqual([]);
  });

  test("a legacy selector is matched as resultPool.getOptions matches it", async () => {
    const { project } = fakeProject();
    const res = out(
      await listPoolColumnsResult(project, PROJECT, {
        legacySelector: [
          { name: "pl7.app/vdj/readCount" },
          { namePattern: "^pl7\\.app/sco", type: "Double" },
        ],
      }),
    );
    expect(res.columns.map((c: { name: string }) => c.name)).toEqual([
      "pl7.app/vdj/readCount",
      "pl7.app/score",
    ]);
    const none = out(
      await listPoolColumnsResult(project, PROJECT, {
        legacySelector: { name: "pl7.app/vdj/readCount", type: "String" },
      }),
    );
    expect(none).toMatchObject({ total: 0, hasMore: false, columns: [] });
  });

  test("the view of a block and the selector go to the middle layer", async () => {
    const { project, queries } = fakeProject();
    const include = { name: { type: "exact" as const, value: "pl7.app/vdj/sequence" } };
    const res = out(
      await listPoolColumnsResult(project, PROJECT, { blockId: UPPER, selector: { include } }),
    );
    expect(queries).toEqual([{ viewAs: UPPER, include, exclude: undefined }]);
    expect(res.total).toBe(122);

    // So do anchors, with how far to discover from them.
    const anchors = {
      main: createGlobalPObjectId(UPPER, "aa"),
      reads: { name: "pl7.app/vdj/readCount" },
    };
    await listPoolColumnsResult(project, PROJECT, { anchors, mode: "related", maxHops: 2 });
    expect(queries[1]).toEqual({ anchors, mode: "related", maxHops: 2 });
  });

  test("an unknown block, a refused selector and an incomplete pool", async () => {
    const { project, queries } = fakeProject();
    const unknown = out(
      await listPoolColumnsResult(project, PROJECT, { blockId: asBlockId("nope") }),
    );
    expect(unknown).toMatch(/^ERROR: Block nope is not in project project-1/);
    expect(queries).toEqual([]);

    const failing = fakeProject({ fail: new Error("regex parse error") }).project;
    const refused = out(
      await listPoolColumnsResult(failing, PROJECT, { selector: { include: { name: "(" } } }),
    );
    expect(refused).toMatch(/^ERROR: The selector was not accepted: regex parse error/);

    const growing = fakeProject({ isComplete: false }).project;
    const partial = out(await listPoolColumnsResult(growing, PROJECT, { limit: 1 }));
    expect(partial).toMatchObject({
      isComplete: false,
      note: expect.stringMatching(/more columns/),
    });
  });
});

describe("get_pool_column", () => {
  test("finds a column by its id, also written with other spacing, and gives its whole spec", async () => {
    const { project } = fakeProject();
    const id = createGlobalPObjectId(UPPER, "reads");
    const res = out(await poolColumnResult(project, PROJECT, { columnId: id }));
    expect(res).toEqual({
      columnId: id,
      ref: { __isRef: true, blockId: UPPER, name: "reads" },
      exportName: "reads",
      producedBy: { blockId: UPPER, label: "Upper" },
      spec: COLUMNS[1].spec,
    });
    // Other spacing or key order, and a PlRef object, come to the same id through the parser.
    for (const written of [
      JSON.stringify({ name: "reads", blockId: UPPER, __isRef: true }, null, 1),
      { __isRef: true, blockId: UPPER, name: "reads", requireEnrichments: true },
    ]) {
      const columnId = columnIdInput.parse(written);
      expect(out(await poolColumnResult(project, PROJECT, { columnId })).columnId).toBe(id);
    }
  });

  test("a column hidden by dedup is found by its id", async () => {
    // A second block exporting a column with the same spec: the listing keeps the first.
    const hidden = poolColumn(LOWER, "aa", COLUMNS[0].spec);
    const { project, byId } = fakeProject({ hidden: [hidden] });
    const listed = out(await listPoolColumnsResult(project, PROJECT, { limit: 200 })).columns;
    expect(listed.map((c: { columnId: string }) => c.columnId)).not.toContain(hidden.columnId);

    const res = out(await poolColumnResult(project, PROJECT, { columnId: hidden.columnId }));
    expect(res).toMatchObject({ columnId: hidden.columnId, producedBy: { blockId: LOWER } });
    expect(byId).toEqual([{ ids: [hidden.columnId], viewAs: undefined }]);
  });

  test("a column the block does not see is not found", async () => {
    const { project } = fakeProject();
    const id = createGlobalPObjectId(LOWER, "tableFrame.score");
    const res = out(await poolColumnResult(project, PROJECT, { columnId: id, blockId: UPPER }));
    expect(res).toMatch(/^ERROR: Column .* is not in the result pool .* as block upper sees it/);
    expect(res).toMatch(/blocks above it/);
    expect(res).toMatch(/list_pool_columns again/);
  });

  test("a spec over the size limit comes as an outline, and `transform` reads part of it", async () => {
    // Axis annotations of about 200,000 characters; the column's own annotations are small.
    const large = spec("pl7.app/large", "String", "Large");
    const axisAnnotations = Object.fromEntries(
      Array.from({ length: 200 }, (_, i) => [`pl7.app/note${i}`, "x".repeat(1000)]),
    );
    large.axesSpec[0] = { ...large.axesSpec[0], annotations: axisAnnotations };
    const column = poolColumn(UPPER, "large", large);
    const { project } = fakeProject({ columns: [...COLUMNS, column] });

    const whole = out(await poolColumnResult(project, PROJECT, { columnId: column.columnId }));
    expect(whole).toMatchObject({ resultTooLarge: true, outline: expect.any(Object) });
    expect(whole.hint).toMatch(/`transform`.*`spec\.annotations`/);

    const part = out(
      await poolColumnResult(project, PROJECT, {
        columnId: column.columnId,
        transform: "spec.annotations",
      }),
    );
    expect(part).toEqual({ "pl7.app/label": "Large" });
  });

  test("`transform` sees the column's id, ref and producer", async () => {
    const { project } = fakeProject();
    const id = createGlobalPObjectId(UPPER, "reads");
    const res = out(
      await poolColumnResult(project, PROJECT, {
        columnId: id,
        transform: "({ columnId, name: ref.name, exportName, by: producedBy.label })",
      }),
    );
    expect(res).toEqual({ columnId: id, name: "reads", exportName: "reads", by: "Upper" });
  });

  test("a failed `transform` names the variables", async () => {
    const { project } = fakeProject();
    const id = createGlobalPObjectId(UPPER, "reads");
    const res = out(
      await poolColumnResult(project, PROJECT, { columnId: id, transform: "nope.x" }),
    );
    expect(res).toMatch(/^ERROR: Transform failed: ReferenceError/);
    expect(res).toMatch(/`spec`, `columnId`, `ref`, `path`, `exportName`, `producedBy`/);
  });
});

describe("anchor schema", () => {
  test("takes a leaf column id, its PlRef object or a selector", () => {
    const id = createGlobalPObjectId(UPPER, "aa");
    expect(poolAnchorInput.parse(id)).toBe(id);
    expect(poolAnchorInput.parse(JSON.stringify(JSON.parse(id), null, 2))).toBe(id);
    expect(poolAnchorInput.parse({ __isRef: true, blockId: UPPER, name: "aa" })).toBe(id);
    expect(poolAnchorInput.parse({ name: "pl7.app/vdj/sequence" })).toEqual({
      name: "pl7.app/vdj/sequence",
    });
  });

  test("refuses a discovered id and free text, saying what an anchor is", () => {
    const discovered = discoveredColumn(
      LOWER,
      "x",
      createGlobalPObjectId(UPPER, "aa"),
      COLUMNS[0].spec,
    );
    for (const raw of [discovered.columnId, "CDR3"]) {
      const parsed = poolAnchorInput.safeParse(raw);
      expect(parsed.success).toBe(false);
      expect(JSON.stringify(parsed.error?.issues)).toMatch(/an anchor is a `columnId`/);
    }
  });
});

describe("selector schemas", () => {
  test("accept the SDK's forms", () => {
    expect(
      columnSelectorInput.safeParse([
        {
          name: [{ type: "exact", value: "pl7.app/vdj/sequence" }, "^pl7\\.app/"],
          type: ["String", "Long"],
          domain: { "pl7.app/vdj/chain": "IGHeavy" },
          axes: [{ name: "pl7.app/sampleId", type: "String" }],
          partialAxesMatch: true,
        },
      ]).success,
    ).toBe(true);
    expect(
      legacySelectorInput.safeParse({
        name: "pl7.app/vdj/sequence",
        axes: [{ name: "pl7.app/sampleId", domain: { a: "b" } }],
        annotationPatterns: { "pl7.app/label": "^CDR3" },
      }).success,
    ).toBe(true);
  });

  test("say what is wrong", () => {
    const unknownKey = columnSelectorInput.safeParse({ nme: "x" });
    expect(unknownKey.success).toBe(false);
    expect(JSON.stringify(unknownKey.error?.issues)).toMatch(/nme/);

    const badType = columnSelectorInput.safeParse({ type: "Text" });
    expect(badType.success).toBe(false);

    const badRegex = columnSelectorInput.safeParse({ name: { type: "regex", value: "(" } });
    expect(badRegex.success).toBe(false);
    expect(JSON.stringify(badRegex.error?.issues)).toMatch(/not a valid regular expression/);

    const badPattern = legacySelectorInput.safeParse({ namePattern: "[" });
    expect(JSON.stringify(badPattern.error?.issues)).toMatch(
      /namePattern.*not a valid regular expression/,
    );
  });
});
