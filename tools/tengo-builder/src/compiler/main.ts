#!/usr/bin/env node

import * as path from "node:path";
import * as fs from "node:fs";
import * as zlib from "node:zlib";
import { pathType } from "./util";
import type { TemplatesAndLibs } from "./compiler";
import { TengoTemplateCompiler } from "./compiler";
import { getSha256 } from "./source";
import type { CompileMode, FullArtifactName } from "./package";
import { fullNameToString, typedArtifactNameToString } from "./package";
import { ArtifactSource, parseSourceFile } from "./source";
import type { SandboxSourceKind } from "./sandbox";
import { sandboxLibrary, specFunctionFile, srcSandboxSuffix } from "./sandbox";
import { newTemplateFromContent, templateToSource } from "./template";
import type winston from "winston";
import { tryResolve, tryResolveOrError } from "@milaboratories/resolve-helper";
import { serializeTemplate } from "@milaboratories/pl-model-backend";
import {
  assertTemplatePackSize,
  assertWasmFileSize,
  collectWasmContributions,
} from "./pack_limits";

// Convention: wasm component packages declare their wasm under a "wasm" condition
// in package.json `exports`. Subpath "." maps to the tengo id "main"; subpath
// "./foo" maps to id "foo". Other shapes of `exports` (string-valued, condition-only)
// don't produce wasm artifacts.
const wasmExportCondition = "wasm";
const defaultWasmExportId = "main";

interface PackageId {
  /** Package name from package.json */
  readonly name: string;
  /** Package version from package.json */
  readonly version: string;
}

interface PackageInfo extends PackageId {
  /** Package type from package.json */
  readonly type: string | undefined;
  /** Path to package root */
  readonly root: string;
  /** Context of package info */
  readonly context: PackageInfoContext;
  /** Dependencies */
  readonly dependencies: PackageInfo[];
}

interface PackageJson {
  name: string;
  version: string;
  type: string | undefined;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
}

const compiledTplSuffix = ".plj.gz";
const compiledLibSuffix = ".lib.tengo";
const compiledSoftwareSuffix = ".sw.json";
const compiledAssetSuffix = ".as.json";
const compiledWasmSuffix = ".wasm";

// We need to keep track of dependencies for correct tgo-test CLI utility configuraiton.
// It is much simpler to do this here, than duplicate all tle logic regarding dependencies
// in go code.
const srcTestSuffix = ".test.tengo";

const srcTplSuffix = ".tpl.tengo";
const srcLibSuffix = ".lib.tengo";
const srcSoftwareSuffix = ".sw.json";
const srcAssetSuffix = ".as.json";
const compilableSuffixes = [
  srcLibSuffix,
  srcTplSuffix,
  srcSoftwareSuffix,
  srcAssetSuffix,
  srcSandboxSuffix,
];

/**
 * Resolves path to package.json file of the given dependency package.
 */
function resolvePackageJsonPackage(root: string, depPackageName: string): string | undefined {
  if (!path.isAbsolute(root)) {
    throw new Error(`Root path must be absolute: ${root}`);
  }

  // First approach: resolving package's main entry point and try to find package.json
  // in dir tree upwards.
  let resolved = tryResolve(root, depPackageName);
  if (resolved) {
    let depth = 0;
    do {
      const p = path.join(resolved, "package.json");
      if (pathType(p) === "file") return p;
      depth++;
      resolved = path.dirname(resolved);
    } while (depth < 7 && path.basename(resolved) !== "node_modules");
  }

  // Second approach: trying to find package.json in the package dir.
  const resolved2 = tryResolveOrError(root, `${depPackageName}/package.json`);
  if (resolved2.result !== undefined) {
    return resolved2.result;
  }

  // Third approach: some packages (wasm-only components) don't expose any
  // import-resolvable entry point — neither a default export nor `./package.json`.
  // pnpm still installs them at <root>/node_modules/<depPackageName>/, so walk
  // the parent chain and check that path directly.
  if (resolved2.err === "ERR_PACKAGE_PATH_NOT_EXPORTED") {
    const fromNodeModules = findInNodeModules(root, depPackageName);
    if (fromNodeModules !== undefined) return fromNodeModules;
    // tolerating not-exported package.json for dev dependencies even if no
    // physical node_modules copy is found.
    return undefined;
  }
  throw new Error(
    `Can't resolve package.json for package ${depPackageName ?? "."} relative to ${root}`,
  );
}

