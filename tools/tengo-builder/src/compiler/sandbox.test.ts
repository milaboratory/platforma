import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { expect, test } from "vitest";
import { parseSources } from "./main";
import { parseSource } from "./source";
import type { ArtifactSource } from "./source";
import { createLogger } from "./util";

const PACKAGE = { name: "@test/workflow", version: "1.0.0" };

/** A package directory holding the given files, by their paths from its root. */
function packageDir(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tengo-sandbox-"));
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return dir;
}

/** The sources of a package with these files, as a build parses them. */
const sourcesOf = (files: Record<string, string>): ArtifactSource[] =>
  parseSources(createLogger("error"), PACKAGE, "dist", path.join(packageDir(files), "src"), "");

/** The text a library exports, whose source is `export` and one string literal. */
function exportedText(library: ArtifactSource): string {
  const match = /^export ("(?:[^"\\\n]|\\.)*")\s*$/.exec(library.src);
  if (!match) throw new Error(`not one exported string literal: ${library.src.slice(0, 80)}`);
  return JSON.parse(match[1]);
}

/**
 * Runs compiled code in Node and calls the function it registers under `name` with `args`. `sandbox:sys` is a stub of
 * the runtime's module: the code hands it one object of functions. An error the code throws, as it loads or in the
 * call, is thrown here with its own message only.
 */
function callCompiled(text: string, name: string, args: unknown[] = []): unknown {
  const dir = packageDir({
    "compiled.mjs": text.replaceAll('"sandbox:sys"', '"./sys.mjs"'),
    "sys.mjs": "export let registry; export function register(given) { registry = given; }",
    "main.mjs": `const [name, args] = JSON.parse(process.argv[2]);
      let answer;
      try {
        await import("./compiled.mjs");
        const { registry } = await import("./sys.mjs");
        answer = { value: registry[name](...args) };
      } catch (error) {
        answer = { error: error instanceof Error ? error.message : String(error) };
      }
      process.stdout.write(JSON.stringify(answer));`,
  });
  const answer: { value?: unknown; error?: string } = JSON.parse(
    execFileSync(process.execPath, [path.join(dir, "main.mjs"), JSON.stringify([name, args])], {
      encoding: "utf8",
    }),
  );
  if (answer.error !== undefined) throw new Error(answer.error);
  return answer.value;
}

const REGISTER = `import { register } from "sandbox:sys";`;

/** Code for the sandbox that registers one function. */
const REGISTERING = `${REGISTER} register({ one: () => 1 });`;

/**
 * A stand-in for `@milaboratory/spec-function-core` in the package's dependencies: its `registerSpecFunction` hands the
 * sandbox the spec function's `refs` and `specs`.
 */
const SPEC_FUNCTION_CORE = {
  "node_modules/@milaboratory/spec-function-core/package.json": JSON.stringify({
    name: "@milaboratory/spec-function-core",
    type: "module",
    exports: { "./guest": "./guest.js" },
  }),
  "node_modules/@milaboratory/spec-function-core/guest.js": `${REGISTER}
    export function registerSpecFunction(spec) {
      register({ refs: (args) => spec.refs(args), specs: (args, resolved, blockId) => spec.specs(args, resolved, blockId) });
    }`,
};

/** A spec function: `refs` gives the args' references, `specs` one column named by the block's id. */
const SPEC_TS = `export const spec = {
  refs: (args: { refs: unknown[] }) => args.refs,
  specs: (args: unknown, resolved: unknown, blockId: string) => ({ column: { kind: "PColumn", name: blockId } }),
};`;

