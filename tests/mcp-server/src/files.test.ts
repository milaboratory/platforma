import { randomBytes } from "node:crypto";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { asProjectHolder, type MiddleLayer, type ProjectId } from "@milaboratories/pl-middle-layer";
import type { Client } from "@modelcontextprotocol/client";
import { expect, test, vi } from "vitest";
import { expectToolError, parseResult } from "./tool-call";
import { type LoggedLine, withMcpServer } from "./with-mcp";

const uploadFileBlock = {
  type: "dev-v2",
  folder: path.resolve(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "etc",
    "blocks",
    "upload-file",
    "block",
  ),
};

const downloadFileBlock = {
  type: "dev-v2",
  folder: path.resolve(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "etc",
    "blocks",
    "download-file",
    "block",
  ),
};

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<any> {
  return parseResult(await client.callTool({ name, arguments: args }));
}

/** A temp folder for one test, removed after it. */
async function withTempFolder(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-files-it-"));
  try {
    await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** A project with one upload-file block. */
async function uploadFileProject(client: Client, label: string) {
  const { projectId } = await call(client, "create_project", { label });
  const { blockId } = await call(client, "add_block", {
    projectId,
    label: "Upload File",
    spec: uploadFileBlock,
  });
  return { projectId, blockId };
}

/** Sets the `mtime` of a file one minute later: its handles stop checking out. */
async function touchLater(file: string) {
  const later = new Date(Date.now() + 60_000);
  await fs.utimes(file, later, later);
}

test(
  "a file reaches a block through list_files, get_file_handles and set_block_data, with no UI",
  { timeout: 180_000 },
  async () => {
    await withTempFolder(async (dir) => {
      const file = path.join(dir, "answer.txt");
      await fs.writeFile(file, "42\n".repeat(1000));
      await fs.writeFile(path.join(dir, "other.csv"), "a,b\n");
      await withMcpServer(async ({ client, ml }) => {
        // Find it: the storages, then the folder, with a regexp.
        const { storages } = await call(client, "list_files", {});
        expect(storages.some((s: { kind: string }) => s.kind === "local")).toBe(true);
        const listing = await call(client, "list_files", { path: dir, pattern: "\\.txt$" });
        expect(listing).toMatchObject({ total: 1, hasMore: false });
        expect(listing.entries).toEqual([
          { name: "answer.txt", type: "file", path: file, size: 3000 },
        ]);

        // Its handle, and a read through it.
        const { handles } = await call(client, "get_file_handles", { paths: [file] });
        expect(handles).toHaveLength(1);
        const handle: string = handles[0].handle;
        expect(handle.startsWith("upload://upload/")).toBe(true);
        const head = await call(client, "read_file", { handle, length: 6 });
        expect(head).toMatchObject({
          source: "upload",
          size: 3000,
          text: "42\n42\n",
          nextOffset: 6,
        });
        const past = await call(client, "read_file", { path: file, offset: 2999, length: 100 });
        expect(past).toMatchObject({ bytesRead: 1, eof: true, text: "\n" });

        // Into the block, run, and wait for the upload.
        const { projectId, blockId } = await uploadFileProject(client, "Files");
        const written = await call(client, "set_block_data", {
          projectId,
          blockId,
          update: `({ ...data, inputHandle: ${JSON.stringify(handle)} })`,
        });
        expect(written.ok).toBe(true);
        await call(client, "run_block", { projectId, blockId });
        const done = await call(client, "await_block_done", {
          projectId,
          blockId,
          timeout: 150_000,
          waitForImports: true,
        });
        expect(done.status).toBe("Done");
        expect(done.imports).toMatchObject({ total: 1, done: 1, inProgress: 0, notStarted: 0 });
        expect(done.imports.bytesTotal).toBe(3000);

        // The block's output blob reads back the file.
        const outputs = await call(client, "get_block_outputs", {
          projectId,
          blockId,
          keys: ["handle"],
        });
        expect(outputs.outputs.handle).toMatchObject({ done: true, isUpload: true });

        // A new handle of a file changed since is refused; the stored one is not checked again.
        const other = path.join(dir, "other.csv");
        const [{ handle: otherHandle }] = (
          await call(client, "get_file_handles", { paths: [other] })
        ).handles;
        await touchLater(other);
        const refused = expectToolError(
          await client.callTool({
            name: "set_block_data",
            arguments: {
              projectId,
              blockId,
              update: `({ ...data, inputHandle: ${JSON.stringify(otherHandle)} })`,
            },
          }),
        );
        expect(refused).toMatch(/inputHandle: File has changed since the handle was created/);
        await touchLater(file);
        const kept = await call(client, "set_block_data", {
          projectId,
          blockId,
          update: "({ ...data, note: 'stored handle, changed file' })",
          wait: false,
        });
        expect(kept.ok).toBe(true);

        // Only this server held the project along the way: nothing opened it in a window.
        expect(ml.projectHolders(projectId).every((h) => h.startsWith("mcp:"))).toBe(true);
        await call(client, "delete_project", { projectId });
      });
    });
  },
);

/** The log lines of one kind about one project. */
function projectLines(log: LoggedLine[], kind: string, projectId: string): string[] {
  return log
    .map((l) => l.text)
    .filter((t) => t.startsWith(`${kind} `) && t.includes(`project=${projectId}`));
}

test(
  "an upload started by an agent finishes with no further calls: the hold is kept while it runs (Q-002)",
  { timeout: 300_000 },
  async () => {
    await withTempFolder(async (dir) => {
      const file = path.join(dir, "large.bin");
      await fs.writeFile(file, randomBytes(64 * 1024 * 1024));
      await withMcpServer(
        async ({ client, ml, log, serverUrl }) => {
          const { projectId, blockId } = await uploadFileProject(client, "Unattended upload");
          const { handles } = await call(client, "get_file_handles", { paths: [file] });
          await call(client, "set_block_data", {
            projectId,
            blockId,
            update: `({ ...data, inputHandle: ${JSON.stringify(handles[0].handle)} })`,
          });
          await call(client, "run_block", { projectId, blockId });
          const callsBefore = log.filter((l) => l.text.startsWith("mcp-call ")).length;

          // The agent goes away: no more calls, its connection closed.
          await client.close();

          // The server lets the project go only once nothing is left to upload.
          const deadline = Date.now() + 240_000;
          while (projectLines(log, "mcp-project-release", projectId).length === 0) {
            if (Date.now() > deadline) throw new Error("The project was never released");
            await new Promise((r) => setTimeout(r, 500));
          }
          const keeps = projectLines(log, "mcp-project-keep", projectId);
          const release = projectLines(log, "mcp-project-release", projectId)[0];
          expect(release).toContain("reason=idle");
          expect(keeps.length).toBeGreaterThan(0);
          expect(keeps[0]).toMatch(/reason=imports pending=1/);
          const texts = log.map((l) => l.text);
          expect(texts.indexOf(keeps[keeps.length - 1])).toBeLessThan(texts.indexOf(release));
          expect(log.filter((l) => l.text.startsWith("mcp-call ")).length).toBe(callsBefore);
          // Released: nobody holds the project, so it is unloaded.
          expect(ml.projectHolders(projectId)).toEqual([]);
          expect(ml.isProjectOpened(projectId)).toBe(false);
          console.info(
            `Q-002: ${keeps.length} keep line(s) before the release:\n${keeps.join("\n")}\n${release}`,
          );

          // Back again: the upload is complete and the block done.
          const { Client: McpClient, StreamableHTTPClientTransport } =
            await import("@modelcontextprotocol/client");
          const again = new McpClient(
            { name: "test-client-again", version: "1.0.0" },
            { versionNegotiation: { mode: { pin: "2026-07-28" } } },
          );
          await again.connect(new StreamableHTTPClientTransport(new URL(serverUrl)));
          try {
            const state = await call(again, "get_block_state", { projectId, blockId });
            // Read after the reload: the progress of a finished upload carries no byte counts.
            expect(state.imports).toMatchObject({ total: 1, done: 1 });
            const overview = await call(again, "get_project_overview", { projectId });
            expect(overview.blocks[0].calculationStatus).toBe("Done");
            await call(again, "delete_project", { projectId });
          } finally {
            await again.close();
          }
        },
        // Short, so that the test sees the idle time end while the upload runs.
        { projectIdleReleaseMs: 5_000 },
      );
    });
  },
);

/** The upload progress in a block's outputs: the first `ImportProgress` found in them. */
function uploadProgressIn(v: unknown): { done: boolean; bytesTotal?: number } | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  if ("done" in v && "isUpload" in v && typeof v.done === "boolean" && v.isUpload === true) {
    const status = "status" in v ? v.status : undefined;
    const bytes =
      typeof status === "object" && status !== null && "bytesTotal" in status
        ? status.bytesTotal
        : undefined;
    return { done: v.done, bytesTotal: typeof bytes === "number" ? bytes : undefined };
  }
  for (const inner of Object.values(v)) {
    const found = uploadProgressIn(inner);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** What {@link watchUpload} saw at one change of the block's upload. */
type UploadSeen = {
  done: boolean;
  /** The size of the upload, as the upload of this middle layer reports it. */
  bytesTotal?: number;
  /** Read before the state: the project had a holder of the server then. */
  heldByServer: boolean;
  /** Read before the state: release lines of the project logged by then. */
  releasesBefore: number;
};

/**
 * Follows the upload of a block on the middle layer, with no MCP call (a call would restart the
 * server's idle time), until it is done or `signal` aborts. Holders and log are read before each
 * state: a state still uploading then proves the upload was not done at the time they were read.
 */
async function watchUpload(
  ml: MiddleLayer,
  projectId: ProjectId,
  blockId: string,
  log: LoggedLine[],
  signal: AbortSignal,
): Promise<UploadSeen[]> {
  const seen: UploadSeen[] = [];
  try {
    const state = ml.getOpenedProject(projectId).getBlockState(blockId);
    while (!signal.aborted) {
      const heldByServer = ml.projectHolders(projectId).some((h) => h.startsWith("mcp:"));
      const releasesBefore = projectLines(log, "mcp-project-release", projectId).length;
      const full = await state.getFullValue();
      const progress = uploadProgressIn(full.value.outputs);
      if (progress !== undefined) {
        seen.push({ ...progress, heldByServer, releasesBefore });
        if (progress.done) break;
      }
      await state.awaitChange(signal, full.uTag);
    }
  } catch {
    // Aborted by the test, or the project was unloaded under the watch: what was seen is the
    // answer, and the test checks that it ends with the upload done.
  }
  return seen;
}

test(
  "closing the tab does not end an upload the agent started: the server keeps the project",
  { timeout: 300_000 },
  async () => {
    await withTempFolder(async (dir) => {
      const size = 128 * 1024 * 1024;
      const file = path.join(dir, "large.bin");
      await fs.writeFile(file, randomBytes(size));
      await withMcpServer(
        async ({ client, ml, log }) => {
          const { projectId, blockId } = await uploadFileProject(client, "Upload, tab closed");
          // The user has the project open in a tab of the application.
          const desktop = asProjectHolder("desktop");
          const tab = await ml.acquireProject(projectId, desktop);
          let tabOpen = true;
          const stopWatch = new AbortController();
          let watch: Promise<UploadSeen[]> | undefined;
          try {
            try {
              const { handles } = await call(client, "get_file_handles", { paths: [file] });
              await call(client, "set_block_data", {
                projectId,
                blockId,
                update: `({ ...data, inputHandle: ${JSON.stringify(handles[0].handle)} })`,
              });
              await call(client, "run_block", { projectId, blockId });

              // The upload has begun and is not over when the tab closes.
              const deadline = Date.now() + 60_000;
              let imports = (await call(client, "get_block_state", { projectId, blockId })).imports;
              while (imports?.total !== 1) {
                if (Date.now() > deadline) throw new Error("The upload never showed up");
                await new Promise((r) => setTimeout(r, 200));
                imports = (await call(client, "get_block_state", { projectId, blockId })).imports;
              }
              expect(imports.done).toBe(0);
              expect(ml.projectHolders(projectId)).toContain(desktop);
              watch = watchUpload(ml, projectId, blockId, log, stopWatch.signal);
              await tab.release();
              tabOpen = false;
            } finally {
              if (tabOpen) await tab.release();
            }

            // The tab is gone; the server's own hold keeps the project loaded.
            const holders = ml.projectHolders(projectId);
            expect(holders).not.toContain(desktop);
            expect(holders.some((h) => h.startsWith("mcp:"))).toBe(true);
            expect(ml.isProjectOpened(projectId)).toBe(true);

            // The agent makes no calls, until the idle time is over once: the server either keeps
            // the project for the upload, or, when the upload is already done, releases it.
            const quietUntil = Date.now() + 60_000;
            const idleEnded = () =>
              log
                .map((l) => l.text)
                .find(
                  (t) =>
                    (t.startsWith("mcp-project-keep ") || t.startsWith("mcp-project-release ")) &&
                    t.includes(`project=${projectId}`),
                );
            let first = idleEnded();
            while (first === undefined) {
              if (Date.now() > quietUntil) throw new Error("The idle time never ended");
              await new Promise((r) => setTimeout(r, 100));
              first = idleEnded();
            }
            // Kept: the idle time ended while the upload ran, and the server still holds the
            // project. Released: the upload was over before the idle time, so the release is for
            // idleness and the watch saw the upload end first.
            const kept = first.startsWith("mcp-project-keep ");
            const idleOutcome = kept
              ? {
                  line: /reason=\S+ pending=\d+/.exec(first)?.[0],
                  held: ml.projectHolders(projectId).some((h) => h.startsWith("mcp:")),
                }
              : { line: /reason=\S+/.exec(first)?.[0], uploadDone: (await watch)?.at(-1)?.done };
            expect(idleOutcome).toEqual(
              kept
                ? { line: "reason=imports pending=1", held: true }
                : { line: "reason=idle", uploadDone: true },
            );

            // The upload finishes, and the block with it.
            const done = await call(client, "await_block_done", {
              projectId,
              blockId,
              timeout: 150_000,
              waitForImports: true,
            });
            expect(done.status).toBe("Done");
            expect(done.imports).toMatchObject({ total: 1, done: 1, inProgress: 0, notStarted: 0 });

            // While the upload ran, the server held the project and never released it, and the
            // upload of the whole file finished. (Seen by the watch: a project loaded again after a
            // release reports a finished upload without its size.) Done by now, so the watch ends at once; bounded, so that a watch that missed the end
            // fails the check below instead of the test's time.
            setTimeout(() => stopWatch.abort(), 30_000).unref();
            const seen = (await watch) ?? [];
            console.info(
              `Closed tab: the idle time ended with ${kept ? "a keep" : "a release"}; the watch saw ${seen.length} upload state(s)`,
            );
            expect(seen.length).toBeGreaterThan(0);
            expect(seen.at(-1)).toMatchObject({ done: true, bytesTotal: size });
            for (const s of seen.filter((s) => !s.done)) {
              expect(s.heldByServer).toBe(true);
              expect(s.releasesBefore).toBe(0);
            }
            await call(client, "delete_project", { projectId });
          } finally {
            stopWatch.abort();
            await watch;
          }
        },
        // Short, so that the idle time can end while the upload runs.
        { projectIdleReleaseMs: 500 },
      );
    });
  },
);

test(
  "a block's output blob is read with read_file, and each read holds the block's project",
  { timeout: 240_000 },
  async () => {
    const IDLE_MS = 5_000;
    const content = "line of the block's file\n".repeat(200);
    await withTempFolder(async (dir) => {
      const file = path.join(dir, "made-by-block.txt");
      await fs.writeFile(file, content);
      await withMcpServer(
        async ({ client, ml }) => {
          const { projectId } = await call(client, "create_project", { label: "Output blob" });
          const { blockId } = await call(client, "add_block", {
            projectId,
            label: "Download File",
            spec: downloadFileBlock,
          });
          const { handles } = await call(client, "get_file_handles", { paths: [file] });
          await call(client, "set_block_data", {
            projectId,
            blockId,
            update: `({ ...data, inputHandle: ${JSON.stringify(handles[0].handle)} })`,
          });
          await call(client, "run_block", { projectId, blockId });
          const done = await call(client, "await_block_done", {
            projectId,
            blockId,
            timeout: 150_000,
            waitForImports: true,
          });
          expect(done.status).toBe("Done");

          // The outputs give the handles, and record the project as their owner.
          const { outputs } = await call(client, "get_block_outputs", {
            projectId,
            blockId,
            keys: ["downloadedBlobContent", "onDemandBlobContent"],
          });
          const local: string = outputs.downloadedBlobContent.handle;
          const remote: string = outputs.onDemandBlobContent.handle;
          expect(local.startsWith("blob+local://")).toBe(true);
          expect(remote.startsWith("blob+remote://")).toBe(true);

          // Paged reads of the block's file, each a call on its project: the idle time restarts.
          await sleep(IDLE_MS * 0.6);
          const first = await call(client, "read_file", { handle: local, length: 100 });
          expect(first).toMatchObject({ source: "blob", size: content.length, nextOffset: 100 });
          expect(first.text).toBe(content.slice(0, 100));
          await sleep(IDLE_MS * 0.6);
          const next = await call(client, "read_file", { handle: remote, offset: 100, length: 50 });
          expect(next.text).toBe(content.slice(100, 150));
          await sleep(IDLE_MS * 0.6);
          // Without the reads, the project would have been let go by now.
          expect(ml.isProjectOpened(projectId)).toBe(true);

          // Let go once idle: a read of a blob does not load the project again, it would not
          // bring the block's file back.
          await vi.waitFor(() => expect(ml.isProjectOpened(projectId)).toBe(false), {
            timeout: IDLE_MS * 2,
            interval: 100,
          });
          await client.callTool({ name: "read_file", arguments: { handle: remote, length: 10 } });
          expect(ml.isProjectOpened(projectId)).toBe(false);

          await call(client, "delete_project", { projectId });
        },
        { projectIdleReleaseMs: IDLE_MS },
      );
    });
  },
);
