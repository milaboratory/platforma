import {
  asBlockId,
  type BlockId,
  getFileNameFromHandle,
  type ImportFileHandle,
} from "@milaboratories/pl-model-common";
import { isPlainObject } from "@milaboratories/helpers";
import { awaitChangeOrWake, withDeadline } from "./settle";
import { clip } from "./tokens";

/** The most unfinished or failed imports a block view lists one by one. */
export const MAX_IMPORT_ENTRIES = 20;

/** How deep into an output value import progress is looked for. */
const MAX_DEPTH = 8;

/** The most nodes of all outputs of one block walked when looking for import progress. */
const MAX_NODES = 20_000;

/** The most characters of an import's last error an entry carries. */
const IMPORT_ERROR_CHARS = 300;

/** Where one import stands. */
export type ImportState = "done" | "inProgress" | "notStarted" | "failed" | "foreign";

/** One import of a block, found in its outputs. */
export type ImportEntry = {
  /** The output that carries the progress. */
  output: string;
  /** Where in the output's value: `(value)`, `["<key>"]`, `[2][1]`. */
  path: string;
  /** The file name, when the progress is keyed by its import handle. */
  file?: string;
  state: ImportState;
  /** True for a file uploaded from this computer, false for a file indexed in a data library. */
  isUpload: boolean;
  /** From 0 to 1. */
  progress?: number;
  bytesProcessed?: number;
  bytesTotal?: number;
  lastError?: string;
};

/** The imports of a block in numbers, and those that are not done. */
export type ImportsSummary = {
  total: number;
  done: number;
  inProgress: number;
  notStarted: number;
  /** Retrying after an error (`lastError`); an upload that fails for good fails its output. */
  failed?: number;
  /** Uploads that were started on another computer (signature mismatch): never finished here. */
  foreign?: number;
  bytesProcessed: number;
  bytesTotal: number;
  /** Not done, at most {@link MAX_IMPORT_ENTRIES}: failed first, then in progress, then not started. */
  pending?: ImportEntry[];
  /** How many more not-done imports there are past `pending`. */
  morePending?: number;
};

/**
 * Whether `v` is the import progress a block model returns from `getImportProgress()`: an object
 * with boolean `done` and `isUpload` (`ImportProgress` of the SDK).
 */
export function isImportProgress(v: unknown): v is Record<string, unknown> & {
  done: boolean;
  isUpload: boolean;
} {
  return isPlainObject(v) && typeof v.done === "boolean" && typeof v.isUpload === "boolean";
}

const IMPORT_HANDLE_RE = /^(upload:\/\/upload\/|index:\/\/index\/)/;

/** Whether `v` is an import handle (`upload://…` or `index://…`). */
export function isImportHandle(v: unknown): v is ImportFileHandle {
  return typeof v === "string" && IMPORT_HANDLE_RE.test(v);
}

/** The file name an import handle names; `undefined` when it does not parse. */
export function fileNameOfHandle(handle: string): string | undefined {
  if (!isImportHandle(handle)) return undefined;
  try {
    return getFileNameFromHandle(handle);
  } catch {
    return undefined;
  }
}

function stateOf(p: Record<string, unknown>): ImportState {
  if (p.done === true) return "done";
  if (p.isUpload === true && p.isUploadSignMatch === false) return "foreign";
  if (typeof p.lastError === "string" && p.lastError !== "") return "failed";
  const status = isPlainObject(p.status) ? p.status : undefined;
  const progress = typeof status?.progress === "number" ? status.progress : 0;
  const processed = typeof status?.bytesProcessed === "number" ? status.bytesProcessed : 0;
  return progress > 0 || processed > 0 ? "inProgress" : "notStarted";
}

function keyPath(path: string, key: string): string {
  return `${path}[${JSON.stringify(key)}]`;
}

/**
 * Finds every import progress in a block's outputs (output key → `{ok, value}`), in output order,
 * values depth-first. Recognized wherever a model puts it: as the output value, in a record keyed
 * by import handle or any other key, in an array, or as the second item of `[handle, progress]`
 * pairs. Failed outputs are skipped. The walk stops at {@link MAX_DEPTH} and {@link MAX_NODES}.
 */
