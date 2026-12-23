import * as fs from "node:fs";
import { builtinModules } from "node:module";
import * as path from "node:path";
import type { MiLogger } from "@milaboratories/ts-helpers";
import { buildSync } from "esbuild";
import { assertSandboxLibrarySize } from "./pack_limits";
import type { CompileMode, FullArtifactName } from "./package";
import { fullNameToString } from "./package";
import { ArtifactSource, parseSource } from "./source";

/**
 * The file that holds a block's spec function, in any directory of `src`: `src/spec.ts` gives the library `spec`, and
 * `src/qc/spec.ts` the library `qc.spec`. The file exports the spec function as `spec`; the builder adds the call that
 * registers it, from `@milaboratory/spec-function-core`, which the package must have installed.
 */
export const specFunctionFile = "spec.ts";

/**
 * The suffix of other TypeScript that a template runs in the sandbox, such as a helper of the SDK: `src/<name>.sandbox.ts`
 * gives the library `<name>`. The file registers each of its functions itself, with `register(name, fn)` of
 * `@milaboratories/sandbox-js-1-guest`.
 */
export const srcSandboxSuffix = ".sandbox.ts";

/** What a TypeScript source of a library holds: a block's spec function, or code that registers its own functions. */
export type SandboxSourceKind = "spec function" | "sandbox code";

/** The package whose `registerSpecFunction` registers a spec function with the sandbox. */
const SPEC_FUNCTION_PACKAGE = "@milaboratory/spec-function-core";

/** The one module compiled code imports at run time: the sandbox runtime supplies it. */
const SANDBOX_MODULE = "sandbox:sys";

/**
 * The library of TypeScript that a template runs in the sandbox. It exports, as one string, the file compiled into one
 * ES module with every module it reaches, except `sandbox:sys`, which the sandbox runtime supplies; a template gets the
 * text with `import(":<id>")` and loads it into the sandbox. For a spec function, the module also registers the
 * function that the file exports as `spec`.
 *
 * The library is a single line whose string holds no `/` and no `(`: the source parser drops lines that start with a
 * comment and takes `name := import(` and `assets.importX(` inside a line for imports, also within a string, and a
 * package that depends on this one parses this source again from its dist.
 * @param logger The logger of the build.
 * @param mode The build mode.
 * @param file The path of the TypeScript file.
 * @param packageRoot The root of the package: the code the builder adds resolves its imports from there, and messages
 *   name files from there.
 * @param fullName The library's name.
 * @param kind What the file holds.
 */
export function sandboxLibrary(
  logger: MiLogger,
  mode: CompileMode,
  file: string,
  packageRoot: string,
  fullName: FullArtifactName,
  kind: SandboxSourceKind,
): ArtifactSource {
  const literal = JSON.stringify(compile(file, packageRoot, fullName, kind))
    .replaceAll("/", "\\u002f")
    .replaceAll("(", "\\u0028");
  const source = `export ${literal}\n`;
  assertSandboxLibrarySize(file, Buffer.byteLength(source), fullName);
  const parsed = parseSource(logger, mode, source, fullName, true);
  return new ArtifactSource(
    mode,
    fullName,
    parsed.sourceHash,
    parsed.src,
    file,
    parsed.dependencies,
    parsed.compilerOptions,
  );
}

/**
 * The code the compiled module starts from: an import of the file, so the file's exports are not kept, and for a spec
 * function the call that registers the one it exports as `spec`. That call first checks what it got, because an export
 * passed on from a module without it can reach it as `undefined`, which esbuild cannot always see: the sandbox then
 * fails the load with the message.
 * @param file The path of the TypeScript file.
 * @param relative The file's path in the package, for the messages.
 * @param kind What the file holds.
 */
