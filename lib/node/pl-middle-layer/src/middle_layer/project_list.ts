import type { PruningFunction, TraversalMode } from "@milaboratories/pl-tree";
import { resolveTreeLoadingAlgorithm, SynchronizedTreeState } from "@milaboratories/pl-tree";
import type {
  Filter,
  PlClient,
  PlTransaction,
  ResourceType,
  SignedResourceId,
} from "@milaboratories/pl-client";
import {
  field,
  isNullSignedResourceId,
  resourceIdToString,
  resourceTypesEqual,
  treeFilter,
} from "@milaboratories/pl-client";
import type { TreeAndComputableU } from "./types";
import type { WatchableValue } from "@milaboratories/computable";
import { Computable } from "@milaboratories/computable";
import type {
  ProjectField,
  ProjectId,
  ProjectListEntry,
  ProjectRenderingState,
  ProjectStructure,
} from "../model/project_model";
import {
  BlockRenderingStateKey,
  ProjectCreatedTimestamp,
  ProjectLastModifiedTimestamp,
  ProjectMetaKey,
  ProjectResourceType,
  ProjectStructureKey,
  projectFieldName,
} from "../model/project_model";
import { allBlocks } from "../model/project_model_util";
import type { MiddleLayerEnvironment } from "./middle_layer";
import type { ProjectBlocksStatuses, ProjectMeta } from "@milaboratories/pl-model-middle-layer";
import { asProjectId } from "@milaboratories/pl-model-common";

export const ProjectsField = "projects";
export const ProjectsResourceType: ResourceType = { name: "Projects", version: "1" };

/**
 * Resolves the projects-list resource on the transaction's client root, lazily creating (and
 * locking) an empty one when the {@link ProjectsField} is not yet populated. Returns its signed
 * id. Used when writing into a root that may have no projects list yet, e.g. copying a project
 * into another user's root during admin impersonation.
 */
export async function ensureProjectListRid(tx: PlTransaction): Promise<SignedResourceId> {
  const projectsField = field(tx.clientRoot, ProjectsField);
  tx.createField(projectsField, "Dynamic");
  const fData = await tx.getField(projectsField);
  if (isNullSignedResourceId(fData.value)) {
    const ref = tx.createEphemeral(ProjectsResourceType);
    tx.lock(ref);
    tx.setField(projectsField, ref);
    return await ref.globalId;
  }
  return fData.value;
}

export const ProjectsListTreePruningFunction: PruningFunction = (resource) => {
  if (!resourceTypesEqual(resource.type, ProjectsResourceType)) return [];
  return resource.fields;
};

export const projectsListFieldFilter: Filter = treeFilter.resourceTypeEq("Projects");

/**
 * The fields of a block the list reads its status from: its production results. One list, from
 * which the backend pattern and the local predicate are both derived, so a misspelling is a type
 * error.
 */
const BLOCKS_STATUSES_FIELD_NAMES = [
  "prodOutput",
  "prodUiCtx",
] as const satisfies readonly ProjectField["fieldName"][];

type BlocksStatusesFieldName = (typeof BLOCKS_STATUSES_FIELD_NAMES)[number];

/** {@link BLOCKS_STATUSES_FIELD_NAMES} as a pattern over a project field name. */
const BLOCKS_STATUSES_FIELD_PATTERN = `-(${BLOCKS_STATUSES_FIELD_NAMES.join("|")})$`;
const BLOCKS_STATUSES_FIELD_REGEX = new RegExp(BLOCKS_STATUSES_FIELD_PATTERN);

/**
 * {@link ProjectsListTreePruningFunction} extended one level down: from each project, its blocks'
 * production results, and nothing under them. A result holds the whole subtree of its render, so
 * the list stops at the result itself, which tells whether it is ready and whether it failed.
 */
export const pruneProjectsListWithBlocksStatuses: PruningFunction = (resource) => {
  if (resourceTypesEqual(resource.type, ProjectsResourceType)) {
    return resource.fields;
  }
  if (resource.type.name === ProjectResourceType.name) {
    return resource.fields.filter((f) => BLOCKS_STATUSES_FIELD_REGEX.test(f.name));
  }
  return [];
};

