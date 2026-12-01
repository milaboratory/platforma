import { expect, test } from "vitest";
import { RegistryReadError, RegistryV2Reader } from "./registry_reader";
import type { FolderReader } from "../../io";
import { FileNotFoundError, folderReaderByUrl } from "../../io";
import { KindResolutionError } from "./kind_resolver";
import type { BlockKindReference } from "@milaboratories/pl-model-common";
import { request } from "undici";
import { AnyChannel } from "@milaboratories/pl-model-middle-layer";

test("test listing packets from global registry", async () => {
  const registryReader = new RegistryV2Reader(folderReaderByUrl("https://blocks.pl-open.science"));
  const listing = await registryReader.listBlockPacks();
  expect(listing.length).toBeGreaterThanOrEqual(1);
  // console.dir(listing, { depth: 5 });
  expect(listing[0].allVersions.length).toBeGreaterThanOrEqual(1);
  expect(listing[0].latestByChannel[AnyChannel]).toBeDefined();
}, 20000);

test("test getting components from global registry", async () => {
  const registryReader = new RegistryV2Reader(folderReaderByUrl("https://blocks.pl-open.science"));
  const components = await registryReader.getComponents({
    organization: "milaboratories",
    name: "samples-and-data",
    version: "1.3.0",
  });
  // console.dir(components, { depth: 5 });
  expect((await (await request(components.ui.url)).body.arrayBuffer()).byteLength).toBeGreaterThan(
    100,
  );
  expect(
    (await (await request(components.model.url)).body.arrayBuffer()).byteLength,
  ).toBeGreaterThan(100);
  expect(
    (await (await request(components.workflow.main.url)).body.arrayBuffer()).byteLength,
  ).toBeGreaterThan(100);
}, 20000);

test("test reading kind files from global registry", async () => {
  const registryReader = new RegistryV2Reader(folderReaderByUrl("https://blocks.pl-open.science"));
  const ref = "@platforma-open/milaboratories.rarefaction.kind@1.2.0" as BlockKindReference;
  const dts = await registryReader.readKindFile(ref, "kind.d.ts");
  expect(dts?.toString()).toContain("export declare const kind: CompiledBlockKind<BlockParams>;");
  // HTTP 404: the version was published without the file.
  expect(await registryReader.readKindFile(ref, "no-such-file.d.ts")).toBeUndefined();
}, 20000);

/** A registry whose every read fails with `error`, and that counts the reads. */
function failingRegistry(error: () => Error): { folder: FolderReader; reads: () => number } {
  let reads = 0;
  const folder: FolderReader = {
    rootUrl: new URL("https://registry.invalid/"),
    relativeReader: () => folder,
    readFile: async () => {
      reads++;
      throw error();
    },
    getContentReader: () => async () => {
      throw error();
    },
  };
  return { folder, reads: () => reads };
}

const kindName = "@platforma-open/kindorg.kindpkg.kind";

test("a missing kind overview reads as no such kind, at once", async () => {
  const { folder, reads } = failingRegistry(() => new FileNotFoundError("HTTP 404"));
  const reader = new RegistryV2Reader(folder);

  expect(await reader.getKindOverview(kindName)).toBeUndefined();
  expect(reads()).toBe(1);
  await expect(
    reader.resolveKind(`${kindName}@1.0.0` as BlockKindReference, { allowUnstable: false }),
  ).rejects.toBeInstanceOf(KindResolutionError);
});

test("a failed read of a kind overview is a registry error with its text", async () => {
  const { folder, reads } = failingRegistry(() => new Error("HTTP 503"));
  const reader = new RegistryV2Reader(folder);

  const read = reader.getKindOverview(kindName);
  await expect(read).rejects.toBeInstanceOf(RegistryReadError);
  await expect(read).rejects.toThrow(
    `Reading the overview of kind ${kindName} from the registry failed: HTTP 503`,
  );
  // Retried like any other registry read.
  expect(reads()).toBe(2);
  await expect(
    reader.resolveKind(`${kindName}@1.0.0` as BlockKindReference, { allowUnstable: false }),
  ).rejects.toBeInstanceOf(RegistryReadError);
});

