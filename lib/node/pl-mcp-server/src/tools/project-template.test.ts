import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import type {
  ProjectTemplateExportOutcome,
  ProjectTemplateV1,
} from "@milaboratories/pl-middle-layer";
import { asProjectId, type BlockKindSelectorReference } from "@milaboratories/pl-model-common";
import type { ProjectId } from "@milaboratories/pl-middle-layer";
import type { ExportProjectTemplateDeps } from "./project-template";
import { exportProjectTemplate, templateFileHandles, templatePieceEnd } from "./project-template";
import { RESULT_CHAR_LIMIT } from "./types";

const projectId = asProjectId("project-1");
const kind = "@platforma-open/org.numbers.kind@^1.0.0" as BlockKindSelectorReference;

function handleOf(prefix: string, data: Record<string, unknown>): string {
  return `${prefix}${encodeURIComponent(JSON.stringify(data))}`;
}

const uploadHandle = handleOf("upload://upload/", {
  localPath: "/home/user/data/sample_R1.fastq.gz",
  pathSignature: "signature",
  sizeBytes: "1024",
  modificationTime: "1700000000",
});
const indexHandle = handleOf("index://index/", { storageId: "library", path: "runs/r2.fastq" });

function deps(outcome: ProjectTemplateExportOutcome) {
  const exported: ProjectId[] = [];
  const value: ExportProjectTemplateDeps = {
    resolveProject: async (id) => {
      if (id !== projectId) throw new Error(`Project ${id} not found`);
      return { id };
    },
    exportProjectAsTemplate: async (id) => {
      exported.push(id);
      return outcome;
    },
  };
  return { deps: value, exported };
}

function textOf(result: { content: { text: string }[] }): string {
  return result.content[0].text;
}

const document: ProjectTemplateV1 = {
  schema: "template-v1",
  blocks: [
    { id: "numbers", kind, params: { numbers: [1, 2] } },
    {
      id: "reads",
      kind,
      params: {
        files: [{ handle: uploadHandle }, { handle: indexHandle }],
        "odd key": uploadHandle,
      },
    },
  ],
};
const yaml = "schema: template-v1\nblocks: []\n";
const yamlSha256 = createHash("sha256").update(yaml).digest("hex");

/** A template of about `chars` characters, with what JSON escapes and characters past the BMP. */
function bigYaml(chars: number): string {
  const lines: string[] = ["schema: template-v1"];
  for (let i = 0; lines.join("\n").length < chars; i++)
    lines.push(`  - note: "line ${i} \\ quoted \t tab, ünïcödé, 🧬 ${"x".repeat(i % 97)}"`);
  return `${lines.join("\n")}\n`;
}

/** A document whose one block holds `n` upload handles, each of a long path. */
function documentWithHandles(n: number): ProjectTemplateV1 {
  const files = Array.from({ length: n }, (_, i) => ({
    handle: handleOf("upload://upload/", {
      localPath: `/home/user/a/rather/long/folder/name/for/the/run/${"d".repeat(60)}/s${i}.fastq.gz`,
      pathSignature: "signature".repeat(4),
      sizeBytes: "1024",
      modificationTime: "1700000000",
    }),
  }));
  return { schema: "template-v1", blocks: [{ id: "reads", kind, params: { files } }] };
}

type Piece = {
  sha256: string;
  totalLength: number;
  yaml: string;
  nextOffset?: number;
  fileHandlesTotal: number;
  fileHandles: { paramsPath: string }[];
  nextFileHandlesOffset?: number;
};

/** Every piece of an export, following `nextOffset` and `nextFileHandlesOffset` together. */
async function allPieces(d: ExportProjectTemplateDeps): Promise<Piece[]> {
  const pieces: Piece[] = [];
  let next: { offset?: number; fileHandlesOffset?: number } | undefined = {};
  while (next !== undefined) {
    const result = await exportProjectTemplate(d, projectId, next);
    const text = textOf(result);
    expect("isError" in result).toBe(false);
    expect(text.length).toBeLessThanOrEqual(RESULT_CHAR_LIMIT);
    const piece: Piece = JSON.parse(text);
    pieces.push(piece);
    next =
      piece.nextOffset === undefined && piece.nextFileHandlesOffset === undefined
        ? undefined
        : {
            offset: piece.nextOffset ?? piece.totalLength,
            fileHandlesOffset: piece.nextFileHandlesOffset ?? piece.fileHandlesTotal,
          };
  }
  return pieces;
}

