/**
 * Parity tests verifying that the new ResourceTree field-filter + traversal-stop-rule
 * predicates produce the same outcome as the legacy BFS pruning functions.
 *
 * §4.1 — pruning parity: projectTreePruning ⇄ projectTreeFieldFilter
 *         and ProjectsListTreePruningFunction ⇄ projectsListFieldFilter
 * §4.1b — pruning parity with blocks statuses: pruneProjectsListWithBlocksStatuses ⇄
 *          PROJECTS_LIST_WITH_BLOCKS_STATUSES_FIELD_FILTER
 * §4.2 — stop-rule isolation coverage for projectTreeTraverseStopRules
 * §4.3 — final-predicate parity: DefaultFinalResourceDataPredicate ⇄ projectTreeTraverseStopRules
 */

import { describe, expect, it } from "vitest";
import {
  projectTreeFieldFilter,
  projectTreePruning,
  projectTreeTraverseStopRules,
} from "./project";
import {
  projectsListFieldFilter,
  ProjectsListTreePruningFunction,
  PROJECTS_LIST_WITH_BLOCKS_STATUSES_FIELD_FILTER,
  pruneProjectsListWithBlocksStatuses,
} from "./project_list";
import { ProjectStatusFieldNames, ProjectStatusFieldPattern } from "../model/project_model";
import type { Filter } from "@milaboratories/pl-client";
import {
  DefaultFinalResourceDataPredicate,
  TreeFinality,
  FilterOperatorType,
  FilterProperty,
  NullSignedResourceId,
} from "@milaboratories/pl-client";
import type { ExtendedResourceData } from "@milaboratories/pl-tree";
import type { MiLogger } from "@milaboratories/ts-helpers";

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Minimal no-op logger satisfying MiLogger interface. */
const noopLogger: MiLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
};

/** Build a minimal ExtendedResourceData for tests. */
function makeResource(typeName: string, fieldNames: string[]): ExtendedResourceData {
  return {
    id: "NG:0x1" as any,
    type: { name: typeName, version: "1" },
    kind: "Structural",
    data: undefined,
    resourceReady: false,
    error: NullSignedResourceId,
    originalResourceId: NullSignedResourceId,
    final: false,
    inputsLocked: false,
    outputsLocked: false,
    fields: fieldNames.map((name) => ({
      name,
      type: "Dynamic",
      value: NullSignedResourceId,
      error: NullSignedResourceId,
      status: "Resolved",
      valueIsFinal: false,
    })),
    kv: [],
  } as unknown as ExtendedResourceData;
}

/** Build a resource where resourceReady=true (satisfies readyOrDuplicateOrError). */
function makeReadyResource(typeName: string, version = "1"): ExtendedResourceData {
  return { ...makeResource(typeName, []), type: { name: typeName, version }, resourceReady: true };
}

/**
 * Build a resource that satisfies readyAndAllOutputsFilled:
 *   resourceReady=true, outputsLocked=true, one field with valueIsFinal=true.
 */
function makeAllOutputsFinalResource(typeName: string): ExtendedResourceData {
  const base = makeResource(typeName, ["output"]);
  return {
    ...base,
    resourceReady: true,
    outputsLocked: true,
    fields: [
      {
        name: "output",
        type: "Dynamic",
        value: "NG:0x99" as any,
        error: NullSignedResourceId,
        status: "Resolved",
        valueIsFinal: true,
      } as any,
    ],
  } as unknown as ExtendedResourceData;
}