/** A registry with one kind file, `file`, whose reads `respond` answers; it counts the reads. */
function kindFileRegistry(respond: (read: number, signal?: AbortSignal) => Promise<Buffer>) {
  let reads = 0;
  const folder: FolderReader = {
    rootUrl: new URL("https://registry.invalid/"),
    relativeReader: () => folder,
    readFile: async (_file, options) => await respond(++reads, options?.signal),
    getContentReader: () => async () => Buffer.alloc(0),
  };
  return { folder, reads: () => reads };
}

const kindRef = `${kindName}@1.0.0` as BlockKindReference;

test("an absent kind file is taken as absent for a while, then read again", async () => {
  let present = false;
  const { folder, reads } = kindFileRegistry(async () => {
    if (!present) throw new FileNotFoundError("HTTP 404");
    return Buffer.from("type BlockParams = {};");
  });
  const reader = new RegistryV2Reader(folder, { cacheAbsentKindFileFor: 50 });

  expect(await reader.readKindFile(kindRef, "kind.d.ts")).toBeUndefined();
  present = true; // The publish of the version uploaded the file.
  expect(await reader.readKindFile(kindRef, "kind.d.ts")).toBeUndefined();
  expect(reads()).toBe(1);

  await new Promise((resolve) => setTimeout(resolve, 80));
  expect((await reader.readKindFile(kindRef, "kind.d.ts"))?.toString()).toBe(
    "type BlockParams = {};",
  );
  // A file read is kept.
  expect((await reader.readKindFile(kindRef, "kind.d.ts"))?.toString()).toBe(
    "type BlockParams = {};",
  );
  expect(reads()).toBe(2);
});

test("a caller that stops waiting does not abort the read other callers share", async () => {
  let finish: (bytes: Buffer) => void = () => {};
  const signals: (AbortSignal | undefined)[] = [];
  const { folder, reads } = kindFileRegistry(async (_read, signal) => {
    signals.push(signal);
    return await new Promise<Buffer>((resolve) => {
      finish = resolve;
    });
  });
  const reader = new RegistryV2Reader(folder);

  const controller = new AbortController();
  const first = reader.readKindFile(kindRef, "kind.d.ts", { signal: controller.signal });
  const second = reader.readKindFile(kindRef, "kind.d.ts");
  await new Promise((resolve) => setTimeout(resolve, 0));
  controller.abort(new Error("the caller gave up"));

  await expect(first).rejects.toThrow("the caller gave up");
  finish(Buffer.from("kind"));
  expect((await second)?.toString()).toBe("kind");
  expect(reads()).toBe(1);
  expect(signals[0]?.aborted).toBe(false);
});

test("an aborted read of a kind file is not retried", async () => {
  const { folder, reads } = kindFileRegistry(async () => {
    const e = new Error("This operation was aborted");
    e.name = "AbortError";
    throw e;
  });
  const reader = new RegistryV2Reader(folder);

  await expect(reader.readKindFile(kindRef, "kind.d.ts")).rejects.toBeInstanceOf(RegistryReadError);
  expect(reads()).toBe(1);
});

test("a kind overview that does not parse is read once, and is a registry error", async () => {
  const { folder, reads } = kindFileRegistry(async () => Buffer.from("{ not json"));
  const reader = new RegistryV2Reader(folder);

  await expect(reader.getKindOverview(kindName)).rejects.toBeInstanceOf(RegistryReadError);
  expect(reads()).toBe(1);
});

test("a kind overview read the caller aborts is not retried, and is the abort", async () => {
  const controller = new AbortController();
  const { folder, reads } = kindFileRegistry(async () => {
    controller.abort();
    throw controller.signal.reason;
  });
  const reader = new RegistryV2Reader(folder);

  await expect(
    reader.getKindOverview(kindName, { signal: controller.signal }),
  ).rejects.not.toBeInstanceOf(RegistryReadError);
  expect(reads()).toBe(1);
});
