import type { Client } from "@modelcontextprotocol/client";
import { test, expect } from "vitest";
import { withMcpServer } from "./with-mcp";
import { expectToolError, parseResult } from "./tool-call";
import path from "node:path";

const blocksFolder = path.resolve(import.meta.dirname, "..", "..", "..", "etc", "blocks");
const enterNumbersSpec = {
  type: "dev-v2",
  folder: path.resolve(blocksFolder, "enter-numbers", "block"),
};
const sumNumbersSpec = {
  type: "dev-v2",
  folder: path.resolve(blocksFolder, "sum-numbers", "block"),
};

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<unknown> {
  return parseResult(await client.callTool({ name, arguments: args }));
}

async function newProject(client: Client, label: string): Promise<string> {
  const { projectId } = (await call(client, "create_project", { label })) as { projectId: string };
  return projectId;
}

async function blockData(client: Client, projectId: string, blockId: string): Promise<unknown> {
  return await call(client, "get_block_state", { projectId, blockId, transform: "data" });
}

async function blockIdsOf(client: Client, projectId: string): Promise<string[]> {
  const overview = (await call(client, "get_project_overview", { projectId })) as {
    blocks: { id: string }[];
  };
  return overview.blocks.map((block) => block.id);
}

test("add_block with params starts the block from them", { timeout: 60_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const projectId = await newProject(client, "Params: init");

    const { blockId } = (await call(client, "add_block", {
      projectId,
      label: "Enter Numbers",
      spec: enterNumbersSpec,
      params: { numbers: [3, 1, 2] },
    })) as { blockId: string };

    expect(await blockData(client, projectId, blockId)).toMatchObject({ numbers: [3, 1, 2] });

    const exported = (await call(client, "get_block_params", { projectId, blockId })) as {
      kind?: string;
      params: unknown;
    };
    expect(exported.params).toEqual({ numbers: [3, 1, 2] });
    expect(exported.kind).toContain("test-enter-numbers.kind@");

    const numbers = await call(client, "get_block_params", {
      projectId,
      blockId,
      transform: "params.numbers",
    });
    expect(numbers).toEqual([3, 1, 2]);
  });
});

test("add_block without params keeps the default state", { timeout: 60_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const projectId = await newProject(client, "Params: default");

    const { blockId } = (await call(client, "add_block", {
      projectId,
      label: "Enter Numbers",
      spec: enterNumbersSpec,
    })) as { blockId: string };

    expect(await blockData(client, projectId, blockId)).toMatchObject({ numbers: [] });
  });
});

test("params reference an upstream block by its real id", { timeout: 60_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const projectId = await newProject(client, "Params: real id");

    const { blockId: numbersId } = (await call(client, "add_block", {
      projectId,
      label: "Enter Numbers",
      spec: enterNumbersSpec,
      params: { numbers: [1, 2] },
    })) as { blockId: string };

    const reference = { __isRef: true, blockId: numbersId, name: "numbers" };
    const { blockId: sumId } = (await call(client, "add_block", {
      projectId,
      label: "Sum Numbers",
      spec: sumNumbersSpec,
      params: { sources: [reference] },
    })) as { blockId: string };

    expect(await blockData(client, projectId, sumId)).toEqual({ sources: [reference] });
  });
});

test("blockIds points copied params at blocks of this project", { timeout: 60_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const projectId = await newProject(client, "Params: block ids");

    const { blockId: numbersId } = (await call(client, "add_block", {
      projectId,
      label: "Enter Numbers",
      spec: enterNumbersSpec,
      params: { numbers: [1, 2] },
    })) as { blockId: string };

    const { blockId: sumId } = (await call(client, "add_block", {
      projectId,
      label: "Sum Numbers",
      spec: sumNumbersSpec,
      params: { sources: [{ __isRef: true, blockId: "numbers-entry", name: "numbers" }] },
      blockIds: { "numbers-entry": numbersId },
    })) as { blockId: string };

    expect(await blockData(client, projectId, sumId)).toEqual({
      sources: [{ __isRef: true, blockId: numbersId, name: "numbers" }],
    });
  });
});