/** Evaluate a single Filter against a resource + optional field-name context. */
function evalFilter(
  filter: Filter,
  ctx: { resourceType: string; fieldName?: string; isFinal?: boolean; allOutputsFinal?: boolean },
): boolean {
  const { resourceType, fieldName = "", isFinal = false, allOutputsFinal = false } = ctx;

  if (filter.value.oneofKind === "filtersValue") {
    const children = filter.value.filtersValue.filters;
    switch (filter.operator) {
      case FilterOperatorType.AND:
        return children.every((c) => evalFilter(c, ctx));
      case FilterOperatorType.OR:
        return children.some((c) => evalFilter(c, ctx));
      case FilterOperatorType.NOT:
        return !evalFilter(children[0]!, ctx);
      default:
        return false;
    }
  }

  if (filter.value.oneofKind === "stringValue") {
    const pattern = filter.value.stringValue;
    let subject: string;
    switch (filter.key) {
      case FilterProperty.RESOURCE_TYPE:
        subject = resourceType;
        break;
      case FilterProperty.FIELD_NAME:
        subject = fieldName;
        break;
      default:
        return false;
    }
    switch (filter.operator) {
      case FilterOperatorType.EQUAL:
        return subject === pattern;
      case FilterOperatorType.MATCH:
        return new RegExp(pattern).test(subject);
      default:
        return false;
    }
  }

  if (filter.value.oneofKind === "boolValue") {
    const want = filter.value.boolValue;
    switch (filter.key) {
      case FilterProperty.IS_FINAL:
        return isFinal === want;
      case FilterProperty.ALL_OUTPUTS_FINAL:
        return allOutputsFinal === want;
      // readyOrDuplicateOrError() expands to OR(resourceReady, isDuplicate, hasErrors);
      // model the "ready" branch as isFinal and the other two as always-false so
      // the OR collapses to the test's isFinal flag.
      case FilterProperty.RESOURCE_READY_FOR_CALCULATION:
        return isFinal === want;
      case FilterProperty.IS_DUPLICATE:
        return want === false;
      case FilterProperty.HAS_ERRORS:
        return want === false;
      case FilterProperty.OUTPUTS_LOCKED:
        return allOutputsFinal === want;
      default:
        return false;
    }
  }

  return false;
}

/**
 * Apply fieldFilter to a resource's fields.
 * A field is kept when the filter evaluates true for that (resource, field) pair.
 */
function evaluateFieldFilter(
  filter: Filter,
  resource: { type: { name: string }; fields: { name: string }[] },
): string[] {
  return resource.fields
    .filter((f) => evalFilter(filter, { resourceType: resource.type.name, fieldName: f.name }))
    .map((f) => f.name);
}

/** Evaluate traverseStopRules (a single filter) against a resource. */
function evaluateStopRule(
  rule: Filter,
  ctx: { resourceType: string; isFinal?: boolean; allOutputsFinal?: boolean },
): boolean {
  return evalFilter(rule, ctx);
}

// ── §4.1 — Pruning parity: projectTreePruning ⇄ projectTreeFieldFilter ────

const projectPruningCases: Array<{
  name: string;
  typeName: string;
  fields: string[];
  expected: string[];
}> = [
  {
    name: "StreamWorkdir/* — all fields dropped",
    typeName: "StreamWorkdir/run-42",
    fields: ["cmd", "output"],
    expected: [],
  },
  {
    name: "BlockPackCustom — template dropped, other kept",
    typeName: "BlockPackCustom",
    fields: ["template", "output"],
    expected: ["output"],
  },
  {
    name: "UserProject — __serviceTemplate* dropped, others kept",
    typeName: "UserProject",
    fields: ["__serviceTemplateA", "__serviceTemplateB", "x"],
    expected: ["x"],
  },
  {
    name: "UserProject — status context fields dropped, others kept",
    typeName: "UserProject",
    fields: [
      "block1-prodActionContext",
      "block1-stagingActionContext",
      "block1-prodOutput",
      "block1-blockPack",
    ],
    expected: ["block1-prodOutput", "block1-blockPack"],
  },
  {
    name: "UserProject — a block id containing a dash is still matched by suffix",
    typeName: "UserProject",
    fields: ["my-block-prodActionContext", "my-block-prodOutput"],
    expected: ["my-block-prodOutput"],
  },
  {
    name: "UserProject — a block id that is itself a status name is matched by suffix only",
    typeName: "UserProject",
    fields: ["prodActionContext-prodActionContext", "prodActionContext-blockPack"],
    expected: ["prodActionContext-blockPack"],
  },
  {
    name: "UserProject — a bare status name with no block id is kept, the dash is required",
    typeName: "UserProject",
    fields: ["prodActionContext", "stagingActionContext"],
    expected: ["prodActionContext", "stagingActionContext"],
  },
  {
    name: "UserProject — an empty block id still produces a status field",
    typeName: "UserProject",
    fields: ["-prodActionContext", "-prodOutput"],
    expected: ["-prodOutput"],
  },
  {
    name: "another type — a status-looking field is kept, the rule is UserProject's",
    typeName: "SomeStructure",
    fields: ["block1-prodActionContext"],
    expected: ["block1-prodActionContext"],
  },
  {
    name: "Blob — all fields dropped",
    typeName: "Blob",
    fields: ["data"],
    expected: [],
  },
  {
    name: "arbitrary other type — all fields kept",
    typeName: "SomeStructure",
    fields: ["a", "b", "c"],
    expected: ["a", "b", "c"],
  },
];