function findInNodeModules(root: string, depPackageName: string): string | undefined {
  const candidate = path.join(root, "node_modules", depPackageName, "package.json");
  // the real path: pnpm links a package from node_modules into its store, where the package's own
  // dependencies are its neighbours
  if (pathType(candidate) === "file") return fs.realpathSync(candidate);
  const parent = path.dirname(root);
  if (parent === root) return undefined;
  return findInNodeModules(parent, depPackageName);
}

export function resolvePackageJsonRoot(root: string): string {
  if (!path.isAbsolute(root)) {
    throw new Error(`Root path must be absolute: ${root}`);
  }

  const p = path.join(root, "package.json");
  if (pathType(p) === "file") return p;
  throw new Error(`Can't resolve package.json in ${root}`);
}

type PackageInfoContext = "root" | "dependency" | "devDependency";

/**
 * Get package info from package.json and all dependencies.
 */
export function getPackageInfo(
  root: string,
  logger: winston.Logger,
  context: PackageInfoContext = "root",
): PackageInfo {
  const packageJsonPath = resolvePackageJsonRoot(root);
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath).toString()) as PackageJson;

  // resolving dependencies
  const depInfos: PackageInfo[] = [];

  if (packageJson.dependencies && context !== "devDependency") {
    for (const dep of Object.keys(packageJson.dependencies)) {
      const depPackageJson = resolvePackageJsonPackage(root, dep);
      if (depPackageJson === undefined)
        throw new Error(`Can't resolve package.json for dependency ${dep} of ${root}`);
      const depRoot = path.dirname(depPackageJson);
      depInfos.push(getPackageInfo(depRoot, logger, "dependency"));
    }
  }

  if (packageJson.devDependencies && context === "root") {
    for (const dep of Object.keys(packageJson.devDependencies)) {
      const depPackageJson = resolvePackageJsonPackage(root, dep);
      if (depPackageJson === undefined) {
        logger.warn(`Can't resolve package.json for dev dependency ${dep} of ${root}`);
        // tolerating not-exported package.json for dev dependencies
        continue;
      }
      const depRoot = path.dirname(depPackageJson);
      depInfos.push(getPackageInfo(depRoot, logger, "devDependency"));
    }
  }

  return {
    name: packageJson.name,
    version: packageJson.version,
    type: packageJson.type,
    dependencies: depInfos,
    root,
    context,
  };
}

function resolveLibsDst(mode: CompileMode, root: string) {
  return path.resolve(root, mode, "tengo", "lib");
}

function resolveTemplatesDst(mode: CompileMode, root: string) {
  return path.resolve(root, mode, "tengo", "tpl");
}

function resolveSoftwareDst(mode: CompileMode, root: string) {
  return path.resolve(root, mode, "tengo", "software");
}

function resolveAssetsDst(mode: CompileMode, root: string) {
  return path.resolve(root, mode, "tengo", "asset");
}

function resolveWasmDst(mode: CompileMode, root: string) {
  return path.resolve(root, mode, "tengo", "wasm");
}

