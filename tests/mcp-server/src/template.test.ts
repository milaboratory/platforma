import * as fs from "node:fs/promises";
import * as os from "node:os";
import path from "node:path";
import { parseProjectTemplateV1Yaml } from "@milaboratories/pl-middle-layer";
import type { Client } from "@modelcontextprotocol/client";
import { expect, test } from "vitest";
import { expectToolError, parseResult } from "./tool-call";
import { withMcpServer } from "./with-mcp";

const blocksFolder = path.resolve(import.meta.dirname, "..", "..", "..", "etc", "blocks");
const enterNumbersSpec = {
  type: "dev-v2",
  folder: path.resolve(blocksFolder, "enter-numbers", "block"),
};
const sumNumbersSpec = {
  type: "dev-v2",
  folder: path.resolve(blocksFolder, "sum-numbers", "block"),
};
const downloadFileSpec = {
  type: "dev-v2",
  folder: path.resolve(blocksFolder, "download-file", "block"),
};

type Exported = {
  path: string;
  bytes: number;
  hasMore: boolean;
  fileHandles: {
    blockId: string;
    paramsPath: string;
    handle: string;
    localPath?: string;
    storage?: string;
    storagePath?: string;
  }[];
};

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<unknown> {
  return parseResult(await client.callTool({ name, arguments: args }));
}

async function addBlock(
  client: Client,
  projectId: string,
  label: string,
  spec: unknown,
  params?: unknown,
): Promise<string> {
  const { blockId } = (await call(client, "add_block", { projectId, label, spec, params })) as {
    blockId: string;
  };
  return blockId;
}

test(
  "export_project_template writes the file the app's import reads, with its file handles",
  { timeout: 120_000 },
  async () => {
    // Real path: the handle names the file as given, and the temp folder may be a symlink.
    const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mcp-template-it-")));
    try {
      const file = path.join(dir, "input.txt");
      await fs.writeFile(file, "42\n");
      await withMcpServer(async ({ client }) => {
        const { projectId } = (await call(client, "create_project", {
          label: "Template: export",
        })) as { projectId: string };

        const numbersId = await addBlock(client, projectId, "Enter Numbers", enterNumbersSpec, {
          numbers: [3, 1, 2],
        });
        const reference = { __isRef: true, blockId: numbersId, name: "numbers" };
        const sumId = await addBlock(client, projectId, "Sum Numbers", sumNumbersSpec, {
          sources: [reference],
        });
        const downloadId = await addBlock(client, projectId, "Download File", downloadFileSpec);
        const { handles } = (await call(client, "get_file_handles", { paths: [file] })) as {
          handles: { handle: string }[];
        };
        const handle = handles[0].handle;
        await call(client, "set_block_data", {
          projectId,
          blockId: downloadId,
          update: `({ ...data, inputHandle: ${JSON.stringify(handle)} })`,
          wait: false,
        });

        const savePath = path.join(dir, "project.yaml");
        const exported = (await call(client, "export_project_template", {
          projectId,
          savePath,
        })) as Exported;
        expect(exported.path).toBe(savePath);
        expect(exported.hasMore).toBe(false);
        const yaml = await fs.readFile(savePath, "utf8");
        expect(exported.bytes).toBe(Buffer.byteLength(yaml, "utf8"));

        // The file is what the app's own import parses, and lists the blocks in project order.
        const parsed = parseProjectTemplateV1Yaml(yaml);
        if (!parsed.ok) throw new Error(`The exported template does not parse: ${parsed.error}`);
        const { blocks } = parsed.document;
        expect(blocks.map((b) => b.id)).toEqual([numbersId, sumId, downloadId]);
        expect(blocks[0].kind).toContain("test-enter-numbers.kind@");
        expect(blocks[0].params).toEqual({ numbers: [3, 1, 2] });
        expect(blocks[1].params).toEqual({ sources: [reference] });
        expect(blocks[2].params).toEqual({ inputHandle: handle });

        expect(exported.fileHandles).toEqual([
          { blockId: downloadId, paramsPath: "inputHandle", handle, localPath: file },
        ]);
      });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  },
);

test("export_project_template of an unknown project is refused", { timeout: 60_000 }, async () => {
  await withMcpServer(async ({ client }) => {
    const refused = expectToolError(
      await client.callTool({
        name: "export_project_template",
        arguments: { projectId: "no-such-project" },
      }),
    );
    expect(refused).toContain("not found");
  });
});