export function collectImports(outputs: Record<string, unknown> | undefined): ImportEntry[] {
  if (outputs === undefined) return [];
  const found: ImportEntry[] = [];
  let nodes = 0;

  const walk = (output: string, v: unknown, path: string, depth: number, file?: string) => {
    if (++nodes > MAX_NODES || depth > MAX_DEPTH) return;
    if (isImportProgress(v)) {
      const status = isPlainObject(v.status) ? v.status : undefined;
      const entry: ImportEntry = {
        output,
        path: path === "" ? "(value)" : path,
        state: stateOf(v),
        isUpload: v.isUpload,
      };
      if (file !== undefined) entry.file = file;
      if (typeof status?.progress === "number") entry.progress = status.progress;
      if (typeof status?.bytesProcessed === "number") entry.bytesProcessed = status.bytesProcessed;
      if (typeof status?.bytesTotal === "number") entry.bytesTotal = status.bytesTotal;
      if (typeof v.lastError === "string" && v.lastError !== "")
        entry.lastError = clip(v.lastError, IMPORT_ERROR_CHARS);
      found.push(entry);
      return;
    }
    if (Array.isArray(v)) {
      // `[handle, progress]`: the progress is named by the handle's file.
      const pairFile = v.length === 2 && isImportHandle(v[0]) ? fileNameOfHandle(v[0]) : undefined;
      v.forEach((item, i) => walk(output, item, `${path}[${i}]`, depth + 1, pairFile));
      return;
    }
    if (isPlainObject(v)) {
      for (const [key, item] of Object.entries(v))
        walk(output, item, keyPath(path, key), depth + 1, fileNameOfHandle(key));
    }
  };

  for (const [key, out] of Object.entries(outputs)) {
    if (!isPlainObject(out) || out.ok !== true) continue;
    walk(key, out.value, "", 0);
  }
  return found;
}

const PENDING_ORDER: Record<ImportState, number> = {
  failed: 0,
  inProgress: 1,
  notStarted: 2,
  foreign: 3,
  done: 4,
};

/**
 * Sums up a block's imports; `undefined` when it has none. Bytes are summed over the imports
 * whose status gives them.
 */
export function summarizeImports(entries: ImportEntry[]): ImportsSummary | undefined {
  if (entries.length === 0) return undefined;
  const count = (state: ImportState) => entries.filter((e) => e.state === state).length;
  const failed = count("failed");
  const foreign = count("foreign");
  const notDone = entries
    .filter((e) => e.state !== "done")
    .toSorted((a, b) => PENDING_ORDER[a.state] - PENDING_ORDER[b.state]);
  const summary: ImportsSummary = {
    total: entries.length,
    done: count("done"),
    inProgress: count("inProgress"),
    notStarted: count("notStarted"),
    ...(failed > 0 ? { failed } : {}),
    ...(foreign > 0 ? { foreign } : {}),
    bytesProcessed: entries.reduce((s, e) => s + (e.bytesProcessed ?? 0), 0),
    bytesTotal: entries.reduce((s, e) => s + (e.bytesTotal ?? 0), 0),
  };
  if (notDone.length > 0) summary.pending = notDone.slice(0, MAX_IMPORT_ENTRIES);
  if (notDone.length > MAX_IMPORT_ENTRIES)
    summary.morePending = notDone.length - MAX_IMPORT_ENTRIES;
  return summary;
}

/** The imports summary of a block's outputs; `undefined` when they carry no import progress. */
export function importsOf(
  outputs: Record<string, unknown> | undefined,
): ImportsSummary | undefined {
  return summarizeImports(collectImports(outputs));
}

/**
 * How many imports are still to finish here: not done and not foreign (a foreign upload is for
 * another computer to send).
 */
export function unfinishedImports(summary: ImportsSummary | undefined): number {
  if (summary === undefined) return 0;
  return summary.total - summary.done - (summary.foreign ?? 0);
}