test("params read from one block recreate it in another", { timeout: 60_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const projectId = await newProject(client, "Params: round trip");

    const { blockId: sourceId } = (await call(client, "add_block", {
      projectId,
      label: "Source",
      spec: enterNumbersSpec,
    })) as { blockId: string };
    await call(client, "set_block_data", {
      projectId,
      blockId: sourceId,
      data: { numbers: [5, 4], labels: [], description: "" },
    });

    const { params } = (await call(client, "get_block_params", {
      projectId,
      blockId: sourceId,
    })) as { params: Record<string, unknown> };

    const { blockId: copyId } = (await call(client, "add_block", {
      projectId,
      label: "Copy",
      spec: enterNumbersSpec,
      params,
    })) as { blockId: string };

    expect(await blockData(client, projectId, copyId)).toMatchObject({ numbers: [5, 4] });
  });
});

test("params the kind rejects create nothing", { timeout: 60_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const projectId = await newProject(client, "Params: rejected");

    const error = expectToolError(
      await client.callTool({
        name: "add_block",
        arguments: {
          projectId,
          label: "Enter Numbers",
          spec: enterNumbersSpec,
          params: { numbers: "not numbers" },
        },
      }),
    );

    expect(error).toContain("'numbers' must be an array of numbers");
    expect(error).toContain("Nothing was created");
    expect(await blockIdsOf(client, projectId)).toEqual([]);
  });
});

test("before places the new block ahead of an existing one", { timeout: 60_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const projectId = await newProject(client, "Params: before");

    const { blockId: firstId } = (await call(client, "add_block", {
      projectId,
      label: "First",
      spec: enterNumbersSpec,
    })) as { blockId: string };
    const { blockId: secondId } = (await call(client, "add_block", {
      projectId,
      label: "Second",
      spec: enterNumbersSpec,
      before: firstId,
    })) as { blockId: string };

    expect(await blockIdsOf(client, projectId)).toEqual([secondId, firstId]);
  });
});

test(
  "get_block_contract returns the kind.d.ts of a dev block's kind",
  { timeout: 60_000 },
  async () => {
    await withMcpServer(async ({ client }) => {
      const contract = (await call(client, "get_block_contract", { spec: enterNumbersSpec })) as {
        kind: string;
        source: string;
        declaration: string;
      };

      expect(contract.kind).toContain("test-enter-numbers.kind@");
      expect(contract.source).toBe("kind.d.ts");
      expect(contract.declaration.split("\n")[0]).toBe("// @platforma-kind-declaration v1");
      expect(contract.declaration).toContain("type BlockParams = {\n  numbers?: number[];\n};");
      expect(contract.declaration).toContain('"@platforma-sdk/block-kind"');
    });
  },
);

test(
  "set_block_params writes what the params change and keeps the rest of the data",
  { timeout: 60_000 },
  async () => {
    await withMcpServer(async ({ client }) => {
      const projectId = await newProject(client, "Params: set");

      const { blockId } = (await call(client, "add_block", {
        projectId,
        label: "Enter Numbers",
        spec: enterNumbersSpec,
        params: { numbers: [3, 1, 2] },
      })) as { blockId: string };
      // `labels` and `description` are data the kind's params do not describe.
      await call(client, "set_block_data", {
        projectId,
        blockId,
        data: { numbers: [3, 1, 2], labels: ["kept"], description: "kept too" },
      });

      const written = (await call(client, "set_block_params", {
        projectId,
        blockId,
        params: { numbers: [7, 8] },
      })) as Record<string, unknown>;
      expect(written).toMatchObject({ ok: true });
      expect(written).not.toHaveProperty("changes");
      expect(await blockData(client, projectId, blockId)).toEqual({
        numbers: [7, 8],
        labels: ["kept"],
        description: "kept too",
      });

      await call(client, "set_block_params", {
        projectId,
        blockId,
        update: "({ numbers: [...params.numbers, 9] })",
      });
      const { params } = (await call(client, "get_block_params", { projectId, blockId })) as {
        params: unknown;
      };
      expect(params).toEqual({ numbers: [7, 8, 9] });

      const same = (await call(client, "set_block_params", {
        projectId,
        blockId,
        params: { numbers: [7, 8, 9] },
        wait: false,
      })) as Record<string, unknown>;
      expect(same).toMatchObject({ ok: true, unchanged: true });
    });
  },
);