function entry(file: string, relative: string, kind: SandboxSourceKind): string {
  if (kind === "sandbox code") return `import ${JSON.stringify(file)};\n`;
  const noRegister = `the installed ${SPEC_FUNCTION_PACKAGE} does not give registerSpecFunction as a function`;
  const noSpec = `${relative} must export the spec function as \`spec\``;
  return [
    `import { spec } from ${JSON.stringify(file)};`,
    `import { registerSpecFunction } from "${SPEC_FUNCTION_PACKAGE}/guest";`,
    `if (typeof registerSpecFunction !== "function") throw new Error(${JSON.stringify(noRegister)});`,
    `if (spec === undefined || spec === null) throw new Error(${JSON.stringify(noSpec)});`,
    "registerSpecFunction(spec);",
    "",
  ].join("\n");
}

/**
 * The JavaScript of a library: one ES module whose only import from outside is `sandbox:sys`. Its target and
 * minification are those platforma2's block builder uses for a block's model, so code that a block's model and workflow
 * share, such as a spec function, behaves alike in both.
 *
 * Identifiers are minified, because esbuild's readable output names each module by its path, which would make the
 * bytes depend on where the package sits; the names that code can see, such as a class's `name`, are kept. Local files
 * and installed packages are compiled in. Every other import that esbuild records is refused, also in a function nothing
 * calls, except an import statement of `sandbox:sys`.
 * @param file The path of the TypeScript file.
 * @param packageRoot The root of the package.
 * @param fullName The library's name, for messages.
 * @param kind What the file holds.
 */
function compile(
  file: string,
  packageRoot: string,
  fullName: FullArtifactName,
  kind: SandboxSourceKind,
): string {
  const relative = path.relative(packageRoot, file);
  const what = kind === "spec function" ? "the spec function " : "";
  const where = `${what}${fullNameToString(fullName)} (${relative})`;
  let result;
  try {
    result = buildSync({
      stdin: {
        contents: entry(file, relative, kind),
        resolveDir: packageRoot,
        loader: "js",
      },
      absWorkingDir: packageRoot,
      bundle: true,
      write: false,
      metafile: true,
      format: "esm",
      platform: "neutral",
      target: "es2023",
      external: [SANDBOX_MODULE, "node:*", ...builtinModules],
      mainFields: ["module", "main"],
      legalComments: "none",
      minifyWhitespace: true,
      minifyIdentifiers: true,
      keepNames: true,
      logLevel: "silent",
      logOverride: {
        "unsupported-dynamic-import": "error",
        "unsupported-require-call": "error",
      },
    });
  } catch (error) {
    throw new Error(
      `cannot compile ${where} for the sandbox: ${buildProblem(error, relative, packageRoot, kind)}`,
      { cause: error },
    );
  }
  // warnings about the code the builder adds, which esbuild names `<stdin>`: an import of `spec` from a file without
  // exports, which would register `undefined`, and the import of code that its package marks as free of side effects,
  // which esbuild drops with the functions it registers
  for (const warning of result.warnings) {
    if (warning.location?.file !== "<stdin>") continue;
    if (warning.id === "import-is-undefined" && warning.text.includes('"spec"'))
      throw new Error(
        `cannot compile ${where} for the sandbox: ${relative} must export the spec function as \`spec\``,
      );
    if (warning.id === "import-is-undefined" && warning.text.includes('"registerSpecFunction"'))
      throw new Error(
        `cannot compile ${where} for the sandbox: the installed ${SPEC_FUNCTION_PACKAGE} does not give registerSpecFunction as a function: use a version that does`,
      );
    if (warning.id === "ignored-bare-import")
      throw new Error(
        `cannot compile ${where} for the sandbox: its package marks it as having no side effects (sideEffects in package.json), so the code that registers its functions would be dropped`,
      );
  }
  // every import esbuild records, also in code it later drops as unused, so a Node built-in in an unused function is
  // refused too
  for (const input of Object.values(result.metafile.inputs))
    for (const used of input.imports) {
      // `<runtime>` is esbuild's own helper code, which the module holds
      if (used.external !== true || used.path === "<runtime>") continue;
      if (used.path === SANDBOX_MODULE && used.kind === "import-statement") continue;
      throw new Error(
        `cannot compile ${where} for the sandbox: ${importProblem(used.path, used.kind)}`,
      );
    }
  // without an import of `sandbox:sys` the module registers no function, as when esbuild drops the code that does
  // because a package marks it as free of side effects
  const registers = Object.values(result.metafile.outputs).some((output) =>
    output.imports.some((used) => used.path === SANDBOX_MODULE),
  );
  if (!registers)
    throw new Error(
      `cannot compile ${where} for the sandbox: the compiled code registers no function, as nothing it keeps imports ${SANDBOX_MODULE}; a package that marks a module as free of side effects makes esbuild drop the code that registers`,
    );
  const [output] = result.outputFiles;
  if (output === undefined)
    throw new Error(`cannot compile ${where} for the sandbox: esbuild gave no output`);
  return output.text;
}

