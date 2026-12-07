import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type {
  ProjectTemplateExportOutcome,
  ProjectTemplateV1,
} from "@milaboratories/pl-middle-layer";
import { asProjectId, type BlockKindSelectorReference } from "@milaboratories/pl-model-common";
import type { ProjectId } from "@milaboratories/pl-middle-layer";
import type { ExportProjectTemplateDeps } from "./project-template";
import { exportProjectTemplate, templateFileHandles } from "./project-template";
import { refusalCodeOf } from "./refusal-code.testing";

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
const yaml = "schema: template-v1\nblocks: []\n# 🧬\n";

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

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "export-template-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("export_project_template", () => {
  test("writes the YAML the middle layer wrote, unchanged, and lists the file handles", async () => {
    const { deps: d, exported } = deps({ ok: true, yaml, document });
    const savePath = path.join(dir, "project.yaml");

    const result = await exportProjectTemplate(d, { projectId, savePath });

    expect("isError" in result).toBe(false);
    expect(exported).toEqual([projectId]);
    expect(await readFile(savePath, "utf8")).toBe(yaml);
    expect(JSON.parse(textOf(result))).toEqual({
      path: savePath,
      bytes: Buffer.byteLength(yaml, "utf8"),
      fileHandlesTotal: 3,
      offset: 0,
      hasMore: false,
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

    const result = await exportProjectTemplate(d, { projectId });

    expect(JSON.parse(textOf(result))).toEqual({
      fileHandlesTotal: 0,
      offset: 0,
      hasMore: false,
      fileHandles: [],
    });
  });

  test("300 file handles come page by page", async () => {
    const { deps: d } = deps({ ok: true, yaml, document: documentWithHandles(300) });

    const listed: string[] = [];
    for (let offset = 0, more = true; more;) {
      const answer = JSON.parse(textOf(await exportProjectTemplate(d, { projectId, offset })));
      expect(answer.fileHandlesTotal).toBe(300);
      listed.push(...answer.fileHandles.map((h: { paramsPath: string }) => h.paramsPath));
      offset += answer.fileHandles.length;
      more = answer.hasMore;
    }
    expect(listed).toEqual(Array.from({ length: 300 }, (_, i) => `files[${i}].handle`));
  });

  test("never overwrites a file, and refuses a relative path", async () => {
    const { deps: d, exported } = deps({ ok: true, yaml, document });
    const savePath = path.join(dir, "taken.yaml");
    await writeFile(savePath, "keep me");

    const taken = await exportProjectTemplate(d, { projectId, savePath });
    expect(refusalCodeOf(taken)).toBe("write-failed");
    expect(textOf(taken)).toContain("Could not write the template");
    expect(await readFile(savePath, "utf8")).toBe("keep me");

    const relative = await exportProjectTemplate(d, { projectId, savePath: "project.yaml" });
    expect(refusalCodeOf(relative)).toBe("invalid-path");
    expect(exported).toEqual([projectId]);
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

    const savePath = path.join(dir, "project.yaml");
    const result = await exportProjectTemplate(d, { projectId, savePath });

    expect(refusalCodeOf(result)).toBe("template-blocks-refused");
    await expect(readFile(savePath)).rejects.toThrow();
    const text = textOf(result);
    expect(text).toMatch(
      /^\[template-blocks-refused\] Nothing was exported: 2 blocks of project project-1 cannot be written/,
    );
    expect(text).toContain(
      '- "Old Block" (b1): This version of the block cannot be written to a template.',
    );
    expect(text).toContain('- "No Kind" (b2): Block declares no kind');
    expect(text).toContain("update_block");
    expect(text).not.toContain("yaml");
  });

  test("an unknown project is refused before anything is exported", async () => {
    const { deps: d, exported } = deps({ ok: true, yaml, document });

    await expect(exportProjectTemplate(d, { projectId: asProjectId("nope") })).rejects.toThrow(
      "Project nope not found",
    );
    expect(exported).toEqual([]);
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
