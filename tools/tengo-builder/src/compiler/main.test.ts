import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fullNameFromFileName, getPackageInfo } from "./main";
import { createLogger } from "./util";
import { expect, describe, test } from "vitest";

describe.concurrent("fullNameFromFileName", () => {
  const defaultPackageId = {
    name: "test-package",
    version: "1.0.0",
  };

  test.each([
    {
      filename: "myLib.lib.tengo",
      expectedType: "library",
      expectedId: "myLib",
    },
    {
      filename: "myTemplate.tpl.tengo",
      expectedType: "template",
      expectedId: "myTemplate",
    },
    {
      filename: "mySoftware.sw.json",
      expectedType: "software",
      expectedId: "mySoftware",
    },
    {
      filename: "myAsset.as.json",
      expectedType: "asset",
      expectedId: "myAsset",
    },
    {
      filename: "myTest.test.tengo",
      expectedType: "test",
      expectedId: "myTest",
    },
  ])("should correctly parse %s as %s with id %s", ({ filename, expectedType, expectedId }) => {
    const result = fullNameFromFileName(defaultPackageId, filename);
    expect(result).toEqual({
      pkg: defaultPackageId.name,
      version: defaultPackageId.version,
      id: expectedId,
      type: expectedType,
    });
  });
});

test("finds the dependencies of a package that pnpm installs and that has only an import entry", () => {
  // the layout of a pnpm install: a package in node_modules is a link into the virtual store,
  // where its own dependencies are its neighbours
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tengo-pnpm-"));
  const write = (file: string, json: unknown) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), JSON.stringify(json));
  };
  const link = (file: string, target: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.symlinkSync(path.join(root, target), path.join(root, file));
  };
  const importOnly = { ".": { import: "./index.js" } };
  const store = "node_modules/.pnpm";
  write("package.json", { name: "app", version: "1.0.0", dependencies: { "@x/wasm": "1.0.0" } });
  write(`${store}/wasm@1/node_modules/@x/wasm/package.json`, {
    name: "@x/wasm",
    version: "1.0.0",
    exports: importOnly,
    dependencies: { "@x/types": "1.0.0" },
  });
  write(`${store}/types@1/node_modules/@x/types/package.json`, {
    name: "@x/types",
    version: "1.0.0",
    exports: importOnly,
  });
  link("node_modules/@x/wasm", `${store}/wasm@1/node_modules/@x/wasm`);
  link(`${store}/wasm@1/node_modules/@x/types`, `${store}/types@1/node_modules/@x/types`);

  const info = getPackageInfo(root, createLogger("error"));
  expect(info.dependencies.map((d) => d.name)).toEqual(["@x/wasm"]);
  expect(info.dependencies[0].dependencies.map((d) => d.name)).toEqual(["@x/types"]);
});
