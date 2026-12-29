import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, expect, test } from "vitest";
import { TengoTemplateCompiler } from "./compiler";
import { parseSources } from "./main";
import { artifactNameToString, fullNameToString } from "./package";
import { parseSource, type ArtifactSource } from "./source";
import { createLogger } from "./util";

const PACKAGE = { name: "@test/workflow", version: "1.0.0" };
const SDK = "@platforma-sdk/workflow-tengo";
const ONE = "export const one = () => 1;";
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function sourcesOf(files: Record<string, string>, subdir = ""): ArtifactSource[] {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tengo-sandbox-"));
  roots.push(root);
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return parseSources(createLogger("error"), PACKAGE, "dist", path.join(root, subdir, "src"), "");
}

function readLibrary(library: ArtifactSource) {
  const [first, second, ...rest] = library.src.trimEnd().split("\n");
  expect(first).toBe(`js := import("${SDK}:js")`);
  expect(rest).toEqual([]);
  expect(library.dependencies).toEqual([{ type: "library", pkg: SDK, id: "js" }]);
  const match = /^export js\.module\(("[^"]+"),\s*(\[.*?\]),\s*(".*")\)$/.exec(second);
  if (!match) throw new Error(`expected js.module, got ${second?.slice(0, 80)}`);
  const { fullName } = library;
  const name = JSON.parse(match[1]);
  expect([artifactNameToString(fullName), fullNameToString(fullName)]).toContain(name);
  expect(match[3]).not.toMatch(/[/(]/);
  const names: string[] = JSON.parse(match[2]);
  const code: string = JSON.parse(match[3]);
  return { names, code };
}

// A data URL gives the module no package directory to resolve leftover imports from.
function call(library: ArtifactSource, name: string, ...args: unknown[]): unknown {
  const { names, code } = readLibrary(library);
  expect(names).toContain(name);
  const script = `
    const mod = await import("data:text/javascript;base64,${Buffer.from(code).toString("base64")}");
    const result = await mod[${JSON.stringify(name)}](...${JSON.stringify(args)});
    process.stdout.write(JSON.stringify(result));
  `;
  const output = execFileSync(process.execPath, ["--input-type=module"], {
    input: script,
    encoding: "utf8",
  });
  return JSON.parse(output);
}

test("each directory adds a dot to the library name", () => {
  const [library, ...rest] = sourcesOf({ "src/qc/sub/plan.sandbox.ts": ONE });
  expect(rest).toEqual([]);
  expect(library.fullName).toEqual({
    pkg: PACKAGE.name,
    version: PACKAGE.version,
    id: "qc.sub.plan",
    type: "library",
  });
  expect(readLibrary(library).names).toEqual(["one"]);
});

test("sandbox.ts alone gives no library", () => {
  expect(sourcesOf({ "src/qc/sandbox.ts": ONE })).toEqual([]);
});

test("the package needs the workflow SDK to resolve its generated library", () => {
  const sources = sourcesOf({ "src/plan.sandbox.ts": ONE });
  const compiler = new TengoTemplateCompiler("dist");
  compiler.compileAndAdd(sources);
  expect(() => compiler.checkLibs()).toThrow(`${SDK}:js`);
});

test("the library exposes runtime exports including aliases and re-exports", () => {
  const [library, ...rest] = sourcesOf({
    "src/plan.sandbox.ts": `
      export type Count = number;
      const privateValue = 5;
      const add = (n: Count) => n + privateValue;
      export { add as offset };
      export { twice } from "./math";
      export const label = "plan";`,
    "src/math.ts": "export const twice = (n: number) => n * 2;",
  });
  expect(rest).toEqual([]);
  expect(library.fullName.id).toBe("plan");
  expect(readLibrary(library).names.sort()).toEqual(["label", "offset", "twice"]);
  expect(call(library, "offset", 4)).toBe(9);
  expect(call(library, "twice", 21)).toBe(42);
});

const dependency = {
  "node_modules/dep/package.json": JSON.stringify({
    name: "dep",
    type: "module",
    main: "./index.js",
    sideEffects: false,
  }),
  "node_modules/dep/index.js": ONE,
};

test("the ES module bundles npm packages imported through local TypeScript", () => {
  const [library] = sourcesOf({
    ...dependency,
    "src/plan.sandbox.ts": 'import { next } from "./math"; export const count = () => next(41);',
    "src/math.ts": 'import { one } from "dep"; export const next = (n: number) => n + one();',
  });
  expect(call(library, "count")).toBe(42);
});

test.each([
  ["require", '() => require("./math").one()'],
  ["import", 'async () => (await import("./math")).one()'],
])("a literal %s that can be bundled succeeds", (_, load) => {
  const [library] = sourcesOf({
    "src/x.sandbox.ts": `export const load = ${load};`,
    "src/math.ts": ONE,
  });
  expect(call(library, "load")).toBe(1);
});

test("a package declaring no side effects may be imported for side effects", () => {
  const [library] = sourcesOf({ ...dependency, "src/x.sandbox.ts": `import "dep"; ${ONE}` });
  expect(call(library, "one")).toBe(1);
});

test("code may look up an optional name absent from a namespace", () => {
  const [library] = sourcesOf({
    "src/helper.ts": "export const present = 2;",
    "src/x.sandbox.ts": `import * as helper from "./helper";
      export const value = () => helper.optional ?? helper.present;`,
  });
  expect(call(library, "value")).toBe(2);
});

test("import-like text survives both compilation and reloading from dist", () => {
  const texts = [
    'x := import("@other/package:lib")',
    'assets.importWasm("@other/package:wasm")',
    "https://example.org/a/*b*/c",
    "//tengo:hash_override 00",
  ];
  const [library] = sourcesOf({
    "src/texts.sandbox.ts": `export const texts = () => ${JSON.stringify(texts)};`,
  });
  const loaded = parseSource(createLogger("error"), "dist", library.src, library.fullName, true);
  expect(loaded.src).toBe(library.src);
  for (const source of [library, loaded]) {
    expect(source.compilerOptions).toEqual([]);
    expect(call(source, "texts")).toEqual(texts);
  }
});

test("an export name resembling a Tengo import adds no dependency, even after reloading", () => {
  const name = 'x := import("other:lib")';
  const [library] = sourcesOf({
    "src/x.sandbox.ts": `const one = () => 1; export { one as ${JSON.stringify(name)} };`,
  });
  const loaded = parseSource(createLogger("error"), "dist", library.src, library.fullName, true);
  for (const source of [library, loaded]) {
    expect(readLibrary(source).names).toEqual([name]);
  }
});

test("classes with the same name in different modules keep that name", () => {
  const [library] = sourcesOf({
    "src/labels.sandbox.ts": `
      import { Label as First } from "./first"; import { Label as Second } from "./second";
      export const names = () => [First.name, Second.name];`,
    "src/first.ts": "export class Label {}",
    "src/second.ts": "export class Label {}",
  });
  expect(call(library, "names")).toEqual(["Label", "Label"]);
});

test("where the package and its dependencies sit does not affect the library text", () => {
  const build = (dir: string) =>
    sourcesOf({ ...dependency, [`${dir}/src/x.sandbox.ts`]: 'export { one } from "dep";' }, dir)[0];
  const near = build("pkg");
  expect(build("x/pkg").src).toBe(near.src);
  expect(call(near, "one")).toBe(1);
});

test.each([
  ["a missing module", 'import "./missing";'],
  ["a Node built-in", 'import "node:fs";'],
  ["a bare Node built-in", 'import "path";'],
  ["an unused Node import", 'import { readFileSync } from "node:fs";'],
  ["a Node import in dead code", 'import { join } from "path"; const unused = () => join;'],
  ["a computed import", "export const load = (name: string) => import(name);"],
  ["a computed require", "export const load = (name: string) => require(name);"],
  ["a missing optional import", 'void import("missing").catch(() => {});'],
  ["a missing optional require", 'try { require("missing"); } catch {}'],
  [
    "an ES import of sandbox:sys",
    'import * as sys from "sandbox:sys"; export const get = () => sys;',
  ],
  ["an unused sandbox:sys import", 'import { read } from "sandbox:sys";'],
  ["a dynamic import of sandbox:sys", 'export const load = () => import("sandbox:sys");'],
  ["a CommonJS require of sandbox:sys", 'export const sys = () => require("sandbox:sys");'],
  ["a syntax error", "const = 1;"],
  ["the reserved export", "export function callJson() {}"],
  ["an alias of the reserved name", "export { one as callJson };"],
])("the build names the file containing %s", (_, code) => {
  const files = { "src/broken.sandbox.ts": `${ONE} ${code}` };
  expect(() => sourcesOf(files)).toThrow("broken.sandbox.ts");
});

test.each(["const hidden = 1;", "export type Count = number;"])(
  "the build names a file without runtime exports (%s)",
  (code) => {
    expect(() => sourcesOf({ "src/empty.sandbox.ts": code })).toThrow("empty.sandbox.ts");
  },
);

test("an npm dependency cannot import a Node built-in", () => {
  const files = {
    ...dependency,
    "node_modules/dep/index.js": 'import { env } from "process"; export const read = () => env;',
    "src/x.sandbox.ts": 'export { read } from "dep";',
  };
  expect(() => sourcesOf(files)).toThrow("x.sandbox.ts");
});

test("a template and a library may share an id", () => {
  const sources = sourcesOf({
    "src/x.sandbox.ts": ONE,
    "src/x.tpl.tengo": 'self := import("@platforma-sdk/workflow-tengo:tpl")\n',
  });
  expect(sources.map((s) => s.fullName.type).sort()).toEqual(["library", "template"]);
});

test.each([
  ["x.sandbox.ts", "x.lib.tengo", "export 1\n"],
  ["a/b.sandbox.ts", "a.b.sandbox.ts", ONE],
])("the build reports a library id clash between %s and %s", (first, second, code) => {
  const build = () => sourcesOf({ [`src/${first}`]: ONE, [`src/${second}`]: code });
  expect(build).toThrow(path.basename(first));
  expect(build).toThrow(second);
});

test("the 2 MiB limit applies to the generated library including escapes", () => {
  const build = (text: string) =>
    sourcesOf({ "src/big.sandbox.ts": `export const text = () => "${text}";` })[0];
  const limit = 2 * 1024 * 1024;
  const overhead = Buffer.byteLength(build("a").src) - 1;
  const payload = "a".repeat(limit - overhead);
  expect(Buffer.byteLength(build(payload).src)).toBe(limit);
  expect(() => build(payload + "a")).toThrow("big.sandbox.ts");
  expect(() => build(payload.slice(1) + "/")).toThrow("big.sandbox.ts");
});
