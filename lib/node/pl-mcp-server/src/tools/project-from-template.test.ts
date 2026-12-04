import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type {
  BlockPackProvider,
  BlockPackSpec,
  CreateProjectFromTemplateOutcome,
  ProjectId,
  ProjectTemplateV1,
  TemplateId,
  TemplateListEntry,
} from "@milaboratories/pl-middle-layer";
import { stringifyProjectTemplateV1 } from "@milaboratories/pl-middle-layer";
import {
  asBlockId,
  asProjectId,
  asTemplateId,
  type BlockKindSelectorReference,
  type StorageEntry,
} from "@milaboratories/pl-model-common";
import type { CreateProjectFromTemplateDeps, CreatedBlocksProject } from "./project-from-template";
import {
  createdBlocks,
  createProjectFromTemplate,
  labelOfTemplateFile,
  templateListPage,
} from "./project-from-template";
import type { TemplateFileChecker } from "./project-template";
import { templateFileHandles, unresolvedTemplateFileHandles } from "./project-template";
import type { ReadinessOverviewBlock } from "./readiness";
import { RESULT_CHAR_LIMIT } from "./types";

const kind = "@platforma-open/org.numbers.kind@^1.0.0" as BlockKindSelectorReference;
const projectId = asProjectId("project-new");
const templateId = asTemplateId("template-1");

function handleOf(prefix: string, data: Record<string, unknown>): string {
  return `${prefix}${encodeURIComponent(JSON.stringify(data))}`;
}

const uploadHandle = handleOf("upload://upload/", {
  localPath: "/elsewhere/sample_R1.fastq.gz",
  pathSignature: "signature",
  sizeBytes: "1024",
  modificationTime: "1700000000",
});
const indexHandle = handleOf("index://index/", { storageId: "library", path: "runs/r2.fastq" });
const otherIndexHandle = handleOf("index://index/", { storageId: "s3-bucket", path: "r3.fastq" });

const document: ProjectTemplateV1 = {
  schema: "template-v1",
  label: "Numbers study",
  blocks: [
    { id: "numbers", kind, params: { numbers: [1, 2] } },
    {
      id: "reads",
      kind,
      params: { files: [{ handle: uploadHandle }, { handle: indexHandle }, otherIndexHandle] },
    },
  ],
};

const provider: BlockPackProvider = {
  byKind: async () => ({ ok: false, reason: "no-matching-kind-version" }),
  byLocation: async () => ({ ok: false, reason: "not-found" }),
  byExactVersion: async () => ({ ok: false, reason: "no-such-block-version" }),
};

function storage(id: string): StorageEntry {
  return { id, name: id, handle: `remote://${id}` as StorageEntry["handle"], initialFullPath: "/" };
}

/** Local files never check out: the template was made on another computer. */
const foreignFiles: TemplateFileChecker = {
  getLocalFileSize: async () => {
    throw new Error("The handle was not made on this computer.");
  },
  getStorageList: async () => [storage("library")],
};

const storedEntry: TemplateListEntry = {
  id: templateId,
  label: "Stored numbers",
  created: new Date("2026-12-01T00:00:00Z"),
  blockCount: 2,
};

type Calls = {
  fromFile: { label: string; allowUnstable: boolean }[];
  fromStored: { id: TemplateId; label: string; allowUnstable: boolean }[];
  announced: ProjectId[];
};