/**
 * Why esbuild failed, in the author's terms where the builder knows them: an import of a name the code computes, and
 * for a spec function a file without the export `spec` or a missing or unusable `@milaboratory/spec-function-core`, each
 * get their own words; anything else keeps esbuild's message.
 * @param error What esbuild threw.
 * @param relative The file's path in the package.
 * @param packageRoot The root of the package.
 * @param kind What the file holds.
 */
function buildProblem(
  error: unknown,
  relative: string,
  packageRoot: string,
  kind: SandboxSourceKind,
): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/"(import|require)"[^\n]* will not be bundled/.test(message))
    return "it imports a module in a way esbuild cannot follow, such as by a name it computes";
  if (kind === "spec function") {
    // these come from the code the builder adds, which esbuild names `<stdin>`
    if (/<stdin>:\d+:\d+: ERROR: No matching export in "[^"]*" for import "spec"/.test(message))
      return `${relative} must export the spec function as \`spec\``;
    if (
      message.includes("<stdin>") &&
      message.includes(`Could not resolve "${SPEC_FUNCTION_PACKAGE}/`)
    )
      return isInstalled(packageRoot, SPEC_FUNCTION_PACKAGE)
        ? `esbuild cannot load registerSpecFunction from the installed ${SPEC_FUNCTION_PACKAGE}: ${message}`
        : `${SPEC_FUNCTION_PACKAGE} must be installed in the package; devDependencies is enough`;
    if (
      /<stdin>:\d+:\d+: ERROR: No matching export in "[^"]*" for import "registerSpecFunction"/.test(
        message,
      )
    )
      return `the installed ${SPEC_FUNCTION_PACKAGE} does not give registerSpecFunction as a function: use a version that does`;
  }
  return message;
}

/**
 * Whether a package is in a `node_modules` directory at the root or above it.
 * @param root Where the search starts.
 * @param packageName The package's name.
 */
function isInstalled(root: string, packageName: string): boolean {
  for (let dir = root; ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, "node_modules", packageName, "package.json"))) return true;
    if (path.dirname(dir) === dir) return false;
  }
}

/**
 * Why the compiled module may not keep an import: the sandbox supplies only `sandbox:sys`, to an import statement.
 * @param importPath What the code imports.
 * @param kind How it imports it, as esbuild names it.
 */
function importProblem(importPath: string, kind: string): string {
  if (importPath.startsWith("node:") || builtinModules.includes(importPath))
    return `it imports the Node built-in ${importPath}, which the sandbox does not have`;
  if (kind === "require-call" || kind === "require-resolve")
    return `it requires ${importPath}, which an ES module in the sandbox cannot do`;
  if (kind === "dynamic-import")
    return `it imports ${importPath} at run time, which the sandbox cannot load`;
  return `it imports ${importPath}, which the builder does not compile in, and the sandbox does not have it`;
}
