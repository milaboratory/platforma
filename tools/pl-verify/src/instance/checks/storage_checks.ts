import { Pl } from "@milaboratories/pl-client";
import { ImportFileHandleUploadData, isUpload, uploadBlob } from "@milaboratories/pl-drivers";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buffer } from "node:stream/consumers";
import type { InstanceCheck } from "../instance_check";
import { errorText, failed, passed, failedFrom } from "../check_result";
import {
  awaitTemplateOutput,
  outputText,
  releaseTemplateOutputs,
  renderVerifyTemplate,
} from "./template_runner";

/** uploadParallelParts is how many parts of INS-STO-03 upload at once. */
export const uploadParallelParts = 10;

/** minUploadPartBytes is the smallest part the backend gives an upload (5 MiB, the floor of S3). */
const minUploadPartBytes = 5 * 1024 * 1024;

/**
 * uploadFileBytes is the size of the file of INS-STO-03: one smallest part for each parallel part, so
 * the upload has at least uploadParallelParts parts. A larger part size of the storage gives fewer.
 */
export const uploadFileBytes = uploadParallelParts * minUploadPartBytes;

/** rangeReadBytes is the size of the range read of INS-STO-03. */
const rangeReadBytes = 4096;

/**
 * signedUploadDownloadCheck (INS-STO-03): upload a file in parallel parts, download it back with
 * the signed link, compare the hash, and read one range of exactly the asked bytes.
 */
export const signedUploadDownloadCheck: InstanceCheck = {
  id: "INS-STO-03",
  needs: "session",
  retry: "transient",
  async run(ctx, signal) {
    const client = await ctx.client();
    const { lsDriver, uploadClient, downloadClient } = await ctx.storageDrivers();

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pl-verify-"));
    try {
      const content = randomBytes(uploadFileBytes);
      const filePath = path.join(dir, "upload.bin");
      await fs.writeFile(filePath, content);
      const expectedHash = createHash("sha256").update(content).digest("hex");

      const handle = await lsDriver.getLocalFileHandle(filePath);
      const rendered = await renderVerifyTemplate(
        client,
        "check_network.download_blob",
        (tx) => ({ file: tx.createValue(Pl.JsonObject, JSON.stringify(handle)) }),
        ["progress", "file"],
      );
      try {
        const progress = await awaitTemplateOutput(client, rendered.outputs.progress, signal);
        if (!isUpload(progress)) {
          return failed(
            `the backend did not ask for an upload: got ${progress.type.name}`,
            "read the backend log for the import of the file",
          );
        }
        const uploadData = ImportFileHandleUploadData.parse(JSON.parse(outputText(progress)));
        try {
          await uploadBlob(ctx.logger, uploadClient, progress, uploadData, () => signal.aborted, {
            nPartsWithThisUploadSpeed: 0,
            nPartsToIncreaseUpload: uploadParallelParts,
            currentSpeed: uploadParallelParts,
            maxSpeed: uploadParallelParts,
          });
        } catch (e: unknown) {
          return failedFrom(
            e,
            `the upload to the storage failed: ${errorText(e)}`,
            "allow uploads from this machine to the storage of the backend " +
              "(bucket policy, proxy, CORS), then run verify instance again",
          );
        }

        const fileInfo = await awaitTemplateOutput(client, rendered.outputs.file, signal);
        let downloaded: Buffer;
        try {
          downloaded = await downloadClient.withBlobContent(
            fileInfo,
            undefined,
            { signal },
            async (stream) => await buffer(stream),
          );
        } catch (e: unknown) {
          return failedFrom(
            e,
            `the signed download link does not open from this machine: ${errorText(e)}`,
            "allow downloads from the storage to the networks of the users, " +
              "then run verify instance again",
          );
        }
        const gotHash = createHash("sha256").update(downloaded).digest("hex");
        if (gotHash !== expectedHash) {
          return failed(
            `the downloaded file differs from the uploaded one ` +
              `(${downloaded.length} of ${content.length} bytes, hash ${gotHash})`,
            "check the proxy between this machine and the storage: it changes the content",
          );
        }

        const from = Math.floor(uploadFileBytes / 3);
        const range = { from, to: from + rangeReadBytes };
        const ranged = await downloadClient.withBlobContent(
          fileInfo,
          undefined,
          { range, signal },
          async (stream) => await buffer(stream),
        );
        if (!ranged.equals(content.subarray(range.from, range.to))) {
          return failed(
            `a range read of bytes ${range.from} to ${range.to} returned ${ranged.length} ` +
              `bytes that differ from the asked bytes`,
            "the storage or the proxy does not support range reads; enable them",
          );
        }

        return passed(
          `uploaded ${uploadFileBytes / 1024 / 1024} MiB, downloaded it with the signed link, ` +
            `the hash matches, and a range read returned the exact bytes`,
        );
      } finally {
        await releaseTemplateOutputs(client, rendered);
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  },
};