function deps(options: {
  fromFile?: CreateProjectFromTemplateOutcome | Error;
  stored?: CreateProjectFromTemplateOutcome;
  files?: TemplateFileChecker;
  createdBlocks?: Error;
  announce?: Error;
}) {
  const calls: Calls = { fromFile: [], fromStored: [], announced: [] };
  const value: CreateProjectFromTemplateDeps = {
    listTemplates: async () => [storedEntry],
    templateDocument: async () => document,
    blockPackProvider: async () => provider,
    createProjectFromTemplateDocument: async (_document, label, _provider, { allowUnstable }) => {
      calls.fromFile.push({ label, allowUnstable });
      const outcome = options.fromFile ?? {
        ok: true,
        projectId,
        added: [
          { templateLocalId: "numbers", blockId: "b-1" },
          { templateLocalId: "reads", blockId: "b-2" },
        ],
      };
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
    createProjectFromTemplate: async (id, label, _provider, { allowUnstable }) => {
      calls.fromStored.push({ id, label, allowUnstable });
      return (
        options.stored ?? {
          ok: true,
          projectId,
          added: [{ templateLocalId: "numbers", blockId: "b-1" }],
        }
      );
    },
    onProjectCreated: (id) => {
      calls.announced.push(id);
      if (options.announce !== undefined) throw options.announce;
    },
    createdBlocks: async (_projectId, entries) => {
      if (options.createdBlocks !== undefined) throw options.createdBlocks;
      return entries.map((e) => ({ ...e, label: e.entryId }));
    },
    files: options.files ?? foreignFiles,
  };
  return { deps: value, calls };
}

function textOf(result: { content: { text: string }[] }): string {
  return result.content[0].text;
}

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "project-from-template-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function templateFile(doc: ProjectTemplateV1, name = "study.template.yaml") {
  const file = path.join(dir, name);
  await writeFile(file, stringifyProjectTemplateV1(doc));
  return file;
}

