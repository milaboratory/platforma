import type { Dispatcher } from "undici";
import { request } from "undici";
import type { RelativeContentReader } from "../v2";
import path from "node:path";
import pathPosix from "node:path/posix";
import fsp from "node:fs/promises";
import { defaultHttpDispatcher } from "@milaboratories/pl-http";
import { util } from "@platforma-sdk/package-builder-lib";

export type ReadFileOptions = { signal?: AbortSignal };

/** Thrown by {@link FolderReader.readFile} over HTTP when the server answers 404. */
export class FileNotFoundError extends Error {
  name = "FileNotFoundError";
}

/**
 * Whether `e` says the file is absent, as opposed to unreadable: HTTP 404 from an HTTP folder,
 * `ENOENT` from a local one.
 */
export function isFileNotFound(e: unknown): boolean {
  return (
    e instanceof FileNotFoundError || (e instanceof Error && "code" in e && e.code === "ENOENT")
  );
}

export interface FolderReader {
  readonly rootUrl: URL;
  relativeReader(relativePath: string): FolderReader;
  readFile(file: string, options?: ReadFileOptions): Promise<Buffer>;
  getContentReader(relativePath?: string): RelativeContentReader;
}

class HttpFolderReader implements FolderReader {
  constructor(
    public readonly rootUrl: URL,
    private readonly httpDispatcher: Dispatcher,
  ) {}

  public async readFile(file: string, options?: ReadFileOptions): Promise<Buffer> {
    const targetUrl = new URL(file, this.rootUrl);
    const response = await request(targetUrl, {
      dispatcher: this.httpDispatcher,
      signal: options?.signal,
    });
    if (response.statusCode < 200 || response.statusCode >= 300) {
      // Release the connection; the error body (S3/GCS XML, an HTML page) is not registry content.
      await response.body.dump();
      const message = `Failed to read ${util.redactUrl(targetUrl)}: HTTP ${response.statusCode}`;
      throw response.statusCode === 404 ? new FileNotFoundError(message) : new Error(message);
    }
    return Buffer.from(await response.body.arrayBuffer());
  }

  public relativeReader(relativePath: string): HttpFolderReader {
    if (!relativePath.endsWith("/")) relativePath = relativePath + "/";
    return new HttpFolderReader(new URL(relativePath, this.rootUrl), this.httpDispatcher);
  }

  public getContentReader(relativePath?: string): RelativeContentReader {
    const reader: HttpFolderReader =
      relativePath !== undefined ? this.relativeReader(relativePath) : this;
    return (path) => reader.readFile(path);
  }
}

class FSFolderReader implements FolderReader {
  constructor(
    public readonly rootUrl: URL,
    private readonly root: string,
  ) {}

  public async readFile(file: string, options?: ReadFileOptions): Promise<Buffer> {
    const targetPath = path.join(this.root, ...file.split(pathPosix.sep));
    return await fsp.readFile(targetPath, { signal: options?.signal });
  }

  public relativeReader(relativePath: string): FSFolderReader {
    if (!relativePath.endsWith("/")) relativePath = relativePath + "/";
    return new FSFolderReader(
      new URL(relativePath, this.rootUrl),
      path.join(this.root, ...relativePath.split(pathPosix.sep)),
    );
  }

  public getContentReader(relativePath?: string): RelativeContentReader {
    const reader: FSFolderReader =
      relativePath !== undefined ? this.relativeReader(relativePath) : this;
    return (path) => reader.readFile(path);
  }
}

function posixToLocalPath(p: string): string {
  return p.split(pathPosix.sep).join(path.sep);
}

function localToPosix(p: string): string {
  return p.split(path.sep).join(pathPosix.sep);
}

export function folderReaderByUrl(address: string, httpDispatcher?: Dispatcher): FolderReader {
  if (!address.endsWith("/")) address = address + "/";
  const url = new URL(address, `file:${localToPosix(path.resolve("."))}/`);
  switch (url.protocol) {
    case "file:": {
      const rootPath = posixToLocalPath(url.pathname);
      return new FSFolderReader(url, rootPath);
    }
    case "https:":
    case "http:":
      return new HttpFolderReader(url, httpDispatcher ?? defaultHttpDispatcher());
    default:
      throw new Error(`Unknown protocol: ${url.protocol}`);
  }
}
