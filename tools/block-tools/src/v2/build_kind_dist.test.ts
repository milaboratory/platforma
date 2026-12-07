import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { buildKindDist } from "./build_kind_dist";

let dir: string;
beforeEach(async () => {
  dir = await fsp.mkdtemp(path.join(os.tmpdir(), "build-kind-dist-"));
  await fsp.writeFile(
    path.join(dir, "package.json"),
    JSON.stringify({ name: "@platforma-open/test.fixture.kind", version: "1.0.0" }),
  );
  await fsp.mkdir(path.join(dir, "src"));
  await fsp.writeFile(path.join(dir, "src", "index.ts"), "export const kind = 1;\n");
  await fsp.mkdir(path.join(dir, "dist"));
  await fsp.writeFile(path.join(dir, "dist", "kind.js"), "export const kind = 1;\n");
});
afterEach(async () => {
  await fsp.rm(dir, { recursive: true, force: true });
});

test("lists kind.js and contract.d.ts in the manifest", async () => {
  await fsp.writeFile(path.join(dir, "dist", "contract.d.ts"), "export type Params = {};\n");

  const manifest = await buildKindDist({ modulePath: dir });

  expect(manifest.files.map((f) => f.name)).toEqual(["kind.js", "contract.d.ts"]);
});

test("fails naming contract.d.ts and the build that writes it when it is missing", async () => {
  await expect(buildKindDist({ modulePath: dir })).rejects.toThrow(
    /contract\.d\.ts is missing .*ts-builder build --target block-kind/,
  );
  await expect(fsp.access(path.join(dir, "dist", "manifest.json"))).rejects.toThrow();
});