function loadDependencies(
  logger: winston.Logger,
  compiler: TengoTemplateCompiler,
  packageInfo: PackageInfo,
): void {
  for (const dep of packageInfo.dependencies) loadDependencies(logger, compiler, dep);

  if (packageInfo.context === "root")
    // we are not reading compiled files for root package
    return;

  // we are in package folder
  const libDistFolder = resolveLibsDst("dist", packageInfo.root);
  const tplDistFolder = resolveTemplatesDst("dist", packageInfo.root);
  const softwareDistFolder = resolveSoftwareDst("dist", packageInfo.root);
  const assetDistFolder = resolveAssetsDst("dist", packageInfo.root);
  const wasmDistFolder = resolveWasmDst("dist", packageInfo.root);

  const libDistExists = pathType(libDistFolder) === "dir";
  const tplDistExists = pathType(tplDistFolder) === "dir";
  const softwareDistExists = pathType(softwareDistFolder) === "dir";
  const assetDistExists = pathType(assetDistFolder) === "dir";
  const wasmDistExists = pathType(wasmDistFolder) === "dir";
  const wasmExports = collectWasmExportPaths(packageInfo.root);

  if (
    !libDistExists &&
    !tplDistExists &&
    !softwareDistExists &&
    !assetDistExists &&
    !wasmDistExists &&
    wasmExports.length === 0
  )
    // if neither of tengo-specific folders detected, skipping package
    return;

  const packageId = { name: packageInfo.name, version: packageInfo.version };

  if (libDistExists) {
    loadLibsFromDir(logger, packageId, "dist", libDistFolder, compiler);
  }

  if (tplDistExists) {
    loadTemplatesFromDir(logger, packageId, "dist", tplDistFolder, compiler);
  }

  if (softwareDistExists) {
    loadSoftwareFromDir(logger, packageId, "dist", softwareDistFolder, compiler);
  }

  if (assetDistExists) {
    loadAssetsFromDir(logger, packageId, "dist", assetDistFolder, compiler);
  }

  if (wasmDistExists) {
    loadWasmFromDir(logger, packageId, "dist", wasmDistFolder, compiler);
  }

  for (const wasmExport of wasmExports) {
    loadWasmFromExport(logger, packageId, "dist", packageInfo.root, wasmExport, compiler);
  }
}

function loadLibsFromDir(
  logger: winston.Logger,
  packageId: PackageId,
  mode: CompileMode,
  folder: string,
  compiler: TengoTemplateCompiler,
) {
  for (const f of fs.readdirSync(folder)) {
    const file = path.resolve(folder, f);
    if (!f.endsWith(compiledLibSuffix)) throw new Error(`unexpected file in 'lib' folder: ${file}`);
    const fullName: FullArtifactName = {
      type: "library",
      pkg: packageId.name,
      id: f.slice(0, f.length - compiledLibSuffix.length),
      version: packageId.version,
    };
    const src = parseSourceFile(logger, mode, file, fullName, true);
    compiler.addLib(src);
    logger.debug(`Adding dependency ${fullNameToString(fullName)} from ${file}`);
    if (src.dependencies.length > 0) {
      logger.debug("Dependencies:");
      for (const dep of src.dependencies) logger.debug(`  - ${typedArtifactNameToString(dep)}`);
    }
  }
}

function loadTemplatesFromDir(
  logger: winston.Logger,
  packageId: PackageId,
  mode: CompileMode,
  folder: string,
  compiler: TengoTemplateCompiler,
) {
  // adding templates
  for (const f of fs.readdirSync(folder)) {
    const file = path.resolve(folder, f);
    if (!f.endsWith(compiledTplSuffix)) throw new Error(`unexpected file in 'tpl' folder: ${file}`);
    const fullName: FullArtifactName = {
      type: "template",
      pkg: packageId.name,
      id: f.slice(0, f.length - compiledTplSuffix.length),
      version: packageId.version,
    };
    const tpl = newTemplateFromContent(mode, fullName, fs.readFileSync(file));
    compiler.addTemplate(templateToSource(tpl));
    logger.debug(`Adding dependency ${fullNameToString(fullName)} from ${file}`);
  }
}

function loadSoftwareFromDir(
  logger: winston.Logger,
  packageId: PackageId,
  mode: CompileMode,
  folder: string,
  compiler: TengoTemplateCompiler,
) {
  for (const f of fs.readdirSync(folder)) {
    const file = path.resolve(folder, f);
    if (!f.endsWith(compiledSoftwareSuffix))
      throw new Error(`unexpected file in 'software' folder: ${file}`);
    const fullName: FullArtifactName = {
      type: "software",
      pkg: packageId.name,
      id: f.slice(0, f.length - compiledSoftwareSuffix.length),
      version: packageId.version,
    };

    const source = fs.readFileSync(file).toString();

    const software = new ArtifactSource(mode, fullName, getSha256(source), source, file, [], []);

    logger.debug(`Adding dependency ${fullNameToString(fullName)} from ${file}`);
    compiler.addSoftware(software);
  }
}