/** The backend side of {@link pruneProjectsListWithBlocksStatuses}. */
export const PROJECTS_LIST_WITH_BLOCKS_STATUSES_FIELD_FILTER: Filter = treeFilter.or(
  treeFilter.resourceTypeEq("Projects"),
  treeFilter.and(
    treeFilter.resourceTypeEq(ProjectResourceType.name),
    treeFilter.fieldNameMatch(BLOCKS_STATUSES_FIELD_PATTERN),
  ),
);

/**
 * Whether the project list can count its projects' blocks statuses, which it does only where that is
 * cheap: on a tree polled by delta. There a finished result is final and leaves the poll, so each
 * poll costs one seed per block still being calculated, and nothing for the rest. Any other
 * algorithm re-reads every held resource it cannot prove final, which would put every block of
 * every project into every poll.
 *
 * Decided once, when the tree is made, from the same inputs the tree resolves its algorithm from.
 */
export function canTrackBlocksStatuses(
  capabilities: readonly string[],
  traversalMode: TraversalMode | undefined,
): boolean {
  return (
    resolveTreeLoadingAlgorithm(traversalMode ?? "auto", capabilities, { warn: () => {} }) ===
    "backend-delta"
  );
}

/** The project list's tree, the computable over it, and whether it counts blocks statuses. */
export type ProjectListTree = TreeAndComputableU<ProjectListEntry[]> & {
  /** See {@link canTrackBlocksStatuses}. */
  readonly tracksBlocksStatuses: boolean;
};

export async function createProjectList(
  pl: PlClient,
  rid: SignedResourceId,
  openedProjects: WatchableValue<ProjectId[]>,
  env: MiddleLayerEnvironment,
): Promise<ProjectListTree> {
  const tracksBlocksStatuses = canTrackBlocksStatuses(
    pl.serverInfo.capabilities ?? [],
    env.ops.defaultTreeOptions.traversalMode,
  );
  const tree = await SynchronizedTreeState.init(
    pl,
    rid,
    {
      ...env.ops.defaultTreeOptions,
      pruning: tracksBlocksStatuses
        ? pruneProjectsListWithBlocksStatuses
        : ProjectsListTreePruningFunction,
      fieldFilter: tracksBlocksStatuses
        ? PROJECTS_LIST_WITH_BLOCKS_STATUSES_FIELD_FILTER
        : projectsListFieldFilter,
    },
    env.logger,
  );

  const c = Computable.make((ctx) => {
    const node = ctx.accessor(tree.entry()).node();
    const oProjects = openedProjects.getValue(ctx);
    if (node === undefined) return undefined;
    return projectListEntries(node, oProjects, { tracksBlocksStatuses });
  }).withStableType();

  return { computable: c, tree, tracksBlocksStatuses };
}

/** The part of a tree node this reader needs from a block's production result. */
interface ProductionResultNode {
  getIsReadyOrError(opts: { stableIfNotReady: true }): boolean;
  getError(): object | undefined;
}

/** A field of a project holding a production result, as the tree gives it. */
interface ProductionResultField {
  readonly value?: ProductionResultNode;
  readonly error?: ProductionResultNode;
}

/** The part of a tree node this reader needs from a single entry of the projects list. */
interface ProjectListEntryNode {
  readonly id: SignedResourceId;
  readonly resourceType: ResourceType;
  getKeyValueAsJson<T>(key: string): T | undefined;
  getField(step: {
    field: string;
    assertFieldType: "Dynamic";
    stableIfNotFound: true;
    stableIfNotResolved: true;
  }): ProductionResultField | undefined;
}

/** The part of a tree node this reader needs from the projects-list resource itself. */
interface ProjectsListNode {
  listDynamicFields(): string[];
  traverse(fieldName: string): ProjectListEntryNode | undefined;
}

