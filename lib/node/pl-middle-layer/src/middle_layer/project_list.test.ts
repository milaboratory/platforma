/**
 * The project-list reader against a hand-built projects resource: what it keeps, what it skips
 * and in which order. No backend — `projectListEntries` is the whole computable body, fed here
 * with a stand-in node instead of a synchronized tree.
 */

import { describe, expect, it } from "vitest";
import type { ResourceType } from "@milaboratories/pl-client";
import { asSignedResourceId } from "@milaboratories/pl-client";
import type { ProjectMeta } from "@milaboratories/pl-model-middle-layer";
import {
  BlockRenderingStateKey,
  ProjectCreatedTimestamp,
  ProjectLastModifiedTimestamp,
  ProjectMetaKey,
  ProjectResourceType,
  ProjectStructureKey,
  projectFieldName,
} from "../model/project_model";
import type { ProjectRenderingState, ProjectStructure } from "../model/project_model";
import type { ProjectId } from "../model/project_model";
import { projectListEntries } from "./project_list";

// ── Helpers ──────────────────────────────────────────────────────────────────

/** One field of the projects resource: a node, or a field that resolves to nothing. */
interface Entry {
  readonly field: string;
  readonly id?: number;
  readonly type?: ResourceType;
  readonly kv?: Record<string, unknown>;
  /** A field whose value has not resolved yet — `traverse` returns undefined. */
  readonly unresolved?: boolean;
  /** The project's own fields the reader reads production results from, by field name. */
  readonly results?: Record<string, ResultField>;
}

/** A production result as the reader sees it: whether it is settled, and whether it failed. */
interface ResultNode {
  readonly ready: boolean;
  readonly error?: boolean;
}

/** A project field holding a production result: its value, its error, or both. */
interface ResultField {
  readonly value?: ResultNode;
  readonly error?: ResultNode;
}

function resultNode(n: ResultNode) {
  return {
    getIsReadyOrError: () => n.ready || n.error === true,
    getError: () => (n.error === true ? {} : undefined),
  };
}

/** A project field with the metadata a synced project carries. */
function project(field: string, id: number, label: string, created: number, modified: number) {
  return {
    field,
    id,
    type: ProjectResourceType,
    kv: {
      [ProjectMetaKey]: { label } satisfies ProjectMeta,
      [ProjectCreatedTimestamp]: created,
      [ProjectLastModifiedTimestamp]: modified,
    },
  } satisfies Entry;
}

/** Stand-in for the projects-list tree node, carrying exactly what the reader reads. */
function projectsNode(...entries: Entry[]) {
  return {
    listDynamicFields: () => entries.map((e) => e.field),
    traverse: (fieldName: string) => {
      const entry = entries.find((e) => e.field === fieldName);
      if (entry === undefined || entry.unresolved) return undefined;
      return {
        id: asSignedResourceId(`0x${(entry.id ?? 0).toString(16)}|ab`),
        resourceType: entry.type ?? ProjectResourceType,
        getKeyValueAsJson: <T>(key: string) => (entry.kv ?? {})[key] as T | undefined,
        getField: (step: { field: string }) => {
          const f = entry.results?.[step.field];
          if (f === undefined) {
            return undefined;
          }
          return {
            value: f.value === undefined ? undefined : resultNode(f.value),
            error: f.error === undefined ? undefined : resultNode(f.error),
          };
        },
      };
    },
  };
}

const NoneOpened: ProjectId[] = [];

// ── Tests ────────────────────────────────────────────────────────────────────

describe("tolerance", () => {
  it("keeps every synced project", () => {
    const entries = projectListEntries(
      projectsNode(project("uuid-a", 1, "A", 100, 100), project("uuid-b", 2, "B", 200, 200)),
      NoneOpened,
    );

    expect(entries.map((e) => e.meta.label)).toStrictEqual(["B", "A"]);
    expect(entries[1].created).toStrictEqual(new Date(100));
    expect(entries[1].lastModified).toStrictEqual(new Date(100));
  });

  it("skips a sibling that is not a project, and keeps the projects around it", () => {
    const entries = projectListEntries(
      projectsNode(
        project("uuid-a", 1, "A", 100, 100),
        { field: "folders", id: 9, type: { name: "Folders", version: "1" } },
        project("uuid-b", 2, "B", 200, 200),
      ),
      NoneOpened,
    );

    expect(entries.map((e) => e.meta.label)).toStrictEqual(["B", "A"]);
  });

  it("skips a project whose metadata has not synced yet", () => {
    const halfSynced = [
      { name: "no key at all", kv: {} },
      {
        name: "meta missing",
        kv: { [ProjectCreatedTimestamp]: 1, [ProjectLastModifiedTimestamp]: 1 },
      },
      {
        name: "created missing",
        kv: { [ProjectMetaKey]: { label: "x" }, [ProjectLastModifiedTimestamp]: 1 },
      },
      {
        name: "lastModified missing",
        kv: { [ProjectMetaKey]: { label: "x" }, [ProjectCreatedTimestamp]: 1 },
      },
    ];

    for (const { name, kv } of halfSynced) {
      const entries = projectListEntries(
        projectsNode(
          { field: "uuid-half", id: 9, type: ProjectResourceType, kv },
          project("uuid-a", 1, "A", 100, 100),
        ),
        NoneOpened,
      );
      expect(
        entries.map((e) => e.meta.label),
        name,
      ).toStrictEqual(["A"]);
    }
  });

  it("skips a field that resolves to nothing", () => {
    const entries = projectListEntries(
      projectsNode({ field: "uuid-pending", unresolved: true }, project("uuid-a", 1, "A", 1, 1)),
      NoneOpened,
    );

    expect(entries.map((e) => e.meta.label)).toStrictEqual(["A"]);
  });

  it("returns an empty list rather than throwing when nothing on the resource is a project", () => {
    const entries = projectListEntries(
      projectsNode({ field: "folders", id: 9, type: { name: "Folders", version: "1" } }),
      NoneOpened,
    );

    expect(entries).toStrictEqual([]);
  });
});

