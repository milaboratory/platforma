// Filesystem-backed DISCOVERY.
//
// The engine runner consumes a fully-assembled `RunContext` (modules,
// version, blockVars). This module is the "caller" that builds it from a
// block directory, working through the engine's `FileSystem` abstraction
// — so the same code path serves the CLI (NodeFileSystem) and the
// in-memory init→check round-trip (MemoryFileSystem), which re-discovers
// from the just-written FS instead of reusing init's module set, so a
// discovery/classification regression surfaces in the parity invariant.
//
// Two enumeration modes:
//
//   - Standalone (default): read the block-root `pnpm-workspace.yaml`,
//     read each `packages:` member's `package.json` (literal paths only —
//     globs are a hard error), classify via `discoverModules`. This is the
//     canonical path.
//
//   - SDK-internal (`--sdk-internal`): in-monorepo blocks (e.g.
//     `etc/blocks/*`) have NO block-local `pnpm-workspace.yaml` — they
//     are members of the parent monorepo's workspace. The block's
//     modules are therefore enumerated by scanning the block directory
//     for sub-package `package.json` files (depth-limited, skipping
//     `node_modules`).
//
// `.structure` version is read (missing → 0) and floor-checked. BlockVars
// are parsed from the block-scope module's `package.json` `name` (the
// facade name), or — for the root-as-block shape — from the root package.

import { parse as parseYamlText } from "yaml";
import type { BlockVars, Module, RunContext } from "./api";
import type { FileSystem } from "./fs/api";
import { discoverModules, type WorkspacePackage, type PackageJsonLike } from "./discovery";
import { createRunContext } from "./ctx";
import {
  STRUCTURE_MIN_SUPPORTED,
  assertVersionAboveFloor,
  readStructureMeta,
  type DockerRelayer,
} from "./version";

export class StructureCliError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "StructureCliError";
  }
}

/** Join two block-relative path segments ("" = root). */
function joinRel(a: string, b: string): string {
  return a === "" ? b : `${a}/${b}`;
}

function readJsonIfExists(fs: FileSystem, rel: string): PackageJsonLike | undefined {
  try {
    return JSON.parse(fs.read(rel)) as PackageJsonLike;
  } catch {
    return undefined;
  }
}

/** Resolve a single pnpm-workspace `packages:` entry to a block-relative
 *  directory path. Entries are literal paths only — the structurer does
 *  not expand globs: no real block uses them, and a globbing surface
 *  with no caller is dead complexity. A `*` anywhere is a hard error. */