describe("the status field pattern stays portable", () => {
  // projectTreeFieldFilter's pattern is evaluated by the BACKEND (Go RE2 via expr-lang), while
  // projectTreePruning evaluates the JS copy. A construct only one engine knows would pass every
  // parity case above and then fail compileFieldFilter server-side, which stops the project tree
  // opening at all. Keep the pattern inside the subset both engines share.
  it("uses no construct RE2 lacks", () => {
    expect(ProjectStatusFieldPattern).not.toMatch(/\(\?/); // lookaround, named groups
    expect(ProjectStatusFieldPattern).not.toMatch(/\\[1-9]/); // backreferences
  });

  it("is derived from the field names, so the two cannot drift", () => {
    for (const name of ProjectStatusFieldNames)
      expect(new RegExp(ProjectStatusFieldPattern).test(`block1-${name}`)).toBe(true);
  });
});

describe("§4.1 project tree pruning parity", () => {
  const pruner = projectTreePruning(noopLogger);
  const filter = projectTreeFieldFilter();

  for (const c of projectPruningCases) {
    it(`${c.name} — BFS keeps [${c.expected.join(",")}]`, () => {
      const resource = makeResource(c.typeName, c.fields);
      const kept = pruner(resource).map((f) => f.name);
      expect(kept).toEqual(c.expected);
    });

    it(`${c.name} — fieldFilter keeps [${c.expected.join(",")}]`, () => {
      const resource = makeResource(c.typeName, c.fields);
      const kept = evaluateFieldFilter(filter, resource);
      expect(kept).toEqual(c.expected);
    });
  }
});

// ── §4.1 — Pruning parity: ProjectsListTreePruningFunction ⇄ projectsListFieldFilter

const projectsListPruningCases: Array<{
  name: string;
  typeName: string;
  fields: string[];
  expected: string[];
}> = [
  {
    name: "Projects root — all fields kept",
    typeName: "Projects",
    fields: ["project-1", "project-2"],
    expected: ["project-1", "project-2"],
  },
  {
    name: "non-Projects (UserProject) — no fields traversed",
    typeName: "UserProject",
    fields: ["x", "y"],
    expected: [],
  },
  {
    name: "non-Projects (Blob) — no fields traversed",
    typeName: "Blob",
    fields: ["data"],
    expected: [],
  },
];

describe("§4.1 projects-list pruning parity", () => {
  const filter = projectsListFieldFilter;

  for (const c of projectsListPruningCases) {
    it(`${c.name} — BFS keeps [${c.expected.join(",")}]`, () => {
      const resource = makeResource(c.typeName, c.fields);
      const kept = ProjectsListTreePruningFunction(resource).map((f) => f.name);
      expect(kept).toEqual(c.expected);
    });

    it(`${c.name} — fieldFilter keeps [${c.expected.join(",")}]`, () => {
      const resource = makeResource(c.typeName, c.fields);
      const kept = evaluateFieldFilter(filter, resource);
      expect(kept).toEqual(c.expected);
    });
  }
});

// ── §4.1b — Pruning parity with blocks statuses: pruneProjectsListWithBlocksStatuses ⇄
//            PROJECTS_LIST_WITH_BLOCKS_STATUSES_FIELD_FILTER

const projectsListWithBlocksStatusesCases: Array<{
  name: string;
  typeName: string;
  fields: string[];
  expected: string[];
}> = [
  {
    name: "Projects root — all fields kept",
    typeName: "Projects",
    fields: ["project-1", "project-2"],
    expected: ["project-1", "project-2"],
  },
  {
    name: "UserProject — only the production results",
    typeName: "UserProject",
    fields: [
      "b1-prodOutput",
      "b1-prodUiCtx",
      "b1-prodOutputPrevious",
      "b1-prodUiCtxPrevious",
      "b1-prodCtx",
      "b1-stagingOutput",
      "b1-blockPack",
      "b1-prodActionContext",
    ],
    expected: ["b1-prodOutput", "b1-prodUiCtx"],
  },
  {
    name: "a production result (StdMap) — not descended into",
    typeName: "StdMap",
    fields: ["numbers", "sum"],
    expected: [],
  },
  {
    name: "a production context (BContext) — not descended into",
    typeName: "BContext",
    fields: ["parent/001", "values"],
    expected: [],
  },
];

describe("§4.1b projects-list pruning parity with blocks statuses", () => {
  const filter = PROJECTS_LIST_WITH_BLOCKS_STATUSES_FIELD_FILTER;

  for (const c of projectsListWithBlocksStatusesCases) {
    it(`${c.name} — BFS keeps [${c.expected.join(",")}]`, () => {
      const resource = makeResource(c.typeName, c.fields);
      const kept = pruneProjectsListWithBlocksStatuses(resource).map((f) => f.name);
      expect(kept).toEqual(c.expected);
    });

    it(`${c.name} — fieldFilter keeps [${c.expected.join(",")}]`, () => {
      const resource = makeResource(c.typeName, c.fields);
      const kept = evaluateFieldFilter(filter, resource);
      expect(kept).toEqual(c.expected);
    });
  }
});

// ── §4.2 — traverseStopRules coverage ────────────────────────────────────────

describe("the pruning the finality table relies on", () => {
  for (const e of TreeFinality.entries) {
    if (e.requiresPruning === undefined) continue;
    const { type, fields } = e.requiresPruning;
    it(`${type}: projectTreePruning and projectTreeFieldFilter drop ${fields === "all" ? "every field" : fields.join(", ")}`, () => {
      const names = fields === "all" ? ["incarnation", "any"] : [...fields];
      const r = makeResource(type, names);
      const kept = projectTreePruning(noopLogger)(r).map((f) => f.name);
      const keptByFilter = evaluateFieldFilter(projectTreeFieldFilter(), r);
      for (const name of names) {
        expect(kept).not.toContain(name);
        expect(keptByFilter).not.toContain(name);
      }
    });
  }
});

describe("§4.2 projectTreeTraverseStopRules", () => {
  const rule = projectTreeTraverseStopRules();

  // Always-terminal exact types
  const alwaysTerminalTypes = [
    "json/object",
    "json-gz/object",
    "json/string",
    "json/array",
    "json/number",
    "binary",
    "Frontend/FromUrl",
    "Frontend/FromFolder",
    "BObjectSpec",
    "BContextEnd",
    "Null",
    "Blob",
    "Frontend/FromLocalTgz",
    "json/bool",
    "json/null",
    "json/errorTrace",
  ];
  for (const t of alwaysTerminalTypes) {
    it(`always-terminal: ${t}`, () => {
      expect(evaluateStopRule(rule, { resourceType: t })).toBe(true);
    });
  }

  // Always-terminal prefix types
  const prefixTerminalCases: Array<{ desc: string; type: string }> = [
    { desc: "Blob/ prefix", type: "Blob/v2" },
    { desc: "LS/ prefix", type: "LS/remote" },
    { desc: "WorkingDirectory/ prefix", type: "WorkingDirectory/1" },
    { desc: "StorageSpaceAllocation/ prefix", type: "StorageSpaceAllocation/disk" },
  ];
  for (const { desc, type } of prefixTerminalCases) {
    it(`always-terminal: ${desc} (${type})`, () => {
      expect(evaluateStopRule(rule, { resourceType: type })).toBe(true);
    });
  }

  // isFinal=true conditional stops — StreamManager (and other container types)
  it("StreamManager + isFinal=true → stops", () => {
    expect(evaluateStopRule(rule, { resourceType: "StreamManager", isFinal: true })).toBe(true);
  });
  it("StreamManager + isFinal=false → continues", () => {
    expect(evaluateStopRule(rule, { resourceType: "StreamManager", isFinal: false })).toBe(false);
  });

  // isFinal=true conditional stops — container types (representative sample)
  it("StdMap + isFinal=true → stops", () => {
    expect(evaluateStopRule(rule, { resourceType: "StdMap", isFinal: true })).toBe(true);
  });
  it("StdMap + isFinal=false → continues", () => {
    expect(evaluateStopRule(rule, { resourceType: "StdMap", isFinal: false })).toBe(false);
  });
  it("BlockPackCustom + isFinal=true → stops", () => {
    expect(evaluateStopRule(rule, { resourceType: "BlockPackCustom", isFinal: true })).toBe(true);
  });
  it("BlockPackCustom + isFinal=false → continues", () => {
    expect(evaluateStopRule(rule, { resourceType: "BlockPackCustom", isFinal: false })).toBe(false);
  });

  // json/resourceError — unconditional stop (BFS treats v1 as always-final; impl
  // matches the type regardless of version since the proto filter has no version
  // property).
  it("json/resourceError + isFinal=true → stops", () => {
    expect(evaluateStopRule(rule, { resourceType: "json/resourceError", isFinal: true })).toBe(
      true,
    );
  });
  it("json/resourceError + isFinal=false → stops (unconditional)", () => {
    expect(evaluateStopRule(rule, { resourceType: "json/resourceError", isFinal: false })).toBe(
      true,
    );
  });

  it("PColumnData/Int32 + isFinal=true → stops", () => {
    expect(evaluateStopRule(rule, { resourceType: "PColumnData/Int32", isFinal: true })).toBe(true);
  });
  it("PColumnData/Int32 + isFinal=false → continues", () => {
    expect(evaluateStopRule(rule, { resourceType: "PColumnData/Int32", isFinal: false })).toBe(
      false,
    );
  });

  it("StreamWorkdir/run-42 + isFinal=true → stops", () => {
    expect(evaluateStopRule(rule, { resourceType: "StreamWorkdir/run-42", isFinal: true })).toBe(
      true,
    );
  });
  it("StreamWorkdir/run-42 + isFinal=false → continues", () => {
    expect(evaluateStopRule(rule, { resourceType: "StreamWorkdir/run-42", isFinal: false })).toBe(
      false,
    );
  });

  // isFinal + allOutputsFinal stops
  it("BlobUpload/v1 + isFinal=true + allOutputsFinal=true → stops", () => {
    expect(
      evaluateStopRule(rule, {
        resourceType: "BlobUpload/v1",
        isFinal: true,
        allOutputsFinal: true,
      }),
    ).toBe(true);
  });
  it("BlobUpload/v1 + isFinal=false → continues", () => {
    expect(
      evaluateStopRule(rule, {
        resourceType: "BlobUpload/v1",
        isFinal: false,
        allOutputsFinal: true,
      }),
    ).toBe(false);
  });
  it("BlobUpload/v1 + isFinal=true but allOutputsFinal=false → continues", () => {
    expect(
      evaluateStopRule(rule, {
        resourceType: "BlobUpload/v1",
        isFinal: true,
        allOutputsFinal: false,
      }),
    ).toBe(false);
  });

  it("BlobIndex/v2 + isFinal=true + allOutputsFinal=true → stops", () => {
    expect(
      evaluateStopRule(rule, {
        resourceType: "BlobIndex/v2",
        isFinal: true,
        allOutputsFinal: true,
      }),
    ).toBe(true);
  });

  // Non-matching type — traversal continues
  it("arbitrary type SomeStructure → does not stop", () => {
    expect(evaluateStopRule(rule, { resourceType: "SomeStructure" })).toBe(false);
  });
  it("UserProject → does not stop", () => {
    expect(evaluateStopRule(rule, { resourceType: "UserProject" })).toBe(false);
  });
  it("Projects → does not stop", () => {
    expect(evaluateStopRule(rule, { resourceType: "Projects" })).toBe(false);
  });
});

// ── §4.3 — Final-predicate parity ────────────────────────────────────────────
//
// For each case we assert:
//   1. DefaultFinalResourceDataPredicate(resource) === expectedPredicate
//   2. evaluateStopRule(rule, flags) === expectedStop
//
// `flags` compress several independent backend properties into two:
//   - isFinal   = resource is "ready/error/duplicate" (or always-final type)
//   - allOutputsFinal = outputsLocked && every field value is final
//
// The parity contract: when the predicate says "final" AND the type is one the
// stop rule covers, the stop rule must also fire. Where the backend's filter
// differs from the predicate, finality_stop_rules.test.ts checks it against the
// backend's semantics.

describe("§4.3 final-predicate parity: DefaultFinalResourceDataPredicate ⇄ projectTreeTraverseStopRules", () => {
  const rule = projectTreeTraverseStopRules();

  // ── Group A: Always-terminal (predicate=true always; stop fires regardless of isFinal) ──

  const alwaysTerminal: Array<{ typeName: string; version?: string }> = [
    { typeName: "json/object" },
    { typeName: "json-gz/object" },
    { typeName: "json/string" },
    { typeName: "json/array" },
    { typeName: "json/number" },
    { typeName: "binary" },
    { typeName: "Frontend/FromUrl" },
    { typeName: "Frontend/FromFolder" },
    { typeName: "BObjectSpec" },
    { typeName: "BContextEnd" },
    { typeName: "Null" },
    { typeName: "Blob" },
    { typeName: "Frontend/FromLocalTgz" },
    { typeName: "json/bool" },
    { typeName: "json/null" },
    { typeName: "json/errorTrace" },
    { typeName: "Blob/v2" },
    { typeName: "LS/remote" },
    { typeName: "WorkingDirectory/1" },
    { typeName: "StorageSpaceAllocation/disk" },
  ];

  for (const { typeName, version } of alwaysTerminal) {
    it(`${typeName}: predicate=true, stop fires (even isFinal=false)`, () => {
      const r = version
        ? { ...makeResource(typeName, []), type: { name: typeName, version } }
        : makeResource(typeName, []);
      expect(DefaultFinalResourceDataPredicate(r as any)).toBe(true);
      // stop rule fires unconditionally for these types
      expect(evaluateStopRule(rule, { resourceType: typeName, isFinal: false })).toBe(true);
    });
  }

  // ── Group B: isFinal-conditional — readyOrDuplicateOrError maps to isFinal ──

  it("StreamManager — ready resource (fields=undefined): predicate=true, stop fires with isFinal=true", () => {
    // fields=undefined triggers the early-return path in the predicate (no getField call needed)
    const r = { ...makeReadyResource("StreamManager"), fields: undefined };
    expect(DefaultFinalResourceDataPredicate(r as any)).toBe(true);
    expect(evaluateStopRule(rule, { resourceType: "StreamManager", isFinal: true })).toBe(true);
  });

  it("StreamManager — not-ready resource: predicate=false, stop does NOT fire with isFinal=false", () => {
    const r = makeResource("StreamManager", []);
    expect(DefaultFinalResourceDataPredicate(r as any)).toBe(false);
    expect(evaluateStopRule(rule, { resourceType: "StreamManager", isFinal: false })).toBe(false);
  });

  it("StdMap — ready resource: predicate=true, stop fires with isFinal=true", () => {
    const r = makeReadyResource("StdMap");
    expect(DefaultFinalResourceDataPredicate(r as any)).toBe(true);
    expect(evaluateStopRule(rule, { resourceType: "StdMap", isFinal: true })).toBe(true);
  });

  it("StdMap — not-ready resource: predicate=false, stop does NOT fire with isFinal=false", () => {
    const r = makeResource("StdMap", []);
    expect(DefaultFinalResourceDataPredicate(r as any)).toBe(false);
    expect(evaluateStopRule(rule, { resourceType: "StdMap", isFinal: false })).toBe(false);
  });

  it("BlockPackCustom — ready resource: predicate=true, stop fires with isFinal=true", () => {
    const r = makeReadyResource("BlockPackCustom");
    expect(DefaultFinalResourceDataPredicate(r as any)).toBe(true);
    expect(evaluateStopRule(rule, { resourceType: "BlockPackCustom", isFinal: true })).toBe(true);
  });

  it("BlockPackCustom — not-ready resource: predicate=false, stop does NOT fire with isFinal=false", () => {
    const r = makeResource("BlockPackCustom", []);
    expect(DefaultFinalResourceDataPredicate(r as any)).toBe(false);
    expect(evaluateStopRule(rule, { resourceType: "BlockPackCustom", isFinal: false })).toBe(false);
  });

  it("PColumnData/Int32 — ready resource: predicate=true, stop fires with isFinal=true", () => {
    const r = makeReadyResource("PColumnData/Int32");
    expect(DefaultFinalResourceDataPredicate(r as any)).toBe(true);
    expect(evaluateStopRule(rule, { resourceType: "PColumnData/Int32", isFinal: true })).toBe(true);
  });

  it("PColumnData/Int32 — not-ready resource: predicate=false, stop does NOT fire with isFinal=false", () => {
    const r = makeResource("PColumnData/Int32", []);
    expect(DefaultFinalResourceDataPredicate(r as any)).toBe(false);
    expect(evaluateStopRule(rule, { resourceType: "PColumnData/Int32", isFinal: false })).toBe(
      false,
    );
  });

  it("StreamWorkdir/run-42 — ready resource: predicate=true, stop fires with isFinal=true", () => {
    const r = makeReadyResource("StreamWorkdir/run-42");
    expect(DefaultFinalResourceDataPredicate(r as any)).toBe(true);
    expect(evaluateStopRule(rule, { resourceType: "StreamWorkdir/run-42", isFinal: true })).toBe(
      true,
    );
  });

  it("StreamWorkdir/run-42 — not-ready: predicate=false, stop does NOT fire with isFinal=false", () => {
    const r = makeResource("StreamWorkdir/run-42", []);
    expect(DefaultFinalResourceDataPredicate(r as any)).toBe(false);
    expect(evaluateStopRule(rule, { resourceType: "StreamWorkdir/run-42", isFinal: false })).toBe(
      false,
    );
  });

  // ── Group C: isFinal+allOutputsFinal-conditional — readyAndAllOutputsFilled ──

  it("BlobUpload/v1 — all outputs final: predicate=true, stop fires with isFinal+allOutputsFinal=true", () => {
    const r = makeAllOutputsFinalResource("BlobUpload/v1");
    expect(DefaultFinalResourceDataPredicate(r as any)).toBe(true);
    expect(
      evaluateStopRule(rule, {
        resourceType: "BlobUpload/v1",
        isFinal: true,
        allOutputsFinal: true,
      }),
    ).toBe(true);
  });

  it("BlobUpload/v1 — not ready: predicate=false, stop does NOT fire with isFinal=false", () => {
    const r = makeResource("BlobUpload/v1", []);
    expect(DefaultFinalResourceDataPredicate(r as any)).toBe(false);
    expect(
      evaluateStopRule(rule, {
        resourceType: "BlobUpload/v1",
        isFinal: false,
        allOutputsFinal: false,
      }),
    ).toBe(false);
  });

  it("BlobIndex/v2 — all outputs final: predicate=true, stop fires with isFinal+allOutputsFinal=true", () => {
    const r = makeAllOutputsFinalResource("BlobIndex/v2");
    expect(DefaultFinalResourceDataPredicate(r as any)).toBe(true);
    expect(
      evaluateStopRule(rule, {
        resourceType: "BlobIndex/v2",
        isFinal: true,
        allOutputsFinal: true,
      }),
    ).toBe(true);
  });

  // ── Group D: json/resourceError — final for version "1" only ──

  it("json/resourceError v1: predicate=true (version check), stop fires with isFinal=true", () => {
    const r = makeReadyResource("json/resourceError", "1");
    expect(DefaultFinalResourceDataPredicate(r as any)).toBe(true);
    expect(evaluateStopRule(rule, { resourceType: "json/resourceError", isFinal: true })).toBe(
      true,
    );
  });

  // Intentional divergence: the predicate is version-aware (false for v2), but
  // the ResourceTree filter proto has no version property — the stop rule fires
  // for any json/resourceError regardless of version. Documented gap.
  it("json/resourceError v2: predicate=false (version check), stop still fires (no version filter)", () => {
    const r = {
      ...makeResource("json/resourceError", []),
      type: { name: "json/resourceError", version: "2" },
    };
    expect(DefaultFinalResourceDataPredicate(r as any)).toBe(false);
    expect(evaluateStopRule(rule, { resourceType: "json/resourceError", isFinal: false })).toBe(
      true,
    );
  });

  // ── Group E: never-final types — predicate=false, stop rule does not fire ──
  //
  // Types declared `never`, and types no entry matches: not final, and no stop clause.

  const neverFinalCases: Array<{ typeName: string; label: string }> = [
    { typeName: "UserProject", label: "declared never" },
    { typeName: "Projects", label: "declared never" },
    { typeName: "ClientRoot", label: "declared never" },
    { typeName: "SomeUnknownType", label: "unmatched type" },
    { typeName: "StatusContext", label: "declared never" },
  ];

  for (const { typeName, label } of neverFinalCases) {
    it(`${typeName} (${label}): predicate=false, stop does NOT fire`, () => {
      const r = makeResource(typeName, []);
      expect(DefaultFinalResourceDataPredicate(r as any)).toBe(false);
      expect(evaluateStopRule(rule, { resourceType: typeName, isFinal: false })).toBe(false);
    });
  }

  it("LSProvider: never final, stop does NOT fire even when ready", () => {
    expect(DefaultFinalResourceDataPredicate(makeReadyResource("LSProvider"))).toBe(false);
    expect(
      evaluateStopRule(rule, { resourceType: "LSProvider", isFinal: true, allOutputsFinal: true }),
    ).toBe(false);
  });

  // For these ready fixtures, locked outputs and settled fields satisfy both checks.
  for (const typeName of ["BResolveSingle", "BResolveChoice", "BlobCopy/aToB"]) {
    it(`${typeName}: final with outputs locked and settled, stop fires only then`, () => {
      expect(DefaultFinalResourceDataPredicate(makeAllOutputsFinalResource(typeName))).toBe(true);
      // a synthetic unlocked snapshot: schema-created resolvers and copies have locked outputs
      expect(DefaultFinalResourceDataPredicate(makeReadyResource(typeName))).toBe(false);
      expect(
        evaluateStopRule(rule, { resourceType: typeName, isFinal: true, allOutputsFinal: true }),
      ).toBe(true);
      expect(
        evaluateStopRule(rule, { resourceType: typeName, isFinal: true, allOutputsFinal: false }),
      ).toBe(false);
    });
  }
});
