import { readFile } from "node:fs/promises";
import * as path from "node:path";
import type {
  AppliedEntry,
  BlockPackProvider,
  BlockPackSpec,
  CreateProjectFromTemplateOutcome,
  ProjectId,
  ProjectTemplateV1,
  TemplateApplyProblem,
  TemplateId,
  TemplateListEntry,
} from "@milaboratories/pl-middle-layer";
import { parseProjectTemplateV1Yaml } from "@milaboratories/pl-middle-layer";
import {
  asBlockId,
  type BlockId,
  type BlockKindSelectorReference,
} from "@milaboratories/pl-model-common";
import { readinessOf, type ReadinessProject } from "./block-state";
import { page } from "./paging";
import {
  type TemplateFileChecker,
  TEMPLATE_HANDLES_DEFAULT,
  templateFileHandles,
  unresolvedTemplateFileHandles,
} from "./project-template";
import type { Readiness, ReadinessOverviewBlock } from "./readiness";
import { errorResult, textResult } from "./types";

// ---------------------------------------------------------------------------------------------
// list_templates
// ---------------------------------------------------------------------------------------------

/** How many templates list_templates returns when the caller does not say. */
export const LIST_TEMPLATES_DEFAULT_LIMIT = 100;
/** The most templates one list_templates call returns. */
export const LIST_TEMPLATES_MAX_LIMIT = 500;

/** A page of the stored templates, those whose label contains `nameContains` when it is given. */
export function templateListPage(
  templates: readonly TemplateListEntry[],
  input: { nameContains?: string; offset?: number; limit?: number },
) {
  const needle = input.nameContains?.toLowerCase();
  const matching =
    needle === undefined
      ? templates
      : templates.filter((t) => t.label.toLowerCase().includes(needle));
  const { items, ...paging } = page(
    matching,
    input.offset,
    input.limit ?? LIST_TEMPLATES_DEFAULT_LIMIT,
  );
  return {
    templates: items.map((t) => ({
      templateId: t.id,
      label: t.label,
      ...(t.description !== undefined ? { description: t.description } : {}),
      blockCount: t.blockCount,
      created: t.created.toISOString(),
      ...(t.sourceProjectLabel !== undefined ? { sourceProjectLabel: t.sourceProjectLabel } : {}),
      ...(t.sender !== undefined ? { sender: t.sender } : {}),
    })),
    ...paging,
  };
}

// ---------------------------------------------------------------------------------------------
// The blocks a template created
// ---------------------------------------------------------------------------------------------

/** One block a template created: its id, the template entry it came from and the entry's kind. */
export type CreatedEntry = { blockId: BlockId; entryId: string; kind: BlockKindSelectorReference };

/** One block of the new project, as the result lists it. */
export type CreatedBlock = CreatedEntry & {
  label?: string;
  /** The block pack the block runs: a registry block, or a folder. */
  blockPack?: BlockPackSpec;
  readiness?: Readiness;
};

/** What {@link createdBlocks} reads of the new project; a middle-layer `Project` has it. */
export type CreatedBlocksProject = {
  overview: {
    getValue(): Promise<
      | { blocks: (ReadinessOverviewBlock & { currentBlockPack: BlockPackSpec | undefined })[] }
      | undefined
    >;
  };
  getBlockReadiness: ReadinessProject["getBlockReadiness"];
};

/**
 * The created blocks as the project shows them, in the order given: each one's label and block pack
 * as get_project_overview reads them, and its readiness as add_block gives it.
 */
export async function createdBlocks(
  project: CreatedBlocksProject,
  entries: readonly CreatedEntry[],
): Promise<CreatedBlock[]> {
  const overview = await project.overview.getValue();
  const byId = new Map(overview?.blocks.map((b) => [b.id, b]));
  return await Promise.all(
    entries.map(async (entry): Promise<CreatedBlock> => {
      const block = byId.get(entry.blockId);
      if (block === undefined) return entry;
      const readiness = await readinessOf(project, entry.blockId);
      return {
        ...entry,
        label: block.title ?? block.label,
        blockPack: block.currentBlockPack,
        ...(readiness !== undefined ? { readiness } : {}),
      };
    }),
  );
}

// ---------------------------------------------------------------------------------------------
// create_project_from_template
// ---------------------------------------------------------------------------------------------

/** What `create_project_from_template` uses of the middle layer and the server. */
export type CreateProjectFromTemplateDeps = {
  /** The stored templates, as list_templates lists them. */
  listTemplates: () => Promise<readonly TemplateListEntry[]>;
  /** The document of a stored template. */
  templateDocument: (id: TemplateId) => Promise<ProjectTemplateV1>;
  /**
   * Where the blocks of the template come from: the host's registries. Absent when the host gives
   * none, and then no template can be created.
   */
  blockPackProvider: (() => Promise<BlockPackProvider>) | undefined;
  /** The middle layer's `createProjectFromTemplateDocument`: a project from a template file. */
  createProjectFromTemplateDocument: (
    document: ProjectTemplateV1,
    label: string,
    provider: BlockPackProvider,
    options: { allowUnstable: boolean },
  ) => Promise<CreateProjectFromTemplateOutcome>;
  /** The middle layer's `createProjectFromTemplate`: a project from a stored template. */
  createProjectFromTemplate: (
    id: TemplateId,
    label: string,
    provider: BlockPackProvider,
    options: { allowUnstable: boolean },
  ) => Promise<CreateProjectFromTemplateOutcome>;
  onProjectCreated?: (projectId: ProjectId) => void | Promise<void>;
  /** The created blocks as the new project shows them (see {@link createdBlocks}). */
  createdBlocks: (
    projectId: ProjectId,
    entries: readonly CreatedEntry[],
  ) => Promise<CreatedBlock[]>;
  /** Checks the file handles of the template on this computer. */
  files: TemplateFileChecker;
};