describe("create_project_from_template from a file", () => {
  test("creates the project through the middle layer and lists the new blocks", async () => {
    const { deps: d, calls } = deps({
      files: { ...foreignFiles, getLocalFileSize: async () => 1 },
    });
    const result = await createProjectFromTemplate(d, {
      templatePath: await templateFile(document),
    });
    expect("isError" in result).toBe(false);
    expect(calls.fromFile).toEqual([{ label: "Numbers study", allowUnstable: false }]);
    expect(calls.announced).toEqual([projectId]);
    const answer = JSON.parse(textOf(result));
    expect(answer).toEqual({
      projectId,
      label: "Numbers study",
      blocks: [
        { blockId: "b-1", entryId: "numbers", kind, label: "numbers" },
        { blockId: "b-2", entryId: "reads", kind, label: "reads" },
      ],
      unresolvedFileHandlesTotal: 1,
      unresolvedFileHandles: [
        {
          blockId: "b-2",
          entryId: "reads",
          paramsPath: "files[2]",
          storage: "s3-bucket",
          storagePath: "r3.fastq",
          error: 'No storage "s3-bucket" on this connection.',
        },
      ],
      note: expect.stringContaining("get_file_handles"),
    });
  });

  test("names the file handles that do not resolve here, by the new block ids", async () => {
    const { deps: d } = deps({});
    const result = await createProjectFromTemplate(d, {
      templatePath: await templateFile(document),
    });
    const answer = JSON.parse(textOf(result));
    expect(answer.unresolvedFileHandlesTotal).toBe(2);
    expect(answer.unresolvedFileHandles[0]).toEqual({
      blockId: "b-2",
      entryId: "reads",
      paramsPath: "files[0].handle",
      localPath: "/elsewhere/sample_R1.fastq.gz",
      error: "The handle was not made on this computer.",
    });
  });

  test("the label given wins; without one a file with no label names the project", async () => {
    const unlabelled: ProjectTemplateV1 = { schema: "template-v1", blocks: document.blocks };
    const first = deps({});
    await createProjectFromTemplate(first.deps, {
      templatePath: await templateFile(unlabelled, "My-Study.template.yaml"),
    });
    expect(first.calls.fromFile.map((c) => c.label)).toEqual(["My-Study"]);

    const second = deps({});
    await createProjectFromTemplate(second.deps, {
      templatePath: await templateFile(document),
      label: "  Mine  ",
      allowUnstable: true,
    });
    expect(second.calls.fromFile).toEqual([{ label: "Mine", allowUnstable: true }]);
  });

  test("a template some blocks of which cannot be created names every entry in the way", async () => {
    const { deps: d, calls } = deps({
      fromFile: {
        ok: false,
        problems: [
          {
            entryId: "reads",
            error: "The only blocks implementing this kind are pre-release.",
          },
        ],
      },
    });
    const result = await createProjectFromTemplate(d, {
      templatePath: await templateFile(document),
    });
    expect(result).toMatchObject({ isError: true });
    expect(textOf(result)).toContain("No project was created: 1 block of the template");
    expect(textOf(result)).toContain(
      `- reads (${kind}): The only blocks implementing this kind are pre-release.`,
    );
    expect(textOf(result)).toContain("allowUnstable");
    expect(calls.announced).toEqual([]);
  });

  test("an apply that fails announces no project and the error goes on", async () => {
    const { deps: d, calls } = deps({ fromFile: new Error("registry unreachable") });
    await expect(
      createProjectFromTemplate(d, { templatePath: await templateFile(document) }),
    ).rejects.toThrow("registry unreachable");
    expect(calls.announced).toEqual([]);
  });

  test("a block read that fails after the create keeps the project id and the block ids", async () => {
    const { deps: d } = deps({ createdBlocks: new Error("connection lost") });
    const result = await createProjectFromTemplate(d, {
      templatePath: await templateFile(document),
    });
    expect("isError" in result).toBe(false);
    const answer = JSON.parse(textOf(result));
    expect(answer).toMatchObject({
      projectId,
      blocks: [
        { blockId: "b-1", entryId: "numbers", kind },
        { blockId: "b-2", entryId: "reads", kind },
      ],
      blocksError: "connection lost",
      unresolvedFileHandlesTotal: 2,
    });
    expect(answer.note).toContain("reading its blocks failed (`blocksError`)");
    expect(answer.note).toContain("Do not create the project again");
  });

  test("a storage list that fails after the create keeps the project id and says so", async () => {
    const { deps: d } = deps({
      files: {
        getLocalFileSize: async () => 1,
        getStorageList: async () => {
          throw new Error("server unreachable");
        },
      },
    });
    const result = await createProjectFromTemplate(d, {
      templatePath: await templateFile(document),
    });
    expect("isError" in result).toBe(false);
    const answer = JSON.parse(textOf(result));
    expect(answer).toMatchObject({
      projectId,
      blocks: [
        { blockId: "b-1", entryId: "numbers", kind, label: "numbers" },
        { blockId: "b-2", entryId: "reads", kind, label: "reads" },
      ],
      unresolvedFileHandlesError: "server unreachable",
    });
    expect(answer).not.toHaveProperty("unresolvedFileHandles");
    expect(answer.note).toContain(
      "checking the file handles of its params failed (`unresolvedFileHandlesError`)",
    );
  });

  test("an announcement that fails after the create keeps the project id", async () => {
    const { deps: d, calls } = deps({ announce: new Error("window closed") });
    const result = await createProjectFromTemplate(d, {
      templatePath: await templateFile(document),
    });
    expect(calls.announced).toEqual([projectId]);
    const answer = JSON.parse(textOf(result));
    expect(answer).toMatchObject({ projectId, announceError: "window closed" });
    expect(answer.note).toContain("telling the application of it failed");
  });

  test("a result over the size limit still gives the project id, the errors and the note", async () => {
    const { deps: d } = deps({ announce: new Error("window closed") });
    // A block's readiness can carry long messages; two of these are over the limit.
    const warning = "x".repeat(RESULT_CHAR_LIMIT);
    const big: CreateProjectFromTemplateDeps = {
      ...d,
      createdBlocks: async (_projectId, entries) =>
        entries.map((e) => ({
          ...e,
          label: e.entryId,
          readiness: { status: "ready", blockers: [], warnings: [warning] },
        })),
    };
    const result = await createProjectFromTemplate(big, {
      templatePath: await templateFile(document),
    });
    expect("isError" in result).toBe(false);
    const text = textOf(result);
    expect(text.length).toBeLessThanOrEqual(RESULT_CHAR_LIMIT);
    const answer = JSON.parse(text);
    expect(answer).toMatchObject({
      resultTooLarge: true,
      projectId,
      label: "Numbers study",
      announceError: "window closed",
      unresolvedFileHandlesTotal: 2,
      outline: { type: "object", fields: { blocks: { type: "array", length: 2 } } },
    });
    expect(answer.note).toContain("telling the application of it failed");
    expect(answer.hint).toContain("do not create it again");
    expect(answer.hint).toContain("get_project_overview");
  });

  test("a path that is not absolute, a missing file or one that is no template creates nothing", async () => {
    const { deps: d, calls } = deps({});
    const relative = await createProjectFromTemplate(d, { templatePath: "study.template.yaml" });
    expect(textOf(relative)).toContain("Not an absolute path");
    const missing = await createProjectFromTemplate(d, {
      templatePath: path.join(dir, "missing.yaml"),
    });
    expect(textOf(missing)).toContain("Could not read the template file");
    const notTemplate = path.join(dir, "notes.yaml");
    await writeFile(notTemplate, "hello: world\n");
    const wrong = await createProjectFromTemplate(d, { templatePath: notTemplate });
    expect(wrong).toMatchObject({ isError: true });
    expect(textOf(wrong)).toContain("Not a template file");
    expect(calls.fromFile).toEqual([]);
  });
});

