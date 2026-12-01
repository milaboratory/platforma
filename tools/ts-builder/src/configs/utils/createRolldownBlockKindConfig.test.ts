import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { rolldown } from "rolldown";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  createRolldownBlockKindConfig,
  KIND_DECLARATION_MARKER,
} from "./createRolldownBlockKindConfig";

/** A file of the fixture kind package, by its path inside the package. */
const files: Record<string, string> = {
  "tsconfig.json": JSON.stringify({
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      strict: true,
      declaration: true,
      skipLibCheck: true,
    },
    include: ["src"],
  }),
  "src/index.ts": [
    'import { defineKind } from "@platforma-sdk/model";',
    'import type { Params } from "./params";',
    'export type { Params } from "./params";',
    'export const kind = defineKind<Params>("@platforma-open/test.fixture.kind");',
  ].join("\n"),
  "src/params.ts": [
    'import type { PlRef } from "@platforma-sdk/model";',
    'import type { Level } from "levels";',
    "/** What a block of this kind is created with. */",
    "export type Params = { input?: PlRef; level?: Level };",
  ].join("\n"),
  // A stand-in for the SDK: its types must stay imports.
  "node_modules/@platforma-sdk/model/package.json": JSON.stringify({
    name: "@platforma-sdk/model",
    version: "1.0.0",
    type: "module",
    types: "./index.d.ts",
    exports: { ".": { types: "./index.d.ts", default: "./index.js" } },
  }),
  "node_modules/@platforma-sdk/model/index.d.ts": [
    "export type PlRef = { __isRef: true; blockId: string; name: string };",
    "export type Kind<P> = { name: string; parse(value: unknown): P };",
    "export declare function defineKind<P>(name: string): Kind<P>;",
  ].join("\n"),
  "node_modules/@platforma-sdk/model/index.js":
    "export function defineKind(name) { return { name, parse: (value) => value }; }\n",
  // A third-party package: its types are written out in kind.d.ts.
  "node_modules/levels/package.json": JSON.stringify({
    name: "levels",
    version: "1.0.0",
    types: "./index.d.ts",
  }),
  "node_modules/levels/index.d.ts": 'export type Level = "low" | "high";\n',
};

let dir: string;
let cwd: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "ts-builder-kind-"));
  for (const [name, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await fs.writeFile(path.join(dir, name), text);
  }
  cwd = process.cwd();
  process.chdir(dir);
});
afterEach(async () => {
  process.chdir(cwd);
  await fs.rm(dir, { recursive: true, force: true });
});

async function buildKind(): Promise<void> {
  // The kind's own passes; the ones before build `index.js` / `index.cjs`.
  for (const { output, ...input } of createRolldownBlockKindConfig().slice(-2)) {
    const bundle = await rolldown(input);
    for (const outputOptions of [output ?? {}].flat()) await bundle.write(outputOptions);
    await bundle.close();
  }
}

test("a kind builds a self-contained kind.js and a one-file kind.d.ts importing the SDK", async () => {
  await buildKind();

  const dist = await fs.readdir(path.join(dir, "dist"));
  expect(dist.filter((f) => f.endsWith(".d.ts"))).toEqual(["kind.d.ts"]);

  const kindJs = await fs.readFile(path.join(dir, "dist/kind.js"), "utf8");
  expect(kindJs).not.toMatch(/from\s+["']/);
  expect(kindJs).toContain("function defineKind");

  const kindDts = await fs.readFile(path.join(dir, "dist/kind.d.ts"), "utf8");
  expect(kindDts.split("\n")[0]).toBe(KIND_DECLARATION_MARKER);
  // The kind's own types and third-party ones are written out, with their docs.
  expect(kindDts).toContain("/** What a block of this kind is created with. */");
  expect(kindDts).toMatch(/type Params = \{\s*input\?: PlRef;\s*level\?: Level;\s*\};/);
  expect(kindDts).toContain('type Level = "low" | "high";');
  expect(kindDts).not.toContain('from "levels"');
  // SDK types are imported, not written out.
  expect(kindDts).toMatch(/^import \{ PlRef \} from "@platforma-sdk\/model";$/m);
  expect(kindDts).not.toContain("__isRef");
  expect(kindDts).not.toContain("./params");
});

test("the marker is the first line also when the declaration starts with a doc comment", async () => {
  // No import line: the SDK type is named inline, and the file opens with the params' doc.
  await fs.writeFile(
    path.join(dir, "src/index.ts"),
    [
      'import { defineKind } from "@platforma-sdk/model";',
      "/** What a block of this kind is created with. */",
      "export type Params = { count?: number };",
      'export const kind = defineKind<Params>("@platforma-open/test.fixture.kind");',
    ].join("\n"),
  );

  await buildKind();

  const kindDts = await fs.readFile(path.join(dir, "dist/kind.d.ts"), "utf8");
  expect(kindDts.split("\n").slice(0, 2)).toEqual([
    KIND_DECLARATION_MARKER,
    "/** What a block of this kind is created with. */",
  ]);
});
