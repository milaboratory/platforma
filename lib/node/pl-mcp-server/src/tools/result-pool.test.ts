import type { PoolColumn, PoolColumns, PoolColumnsQuery } from "@milaboratories/pl-middle-layer";
import {
  asBlockId,
  asProjectId,
  createGlobalPObjectId,
  type BlockId,
  type PColumnSpec,
} from "@milaboratories/pl-model-common";
import { describe, expect, test } from "vitest";
import {
  columnSelectorInput,
  legacySelectorInput,
  listPoolColumnsResult,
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
  poolColumn(LOWER, "score", spec("pl7.app/score", "Double", "Score")),
];

/** A project with two blocks; its pool is {@link COLUMNS}, the lower block's only as it sees it. */
function fakeProject(options: { fail?: Error; isComplete?: boolean; columns?: PoolColumn[] } = {}) {
  const pool = options.columns ?? COLUMNS;
  const queries: PoolColumnsQuery[] = [];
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
        const columns = query.viewAs === UPPER ? pool.filter((c) => c.producedBy === UPPER) : pool;
        return { columns, isComplete: options.isComplete ?? true };
      },
    }),
  };
  return { project, queries };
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
      producedBy: { blockId: UPPER, label: "Upper" },
      spec: COLUMNS[1].spec,
    });
    const spaced = JSON.stringify({ name: "reads", blockId: UPPER, __isRef: true }, null, 1);
    expect(out(await poolColumnResult(project, PROJECT, { columnId: spaced })).columnId).toBe(id);
  });

  test("a column the block does not see is not found", async () => {
    const { project } = fakeProject();
    const id = createGlobalPObjectId(LOWER, "score");
    const res = out(await poolColumnResult(project, PROJECT, { columnId: id, blockId: UPPER }));
    expect(res).toMatch(/^ERROR: Column .* is not in the result pool .* as block upper sees it/);
    expect(res).toMatch(/blocks above it/);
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
        transform: "({ columnId, name: ref.name, by: producedBy.label })",
      }),
    );
    expect(res).toEqual({ columnId: id, name: "reads", by: "Upper" });
  });

  test("a failed `transform` names the variables", async () => {
    const { project } = fakeProject();
    const id = createGlobalPObjectId(UPPER, "reads");
    const res = out(
      await poolColumnResult(project, PROJECT, { columnId: id, transform: "nope.x" }),
    );
    expect(res).toMatch(/^ERROR: Transform failed: ReferenceError/);
    expect(res).toMatch(/`spec`, `columnId`, `ref`, `producedBy`/);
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