function loadAssetsFromDir(
  logger: winston.Logger,
  packageId: PackageId,
  mode: CompileMode,
  folder: string,
  compiler: TengoTemplateCompiler,
) {
  for (const f of fs.readdirSync(folder)) {
    const file = path.resolve(folder, f);
    if (!f.endsWith(compiledAssetSuffix))
      throw new Error(`unexpected file in 'asset' folder: ${file}`);
    const fullName: FullArtifactName = {
      type: "asset",
      pkg: packageId.name,
      id: f.slice(0, f.length - compiledAssetSuffix.length),
      version: packageId.version,
    };

    const source = fs.readFileSync(file).toString();

    const asset = new ArtifactSource(mode, fullName, getSha256(source), source, file, [], []);

    logger.debug(`Adding dependency ${fullNameToString(fullName)} from ${file}`);
    compiler.addAsset(asset);
  }
}

function loadWasmFromDir(
  logger: winston.Logger,
  packageId: PackageId,
  mode: CompileMode,
  folder: string,
  compiler: TengoTemplateCompiler,
) {
  for (const f of fs.readdirSync(folder)) {
    const file = path.resolve(folder, f);
    if (!f.endsWith(compiledWasmSuffix))
      throw new Error(`unexpected file in 'wasm' folder: ${file}`);
    const fullName: FullArtifactName = {
      type: "wasm",
      pkg: packageId.name,
      id: f.slice(0, f.length - compiledWasmSuffix.length),
      version: packageId.version,
    };

    addWasmFile(logger, mode, file, fullName, compiler);
  }
}

interface WasmExport {
  id: string;
  /** wasm file path, relative to the package root */
  relPath: string;
}

function loadWasmFromExport(
  logger: winston.Logger,
  packageId: PackageId,
  mode: CompileMode,
  packageRoot: string,
  wasmExport: WasmExport,
  compiler: TengoTemplateCompiler,
) {
  const file = path.resolve(packageRoot, wasmExport.relPath);
  if (pathType(file) !== "file") {
    throw new Error(
      `wasm export "${wasmExport.id}" points to missing file: ${file} (package ${packageId.name})`,
    );
  }
  const fullName: FullArtifactName = {
    type: "wasm",
    pkg: packageId.name,
    id: wasmExport.id,
    version: packageId.version,
  };

  addWasmFile(logger, mode, file, fullName, compiler);
}

function addWasmFile(
  logger: winston.Logger,
  mode: CompileMode,
  file: string,
  fullName: FullArtifactName,
  compiler: TengoTemplateCompiler,
) {
  // wasm bytes are binary, but hashToSource carries strings only. The file is
  // gzipped first (level 9 — block builds run rarely, so paying the slow-but-
  // tight setting is fine) and then base64-encoded. The backend's wasm package
  // sniffs the gzip header at PrecompileComponent time and gunzips before
  // handing the bytes to wasmtime. Compressing here shrinks both the per-WASM
  // resource footprint (a real wasm component compresses to ~30-40 % of its
  // raw size) and the on-wire pack, which lets pframes-rs grow past the
  // 3 MiB raw-size ceiling without hitting the backend's value-resource cap.
  const raw = fs.readFileSync(file);
  const compressed = zlib.gzipSync(raw, { level: zlib.constants.Z_BEST_COMPRESSION });
  assertWasmFileSize(file, compressed.length, fullName);
  const source = compressed.toString("base64");
  const wasm = new ArtifactSource(mode, fullName, getSha256(source), source, file, [], []);

  logger.debug(
    `Adding dependency ${fullNameToString(fullName)} from ${file} ` +
      `(${raw.length} B raw → ${compressed.length} B gzipped)`,
  );
  compiler.addWasm(wasm);
}