describe("create_project_from_template from the template list", () => {
  test("creates the project through the middle layer's apply of a stored template", async () => {
    const { deps: d, calls } = deps({});
    const result = await createProjectFromTemplate(d, { templateId });
    expect(calls.fromStored).toEqual([
      { id: templateId, label: "Stored numbers", allowUnstable: false },
    ]);
    expect(calls.fromFile).toEqual([]);
    expect(calls.announced).toEqual([projectId]);
    expect(JSON.parse(textOf(result)).blocks).toEqual([
      { blockId: "b-1", entryId: "numbers", kind, label: "numbers" },
    ]);
  });

  test("a refused stored template names every entry in the way", async () => {
    const { deps: d, calls } = deps({
      stored: {
        ok: false,
        problems: [
          { entryId: "numbers", error: "No block implements this kind." },
          { entryId: "reads", error: "No block implements this kind." },
        ],
      },
    });
    const result = await createProjectFromTemplate(d, { templateId });
    expect(textOf(result)).toContain("2 blocks of the template");
    expect(textOf(result)).toContain("- numbers (");
    expect(textOf(result)).toContain("- reads (");
    expect(calls.announced).toEqual([]);
  });

  test("an unknown template id creates nothing", async () => {
    const { deps: d, calls } = deps({});
    const result = await createProjectFromTemplate(d, { templateId: asTemplateId("nope") });
    expect(textOf(result)).toContain("No template nope");
    expect(textOf(result)).toContain("list_templates");
    expect(calls.fromStored).toEqual([]);
  });
});

test("takes exactly one of templatePath and templateId", async () => {
  const { deps: d, calls } = deps({});
  const neither = await createProjectFromTemplate(d, {});
  expect(neither).toMatchObject({ isError: true });
  const both = await createProjectFromTemplate(d, {
    templateId,
    templatePath: await templateFile(document),
  });
  expect(both).toMatchObject({ isError: true });
  expect(calls.fromFile).toEqual([]);
  expect(calls.fromStored).toEqual([]);
});

test("without the host's registries nothing is created", async () => {
  const { deps: d, calls } = deps({});
  const result = await createProjectFromTemplate(
    { ...d, blockPackProvider: undefined },
    { templatePath: await templateFile(document) },
  );
  expect(result).toMatchObject({ isError: true });
  expect(textOf(result)).toContain("not available in this environment");
  expect(calls.fromFile).toEqual([]);
  expect(calls.fromStored).toEqual([]);
});

