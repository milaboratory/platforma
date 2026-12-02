import { describe, expect, test } from "vitest";
import type {
  ProjectTemplateExportOutcome,
  ProjectTemplateV1,
} from "@milaboratories/pl-middle-layer";
import { asProjectId, type BlockKindSelectorReference } from "@milaboratories/pl-model-common";
import type { ProjectId } from "@milaboratories/pl-middle-layer";
import type { ExportProjectTemplateDeps } from "./project-template";
import { exportProjectTemplate, templateFileHandles } from "./project-template";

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

describe("export_project_template", () => {
  test("returns the YAML the middle layer wrote, unchanged, and the file handles", async () => {
    const { deps: d, exported } = deps({ ok: true, yaml, document });

    const result = await exportProjectTemplate(d, projectId);

    expect("isError" in result).toBe(false);
    expect(exported).toEqual([projectId]);
    expect(JSON.parse(textOf(result))).toEqual({
      yaml,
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

    expect(JSON.parse(textOf(result))).toEqual({ yaml, fileHandles: [] });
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
