import { builtinModules } from "node:module";
import * as path from "node:path";
import type { MiLogger } from "@milaboratories/ts-helpers";
import { buildSync, type Metafile } from "esbuild";
import { assertSandboxLibrarySize } from "./pack_limits";
import type { CompileMode, FullArtifactName } from "./package";
import { fullNameToString } from "./package";
import { ArtifactSource, parseSource } from "./source";

/**
 * The suffix of a file with TypeScript functions that Tengo code calls: `src/<name>.sandbox.ts` gives the library
 * `<name>`.
 */
export const srcSandboxSuffix = ".sandbox.ts";

/** The library that runs the functions; every library made here is one call of its `module`. */
const JS_LIBRARY = "@platforma-sdk/workflow-tengo:js";

/** The one module compiled code may import at run time: the engine supplies it. */
const SANDBOX_MODULE = "sandbox:sys";

/** The name a library has beside the exported functions. */
const RESERVED_EXPORT = "newSandbox";

/**
 * The Tengo library of a file with TypeScript functions: the file compiled into one ES module, given to the `:js`
 * library with the names it exports.
 *
 * The literal with the code holds no `/` and no `(`. The source parser drops lines that start with a comment and takes
 * `name := import(` and `assets.importX(` for imports also inside a string, and a package that depends on this one
 * parses the library again from its dist.
 * @param logger The logger of the build.
 * @param mode The build mode.
 * @param file The path of the TypeScript file.
 * @param packageRoot The root of the package; messages name the file from there.
 * @param fullName The library's name.
 */
export function sandboxLibrary(
  logger: MiLogger,
  mode: CompileMode,
  file: string,
  packageRoot: string,
  fullName: FullArtifactName,
): ArtifactSource {
  const { code, exported } = compile(file, packageRoot, fullName);
  const literal = JSON.stringify(code).replaceAll("/", "\\u002f").replaceAll("(", "\\u0028");
  const name = JSON.stringify(`${fullName.pkg}:${fullName.id}`);
  const source = [
    `js := import("${JS_LIBRARY}")`,
    `export js.module(${name}, ${JSON.stringify(exported)}, ${literal})`,
    "",
  ].join("\n");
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
 * Compiles a file, with every module it reaches, into one ES module that keeps the file's exports. Its target and
 * minification are those platforma2's block builder uses for a block's model, so code that a model and a workflow share
 * behaves alike in both.
 *
 * Identifiers are minified, because esbuild's readable output names each module by its path, which would make the bytes
 * depend on where the package sits. The names that code can see, such as a class's `name`, are kept.
 * @param file The path of the TypeScript file.
 * @param packageRoot The root of the package.
 * @param fullName The library's name, for messages.
 */
function compile(
  file: string,
  packageRoot: string,
  fullName: FullArtifactName,
): { code: string; exported: string[] } {
  const fail = (problem: string, cause?: unknown): never => {
    const where = `${fullNameToString(fullName)} (${path.relative(packageRoot, file)})`;
    throw new Error(`cannot compile ${where} for the sandbox: ${problem}`, { cause });
  };
  let result;
  try {
    result = buildSync({
      entryPoints: [file],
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
    return fail(buildProblem(error), error);
  }
  const problem = importProblem(result.metafile);
  if (problem !== undefined) fail(problem);
  const exported = Object.values(result.metafile.outputs)
    .flatMap((output) => output.exports)
    .sort();
  if (exported.length === 0) fail("it exports nothing; export the functions that Tengo code calls");
  if (exported.includes(RESERVED_EXPORT))
    fail(`it exports ${RESERVED_EXPORT}, a name the library uses itself`);
  return { code: result.outputFiles[0].text, exported };
}

/** Why esbuild failed: in the author's terms for an import of a computed name, else esbuild's own message. */
function buildProblem(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return /"(import|require)"[^\n]* will not be bundled/.test(message)
    ? "it imports a module in a way esbuild cannot follow, such as by a name it computes"
    : message;
}

/**
 * Why the compiled code may not keep one of its imports; undefined when it keeps only import statements of
 * `sandbox:sys`. Looks at every import esbuild records, also in code it later drops as unused.
 */
function importProblem({ inputs }: Metafile): string | undefined {
  for (const { path: name, kind } of Object.values(inputs)
    .flatMap((input) => input.imports)
    // `<runtime>` is esbuild's own helper code, which the module holds
    .filter((used) => used.external === true && used.path !== "<runtime>")) {
    if (name === SANDBOX_MODULE && kind === "import-statement") continue;
    if (name.startsWith("node:") || builtinModules.includes(name))
      return `it imports the Node built-in ${name}, which the sandbox does not have`;
    if (kind === "require-call" || kind === "require-resolve")
      return `it requires ${name}, which an ES module in the sandbox cannot do`;
    if (kind === "dynamic-import")
      return `it imports ${name} at run time, which the sandbox cannot load`;
    return `it imports ${name}, which the builder does not compile in, and the sandbox does not have it`;
  }
  return undefined;
}
