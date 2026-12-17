import { throwError } from "@milaboratories/helpers";
import type { AxisQualification, PColumnSpec, PObjectId } from "@milaboratories/pl-model-common";
import { createColumnDiscoveredId, createGlobalPObjectId } from "@milaboratories/pl-model-common";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { ColumnRecipe } from "../../../columns";
import type { TestCollectionDriverHandle } from "../../../columns/__test_helpers__/collection_driver";
import { createTestCollectionDriver } from "../../../columns/__test_helpers__/collection_driver";
import { createPTableDefV3 } from "./createPTableDefV3";

const spec = (name: string): PColumnSpec => ({
  kind: "PColumn",
  name,
  valueType: "Int",
  axesSpec: [{ name: "clonotypeKey", type: "String" }],
  annotations: {},
});

const qualification = (side: string): AxisQualification => ({
  axis: { name: "clonotypeKey", type: "String" },
  contextDomain: { side },
});

describe("createPTableDefV3", () => {
  const first = createGlobalPObjectId("block", "first");
  const second = createGlobalPObjectId("block", "second");
  const plain = createGlobalPObjectId("block", "plain");
  const hit = createGlobalPObjectId("block", "hit");
  let driver: TestCollectionDriverHandle;

  beforeEach(() => {
    driver = createTestCollectionDriver();
    driver.register([first, second, plain, hit].map((id) => ({ id, spec: spec(id) })));
    driver.installAmbientCtx();
  });
  afterEach(async () => {
    driver.uninstallAmbientCtx();
    await driver.dispose();
  });

  const recipe = (id: Parameters<typeof ColumnRecipe>[0]) =>
    ColumnRecipe(id) ?? throwError(`no recipe for ${id}`);

  const primaryQualifications = (secondary: ColumnRecipe[]) => {
    const { query } = createPTableDefV3({
      primaryJoinType: "full",
      primary: [recipe(first), recipe(second)],
      secondary,
    });
    if (query.type !== "outerJoin") {
      throw new Error(`unexpected root query ${query.type}`);
    }
    return query.primary.qualifications;
  };

  test("collects the qualifications of each secondary column in primary column order", () => {
    const queriesQualifications: Record<PObjectId, AxisQualification[]> = {
      [second]: [qualification("second")],
      [first]: [qualification("first")],
    };
    const qualified = recipe(createColumnDiscoveredId({ column: hit, queriesQualifications }));

    expect(primaryQualifications([recipe(plain), qualified, recipe(hit)])).toEqual([
      qualification("first"),
      qualification("second"),
    ]);
  });

  test("gives no qualifications when no secondary column has any", () => {
    expect(primaryQualifications([recipe(plain), recipe(hit)])).toEqual([]);
  });
});