/**
 * Discover wasm artifacts declared by a package's `package.json` via the
 * node `exports` conditional-exports map.
 *
 * Convention: a package that wants to ship one or more wasm components to
 * tengo-builder publishes them under a `"wasm"` condition keyed by an
 * `exports` subpath. The subpath becomes the wasm artifact id (`.` →
 * `main`, `./foo` → `foo`). Example shape we look for:
 *
 *   {
 *     "exports": {
 *       ".": {
 *         "wasm": "./dist/pframes_rs_wasip2.wasm",  // ← discovered
 *         "wit":  "./wit/world.wit"
 *       },
 *       "./extra": {
 *         "wasm": "./dist/extra.wasm"               // ← discovered as id "extra"
 *       }
 *     }
 *   }
 *
 * Why raw traversal instead of Zod / a typed schema:
 *   1. `package.json#exports` is a community convention with no fixed shape
 *      — any combination of strings, objects, arrays, and conditions is
 *      legal node syntax. A strict schema would either reject valid
 *      packages or have to admit `unknown` for half of it anyway.
 *   2. We care about exactly one condition (`wasm`) on subpath entries,
 *      not the rest of the exports tree. A targeted walk reads more
 *      directly than a schema that re-describes the conditional-exports
 *      grammar.
 *   3. Errors here should always mean "this package contributes no wasm";
 *      never crash the build. Every check returns `[]` or `continue`s.
 *
 * Returns the discovered wasm exports; empty when the file is missing,
 * malformed, has no `exports`, or has no subpath with a `"wasm"`
 * condition pointing at a string path.
 */
function collectWasmExportPaths(packageRoot: string): WasmExport[] {
  const packageJsonPath = path.join(packageRoot, "package.json");
  if (pathType(packageJsonPath) !== "file") return [];

  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(packageJsonPath, "utf-8"));
  } catch {
    return [];
  }
  if (typeof raw !== "object" || raw === null) return [];

  const exportsField = (raw as { exports?: unknown }).exports;
  if (typeof exportsField !== "object" || exportsField === null) return [];

  const result: WasmExport[] = [];
  for (const [subpath, value] of Object.entries(exportsField as Record<string, unknown>)) {
    if (!subpath.startsWith(".")) continue; // skip condition-only entries
    if (typeof value !== "object" || value === null) continue;
    const wasmPath = (value as Record<string, unknown>)[wasmExportCondition];
    if (typeof wasmPath !== "string") continue;
    const id = subpath === "." ? defaultWasmExportId : subpath.replace(/^\.\/?/, "");
    if (!id) continue;
    result.push({ id, relPath: wasmPath });
  }
  return result;
}

export function parseSources(
  logger: winston.Logger,
  packageId: PackageId,
  mode: CompileMode,
  root: string,
  subdir: string,
): ArtifactSource[] {
  const sources = collectSources(logger, packageId, mode, root, subdir);
  assertSandboxIdsUnique(sources);
  return sources;
}

/**
 * Fails when a library compiled from TypeScript has an id that another source gives too: the compiler keeps only one of
 * two libraries of one name, without saying so.
 */
function assertSandboxIdsUnique(sources: readonly ArtifactSource[]): void {
  const byId = new Map<string, ArtifactSource>();
  for (const source of sources) {
    if (source.fullName.type !== "library") continue;
    const other = byId.get(source.fullName.id);
    if (
      other !== undefined &&
      [source, other].some((s) => sandboxSourceKind(path.basename(s.srcName)) !== undefined)
    )
      throw new Error(
        `two sources give the library ${source.fullName.id}: ${other.srcName} and ${source.srcName}`,
      );
    byId.set(source.fullName.id, source);
  }
}

/**
 * What a TypeScript source holds, from the name of its file: `spec.ts` a block's spec function, `<name>.sandbox.ts`
 * code that registers its own functions; `undefined` for any other file, such as `sandbox.ts` itself, so `src/qc/sandbox.ts`
 * is no code for the sandbox.
 * @param fileName The name of the source's file, without its directory.
 */
function sandboxSourceKind(fileName: string): SandboxSourceKind | undefined {
  if (fileName === specFunctionFile) return "spec function";
  if (fileName.endsWith(srcSandboxSuffix)) return "sandbox code";
  return undefined;
}