test("a .sandbox.ts file becomes a library, named by its path without the suffix, that exports one module with the code it imports", () => {
  const [library, ...rest] = sourcesOf({
    "src/nested/twice.sandbox.ts": `${REGISTER} import { twice } from "../twice"; register({ twice });`,
    "src/twice.ts": "export const twice = (n: number): number => n * 2;",
  });
  expect(rest).toEqual([]);
  expect(library.fullName).toEqual({
    pkg: PACKAGE.name,
    version: PACKAGE.version,
    id: "nested.twice",
    type: "library",
  });
  expect(library.dependencies).toEqual([]);
  const text = exportedText(library);
  expect([...text.matchAll(/from\s*"([^"]+)"/g)].map((m) => m[1])).toEqual(["sandbox:sys"]);
  expect(callCompiled(text, "twice", [21])).toBe(42);
});

test("spec.ts becomes the library spec, which registers the spec function the file exports as spec", () => {
  const [library, ...rest] = sourcesOf({ ...SPEC_FUNCTION_CORE, "src/spec.ts": SPEC_TS });
  expect(rest).toEqual([]);
  expect(library.fullName).toEqual({
    pkg: PACKAGE.name,
    version: PACKAGE.version,
    id: "spec",
    type: "library",
  });
  expect(library.dependencies).toEqual([]);
  const text = exportedText(library);
  expect([...text.matchAll(/from\s*"([^"]+)"/g)].map((m) => m[1])).toEqual(["sandbox:sys"]);
  expect(callCompiled(text, "refs", [{ refs: ["a", "b"] }])).toEqual(["a", "b"]);
  expect(callCompiled(text, "specs", [{}, [], "block-1"])).toEqual({
    column: { kind: "PColumn", name: "block-1" },
  });
});

test("spec.ts in a directory gives the library named by the directory and spec", () => {
  const [library] = sourcesOf({ ...SPEC_FUNCTION_CORE, "src/qc/spec.ts": SPEC_TS });
  expect(library.fullName.id).toBe("qc.spec");
  expect(callCompiled(exportedText(library), "refs", [{ refs: [1] }])).toEqual([1]);
});

test("a file whose name only ends in spec.ts is not a spec function", () => {
  expect(
    sourcesOf({ ...SPEC_FUNCTION_CORE, "src/qc.spec.ts": SPEC_TS, "src/myspec.ts": SPEC_TS }),
  ).toEqual([]);
});

test("a spec.ts without the export spec fails the build, saying what it must export", () => {
  const files = { ...SPEC_FUNCTION_CORE, "src/spec.ts": "export const other = {};" };
  expect(() => sourcesOf(files)).toThrow(
    /cannot compile the spec function library:@test\/workflow:spec:1\.0\.0 \(src\/spec\.ts\) for the sandbox: src\/spec\.ts must export the spec function as `spec`/,
  );
});

test("a spec.ts that declares spec but does not export it fails the build, saying what it must export", () => {
  const files = {
    ...SPEC_FUNCTION_CORE,
    "src/spec.ts": SPEC_TS.replace("export const spec", "const spec"),
  };
  expect(() => sourcesOf(files)).toThrow(/src\/spec\.ts must export the spec function as `spec`/);
});

test("a file named sandbox.ts in a directory is not code for the sandbox, so it neither compiles nor takes an id", () => {
  const sources = sourcesOf({ "src/qc/sandbox.ts": REGISTER, "src/qc.lib.tengo": "export 1\n" });
  expect(sources.map((s) => [s.fullName.id, path.basename(s.srcName)])).toEqual([
    ["qc", "qc.lib.tengo"],
  ]);
});

test("a .sandbox.ts file in a package marked as free of side effects fails the build instead of losing its code", () => {
  const files = {
    "package.json": JSON.stringify({ name: "@test/workflow", sideEffects: false }),
    "src/x.sandbox.ts": `${REGISTER} register({ one: () => 1 });`,
  };
  expect(() => sourcesOf(files)).toThrow(
    /its package marks it as having no side effects \(sideEffects in package\.json\)/,
  );
});

test("a spec.ts with an installed @milaboratory/spec-function-core that esbuild cannot load fails the build, saying so", () => {
  const files = {
    ...SPEC_FUNCTION_CORE,
    "node_modules/@milaboratory/spec-function-core/package.json": JSON.stringify({
      name: "@milaboratory/spec-function-core",
      type: "module",
      exports: { "./guest": "./missing.js" },
    }),
    "src/spec.ts": SPEC_TS,
  };
  expect(() => sourcesOf(files)).toThrow(
    /esbuild cannot load registerSpecFunction from the installed @milaboratory\/spec-function-core/,
  );
});

test("a spec.ts with a @milaboratory/spec-function-core that does not export registerSpecFunction fails the build, saying so", () => {
  const files = {
    ...SPEC_FUNCTION_CORE,
    "node_modules/@milaboratory/spec-function-core/guest.js": "export function other() {}",
    "src/spec.ts": SPEC_TS,
  };
  expect(() => sourcesOf(files)).toThrow(
    /the installed @milaboratory\/spec-function-core does not give registerSpecFunction as a function/,
  );
});

test("a spec.ts in a package without @milaboratory/spec-function-core fails the build, naming the package", () => {
  expect(() => sourcesOf({ "src/spec.ts": SPEC_TS })).toThrow(
    /cannot compile the spec function library:@test\/workflow:spec:1\.0\.0 \(src\/spec\.ts\) for the sandbox: @milaboratory\/spec-function-core must be installed in the package; devDependencies is enough/,
  );
});

test("a spec.ts that imports a Node built-in fails the build", () => {
  const files = {
    ...SPEC_FUNCTION_CORE,
    "src/spec.ts": `import { readFileSync } from "node:fs"; ${SPEC_TS} void readFileSync;`,
  };
  expect(() => sourcesOf(files)).toThrow(
    /cannot compile the spec function library:@test\/workflow:spec:1\.0\.0 \(src\/spec\.ts\) for the sandbox: it imports the Node built-in node:fs/,
  );
});

test("code may import a package for its side effects even when that package declares none", () => {
  const [library] = sourcesOf({
    "node_modules/quiet/package.json": JSON.stringify({
      name: "quiet",
      type: "module",
      main: "./index.js",
      sideEffects: false,
    }),
    "node_modules/quiet/index.js": "export const unused = 1;",
    "src/x.sandbox.ts": `${REGISTER} import "quiet"; register({ one: () => 1 });`,
  });
  expect(callCompiled(exportedText(library), "one")).toBe(1);
});

test("code may look for a name a module does not export", () => {
  const [library] = sourcesOf({
    "src/helper.ts": "export const present = 2;",
    "src/x.sandbox.ts": `${REGISTER} import * as helper from "./helper"; register({ value: () => helper.optional ?? helper.present });`,
  });
  expect(callCompiled(exportedText(library), "value")).toBe(2);
});

test("a spec.ts that imports registerSpecFunction from its own module that lacks it keeps esbuild's message", () => {
  const files = {
    ...SPEC_FUNCTION_CORE,
    "src/helper.ts": "export const other = 1;",
    "src/spec.ts": `import { registerSpecFunction } from "./helper"; void registerSpecFunction; ${SPEC_TS}`,
  };
  let message = "";
  try {
    sourcesOf(files);
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  expect(message).toMatch(
    /No matching export in "src\/helper\.ts" for import "registerSpecFunction"/,
  );
  expect(message).not.toMatch(/does not give registerSpecFunction/);
});

test("a spec.ts that passes on spec from a module without it fails when the sandbox loads it, saying what it must export", () => {
  const [library] = sourcesOf({
    ...SPEC_FUNCTION_CORE,
    "src/impl.ts": SPEC_TS.replace("export const spec", "const spec"),
    "src/spec.ts": `export { spec } from "./impl";`,
  });
  expect(() => callCompiled(exportedText(library), "refs", [{ refs: [] }])).toThrow(
    /^src\/spec\.ts must export the spec function as `spec`$/,
  );
});

test("a @milaboratory/spec-function-core whose registerSpecFunction is undefined fails when the sandbox loads it, saying so", () => {
  const [library] = sourcesOf({
    ...SPEC_FUNCTION_CORE,
    "node_modules/@milaboratory/spec-function-core/empty.js": "",
    "node_modules/@milaboratory/spec-function-core/guest.js": `import "sandbox:sys"; export { registerSpecFunction } from "./empty.js";`,
    "src/spec.ts": SPEC_TS,
  });
  expect(() => callCompiled(exportedText(library), "refs", [{ refs: [] }])).toThrow(
    /^the installed @milaboratory\/spec-function-core does not give registerSpecFunction as a function$/,
  );
});

test("a spec.ts whose spec is null fails when the sandbox loads it, saying what it must export", () => {
  const [library] = sourcesOf({
    ...SPEC_FUNCTION_CORE,
    "src/spec.ts": "export const spec = null;",
  });
  expect(() => callCompiled(exportedText(library), "refs", [{ refs: [] }])).toThrow(
    /^src\/spec\.ts must export the spec function as `spec`$/,
  );
});

test("a @milaboratory/spec-function-core whose registerSpecFunction is not a function fails when the sandbox loads it", () => {
  const [library] = sourcesOf({
    ...SPEC_FUNCTION_CORE,
    "node_modules/@milaboratory/spec-function-core/guest.js": `import "sandbox:sys"; export const registerSpecFunction = 42;`,
    "src/spec.ts": SPEC_TS,
  });
  expect(() => callCompiled(exportedText(library), "refs", [{ refs: [] }])).toThrow(
    /^the installed @milaboratory\/spec-function-core does not give registerSpecFunction as a function$/,
  );
});

test("a .sandbox.ts file whose registering module its package marks as free of side effects fails the build", () => {
  const files = {
    "package.json": JSON.stringify({ name: "@test/workflow", sideEffects: ["./src/x.sandbox.ts"] }),
    "src/setup.ts": `${REGISTER} register({ one: () => 1 });`,
    "src/x.sandbox.ts": `import "./setup";`,
  };
  expect(() => sourcesOf(files)).toThrow(/the compiled code registers no function/);
});

test("text in the code that looks like Tengo imports, comments or a URL reaches the library unchanged", () => {
  const texts = [
    'x := import("@other/package:lib")',
    'assets.importWasm("@other/package:wasm")',
    "https://example.org/a/*b*/c",
    "//tengo:hash_override 00",
  ];
  const [library] = sourcesOf({
    "src/texts.sandbox.ts": `${REGISTER} const texts = ${JSON.stringify(texts)}; register({ texts: () => texts });`,
  });
  // The library as a package that depends on this one loads it from dist.
  const loaded = parseSource(createLogger("error"), "dist", library.src, library.fullName, true);
  for (const source of [library, loaded]) {
    expect(source.dependencies).toEqual([]);
    expect(source.compilerOptions).toEqual([]);
    expect(callCompiled(exportedText(source), "texts")).toEqual(texts);
  }
  expect(loaded.src).toBe(library.src);
  // the string holds no "/" and no "(", so no line or import pattern of the source parser matches inside it
  expect(library.src.slice("export ".length)).not.toMatch(/[/(]/);
});

test("declarations of one name in two modules keep that name at run time", () => {
  const [library] = sourcesOf({
    "src/labels.sandbox.ts": `${REGISTER}
      import { Label as First } from "./first"; import { Label as Second } from "./second";
      register({ names: () => [First.name, Second.name] });`,
    "src/first.ts": "export class Label {}",
    "src/second.ts": "export class Label {}",
  });
  expect(callCompiled(exportedText(library), "names")).toEqual(["Label", "Label"]);
});

test("a library's text does not depend on where its package and its dependencies sit", () => {
  const dep = {
    "node_modules/dep/package.json": JSON.stringify({
      name: "dep",
      type: "module",
      main: "./index.js",
    }),
    "node_modules/dep/index.js": "/* a license comment */ export const one = () => 1;",
  };
  const code = `${REGISTER} import { one } from "dep"; register({ one });`;
  // the dependency one directory above the package, and two above it
  const near = packageDir({ ...dep, "pkg/src/a.sandbox.ts": code });
  const far = packageDir({ ...dep, "x/pkg/src/a.sandbox.ts": code });
  const parse = (root: string) =>
    parseSources(createLogger("error"), PACKAGE, "dist", path.join(root, "src"), "");
  const [first] = parse(path.join(near, "pkg"));
  const [second] = parse(path.join(far, "x", "pkg"));
  expect(second.src).toBe(first.src);
  expect(callCompiled(exportedText(first), "one")).toBe(1);
});

test.each([
  { kind: "imports a missing module", code: `import "./missing";`, message: /missing/ },
  { kind: "imports a Node built-in", code: `import "node:fs";`, message: /node:fs/ },
  { kind: "imports a bare Node built-in", code: `import "path";`, message: /path/ },
  {
    kind: "imports a Node built-in in code it never uses",
    code: `import { readFileSync } from "node:fs"; const unused = () => readFileSync;`,
    message: /it imports the Node built-in node:fs/,
  },
  {
    kind: "imports a module whose name it computes",
    code: `const name = ["x"].join(""); void import(name);`,
    message: /it imports a module in a way esbuild cannot follow, such as by a name it computes/,
  },
  { kind: "has a syntax error", code: `const = 1;`, message: /Expected identifier/ },
  {
    kind: "requires the sandbox's module",
    code: `const sys = require("sandbox:sys"); sys.register({});`,
    message: /it requires sandbox:sys, which an ES module/,
  },
  {
    kind: "requires a missing module in a try block",
    code: `try { require("missing"); } catch { /* absent */ }`,
    message: /it requires missing/,
  },
])(
  "a .sandbox.ts file that $kind fails the build with a message that names the file",
  ({ code, message }) => {
    const files = { "src/broken.sandbox.ts": `${REGISTER} ${code}` };
    expect(() => sourcesOf(files)).toThrow(message);
    expect(() => sourcesOf(files)).toThrow(
      /cannot compile library:@test\/workflow:broken:1\.0\.0 \(src\/broken\.sandbox\.ts\) for the sandbox/,
    );
  },
);

test("a library from TypeScript and a template may share an id: they are different artifacts", () => {
  const sources = sourcesOf({
    "src/x.sandbox.ts": `${REGISTER} register({});`,
    "src/x.tpl.tengo": 'self := import("@platforma-sdk/workflow-tengo:tpl")\n',
  });
  expect(sources.map((s) => s.fullName.type).sort()).toEqual(["library", "template"]);
});

test.each([
  {
    kind: "a .sandbox.ts file beside a Tengo library of its id",
    files: { "src/x.sandbox.ts": REGISTERING, "src/x.lib.tengo": "export 1\n" },
  },
  {
    kind: "two .sandbox.ts files of one id in different directories",
    files: { "src/a/b.sandbox.ts": REGISTERING, "src/a.b.sandbox.ts": REGISTERING },
  },
  {
    kind: "a spec.ts beside a Tengo library of its id",
    files: {
      ...SPEC_FUNCTION_CORE,
      "src/qc/spec.ts": SPEC_TS,
      "src/qc.spec.lib.tengo": "export 1\n",
    },
  },
  {
    kind: "a spec.ts beside a .sandbox.ts file of its id",
    files: { ...SPEC_FUNCTION_CORE, "src/spec.ts": SPEC_TS, "src/spec.sandbox.ts": REGISTERING },
  },
])("$kind fails the build", ({ files }) => {
  expect(() => sourcesOf(files)).toThrow(/two sources give the library/);
});

test("a library from TypeScript that exceeds the backend's limit fails the build", () => {
  const files = {
    "src/big.sandbox.ts": `${REGISTER} const text = "${"a".repeat(2_200_000)}"; register({ text: () => text });`,
  };
  expect(() => sourcesOf(files)).toThrow(/exceeds tengo-builder's cap of 2097152 bytes/);
});