/** What {@link pendingUploadsOfProject} reads of a project; a middle-layer `Project` has it. */
export type ImportsProject = {
  overview: { getValue(): Promise<{ blocks: { id: string }[] } | undefined> };
  getBlockState(blockId: BlockId): { getValue(): Promise<{ outputs?: unknown }> };
};

/**
 * The uploads among `entries` that are still to go: files of this computer whose upload is in
 * progress or not started. Not counted: done ones, foreign ones (another computer sends them),
 * failed ones (retrying after an error; they may never succeed) and files of a data library
 * (indexed where they are; the project need not stay loaded for them).
 */
export function uploadsToFinish(entries: readonly ImportEntry[]): ImportEntry[] {
  return entries.filter(
    (e) => e.isUpload && (e.state === "inProgress" || e.state === "notStarted"),
  );
}

/** The uploads of a project still to go ({@link uploadsToFinish}), and how far they got. */
export type PendingUploads = {
  count: number;
  /** Bytes uploaded so far, summed over every upload of the project, done ones included. */
  bytesProcessed: number;
};

/**
 * The uploads still to go of every block of a project (Q-002): a block's pre-run starts uploads
 * as well as its run, so no block is skipped. Reading a block's outputs computes them, so this is
 * meant for the moment a kept hold's idle time is over, not for every call; a block whose state
 * cannot be read counts as having none.
 */
export async function pendingUploadsOfProject(project: ImportsProject): Promise<PendingUploads> {
  const overview = await project.overview.getValue();
  const pending: PendingUploads = { count: 0, bytesProcessed: 0 };
  for (const block of overview?.blocks ?? []) {
    try {
      const state = await project.getBlockState(asBlockId(block.id)).getValue();
      const uploads = collectImports(
        isPlainObject(state.outputs) ? state.outputs : undefined,
      ).filter((e) => e.isUpload);
      pending.count += uploadsToFinish(uploads).length;
      pending.bytesProcessed += uploads.reduce((sum, e) => sum + (e.bytesProcessed ?? 0), 0);
    } catch {
      // a block removed meanwhile, or outputs that fail as a whole: nothing to wait for here
    }
  }
  return pending;
}

/** The block state computable as {@link awaitImportsDone} uses it; a middle-layer `Computable`. */
export type ImportsStateComputable<S extends { outputs?: Record<string, unknown> | undefined }> = {
  getFullValue(): Promise<{ value: S; uTag: string }>;
  awaitChange(abortSignal?: AbortSignal, uTag?: string): Promise<void>;
};

/** How {@link awaitImportsDone} ended. */
export type ImportsWait<S> = {
  /** No import of the block is left to finish here. */
  done: boolean;
  /** The request was cancelled (otherwise an unfinished wait ran out of time). */
  aborted: boolean;
  waitedMs: number;
  state: S;
  imports: ImportsSummary | undefined;
};

/**
 * Waits until no import of a block is left to finish here ({@link unfinishedImports} is 0), or
 * `timeoutMs` runs out, or `signal` fires. Every change of the block state is a look (the state
 * changes as the upload progress does), and so is every 5 s without one ({@link awaitChangeOrWake}),
 * for the progress notifications.
 */
export async function awaitImportsDone<S extends { outputs?: Record<string, unknown> | undefined }>(
  computable: ImportsStateComputable<S>,
  options: {
    timeoutMs: number;
    signal?: AbortSignal;
    onProgress?: (elapsedMs: number, timeoutMs: number) => void;
  },
): Promise<ImportsWait<S>> {
  const start = Date.now();
  return await withDeadline(options.timeoutMs, options.signal, async (signal) => {
    for (;;) {
      const lookStart = Date.now();
      const full = await computable.getFullValue();
      const imports = importsOf(full.value.outputs);
      const ended = (done: boolean): ImportsWait<S> => ({
        done,
        aborted: options.signal?.aborted ?? false,
        waitedMs: Date.now() - start,
        state: full.value,
        imports,
      });
      if (unfinishedImports(imports) === 0) return ended(true);
      if (signal.aborted) return ended(false);
      options.onProgress?.(Date.now() - start, options.timeoutMs);
      await awaitChangeOrWake(computable, full.uTag, signal, lookStart);
    }
  });
}