test("labelOfTemplateFile strips the template suffixes", () => {
  expect(labelOfTemplateFile("/a/My-Study.template.yaml")).toBe("My-Study");
  expect(labelOfTemplateFile("/a/plain.yml")).toBe("plain");
  expect(labelOfTemplateFile("/a/.yaml")).toBe("Imported Project");
});

describe("unresolvedTemplateFileHandles", () => {
  test("checks each handle once and keeps the order of the params", async () => {
    const asked: string[] = [];
    const files: TemplateFileChecker = {
      getLocalFileSize: async (handle) => {
        asked.push(handle);
        throw new Error("gone");
      },
      getStorageList: async () => [storage("library")],
    };
    const handles = templateFileHandles([
      { id: "a", params: { one: uploadHandle, two: uploadHandle, lib: indexHandle } },
    ]);
    const unresolved = await unresolvedTemplateFileHandles(files, handles);
    expect(asked).toEqual([uploadHandle]);
    expect(unresolved.map((u) => [u.handle.paramsPath, u.error])).toEqual([
      ["one", "gone"],
      ["two", "gone"],
    ]);
  });

  test("a template without file handles asks nothing", async () => {
    const files: TemplateFileChecker = {
      getLocalFileSize: async () => {
        throw new Error("not asked");
      },
      getStorageList: async () => {
        throw new Error("not asked");
      },
    };
    expect(await unresolvedTemplateFileHandles(files, [])).toEqual([]);
  });
});

describe("createdBlocks", () => {
  const pack: BlockPackSpec = {
    type: "dev-v2",
    folder: "/blocks/numbers",
    mtime: "1",
  };
  function overviewBlock(
    id: string,
    title: string,
  ): ReadinessOverviewBlock & { currentBlockPack: BlockPackSpec | undefined } {
    return {
      id,
      title,
      calculationStatus: "NotCalculated",
      stale: true,
      canRun: true,
      outputErrors: false,
      missingReference: false,
      upstreams: [],
      currentBlockPack: pack,
    };
  }
  const project: CreatedBlocksProject = {
    overview: { getValue: async () => ({ blocks: [overviewBlock("b-1", "Numbers")] }) },
    getBlockReadiness: () => ({
      getValue: async () => {
        throw new Error("no model here");
      },
    }),
  };

  test("gives each block's label, block pack and readiness as the project shows them", async () => {
    const blocks = await createdBlocks(project, [
      { blockId: asBlockId("b-1"), entryId: "numbers", kind },
      { blockId: asBlockId("b-9"), entryId: "gone", kind },
    ]);
    expect(blocks).toEqual([
      {
        blockId: "b-1",
        entryId: "numbers",
        kind,
        label: "Numbers",
        blockPack: pack,
        readiness: expect.objectContaining({ status: "ready", blockers: [] }),
      },
      { blockId: "b-9", entryId: "gone", kind },
    ]);
  });
});

describe("templateListPage", () => {
  const templates: TemplateListEntry[] = [
    storedEntry,
    {
      id: asTemplateId("template-2"),
      label: "Clonotyping",
      description: "MiXCR",
      created: new Date("2026-12-02T00:00:00Z"),
      blockCount: 3,
      sender: "colleague",
    },
  ];

  test("lists the templates with their ids, narrowed by label and paged", () => {
    expect(templateListPage(templates, {})).toEqual({
      templates: [
        {
          templateId: "template-1",
          label: "Stored numbers",
          blockCount: 2,
          created: "2026-12-01T00:00:00.000Z",
        },
        {
          templateId: "template-2",
          label: "Clonotyping",
          description: "MiXCR",
          blockCount: 3,
          created: "2026-12-02T00:00:00.000Z",
          sender: "colleague",
        },
      ],
      total: 2,
      offset: 0,
      hasMore: false,
    });
    expect(templateListPage(templates, { nameContains: "CLONO" }).templates).toHaveLength(1);
    expect(templateListPage(templates, { limit: 1 })).toMatchObject({ total: 2, hasMore: true });
  });
});