// Sum Numbers declares `applyParams`, so the block puts the params onto its data itself; Enter
// Numbers above goes through the server's merge.
test(
  "set_block_params lets a block that declares applyParams put the params onto its data",
  { timeout: 60_000 },
  async () => {
    await withMcpServer(async ({ client }) => {
      const projectId = await newProject(client, "Params: applyParams");

      const numbersIds: string[] = [];
      for (const numbers of [[1, 2], [3]]) {
        const { blockId } = (await call(client, "add_block", {
          projectId,
          label: "Enter Numbers",
          spec: enterNumbersSpec,
          params: { numbers },
        })) as { blockId: string };
        numbersIds.push(blockId);
      }
      const [first, second] = numbersIds.map((id) => ({
        __isRef: true,
        blockId: id,
        name: "numbers",
      }));

      const { blockId } = (await call(client, "add_block", {
        projectId,
        label: "Sum Numbers",
        spec: sumNumbersSpec,
        params: { sources: [first] },
      })) as { blockId: string };
      expect(await blockData(client, projectId, blockId)).toEqual({ sources: [first] });

      // `note` is data the kind's params do not describe; the block's applyParams keeps it.
      await call(client, "set_block_data", {
        projectId,
        blockId,
        data: { sources: [first], note: "kept" },
        wait: false,
      });

      const written = (await call(client, "set_block_params", {
        projectId,
        blockId,
        params: { sources: [second] },
      })) as Record<string, unknown>;
      expect(written).toMatchObject({ ok: true });
      expect(await blockData(client, projectId, blockId)).toEqual({
        sources: [second],
        note: "kept",
      });

      // The readable reference spelling is expanded before the block sees the params.
      await call(client, "set_block_params", {
        projectId,
        blockId,
        update: `({ sources: [...params.sources, { block: "${numbersIds[0]}", name: "numbers" }] })`,
        wait: false,
      });
      const { params } = (await call(client, "get_block_params", { projectId, blockId })) as {
        params: unknown;
      };
      expect(params).toEqual({ sources: [second, first] });
      expect(await blockData(client, projectId, blockId)).toMatchObject({ note: "kept" });

      const same = (await call(client, "set_block_params", {
        projectId,
        blockId,
        params: { sources: [second, first] },
        wait: false,
      })) as Record<string, unknown>;
      expect(same).toMatchObject({ ok: true, unchanged: true });
    });
  },
);

// Reads the central block registry: the kind resolves to a published block, whose kind files are
// read from the registry. This version was published before kinds carried a declaration.
test(
  "get_block_contract points to the kind.d.ts of a published kind",
  { timeout: 60_000 },
  async () => {
    await withMcpServer(async ({ client }) => {
      const kind = "@platforma-open/milaboratories.samples-and-data.kind@1.2.0";
      const contract = (await call(client, "get_block_contract", {
        spec: { type: "kind", kind },
      })) as { kind: string; declarationUrl: string; notes: string[] };

      expect(contract.kind).toBe(kind);
      expect(contract.declarationUrl).toMatch(
        /\/kinds\/milaboratories\/samples-and-data\/1\.2\.0\/kind\.d\.ts$/,
      );
      expect(contract).not.toHaveProperty("declaration");
      expect(contract.notes.join(" ")).toContain("One comes with the next release of the block.");

      const error = expectToolError(
        await client.callTool({
          name: "get_block_contract",
          arguments: {
            spec: { type: "kind", kind: "@platforma-open/milaboratories.no-such-block.kind@1.0.0" },
          },
        }),
      );
      expect(error).toContain("was not resolved to a block");
    });
  },
);

test("set_block_params refuses params the kind rejects", { timeout: 60_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const projectId = await newProject(client, "Params: set rejected");

    const { blockId } = (await call(client, "add_block", {
      projectId,
      label: "Enter Numbers",
      spec: enterNumbersSpec,
      params: { numbers: [1] },
    })) as { blockId: string };

    const error = expectToolError(
      await client.callTool({
        name: "set_block_params",
        arguments: { projectId, blockId, params: { numbers: "not numbers" } },
      }),
    );
    expect(error).toContain("'numbers' must be an array of numbers");
    expect(error).toContain("Nothing was changed");
    expect(await blockData(client, projectId, blockId)).toMatchObject({ numbers: [1] });
  });
});