function collectSources(
  logger: winston.Logger,
  packageId: PackageId,
  mode: CompileMode,
  root: string,
  subdir: string,
): ArtifactSource[] {
  const sources: ArtifactSource[] = [];

  for (const f of fs.readdirSync(path.join(root, subdir))) {
    const inRootPath = path.join(subdir, f); // path to item inside given <root>
    const fullPath = path.join(root, inRootPath); // full path to item from CWD (or abs path, if <root> is abs path)

    if (pathType(fullPath) === "dir") {
      const nested = collectSources(logger, packageId, mode, root, inRootPath);
      sources.push(...nested);
      continue;
    }

    // Handling index.lib.tengo files: rename them to <package-name>.lib.tengo
    const artifactName =
      f === "index.lib.tengo" ? `${path.dirname(inRootPath)}.lib.tengo` : inRootPath;

    const dottedName = artifactName.replaceAll(path.sep, ".");
    // a TypeScript source is known by the name of its own file, so `qc/sandbox.ts` is none
    const kind = sandboxSourceKind(f);
    const fullName =
      kind !== undefined
        ? sandboxFullName(packageId, dottedName, kind)
        : fullNameFromFileName(packageId, dottedName);
    if (!fullName) {
      logger.info(`Skipping unknown file type: ${artifactName}`);
      continue; // skip unknown file types
    }

    // if (subdir != '') {
    //   throw new Error(`Templates and libraries should reside only inside '${root}' dir.
    //    You are free to have any file and dirs structure inside '${root}' keeping other files where you want,
    //    but regarding ${compilableSuffixes.join(', ')}, the flat file structure is mandatory.`);
    // }

    const file = path.resolve(root, inRootPath);
    logger.debug(`Parsing ${fullNameToString(fullName)} from ${file}`);
    const newSrc =
      kind !== undefined
        ? sandboxLibrary(logger, mode, file, path.dirname(path.resolve(root)), fullName, kind)
        : parseSourceFile(logger, mode, file, fullName, true);
    if (newSrc.dependencies.length > 0) {
      logger.debug("Detected dependencies:");
      for (const dep of newSrc.dependencies) logger.debug(`  - ${typedArtifactNameToString(dep)}`);
    }

    sources.push(newSrc);
  }

  return sources;
}

export function newCompiler(
  logger: winston.Logger,
  packageInfo: PackageInfo,
  mode: CompileMode,
): TengoTemplateCompiler {
  const compiler = new TengoTemplateCompiler(mode);

  // collect all data (templates, libs and software) from dependency tree
  loadDependencies(logger, compiler, packageInfo);

  return compiler;
}

export function fullNameFromFileName(
  packageId: PackageId,
  artifactName: string,
): FullArtifactName | null {
  const pkgAndVersion = { pkg: packageId.name, version: packageId.version };
  if (artifactName.endsWith(srcLibSuffix)) {
    return {
      ...pkgAndVersion,
      id: artifactName.substring(0, artifactName.length - srcLibSuffix.length),
      type: "library",
    };
  }

  if (artifactName.endsWith(srcTplSuffix)) {
    return {
      ...pkgAndVersion,
      id: artifactName.substring(0, artifactName.length - srcTplSuffix.length),
      type: "template",
    };
  }

  if (artifactName.endsWith(srcSoftwareSuffix)) {
    return {
      ...pkgAndVersion,
      id: artifactName.substring(0, artifactName.length - srcSoftwareSuffix.length),
      type: "software",
    };
  }

  if (artifactName.endsWith(srcAssetSuffix)) {
    return {
      ...pkgAndVersion,
      id: artifactName.substring(0, artifactName.length - srcAssetSuffix.length),
      type: "asset",
    };
  }

  if (artifactName.endsWith(srcTestSuffix)) {
    return {
      ...pkgAndVersion,
      id: artifactName.substring(0, artifactName.length - srcTestSuffix.length),
      type: "test",
    };
  }

  return null;
}

