import { SpecDriver } from "@milaboratories/pf-spec-driver";
import type {
  ColumnsCollectionDriverHost,
  PColumnSpec,
  PObjectId,
} from "@milaboratories/pl-model-common";
import { createGlobalPObjectId, extractPObjectId } from "@milaboratories/pl-model-common";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ColumnsCollectionDriverImpl } from "./driver";

const column = (name: string): PColumnSpec => ({
  kind: "PColumn",
  name,
  valueType: "Int",
  axesSpec: [{ name: "key", type: "String" }],
});

const SPECS = new Map<PObjectId, PColumnSpec>(
  ["reads", "umi", "label"].map((name) => [createGlobalPObjectId("block", name), column(name)]),
);
const IDS = SPECS.keys().toArray();

type FrameCounts = { built: number; released: number };

/** Counts the spec frames that `specDriver` builds and releases. */
function countFrames(specDriver: SpecDriver): FrameCounts {
  const counts = { built: 0, released: 0 };
  const create = specDriver.createSpecFrame.bind(specDriver);
  vi.spyOn(specDriver, "createSpecFrame").mockImplementation((specs) => {
    const entry = create(specs);
    counts.built++;
    const unref = () => {
      counts.released++;
      entry.unref();
    };
    return { key: entry.key, resource: entry.resource, unref, [Symbol.dispose]: unref };
  });
  return counts;
}

function hostWith(specDriver: SpecDriver): ColumnsCollectionDriverHost {
  return {
    resolveAccessor: () => {
      throw new Error("no accessors in this test");
    },
    getUpstreamBlockCtxes: () => [],
    getSpecDriver: () => specDriver,
    resolveSpec: (id) => SPECS.get(extractPObjectId(id)),
  };
}

let specDriver: SpecDriver;
let frames: FrameCounts;
let host: ColumnsCollectionDriverHost;

beforeEach(() => {
  specDriver = new SpecDriver();
  frames = countFrames(specDriver);
  host = hostWith(specDriver);
});

afterEach(async () => {
  await specDriver.dispose();
});

/** The ids that each of `names` selects in one collection of `IDS`. */
function filterEach(
  driver: ColumnsCollectionDriverImpl,
  names: string[],
  options: { isFinal: boolean },
) {
  using collection = driver.create([{ kind: "ids", ids: IDS, isFinal: options.isFinal }], host);
  return names.map((name) => {
    using hits = driver.filter(collection.key, { include: { name: `^${name}$` } }, host);
    return driver.getColumns(hits.key, host);
  });
}

describe("a final collection", () => {
  test("gives the same hits as one that is not final", () => {
    const names = ["reads", "umi", "label", "none"];
    const hits = filterEach(new ColumnsCollectionDriverImpl(), names, { isFinal: true });
    expect(hits).toEqual([[IDS[0]], [IDS[1]], [IDS[2]], []]);
    expect(hits).toEqual(filterEach(new ColumnsCollectionDriverImpl(), names, { isFinal: false }));
  });

  test("builds one spec frame for all its queries", () => {
    filterEach(new ColumnsCollectionDriverImpl(), ["reads", "umi", "label"], { isFinal: true });
    expect(frames.built).toBe(1);
  });

  test("keeps its spec frame until the collection is released", () => {
    const driver = new ColumnsCollectionDriverImpl();
    const collection = driver.create([{ kind: "ids", ids: IDS, isFinal: true }], host);
    driver.filter(collection.key, { include: { name: "^reads$" } }, host).unref();
    expect(frames.released).toBe(0);
    collection.unref();
    expect(frames.released).toBe(1);
  });

  test("leaves its spec frame to the spec driver when the driver is disposed", async () => {
    const driver = new ColumnsCollectionDriverImpl();
    const collection = driver.create([{ kind: "ids", ids: IDS, isFinal: true }], host);
    driver.filter(collection.key, { include: { name: "^reads$" } }, host).unref();
    await driver.dispose();
    collection.unref();
    expect(frames.released).toBe(0);
  });

  test("reads its specs again for a query through another host", () => {
    const specs = new Map(SPECS);
    const otherHost = { ...host, resolveSpec: (id: PObjectId) => specs.get(extractPObjectId(id)) };
    const driver = new ColumnsCollectionDriverImpl();
    using collection = driver.create([{ kind: "ids", ids: IDS, isFinal: true }], host);
    driver.filter(collection.key, { include: { name: "^reads$" } }, host).unref();
    specs.set(IDS[0], column("renamed"));
    using hits = driver.filter(collection.key, { include: { name: "^renamed$" } }, otherHost);
    expect(driver.getColumns(hits.key, otherHost)).toEqual([IDS[0]]);
    expect(frames).toEqual({ built: 2, released: 1 });
  });

  test("builds a new spec frame for a query with another spec driver", async () => {
    const otherSpecDriver = new SpecDriver();
    const otherFrames = countFrames(otherSpecDriver);
    const driver = new ColumnsCollectionDriverImpl();
    const collection = driver.create([{ kind: "ids", ids: IDS, isFinal: true }], host);
    driver.filter(collection.key, { include: { name: "^reads$" } }, host).unref();
    using hits = driver.filter(
      collection.key,
      { include: { name: "^umi$" } },
      hostWith(otherSpecDriver),
    );
    expect(driver.getColumns(hits.key, host)).toEqual([IDS[1]]);
    expect(frames).toEqual({ built: 1, released: 1 });
    expect(otherFrames).toEqual({ built: 1, released: 0 });
    collection.unref();
    expect(otherFrames).toEqual({ built: 1, released: 1 });
    await otherSpecDriver.dispose();
  });
});

describe("a collection that is not final", () => {
  test("builds a spec frame per query and releases it after the query", () => {
    filterEach(new ColumnsCollectionDriverImpl(), ["reads", "umi"], { isFinal: false });
    expect(frames).toEqual({ built: 2, released: 2 });
  });
});
