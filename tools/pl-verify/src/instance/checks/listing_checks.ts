import type { InstanceCheck } from "../instance_check";
import { errorText, failed, passed, skipped, warned } from "../check_result";

/** grpcMessageLimitBytes is the largest message the client takes, the default of gRPC. */
export const grpcMessageLimitBytes = 4 * 1024 * 1024;

/** listItemOverheadBytes is the size of an item of a listing beside its names: tags, size and time. */
const listItemOverheadBytes = 48;

/**
 * listingSizeCheck (INS-USR-06): the root listing of each data library stays under the 4 MiB message
 * limit of the client. The backend sends a folder of a data library in one message, without pages, so
 * a folder with many files cannot be opened in the Desktop App. Warning above half of the limit. The
 * size is estimated from the names: each item carries its name, its full name and its folder, which
 * together are about twice the full name.
 */
export const listingSizeCheck: InstanceCheck = {
  id: "INS-USR-06",
  needs: "session",
  retryOnFail: true,
  async run(ctx) {
    const { lsDriver } = await ctx.storageDrivers();
    const libraries = (await lsDriver.getStorageList()).filter((storage) =>
      storage.handle.startsWith("remote://"),
    );
    if (libraries.length === 0) return skipped("the verification account sees no data library");

    const tooLarge: string[] = [];
    const large: string[] = [];
    const sizes: string[] = [];
    for (const library of libraries) {
      try {
        const listing = await lsDriver.listFiles(library.handle, library.initialFullPath);
        const bytes = listing.entries.reduce(
          (sum, entry) => sum + 2 * Buffer.byteLength(entry.fullPath) + listItemOverheadBytes,
          0,
        );
        const summary = `${library.name}: ${listing.entries.length} items, about ${formatMiB(bytes)}`;
        sizes.push(summary);
        if (bytes > grpcMessageLimitBytes) tooLarge.push(summary);
        else if (bytes > grpcMessageLimitBytes / 2) large.push(summary);
      } catch (e: unknown) {
        const text = errorText(e);
        if (/RESOURCE_EXHAUSTED|larger than max/i.test(text)) {
          tooLarge.push(`${library.name}: ${text}`);
          continue;
        }
        return failed(`the data library ${library.name} cannot be listed: ${text}`);
      }
    }

    const next =
      "split the folder into subfolders: the Desktop App takes at most 4 MiB in one listing";
    if (tooLarge.length > 0) {
      return failed(`a listing is over the 4 MiB limit: ${tooLarge.join("; ")}`, next);
    }
    if (large.length > 0) {
      return warned(`a listing is over half of the 4 MiB limit: ${large.join("; ")}`, next);
    }
    return passed(`the listings are under the 4 MiB limit: ${sizes.join("; ")}`);
  },
};

/**
 * dataLibrariesCheck (INS-STO-02): every data library is usable. The verification account lists the
 * root of each data library it sees, as the Desktop App does when a user opens it.
 */
export const dataLibrariesCheck: InstanceCheck = {
  id: "INS-STO-02",
  needs: "session",
  retryOnFail: true,
  async run(ctx) {
    const { lsDriver } = await ctx.storageDrivers();
    const libraries = (await lsDriver.getStorageList()).filter((storage) =>
      storage.handle.startsWith("remote://"),
    );
    if (libraries.length === 0) return skipped("the verification account sees no data library");

    const unusable: string[] = [];
    for (const library of libraries) {
      try {
        await lsDriver.listFiles(library.handle, library.initialFullPath);
      } catch (e: unknown) {
        unusable.push(`${library.name} (${errorText(e)})`);
      }
    }
    if (unusable.length > 0) {
      return failed(
        `data libraries that cannot be listed: ${unusable.join("; ")}`,
        "check the settings and the secrets of these data libraries, then restart the backend",
      );
    }
    return passed(`${libraries.length} data libraries can be listed`);
  },
};

function formatMiB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}