describe("export_project_template", () => {
  test("returns the YAML the middle layer wrote, unchanged, and the file handles", async () => {
    const { deps: d, exported } = deps({ ok: true, yaml, document });

    const result = await exportProjectTemplate(d, projectId);

    expect("isError" in result).toBe(false);
    expect(exported).toEqual([projectId]);
    expect(JSON.parse(textOf(result))).toEqual({
      sha256: yamlSha256,
      totalLength: yaml.length,
      yaml,
      fileHandlesTotal: 3,
      fileHandles: [
        {
          blockId: "reads",
          paramsPath: "files[0].handle",
          handle: uploadHandle,
          localPath: "/home/user/data/sample_R1.fastq.gz",
        },
        {
          blockId: "reads",
          paramsPath: "files[1].handle",
          handle: indexHandle,
          storage: "library",
          storagePath: "runs/r2.fastq",
        },
        {
          blockId: "reads",
          paramsPath: '["odd key"]',
          handle: uploadHandle,
          localPath: "/home/user/data/sample_R1.fastq.gz",
        },
      ],
    });
  });

  test("a project with no file handles lists none", async () => {
    const { deps: d } = deps({
      ok: true,
      yaml,
      document: { schema: "template-v1", blocks: [document.blocks[0]] },
    });

    const result = await exportProjectTemplate(d, projectId);

    expect(JSON.parse(textOf(result))).toEqual({
      sha256: yamlSha256,
      totalLength: yaml.length,
      yaml,
      fileHandlesTotal: 0,
      fileHandles: [],
    });
  });

  test("a large template comes in pieces that join to it exactly, each with its digest", async () => {
    const big = bigYaml(250_000);
    const { deps: d } = deps({ ok: true, yaml: big, document });

    const pieces = await allPieces(d);

    expect(pieces.length).toBeGreaterThan(4);
    expect(pieces.map((p) => p.yaml).join("")).toBe(big);
    const digest = createHash("sha256").update(big).digest("hex");
    for (const piece of pieces) {
      expect(piece.sha256).toBe(digest);
      expect(piece.totalLength).toBe(big.length);
    }
    // Pieces end at line breaks; the last has no nextOffset.
    for (const piece of pieces.slice(0, -1)) expect(piece.yaml.endsWith("\n")).toBe(true);
    expect(pieces.at(-1)).not.toHaveProperty("nextOffset");
    // The handles came with the first piece, and only then.
    expect(pieces[0].fileHandles).toHaveLength(3);
    expect(pieces[0]).not.toHaveProperty("nextFileHandlesOffset");
    expect(pieces.slice(1).every((p) => p.fileHandles.length === 0)).toBe(true);
  });

  test("a piece without a line break to end at is cut where it fills, past the BMP intact", async () => {
    const big = `"🧬\\${"🧬".repeat(80_000)}\n`;
    const { deps: d } = deps({ ok: true, yaml: big, document });

    const pieces = await allPieces(d);

    expect(pieces.length).toBeGreaterThan(2);
    expect(pieces.map((p) => p.yaml).join("")).toBe(big);
    for (const piece of pieces.slice(1)) expect(piece.yaml.startsWith("🧬")).toBe(true);
  });

  test("300 file handles come page by page, each answer within the bound", async () => {
    const many = documentWithHandles(300);
    const big = bigYaml(150_000);
    const { deps: d } = deps({ ok: true, yaml: big, document: many });

    const pieces = await allPieces(d);

    expect(pieces.map((p) => p.yaml).join("")).toBe(big);
    const listed = pieces.flatMap((p) => p.fileHandles.map((h) => h.paramsPath));
    expect(listed).toEqual(Array.from({ length: 300 }, (_, i) => `files[${i}].handle`));
    expect(pieces.every((p) => p.fileHandlesTotal === 300)).toBe(true);
    expect(pieces.filter((p) => p.fileHandles.length > 0).length).toBeGreaterThan(1);
  });

  test("handles alone are paged with the YAML done (offset at its end)", async () => {
    const { deps: d } = deps({ ok: true, yaml, document: documentWithHandles(300) });

    const first: Piece = JSON.parse(textOf(await exportProjectTemplate(d, projectId)));
    expect(first.yaml).toBe(yaml);
    expect(first.nextOffset).toBeUndefined();
    const next = first.nextFileHandlesOffset;
    if (next === undefined) throw new Error("300 handles should not fit one answer");
    const second: Piece = JSON.parse(
      textOf(
        await exportProjectTemplate(d, projectId, { offset: yaml.length, fileHandlesOffset: next }),
      ),
    );
    expect(second.yaml).toBe("");
    expect(second.fileHandles[0].paramsPath).toBe(`files[${next}].handle`);
  });

  test("an offset past the end, or negative, is refused", async () => {
    const { deps: d } = deps({ ok: true, yaml, document });

    for (const offset of [yaml.length + 1, -1]) {
      const result = await exportProjectTemplate(d, projectId, { offset });
      expect(result).toMatchObject({ isError: true });
      expect(textOf(result)).toContain(`offset ${offset} is outside the template`);
    }
    const handles = await exportProjectTemplate(d, projectId, { fileHandlesOffset: 4 });
    expect(handles).toMatchObject({ isError: true });
    expect(textOf(handles)).toContain("fileHandlesOffset 4 is outside the file handles");
  });

  test("refuses with every problem, each with the block's label and id, and exports nothing", async () => {
    const { deps: d } = deps({
      ok: false,
      problems: [
        {
          blockId: "b1",
          blockLabel: "Old Block",
          error:
            "This version of the block cannot be written to a template. Update the block to a " +
            "newer version and export again.",
        },
        { blockId: "b2", blockLabel: "No Kind", error: "Block declares no kind" },
      ],
    });

    const result = await exportProjectTemplate(d, projectId);

    expect(result).toMatchObject({ isError: true });
    const text = textOf(result);
    expect(text).toMatch(/^Nothing was exported: 2 blocks of project project-1 cannot be written/);
    expect(text).toContain(
      '- "Old Block" (b1): This version of the block cannot be written to a template.',
    );
    expect(text).toContain('- "No Kind" (b2): Block declares no kind');
    expect(text).toContain("update_block");
    expect(text).not.toContain("yaml");
  });

  test("an unknown project is refused before anything is exported", async () => {
    const { deps: d, exported } = deps({ ok: true, yaml, document });

    await expect(exportProjectTemplate(d, asProjectId("nope"))).rejects.toThrow(
      "Project nope not found",
    );
    expect(exported).toEqual([]);
  });
});

describe("templatePieceEnd", () => {
  test("counts characters as JSON writes them", () => {
    // `"` and `\\` take two characters each in JSON, a control character six.
    expect(templatePieceEnd('ab"c', 0, 3)).toBe(2);
    expect(templatePieceEnd('ab"c', 0, 4)).toBe(3);
    expect(templatePieceEnd("a\u0001b", 0, 6)).toBe(1);
  });

  test("ends after a line break when that keeps at least half the piece", () => {
    expect(templatePieceEnd("aaa\nbbbbb", 0, 6)).toBe(4);
    expect(templatePieceEnd("a\nbbbbbb", 0, 7)).toBe(6);
  });
});

describe("templateFileHandles", () => {
  test("reports a handle that does not parse, with where it is", () => {
    const broken = "upload://upload/%7Bnot-json";
    expect(templateFileHandles([{ id: "b", params: { inputHandle: broken } }])).toEqual([
      {
        blockId: "b",
        paramsPath: "inputHandle",
        handle: broken,
        error: "The handle does not parse.",
      },
    ]);
  });

  test("ignores strings that are not import handles", () => {
    expect(
      templateFileHandles([{ id: "b", params: { note: "upload later", url: "https://x/y" } }]),
    ).toEqual([]);
  });
});