/**
 * Builds the project list out of the projects-list resource, most recently modified first.
 *
 * Skips, rather than throws on, anything that is not a fully synced project. The projects
 * resource carries the user's entire project list, so one unexpected sibling field — or one
 * project whose metadata has not arrived yet — must cost that entry and nothing else. Both the
 * traversal and the metadata reads are watched, so an entry appears as soon as it syncs.
 *
 * The resource type is matched by name only: the point is to exclude foreign resources, not to
 * hide a project stored under an earlier resource-type version.
 *
 * @param options.tracksBlocksStatuses - Whether the tree holds the blocks' production results, so
 *   each entry carries its {@link ProjectListEntry.blocksStatuses}; see {@link canTrackBlocksStatuses}
 */
export function projectListEntries(
  node: ProjectsListNode,
  openedProjects: readonly ProjectId[],
  { tracksBlocksStatuses = false }: { tracksBlocksStatuses?: boolean } = {},
): ProjectListEntry[] {
  const result: ProjectListEntry[] = [];

  // Projects list resource keeps projects assigned to fields. Each field name is project's UUID
  for (const field of node.listDynamicFields()) {
    const prj = node.traverse(field);
    if (prj === undefined) continue;
    if (prj.resourceType.name !== ProjectResourceType.name) continue;

    const meta = prj.getKeyValueAsJson<ProjectMeta>(ProjectMetaKey);
    const created = prj.getKeyValueAsJson<number>(ProjectCreatedTimestamp);
    const lastModified = prj.getKeyValueAsJson<number>(ProjectLastModifiedTimestamp);
    if (meta === undefined || created === undefined || lastModified === undefined) continue;

    const projectId = asProjectId(resourceIdToString(prj.id));
    result.push({
      id: projectId,
      created: new Date(created),
      lastModified: new Date(lastModified),
      opened: openedProjects.indexOf(projectId) >= 0,
      meta,
      ...(tracksBlocksStatuses ? { blocksStatuses: countBlocksStatuses(prj) } : {}),
    });
  }

  result.sort((a, b) => b.lastModified.valueOf() - a.lastModified.valueOf());
  return result;
}

/**
 * Counts a project's blocks by where their production results stand, by the rule the project
 * overview derives `calculationStatus` and `outputErrors` by: a block whose results are not ready is
 * running, one whose results are ready with an error has failed. A block in limbo is in neither
 * count, nor is one never run. A project whose structure has not synced counts nothing.
 */
export function countBlocksStatuses(prj: ProjectListEntryNode): ProjectBlocksStatuses {
  const structure = prj.getKeyValueAsJson<ProjectStructure>(ProjectStructureKey);
  if (structure === undefined) {
    return { running: 0, failed: 0 };
  }
  const limbo = new Set(
    prj.getKeyValueAsJson<ProjectRenderingState>(BlockRenderingStateKey)?.blocksInLimbo ?? [],
  );

  let running = 0;
  let failed = 0;
  for (const { id } of allBlocks(structure)) {
    if (limbo.has(id)) {
      continue;
    }
    const output = productionResult(prj, id, "prodOutput");
    const uiCtx = productionResult(prj, id, "prodUiCtx");
    if (output === undefined || uiCtx === undefined) {
      continue;
    }
    if (!isSettled(output) || !isSettled(uiCtx)) {
      running++;
    } else if (hasError(output) || hasError(uiCtx)) failed++;
  }
  return { running, failed };
}

function productionResult(
  prj: ProjectListEntryNode,
  blockId: string,
  fieldName: BlocksStatusesFieldName,
): ProductionResultField | undefined {
  return prj.getField({
    field: projectFieldName(blockId, fieldName),
    assertFieldType: "Dynamic",
    stableIfNotFound: true,
    // A field a run has not resolved yet is a running block, not a list still loading.
    stableIfNotResolved: true,
  });
}

/**
 * Reads readiness without making the list unstable: a running block is a settled fact about the
 * project, and a list that stayed unstable while anything runs would never load for a reader that
 * waits for a stable list.
 */
function isSettled(f: ProductionResultField): boolean {
  const opts = { stableIfNotReady: true } as const;
  return (f.value?.getIsReadyOrError(opts) ?? false) || (f.error?.getIsReadyOrError(opts) ?? false);
}

function hasError(f: ProductionResultField): boolean {
  return f.error !== undefined || f.value?.getError() !== undefined;
}