/**
 * The name of the library a TypeScript source gives: a spec function, `spec.ts` in any directory, gives its path without
 * `.ts` (`src/qc/spec.ts` gives `qc.spec`); `<name>.sandbox.ts` gives `<name>`.
 * @param packageId The package being built.
 * @param artifactName The file's path in `src`, with dots between the directories.
 * @param kind What the source holds.
 */
export function sandboxFullName(
  packageId: PackageId,
  artifactName: string,
  kind: SandboxSourceKind,
): FullArtifactName {
  const suffix = kind === "spec function" ? ".ts" : srcSandboxSuffix;
  return {
    pkg: packageId.name,
    version: packageId.version,
    id: artifactName.substring(0, artifactName.length - suffix.length),
    type: "library",
  };
}

export function compile(
  logger: winston.Logger,
  packageInfo: PackageInfo,
  mode: CompileMode,
): TemplatesAndLibs {
  const compiler = newCompiler(logger, packageInfo, mode);
  const sources = parseSources(logger, packageInfo, mode, "src", "");

  // checking that we have something to do
  if (sources.length === 0) {
    const lookFor: string[] = [];
    for (const suffix of compilableSuffixes) {
      lookFor.push(`*${suffix}`);
    }
    lookFor.push(specFunctionFile);

    logger.error(`Nothing to compile. Looked for ${lookFor.join(", ")}`);
    process.exit(1);
  }

  // compilation
  logger.info(`Compiling '${mode}'...`);
  const compiled = compiler.compileAndAdd(sources);
  logger.debug(`Done.`);

  return compiled;
}

export function savePacks(logger: winston.Logger, compiled: TemplatesAndLibs, mode: CompileMode) {
  // writing libs
  if (compiled.libs.length > 0) {
    const libOutput = resolveLibsDst(mode, ".");
    fs.mkdirSync(libOutput, { recursive: true });
    for (const lib of compiled.libs) {
      const file = path.resolve(libOutput, lib.fullName.id + compiledLibSuffix);
      logger.info(`  - writing ${file}`);
      fs.writeFileSync(file, lib.src);
    }
  }

  // writing templates
  if (compiled.templates.length > 0) {
    const tplOutput = resolveTemplatesDst(mode, ".");
    fs.mkdirSync(tplOutput, { recursive: true });
    for (const tpl of compiled.templates) {
      const file = path.resolve(tplOutput, tpl.fullName.id + compiledTplSuffix);
      const packed = serializeTemplate(tpl.data);
      assertTemplatePackSize(
        fullNameToString(tpl.fullName),
        packed.byteLength,
        collectWasmContributions(tpl.data),
      );
      logger.info(`  - writing ${file}`);
      fs.writeFileSync(file, packed);
    }
  }

  // writing software
  if (compiled.software.length > 0) {
    const swOutput = resolveSoftwareDst(mode, ".");
    fs.mkdirSync(swOutput, { recursive: true });
    for (const sw of compiled.software) {
      const file = path.resolve(swOutput, sw.fullName.id + compiledSoftwareSuffix);
      logger.info(`  - writing ${file}`);
      fs.writeFileSync(file, sw.src);
    }
  }

  // writing assets
  if (compiled.assets.length > 0) {
    const swOutput = resolveAssetsDst(mode, ".");
    fs.mkdirSync(swOutput, { recursive: true });
    for (const sw of compiled.software) {
      const file = path.resolve(swOutput, sw.fullName.id + compiledAssetSuffix);
      logger.info(`  - writing ${file}`);
      fs.writeFileSync(file, sw.src);
    }
  }

  // writing wasm
  if (compiled.wasm.length > 0) {
    const wasmOutput = resolveWasmDst(mode, ".");
    fs.mkdirSync(wasmOutput, { recursive: true });
    for (const wasm of compiled.wasm) {
      const file = path.resolve(wasmOutput, wasm.fullName.id + compiledWasmSuffix);
      logger.info(`  - writing ${file}`);
      // wasm.src holds base64-encoded bytes; decode back to raw bytes on disk
      fs.writeFileSync(file, Buffer.from(wasm.src, "base64"));
    }
  }
}