function resolvePackagePath(pattern: string): string {
  if (pattern.includes("*")) {
    throw new StructureCliError(
      `pnpm-workspace.yaml 'packages:' entry '${pattern}' contains a glob. ` +
        `The structurer requires literal package paths — replace the glob ` +
        `with one entry per package directory.`,
    );
  }
  const p = pattern.replace(/^\.\//, "").replace(/\/$/, "");
  return p === "." ? "" : p;
}

function enumerateStandalone(fs: FileSystem): WorkspacePackage[] {
  let wsRaw: string;
  try {
    wsRaw = fs.read("pnpm-workspace.yaml");
  } catch {
    throw new StructureCliError(
      `No pnpm-workspace.yaml found. This directory is empty or ` +
        `unrecognisable as a block — run 'block-tools structure init' instead, ` +
        `or pass --sdk-internal for an in-monorepo block.`,
    );
  }
  const ws = (parseYamlText(wsRaw) ?? {}) as { packages?: string[] };
  const patterns = Array.isArray(ws.packages) ? ws.packages : [];
  // The block root ("") is ALWAYS a member, discovered implicitly.
  // pnpm treats the directory holding pnpm-workspace.yaml as the implicit
  // workspace root, so the structurer reads the root package.json directly
  // — no real block lists "." in `packages:` (it would break turbo's task
  // graph), and the structurer never requires or writes it. The Set
  // dedupes if a workspace did list ".".
  const dirs = new Set<string>([""]);
  for (const pat of patterns) {
    const d = resolvePackagePath(pat);
    if (d === "" || fs.exists(d)) dirs.add(d);
  }
  const out: WorkspacePackage[] = [];
  for (const d of dirs) {
    const pkg = readJsonIfExists(fs, joinRel(d, "package.json"));
    if (pkg) out.push({ path: d, pkg });
  }
  return out;
}

/** SDK-internal enumeration: scan the block directory for sub-package
 *  `package.json` files. Depth-limited to two levels (covers `block/`,
 *  `model/`, … and `software/<name>/`), skipping `node_modules`. */
function enumerateSdkInternal(fs: FileSystem): WorkspacePackage[] {
  const out: WorkspacePackage[] = [];
  const SKIP = new Set(["node_modules", ".turbo", "dist", ".git", "block-pack"]);

  function scan(rel: string, depth: number): void {
    const entries = fs.listDir(rel);
    for (const e of entries) {
      if (!e.isDirectory || SKIP.has(e.name)) continue;
      const childRel = joinRel(rel, e.name);
      const pkg = readJsonIfExists(fs, joinRel(childRel, "package.json"));
      if (pkg) out.push({ path: childRel, pkg });
      if (depth < 2) scan(childRel, depth + 1);
    }
  }
  scan("", 1);
  return out;
}

/** Parse a facade package name `@npmOrg/orgScope.shortName` into BlockVars. */
export function parseBlockVars(facadeName: string): BlockVars {
  const slash = facadeName.indexOf("/");
  if (!facadeName.startsWith("@") || slash < 0) {
    throw new StructureCliError(
      `Cannot parse block name '${facadeName}': expected '@npm-org/org-scope.short-name'.`,
    );
  }
  const npmOrg = facadeName.slice(0, slash);
  const baseName = facadeName.slice(slash + 1);
  const dot = baseName.indexOf(".");
  if (dot < 0) {
    throw new StructureCliError(
      `Cannot parse block name '${facadeName}': base name '${baseName}' has no '.' separating org-scope from short-name.`,
    );
  }
  return {
    facadeName,
    baseName,
    npmOrg,
    orgScope: baseName.slice(0, dot),
    shortName: baseName.slice(dot + 1),
  };
}

const BUILD_WORKFLOW = ".github/workflows/build.yaml";
const ENV_SETS_CHUNKAH = /"PL_DOCKER_RELAYER"\s*:\s*"chunkah"/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True when a job's `with.env` input sets `PL_DOCKER_RELAYER` to `chunkah`.
 *  Matched as text: the input may hold `${{ }}` expressions, which are not
 *  JSON until GitHub evaluates them. */
function jobSetsChunkah(job: unknown): boolean {
  if (!isRecord(job) || !isRecord(job.with)) return false;
  const env = job.with.env;
  return typeof env === "string" && ENV_SETS_CHUNKAH.test(env);
}

/** The relayer a block set by hand in its build workflow, for a `.structure`
 *  without `dockerRelayer`. Refresh then writes it to `.structure`, so the
 *  regenerated workflow keeps it. To turn re-layering off, remove both the
 *  `.structure` key and the workflow's `env` input. */
function handSetDockerRelayer(fs: FileSystem): DockerRelayer | undefined {
  if (!fs.exists(BUILD_WORKFLOW)) return undefined;
  let workflow: unknown;
  try {
    workflow = parseYamlText(fs.read(BUILD_WORKFLOW));
  } catch (e) {
    throw new StructureCliError(
      `${BUILD_WORKFLOW} is not valid YAML (${e instanceof Error ? e.message : String(e)}). ` +
        `Fix or delete the file, then re-run.`,
    );
  }
  if (!isRecord(workflow) || !isRecord(workflow.jobs)) return undefined;
  return Object.values(workflow.jobs).some(jobSetsChunkah) ? "chunkah" : undefined;
}

export type DiscoverInput = {
  /** Block-rooted filesystem (NodeFileSystem for the CLI, MemoryFileSystem
   *  for the Layer-2 round-trip). */
  fs: FileSystem;
  isSdkInternal: boolean;
  updateDepsOnly?: boolean;
  dryRun?: boolean;
};

/**
 * Run DISCOVERY against a block filesystem and return a fully-assembled
 * `RunContext`, ready for `engine.run`. Throws `StructureCliError` /
 * `DiscoveryError` / `StructureVersionFloorError` on a non-block dir,
 * an unclassified package, or a below-floor version.
 */
export function discoverRunContext(input: DiscoverInput): RunContext {
  const { fs, isSdkInternal } = input;

  const packages = isSdkInternal ? enumerateSdkInternal(fs) : enumerateStandalone(fs);

  if (packages.length === 0) {
    throw new StructureCliError(
      `No workspace packages found. ` + `Run 'block-tools structure init' to scaffold a block.`,
    );
  }

  const modules: Module[] = discoverModules(packages);

  const meta = readStructureMeta(fs);
  assertVersionAboveFloor(meta.version, STRUCTURE_MIN_SUPPORTED);

  // BlockVars from the block-scope module's name (facade). Fall back to
  // the root module if a block has the root-as-block shape.
  const blockMod =
    modules.find((m) => m.scope === "block") ?? modules.find((m) => m.scope === "root");
  if (!blockMod) {
    throw new StructureCliError(
      `Could not find a 'block' (or root-as-block) package to derive BlockVars from.`,
    );
  }
  // This structurer names the block package `<facade>.block`
  // (block-package-json.ts). The root package carries no `name`, so DISCOVERY
  // derives BlockVars from the block module — whose `.block` suffix would
  // otherwise leak into `shortName` on refresh/check (but not init, which is
  // fed the facade directly). Strip it so `shortName` is the real short name
  // everywhere. No-op for legacy blocks whose block package IS the bare facade
  // and for the root-as-block fallback.
  const facadeName = blockMod.name.replace(/\.block$/, "");
  const blockVars = parseBlockVars(facadeName);

  // A kind is a mandatory block component, but a block written before kinds
  // existed has no `kind/` package on disk, so DISCOVERY finds no kind module
  // and every kind rule fans out over nothing. Synthesise the module the same
  // way `init` does (`modulesForInit`) so a plain `structure refresh`
  // BOOTSTRAPS the package: the managed `package.json` and the fixed configs
  // are written from their generators, `src/index.ts` lands as a scaffold, and
  // `kind` joins `packages:` because `ensureWorkspaceModulePaths` reads
  // `ctx.modules`. Without this a pre-kind block could only be migrated by
  // hand-crafting the package first — `refresh` threw before touching a file.
  if (!modules.some((m) => m.scope === "kind")) {
    modules.push({ scope: "kind", name: `${facadeName}.kind`, path: "kind" });
  }

  return createRunContext({
    isSdkInternal,
    updateDepsOnly: input.updateDepsOnly ?? false,
    modules,
    blockVars,
    version: meta.version,
    dryRun: input.dryRun ?? false,
    ownNpmRegistry: meta.ownNpmRegistry !== false,
    dockerRelayer: meta.dockerRelayer ?? handSetDockerRelayer(fs),
  });
}