describe("ordering", () => {
  it("sorts most recently modified first, regardless of field order", () => {
    const entries = projectListEntries(
      projectsNode(
        project("uuid-mid", 1, "mid", 0, 200),
        project("uuid-newest", 2, "newest", 0, 300),
        project("uuid-oldest", 3, "oldest", 0, 100),
      ),
      NoneOpened,
    );

    expect(entries.map((e) => e.meta.label)).toStrictEqual(["newest", "mid", "oldest"]);
  });

  it("orders on last-modified and not on creation", () => {
    const entries = projectListEntries(
      projectsNode(
        project("uuid-a", 1, "created first, touched last", 100, 900),
        project("uuid-b", 2, "created last, touched first", 800, 850),
      ),
      NoneOpened,
    );

    expect(entries.map((e) => e.meta.label)).toStrictEqual([
      "created first, touched last",
      "created last, touched first",
    ]);
  });
});

describe("opened flag", () => {
  it("marks exactly the projects the caller lists as opened", () => {
    const node = projectsNode(project("uuid-a", 1, "A", 1, 1), project("uuid-b", 2, "B", 2, 2));
    const opened = projectListEntries(node, NoneOpened)
      .filter((e) => e.meta.label === "A")
      .map((e) => e.id);

    const entries = projectListEntries(node, opened);

    expect(entries.filter((e) => e.opened).map((e) => e.meta.label)).toStrictEqual(["A"]);
  });
});

// ── Blocks statuses ─────────────────────────────────────────────────────────

const Ready: ResultField = { value: { ready: true } };
const NotReady: ResultField = { value: { ready: false } };

/** A project of the given blocks, each with the production results it has, if any. */
function projectWithBlocks(
  blocks: Record<string, { output?: ResultField; uiCtx?: ResultField }>,
  limbo: string[] = [],
) {
  const results: Record<string, ResultField> = {};
  for (const [id, { output, uiCtx }] of Object.entries(blocks)) {
    if (output !== undefined) {
      results[projectFieldName(id, "prodOutput")] = output;
    }
    if (uiCtx !== undefined) {
      results[projectFieldName(id, "prodUiCtx")] = uiCtx;
    }
  }
  const base = project("uuid-a", 1, "A", 1, 1);
  return {
    ...base,
    kv: {
      ...base.kv,
      [ProjectStructureKey]: {
        groups: [
          {
            id: "default",
            label: "Default",
            blocks: Object.keys(blocks).map((id) => ({
              id,
              label: id,
              renderingMode: "Heavy" as const,
            })),
          },
        ],
      } satisfies ProjectStructure,
      [BlockRenderingStateKey]: {
        stagingRefreshTimestamp: 0,
        blocksInLimbo: limbo,
      } satisfies ProjectRenderingState,
    },
    results,
  } satisfies Entry;
}

describe("blocks statuses", () => {
  it("counts a block running while either production result is not ready", () => {
    const [entry] = projectListEntries(
      projectsNode(
        projectWithBlocks({
          outputPending: { output: NotReady, uiCtx: Ready },
          uiCtxPending: { output: Ready, uiCtx: NotReady },
          valueNotSynced: { output: {}, uiCtx: Ready },
          done: { output: Ready, uiCtx: Ready },
        }),
      ),
      NoneOpened,
      { tracksBlocksStatuses: true },
    );

    expect(entry.blocksStatuses).toStrictEqual({ running: 3, failed: 0 });
  });

  it("counts a block failed when a settled result carries an error, in its field or itself", () => {
    const [entry] = projectListEntries(
      projectsNode(
        projectWithBlocks({
          fieldError: { output: { error: { ready: true } }, uiCtx: Ready },
          resourceError: { output: { value: { ready: true, error: true } }, uiCtx: Ready },
          uiCtxError: { output: Ready, uiCtx: { error: { ready: true } } },
          done: { output: Ready, uiCtx: Ready },
        }),
      ),
      NoneOpened,
      { tracksBlocksStatuses: true },
    );

    expect(entry.blocksStatuses).toStrictEqual({ running: 0, failed: 3 });
  });

  it("counts a block still running even when the result it has so far failed", () => {
    const [entry] = projectListEntries(
      projectsNode(
        projectWithBlocks({
          b: { output: { error: { ready: true } }, uiCtx: NotReady },
        }),
      ),
      NoneOpened,
      { tracksBlocksStatuses: true },
    );

    expect(entry.blocksStatuses).toStrictEqual({ running: 1, failed: 0 });
  });

  it("leaves out blocks never run and blocks in limbo", () => {
    const [entry] = projectListEntries(
      projectsNode(
        projectWithBlocks(
          {
            neverRun: {},
            limboRunning: { output: NotReady, uiCtx: NotReady },
            limboFailed: { output: { error: { ready: true } }, uiCtx: Ready },
          },
          ["limboRunning", "limboFailed"],
        ),
      ),
      NoneOpened,
      { tracksBlocksStatuses: true },
    );

    expect(entry.blocksStatuses).toStrictEqual({ running: 0, failed: 0 });
  });

  it("leaves the blocks statuses out of every entry when the list does not track it", () => {
    const [entry] = projectListEntries(
      projectsNode(projectWithBlocks({ b: { output: NotReady, uiCtx: NotReady } })),
      NoneOpened,
    );

    expect(entry).not.toHaveProperty("blocksStatuses");
  });
});
