import { describe, expect, test } from "vitest";
import type { ProjectId } from "@milaboratories/pl-model-common";
import type { BlobHandle, TableHandle } from "./handle-owners";
import { HandleOwners, handlesIn } from "./handle-owners";

const H1 = "1".repeat(64) as TableHandle;
const H2 = "2".repeat(64) as TableHandle;
const H3 = "3".repeat(64) as TableHandle;
const LOCAL_BLOB = "blob+local://download/some/file#signature" as BlobHandle;
const REMOTE_BLOB = "blob+remote://download/PlBlob/1/42/sig/10#signature" as BlobHandle;
const A = "A" as ProjectId;
const B = "B" as ProjectId;

/** The projects that exist, for {@link HandleOwners.ownerToRead}. */
function listed(...ids: ProjectId[]): () => Promise<readonly ProjectId[]> {
  return async () => ids;
}

/** Loaded: the given projects. */
function loaded(...ids: ProjectId[]): (id: ProjectId) => boolean {
  return (id) => ids.includes(id);
}

const nothingLoaded = loaded();

describe("handlesIn", () => {
  test("finds handles at any depth and nothing else", () => {
    expect(
      handlesIn({
        table: { ok: true, value: H1 },
        nested: [{ frame: H2 }, `${H3} with text around`, H1.slice(1), H1.toUpperCase()],
        bytes: new Uint8Array(64),
        count: 3,
        none: null,
      }),
    ).toEqual(new Set([H1, H2]));
  });
});

describe("handlesIn, for the blobs of outputs", () => {
  test("finds local and remote blob handles beside table ones", () => {
    expect(
      handlesIn({
        report: { ok: true, value: { handle: LOCAL_BLOB, size: 9 } },
        files: { ok: true, value: [REMOTE_BLOB, "blob+local://no-signature"] },
        table: { ok: true, value: H1 },
      }),
    ).toEqual(new Set([LOCAL_BLOB, REMOTE_BLOB, H1]));
  });
});

describe("HandleOwners", () => {
  test("a blob handle is read holding a loaded owner only", async () => {
    const owners = new HandleOwners(10);
    owners.record(A, handlesIn({ out: { ok: true, value: { handle: LOCAL_BLOB, size: 1 } } }));
    owners.record(B, [LOCAL_BLOB]);

    expect(await owners.ownerToRead(LOCAL_BLOB, listed(A, B), loaded(A))).toBe("A");
    expect(await owners.ownerToRead(LOCAL_BLOB, listed(A, B), loaded(A, B))).toBe("B");
    // No owner loaded: loading one would not bring the block's file back, so none is held.
    expect(await owners.ownerToRead(LOCAL_BLOB, listed(A, B), nothingLoaded)).toBeUndefined();
    // The owners are still kept for a later read.
    expect(owners.size).toBe(1);
    expect(await owners.ownerToRead(LOCAL_BLOB, listed(A, B), loaded(A))).toBe("A");
  });

  test("a handle returned by two projects keeps both, and reads prefer a loaded one", async () => {
    const owners = new HandleOwners(10);
    owners.record(A, [H1]);
    owners.record(B, [H1]);

    // Nothing loaded: the most recent owner.
    expect(await owners.ownerToRead(H1, listed(A, B), nothingLoaded)).toBe("B");
    // A loaded owner wins over a more recent one that is not loaded.
    expect(await owners.ownerToRead(H1, listed(A, B), loaded(A))).toBe("A");
    // A sighting in A again does not take the handle from B; it makes A the most recent.
    owners.record(A, [H1]);
    expect(await owners.ownerToRead(H1, listed(A, B), nothingLoaded)).toBe("A");
    expect(await owners.ownerToRead(H1, listed(A, B), loaded(B))).toBe("B");
  });

  test("a deleted owner is skipped and forgotten; the other keeps the handle", async () => {
    const owners = new HandleOwners(10);
    owners.record(A, [H1]);
    owners.record(B, [H1]);

    // B was deleted: A is read.
    expect(await owners.ownerToRead(H1, listed(A), nothingLoaded)).toBe("A");
    // B is gone for good, even if a project list showed it again.
    expect(await owners.ownerToRead(H1, listed(A, B), nothingLoaded)).toBe("A");

    // Every owner deleted: no owner, and the handle is forgotten.
    expect(await owners.ownerToRead(H1, listed(), nothingLoaded)).toBeUndefined();
    expect(owners.size).toBe(0);
  });

  test("a handle not kept has no owner and does not list projects", async () => {
    const owners = new HandleOwners(10);
    let listings = 0;
    const owner = await owners.ownerToRead(
      H1,
      async () => {
        listings++;
        return [A];
      },
      nothingLoaded,
    );
    expect(owner).toBeUndefined();
    expect(listings).toBe(0);
  });

  test("the least recently used handle is forgotten first, and a read counts as a use", async () => {
    const owners = new HandleOwners(2);
    owners.record(A, [H1]);
    owners.record(A, [H2]);
    // Reading H1 makes H2 the least recently used.
    expect(await owners.ownerToRead(H1, listed(A), nothingLoaded)).toBe("A");
    owners.record(A, [H3]);

    expect(owners.size).toBe(2);
    expect(await owners.ownerToRead(H1, listed(A), nothingLoaded)).toBe("A");
    expect(await owners.ownerToRead(H3, listed(A), nothingLoaded)).toBe("A");
    // Evicted: no owner, so the read goes to the driver with no project held.
    expect(await owners.ownerToRead(H2, listed(A), nothingLoaded)).toBeUndefined();
  });

  test("recording a handle again counts as a use", async () => {
    const owners = new HandleOwners(2);
    owners.record(A, [H1]);
    owners.record(A, [H2]);
    owners.record(B, [H1]);
    owners.record(A, [H3]);

    expect(await owners.ownerToRead(H1, listed(A, B), nothingLoaded)).toBe("B");
    expect(await owners.ownerToRead(H2, listed(A, B), nothingLoaded)).toBeUndefined();
  });

  test("clear forgets every handle", async () => {
    const owners = new HandleOwners(10);
    owners.record(A, [H1, H2]);
    owners.clear();
    expect(owners.size).toBe(0);
    expect(await owners.ownerToRead(H1, listed(A), nothingLoaded)).toBeUndefined();
  });
});

describe("withLoadedOwner", () => {
  /** Reads `handle` with `loadedIds` loaded; says which project was held, if any. */
  async function read(owners: HandleOwners, handle: TableHandle, ...loadedIds: ProjectId[]) {
    const held: ProjectId[] = [];
    const answer = await owners.withLoadedOwner(
      handle,
      {
        listed: listed(A, B),
        isLoaded: loaded(...loadedIds),
        hold: async (id, fn) => {
          held.push(id);
          return await fn();
        },
      },
      async (owner) => `read holding ${owner ?? "nothing"}`,
    );
    return { answer, held };
  }

  test("holds a loaded owner while the handle is read, and tells the read which", async () => {
    const owners = new HandleOwners(10);
    owners.record(A, [H1]);
    owners.record(B, [H1]);
    expect(await read(owners, H1, A)).toEqual({ answer: "read holding A", held: ["A"] });
  });

  test("loads no project for a handle whose owners are not loaded: the read goes on unheld", async () => {
    const owners = new HandleOwners(10);
    owners.record(A, [H1]);
    expect(await read(owners, H1)).toEqual({ answer: "read holding nothing", held: [] });
    expect(await read(owners, H2, A)).toEqual({ answer: "read holding nothing", held: [] });
  });
});
