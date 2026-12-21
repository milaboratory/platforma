// Public API of the structurer engine.
//
// `defineStructure(() => { ... })` is the single entry point. Inside
// the lambda, rule authors call builders imported by name from this
// module — `scope`, `when`, `fixed`, `managed`, `scaffold`, `seed`,
// `remove`, `rename`, `onUpdateDeps`, plus the content-form helpers
// `file` / `text` / `tpl` / `generate`. Builders read a module-global
// active context (set up by `defineStructure`) and append to its tree.
// Calling a builder outside `defineStructure` throws at runtime.

import type { ContentForm, ManagedBody, RunMode, Structure, TriggerFn } from "./ir";
import type { DockerRelayer } from "./version";

export type Scope = "root" | "block" | "model" | "ui" | "workflow" | "test" | "software" | "kind";

/** Variables describing a block — populated by `init` or parsed by
 *  `check`/`refresh` from the block's package.json `name`. */
export type BlockVars = {
  /** e.g. `@platforma-open/my-org.mixcr-clonotyping` */
  facadeName: string;
  /** e.g. `my-org.mixcr-clonotyping` */
  baseName: string;
  /** e.g. `@platforma-open` */
  npmOrg: string;
  /** e.g. `my-org` */
  orgScope: string;
  /** e.g. `mixcr-clonotyping` */
  shortName: string;
  /** Platform picked at init for the (single) software sub-package.
   *  Only populated by `init`; absent on `check` / `refresh`. Blocks
   *  that legitimately have multiple software modules (encountered via
   *  DISCOVERY on refresh) are not affected — this field only governs
   *  what `init` scaffolds. */
  softwarePlatform?: string;
};

/** Discovered workspace module. */
export type Module = {
  scope: Scope;
  /** Package name from the module's package.json. */
  name: string;
  /** Block-relative path of the module ("" for workspace root). */
  path: string;
};

/** Run context — passed into engine.run and surfaced inside trigger
 *  predicates as the `ctx` field. */
export type RunContext = {
  /** `--sdk-internal` flag. */
  isSdkInternal: boolean;
  /** `--update-deps-only` flag. When true, the run is in mode
   *  `"updateDeps"`: only `onUpdateDeps` / `onInitOrUpdate` leaves fire;
   *  all default-mode leaves are skipped. The caller is then expected to
   *  run `pnpm install` and re-invoke `refresh` without the flag for the
   *  default-mode rules to apply against the updated dep set. */
  updateDepsOnly: boolean;
  /** Discovered modules (every scope). */
  modules: Module[];
  /** Block vars; on `init` populated from flags/prompts, on
   *  `check`/`refresh` parsed from block/package.json. */
  blockVars: BlockVars;
  /** Layout version read from `.structure`. */
  version: number;
  /** True for `check` mode and the post-run recheck. */
  dryRun: boolean;
  /** `ownNpmRegistry` from `.structure`: the block publishes `@platforma-open`
   *  to npm.platforma.bio (shared CI `npm-own-registry-scopes`). True when
   *  absent; false only for a block that opted out. */
  ownNpmRegistry: boolean;
  /** `dockerRelayer` from `.structure`: the CI build re-layers docker images
   *  with this tool (`PL_DOCKER_RELAYER`). Undefined = no re-layering. */
  dockerRelayer: DockerRelayer | undefined;
};

export type { ContentForm, ManagedBody, RunMode, Structure, TriggerFn };

export {
  defineStructure,
  scope,
  when,
  whenFilesExist,
  onUpdateDeps,
  onInitOrUpdate,
  fixed,
  managed,
  scaffold,
  seed,
  remove,
  rename,
  file,
  binaryFile,
  text,
  tpl,
  generate,
  blockVars,
} from "./builders";

export {
  // JSON managed builders
  ensureField,
  removeField,
  requireField,
  forbidField,
  ensureFieldEntries,
  ensureScript,
  removeScript,
  ensureDep,
  ensureDevDep,
  ensurePeerDep,
  ensureOptionalDep,
  removeDep,
  ensureDeps,
  ensureDevDeps,
  ensurePeerDeps,
  ensureOptionalDeps,
  ensureWorkspaceScopeDeps,
  ensureWorkspaceScopeDevDeps,
  ensureWorkspaceScopePeerDeps,
  pruneKeysMatching,
  pruneKeysMatchingAt,
  enforceFieldOrder,
  enforceFieldOrderAt,
  enforceAlphabeticalOrder,
  transformAt,
  // YAML managed builders
  ensureWorkspaceModulePaths,
  ensureCatalogVersion,
  pinCatalogTo,
  pinCatalogToDependencyOf,
  ensureCatalogLatest,
  ensureCatalogAbsent,
  ensureCatalogAtLeast,
  ensureWorkspaceMapEntries,
  ensureWorkspaceListItems,
  // Lines managed builders
  ensureGitignoreEntries,
  removeGitignoreEntries,
  // Active-state wrappers (engine-internal but exported for tests).
  withManagedBody,
  withManagedYaml,
  withManagedLines,
} from "./content-rules";

export type { DepVersion } from "./content-rules";
