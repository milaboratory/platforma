import { describe, expect, test } from "vitest";
import { asBlockId, asProjectId } from "@milaboratories/pl-model-common";
import { findBlock } from "./block-lookup";

describe("findBlock", () => {
  const project = { overview: { getValue: async () => ({ blocks: [{ id: "b", x: 1 }] }) } };

  test("finds a block of the project", async () => {
    expect(await findBlock(project, asProjectId("p"), asBlockId("b"))).toEqual({
      block: { id: "b", x: 1 },
    });
  });

  test("an unknown block is a refusal naming it and pointing to the overview", async () => {
    const { refusal } = await findBlock(project, asProjectId("p"), asBlockId("zz"));
    expect(refusal).toEqual({
      code: "block-not-found",
      message: "Block zz is not in project p.",
      hint: "Use get_project_overview to list the block ids of the project.",
    });
  });

  test("a project whose overview is not computed yet is a refusal to try again", async () => {
    const pending = { overview: { getValue: async () => undefined } };
    const { refusal } = await findBlock(pending, asProjectId("p"), asBlockId("b"));
    expect(refusal?.code).toBe("not-ready");
  });
});