/** Input of {@link createProjectFromTemplate}. */
export type CreateProjectFromTemplateInput = {
  /** Absolute path of a template file. */
  templatePath?: string;
  /** A stored template, `templateId` of list_templates. */
  templateId?: TemplateId;
  label?: string;
  allowUnstable?: boolean;
};

/** A template read from where the input names it. */
type TemplateSource = {
  document: ProjectTemplateV1;
  /** The label the project takes when the input gives none. */
  label: string;
  create: (
    label: string,
    provider: BlockPackProvider,
    allowUnstable: boolean,
  ) => Promise<CreateProjectFromTemplateOutcome>;
};

const NOTHING_CREATED = "Nothing was created.";

/** The name a template file gives a project when it carries no label: the file name, bare. */
export function labelOfTemplateFile(filePath: string): string {
  const bare = path.basename(filePath).replace(/(\.template)?\.[^.]*$/i, "");
  return bare.length > 0 ? bare : "Imported Project";
}

async function fileSource(
  deps: CreateProjectFromTemplateDeps,
  templatePath: string,
): Promise<TemplateSource | { result: ReturnType<typeof errorResult> }> {
  if (!path.isAbsolute(templatePath))
    return { result: errorResult(`Not an absolute path: ${templatePath}. ${NOTHING_CREATED}`) };
  let text: string;
  try {
    text = await readFile(templatePath, "utf-8");
  } catch (e: unknown) {
    return {
      result: errorResult(
        `Could not read the template file: ${e instanceof Error ? e.message : String(e)}. ` +
          NOTHING_CREATED,
      ),
    };
  }
  const parsed = parseProjectTemplateV1Yaml(text);
  if (!parsed.ok)
    return {
      result: errorResult(
        `Not a template file: ${parsed.error}. ${NOTHING_CREATED}`,
        "A template file is the `template-v1` YAML export_project_template and the " +
          "application's Export Project as Template… write.",
      ),
    };
  const { document } = parsed;
  return {
    document,
    label: document.label ?? labelOfTemplateFile(templatePath),
    create: (label, provider, allowUnstable) =>
      deps.createProjectFromTemplateDocument(document, label, provider, { allowUnstable }),
  };
}

async function storedSource(
  deps: CreateProjectFromTemplateDeps,
  templateId: TemplateId,
): Promise<TemplateSource | { result: ReturnType<typeof errorResult> }> {
  const entry = (await deps.listTemplates()).find((t) => t.id === templateId);
  if (entry === undefined)
    return {
      result: errorResult(
        `No template ${templateId}. ${NOTHING_CREATED}`,
        "list_templates lists the templates and their `templateId`.",
      ),
    };
  return {
    document: await deps.templateDocument(templateId),
    label: entry.label,
    create: (label, provider, allowUnstable) =>
      deps.createProjectFromTemplate(templateId, label, provider, { allowUnstable }),
  };
}

/** The refusal of a template some entries of which cannot be created: no project was made. */
function notCreatedResult(document: ProjectTemplateV1, problems: readonly TemplateApplyProblem[]) {
  const kindOf = new Map(document.blocks.map((entry) => [entry.id, entry.kind]));
  const n = problems.length;
  const lines = problems.map((p) => {
    const kind = kindOf.get(p.entryId);
    return `- ${p.entryId}${kind !== undefined ? ` (${kind})` : ""}: ${p.error}`;
  });
  return errorResult(
    `No project was created: ${n} block${n === 1 ? "" : "s"} of the template cannot be ` +
      `created.\n${lines.join("\n")}`,
    "Each line names an entry of the template (its `id`), its kind and the reason. The blocks are " +
      "created together or not at all. A kind whose blocks are all pre-release is created with " +
      "`allowUnstable: true`. A kind or block the registries do not have, or a `location` " +
      "folder that is not on this computer, needs the template changed: an entry may name " +
      "another kind version, or a block by `location`.",
  );
}

/** The blocks of `added`, with the entry each came from and its kind, in the template's order. */
function createdEntries(
  document: ProjectTemplateV1,
  added: readonly AppliedEntry[],
): CreatedEntry[] {
  const blockIdOf = new Map(added.map((a) => [a.templateLocalId, asBlockId(a.blockId)]));
  return document.blocks.flatMap((entry) => {
    const blockId = blockIdOf.get(entry.id);
    return blockId === undefined ? [] : [{ blockId, entryId: entry.id, kind: entry.kind }];
  });
}

