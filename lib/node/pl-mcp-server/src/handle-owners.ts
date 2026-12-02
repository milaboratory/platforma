import type {
  LocalBlobHandle,
  PFrameHandle,
  PTableHandle,
  ProjectId,
  RemoteBlobHandle,
} from "@milaboratories/pl-model-common";
import { parseBlobHandle } from "./tools/files";

/** A PFrame or PTable handle; the text alone does not tell which. */
export type TableHandle = PFrameHandle | PTableHandle;

/** A blob handle of a block output: a file the block made, which `read_file` reads. */
export type BlobHandle = LocalBlobHandle | RemoteBlobHandle;

/** A handle whose owners are kept: a PFrame, a PTable or a blob of a block's outputs. */
export type OwnedHandle = TableHandle | BlobHandle;

/** A PFrame or PTable handle: 64 lowercase hex digits. */
const HANDLE = /^[0-9a-f]{64}$/;

/** Whether `handle` is a blob handle (`blob+local://`, `blob+remote://`), not a table one. */
export function isBlobHandle(handle: OwnedHandle): handle is BlobHandle {
  return handle.startsWith("blob+");
}

/**
 * The strings in `value` that look like PFrame, PTable or blob handles, found in arrays and
 * objects at any depth.
 */
export function handlesIn(value: unknown): Set<OwnedHandle> {
  const found = new Set<OwnedHandle>();
  const visit = (v: unknown): void => {
    if (typeof v === "string") {
      if (HANDLE.test(v)) found.add(asTableHandle(v));
      else {
        const blob = parseBlobHandle(v);
        if (blob !== undefined) found.add(blob.handle);
      }
      return;
    }
    if (typeof v !== "object" || v === null || ArrayBuffer.isView(v)) return;
    for (const nested of Array.isArray(v) ? v : Object.values(v)) visit(nested);
  };
  visit(value);
  return found;
}

/**
 * The projects whose block outputs carried each PFrame, PTable or blob handle.
 *
 * A handle is a hash of what the table holds, so two projects can return the same one: a handle
 * keeps every project that returned it. At most `maxHandles` handles are kept; the one used least
 * recently is forgotten first, and recording or looking a handle up counts as using it.
 */
export class HandleOwners {
  /** Handle to its owners, most recent last. The map's order is the order of use, oldest first. */
  private readonly owners = new Map<OwnedHandle, ProjectId[]>();

  constructor(private readonly maxHandles: number) {}

  /** How many handles are kept. */
  get size(): number {
    return this.owners.size;
  }

  /** Records `projectId` as the most recent owner of every handle in `handles`. */
  record(projectId: ProjectId, handles: Iterable<OwnedHandle>): void {
    for (const handle of handles) {
      const owners = (this.owners.get(handle) ?? []).filter((id) => id !== projectId);
      owners.push(projectId);
      this.touch(handle, owners);
    }
    for (const handle of this.owners.keys()) {
      if (this.owners.size <= this.maxHandles) break;
      this.owners.delete(handle);
    }
  }

  /**
   * The project to hold for a read of `handle`, among the ids `listed` returns (the projects that
   * exist): an owner `isLoaded` says is loaded, else, for a table handle, the most recent owner.
   * A blob handle gets a loaded owner only: a project loaded for the read would not have computed
   * the block's outputs, so it would not keep the block's file, and loading it would cost a load
   * for nothing. Owners not listed are forgotten. `undefined` for a handle not kept, or one with
   * no owner left to hold.
   */
  async ownerToRead(
    handle: OwnedHandle,
    listed: () => Promise<readonly ProjectId[]>,
    isLoaded: (projectId: ProjectId) => boolean,
  ): Promise<ProjectId | undefined> {
    const owners = this.owners.get(handle);
    if (owners === undefined) return undefined;
    this.touch(handle, owners);
    const projects = await listed();
    const alive: ProjectId[] = [];
    for (const owner of owners.toReversed()) {
      const project = projects.find((id) => id === owner);
      if (project === undefined) this.forget(handle, owner);
      else alive.push(project);
    }
    const loaded = alive.find(isLoaded);
    return loaded !== undefined || isBlobHandle(handle) ? loaded : alive[0];
  }

  /** Removes `projectId` from the owners of `handle`; a handle left with none is forgotten. */
  forget(handle: OwnedHandle, projectId: ProjectId): void {
    const owners = this.owners.get(handle);
    if (owners === undefined) return;
    const left = owners.filter((id) => id !== projectId);
    if (left.length === 0) this.owners.delete(handle);
    else this.owners.set(handle, left);
  }

  clear(): void {
    this.owners.clear();
  }

  /**
   * Runs `fn`, a read of `handle`, holding an owner of the handle that is loaded now (with `hold`),
   * so the project cannot be let go under the read. When no owner is loaded, `fn` runs holding
   * nothing: a project that is not loaded has no live handles, and loading it would not bring the
   * handle back, so the driver's answer (a stale handle) is the one to give, without the cost of a
   * load. `fn` is told the owner held, `undefined` when none is.
   */
  async withLoadedOwner<T>(
    handle: OwnedHandle,
    projects: {
      listed: () => Promise<readonly ProjectId[]>;
      isLoaded: (projectId: ProjectId) => boolean;
      hold: (projectId: ProjectId, fn: () => Promise<T>) => Promise<T>;
    },
    fn: (owner: ProjectId | undefined) => Promise<T>,
  ): Promise<T> {
    const owner = await this.ownerToRead(handle, projects.listed, projects.isLoaded);
    if (owner === undefined || !projects.isLoaded(owner)) return await fn(undefined);
    return await projects.hold(owner, () => fn(owner));
  }

  /** Moves the handle to the most recently used end. */
  private touch(handle: OwnedHandle, owners: ProjectId[]): void {
    this.owners.delete(handle);
    this.owners.set(handle, owners);
  }
}

/** Brands a string that matched {@link HANDLE} as a PFrame or PTable handle. */
function asTableHandle(handle: string): TableHandle {
  return handle as TableHandle;
}
