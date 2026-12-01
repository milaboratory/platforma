import type { PFrameHandle, PTableHandle, ProjectId } from "@milaboratories/pl-model-common";

/** A PFrame or PTable handle; the text alone does not tell which. */
export type TableHandle = PFrameHandle | PTableHandle;

/** A PFrame or PTable handle: 64 lowercase hex digits. */
const HANDLE = /^[0-9a-f]{64}$/;

/**
 * The strings in `value` that look like PFrame or PTable handles, found in arrays and objects at
 * any depth.
 */
export function handlesIn(value: unknown): Set<TableHandle> {
  const found = new Set<TableHandle>();
  const visit = (v: unknown): void => {
    if (typeof v === "string") {
      if (HANDLE.test(v)) found.add(asTableHandle(v));
      return;
    }
    if (typeof v !== "object" || v === null || ArrayBuffer.isView(v)) return;
    for (const nested of Array.isArray(v) ? v : Object.values(v)) visit(nested);
  };
  visit(value);
  return found;
}

/**
 * The projects whose block outputs carried each PFrame or PTable handle.
 *
 * A handle is a hash of what the table holds, so two projects can return the same one: a handle
 * keeps every project that returned it. At most `maxHandles` handles are kept; the one used least
 * recently is forgotten first, and recording or looking a handle up counts as using it.
 */
export class HandleOwners {
  /** Handle to its owners, most recent last. The map's order is the order of use, oldest first. */
  private readonly owners = new Map<TableHandle, ProjectId[]>();

  constructor(private readonly maxHandles: number) {}

  /** How many handles are kept. */
  get size(): number {
    return this.owners.size;
  }

  /** Records `projectId` as the most recent owner of every handle in `handles`. */
  record(projectId: ProjectId, handles: Iterable<TableHandle>): void {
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
   * exist): an owner `isLoaded` says is loaded, else the most recent owner. Owners not listed are
   * forgotten. `undefined` for a handle not kept, or one with no owner left.
   */
  async ownerToRead(
    handle: TableHandle,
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
    return alive.find(isLoaded) ?? alive[0];
  }

  /** Removes `projectId` from the owners of `handle`; a handle left with none is forgotten. */
  forget(handle: TableHandle, projectId: ProjectId): void {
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
   * load.
   */
  async withLoadedOwner<T>(
    handle: TableHandle,
    projects: {
      listed: () => Promise<readonly ProjectId[]>;
      isLoaded: (projectId: ProjectId) => boolean;
      hold: (projectId: ProjectId, fn: () => Promise<T>) => Promise<T>;
    },
    fn: () => Promise<T>,
  ): Promise<T> {
    const owner = await this.ownerToRead(handle, projects.listed, projects.isLoaded);
    if (owner === undefined || !projects.isLoaded(owner)) return await fn();
    return await projects.hold(owner, fn);
  }

  /** Moves the handle to the most recently used end. */
  private touch(handle: TableHandle, owners: ProjectId[]): void {
    this.owners.delete(handle);
    this.owners.set(handle, owners);
  }
}

/** Brands a string that matched {@link HANDLE} as a PFrame or PTable handle. */
function asTableHandle(handle: string): TableHandle {
  return handle as TableHandle;
}