/**
 * `create_project_from_template`: creates a project from a template file or a stored template, by
 * the middle-layer calls the application's own Create Project from Template makes. The blocks are
 * created together or not at all: when any cannot be, no project is left and the refusal names
 * every such entry and why. The result names the new project, its blocks with the readiness of
 * each, and the file handles of the template that do not resolve on this computer.
 *
 * Once the project is created it does not throw: the result always has the new `projectId`, and
 * a step after the create that fails comes back as an error field with a note.
 */
export async function createProjectFromTemplate(
  deps: CreateProjectFromTemplateDeps,
  input: CreateProjectFromTemplateInput,
) {
  const { blockPackProvider } = deps;
  if (blockPackProvider === undefined)
    return errorResult(
      `Creating a project from a template is not available in this environment. ${NOTHING_CREATED}`,
      "The blocks of a template come from the registries of the desktop application, and the " +
        "application running this server did not provide them. create_project and add_block " +
        "build a project block by block.",
    );

  const { templatePath, templateId } = input;
  const source =
    templatePath !== undefined && templateId === undefined
      ? await fileSource(deps, templatePath)
      : templateId !== undefined && templatePath === undefined
        ? await storedSource(deps, templateId)
        : undefined;
  if (source === undefined)
    return errorResult(
      `Give one of \`templatePath\` and \`templateId\`. ${NOTHING_CREATED}`,
      "`templatePath`: the absolute path of a template file (export_project_template writes " +
        "one). `templateId`: a template of the application's list (list_templates).",
    );
  if ("result" in source) return source.result;

  const { document } = source;
  const label = input.label?.trim() || source.label;
  const outcome = await source.create(
    label,
    await blockPackProvider(),
    input.allowUnstable ?? false,
  );
  if (!outcome.ok) return notCreatedResult(document, outcome.problems);

  const { projectId } = outcome;
  // From here on the project exists: a failed step is reported next to its id, never thrown, as
  // an error result would have the agent create the project again.
  const notes: string[] = [];
  const announced = await attempt(async () => await deps.onProjectCreated?.(projectId));
  if (!announced.ok)
    notes.push(
      "The project was created, but telling the application of it failed (`announceError`).",
    );

  const entries = createdEntries(document, outcome.added);
  const blockIdOf = new Map(entries.map((e) => [e.entryId, e.blockId]));
  const read = await attempt(() => deps.createdBlocks(projectId, entries));
  if (!read.ok)
    notes.push(
      "The project was created, but reading its blocks failed (`blocksError`): `blocks` gives " +
        "only their ids. Do not create the project again: get_project_overview shows the blocks.",
    );

  const checked = await attempt(() =>
    unresolvedTemplateFileHandles(deps.files, templateFileHandles(document.blocks)),
  );
  if (!checked.ok)
    notes.push(
      "The project was created, but checking the file handles of its params failed " +
        "(`unresolvedFileHandlesError`), so whether they resolve here is unknown. Do not " +
        "create the project again: get_block_params shows the params.",
    );
  const unresolved = (checked.ok ? checked.value : []).map(({ handle, error }) => {
    const { blockId: entryId, handle: _handle, ...file } = handle;
    return { blockId: blockIdOf.get(entryId), entryId, ...file, error };
  });
  if (unresolved.length > 0)
    notes.push(
      "The params of these blocks name files that are not here: of another computer, " +
        "or of a storage this connection does not have. Make handles of the files here " +
        "(list_files, get_file_handles) and write them into the params (set_block_params).",
    );

  return textResult(
    {
      projectId,
      label,
      blocks: read.ok ? read.value : entries,
      ...(!announced.ok ? { announceError: announced.error } : {}),
      ...(!read.ok ? { blocksError: read.error } : {}),
      ...(!checked.ok ? { unresolvedFileHandlesError: checked.error } : {}),
      ...(unresolved.length > 0
        ? {
            unresolvedFileHandlesTotal: unresolved.length,
            unresolvedFileHandles: unresolved.slice(0, TEMPLATE_HANDLES_DEFAULT),
          }
        : {}),
      ...(notes.length > 0 ? { note: notes.join(" ") } : {}),
    },
    {
      keep: CREATED_PROJECT_KEPT_FIELDS,
      hint:
        "The project was created, `projectId` names it: do not create it again. Read its " +
        "blocks with get_project_overview, which pages through them with their readiness; " +
        "`blockIds` asks for some of them.",
    },
  );
}

/**
 * The fields of a create_project_from_template result an outline over the limit gives whole: the
 * new project's id, so that the agent reaches it rather than creating it again, and what failed.
 */
const CREATED_PROJECT_KEPT_FIELDS = [
  "projectId",
  "label",
  "announceError",
  "blocksError",
  "unresolvedFileHandlesError",
  "unresolvedFileHandlesTotal",
  "note",
] as const;

/** What `run` returns, or the message of the error it throws. */
async function attempt<T>(
  run: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  try {
    return { ok: true, value: await run() };
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
