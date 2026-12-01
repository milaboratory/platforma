import type {
  BlockPackId,
  BlockPackIdNoVersion,
  BlockPackMetaEmbeddedBytes,
  BlockPackMetaManifest,
  UpdateSuggestions,
  SingleBlockPackOverview,
  BlockPackOverviewNoRegistryId,
  BlockPackFromRegistryV2,
} from "@milaboratories/pl-model-middle-layer";
import {
  blockPackIdNoVersionEquals,
  BlockPackManifest,
  AnyChannel,
} from "@milaboratories/pl-model-middle-layer";
import type { BlockKindReference } from "@milaboratories/pl-model-common";
import { parseKindRef } from "@milaboratories/pl-model-common";
import type { FolderReader } from "../../io";
import { isFileNotFound } from "../../io";
import canonicalize from "canonicalize";
import {
  GlobalOverviewFileName,
  MainPrefix,
  ManifestFileName,
  ManifestSuffix,
  packageContentPrefixInsideV2,
  parseGlobalOverviewReg,
} from "./schema_public";
import { KindsPrefix, KindOverview, KindOverviewFileName, npmNameToKindPath } from "./schema_kinds";
import { resolveKind as resolveKindOverview, KindResolutionError } from "./kind_resolver";
import type { BlockComponentsAbsoluteUrl } from "../model";
import { blockComponentsManifestToAbsoluteUrl, embedBlockPackMetaBytes } from "../model";
import { LRUCache } from "lru-cache";
import * as semver from "semver";
import { calculateSha256 } from "../../util";
import { retry, Retry2TimesWithDelay } from "@milaboratories/ts-helpers";
import { util } from "@platforma-sdk/package-builder-lib";

export type RegistryV2ReaderOps = {
  /** Number of milliseconds to cache retrieved block list for */
  cacheBlockListFor: number;
  /** Number of milliseconds to keep cached retrieved block list for, if new requests returns error */
  keepStaleBlockListFor: number;
  /**
   * Number of milliseconds a kind file found absent is taken as absent. A file present is cached
   * for as long as the cache keeps it (kind versions are immutable), but an absent one can still
   * appear: a publish in progress uploads the files of a version one by one.
   */
  cacheAbsentKindFileFor: number;
};

const DefaultRegistryV2ReaderOps: RegistryV2ReaderOps = {
  cacheBlockListFor: 45e3, // 45 seconds
  keepStaleBlockListFor: 300e3, // 5 minutes
  cacheAbsentKindFileFor: 600e3, // 10 minutes
};

/** @param availableVersions must be reverse sorted (from highest version to lowest) */
export function inferUpdateSuggestions(currentVersion: string, availableVersions: string[]) {
  const nextMinor = semver.inc(currentVersion, "minor")!;
  const nextMajor = semver.inc(currentVersion, "major")!;

  // first found = the highest (given the search criteria)

  const suggestions: UpdateSuggestions<string> = [];

  const patch = availableVersions.find(
    (v) => semver.gt(v, currentVersion) && semver.lt(v, nextMinor),
  );
  const minor = availableVersions.find((v) => semver.gte(v, nextMinor) && semver.lt(v, nextMajor));
  const major = availableVersions.find((v) => semver.gte(v, nextMajor));

  if (patch) suggestions.push({ type: "patch", update: patch });
  if (minor) suggestions.push({ type: "minor", update: minor });
  if (major) suggestions.push({ type: "major", update: major });

  return suggestions;
}

/**
 * A registry file could not be read for a reason other than its absence: the network, the
 * server, or content that does not parse. The message carries the cause's text.
 */
export class RegistryReadError extends Error {
  name = "RegistryReadError";
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function isAbortError(e: unknown): boolean {
  return e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError");
}

/** Whether a failed registry read is worth another try: not an absent file, not an abort. */
function isRetriableRead(e: unknown, signal: AbortSignal | undefined): boolean {
  return !isFileNotFound(e) && !isAbortError(e) && signal?.aborted !== true;
}

/**
 * Waits for `work` until `signal` aborts; then rejects with the signal's reason. `work` itself
 * goes on: it may be shared with other callers.
 */
async function untilAborted<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) return await work;
  signal.throwIfAborted();
  let rejectWait: (reason: unknown) => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    rejectWait = reject;
  });
  const onAbort = () => rejectWait(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  // The caller may stop waiting; a failure of the shared work is then nobody's to handle here.
  work.catch(() => {});
  try {
    return await Promise.race([work, aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

/** Bytes of a kind file, or `undefined` when the kind version has no such file. */
type KindFileEntry = { bytes: Buffer | undefined };

/**
 * `{org}/{name}/{version}/{fileName}` under `kinds/` for an exact kind reference.
 *
 * @throws when `ref` is not an exact version or `fileName` is not a plain file name
 */
function kindFilePath(ref: BlockKindReference, fileName: string): string {
  if (fileName.length === 0 || fileName.includes("/") || fileName.startsWith("."))
    throw new Error(`Not a kind file name: ${fileName}`);
  const { name, version } = parseKindRef(ref);
  if (semver.valid(version) === null)
    throw new Error(`A kind file is read for an exact version, got ${ref}`);
  const { org, name: kindName } = npmNameToKindPath(name);
  return `${org}/${kindName}/${version}/${fileName}`;
}

export class RegistryV2Reader {
  private readonly v2RootFolderReader: FolderReader;
  /** Rooted at `kinds/`, a sibling of `v2/` — the kind projection tree. */
  private readonly kindsRootFolderReader: FolderReader;
  private readonly ops: RegistryV2ReaderOps;

  constructor(
    private readonly registryReader: FolderReader,
    ops?: Partial<RegistryV2ReaderOps>,
  ) {
    this.v2RootFolderReader = registryReader.relativeReader(MainPrefix);
    this.kindsRootFolderReader = registryReader.relativeReader(KindsPrefix);
    this.ops = { ...DefaultRegistryV2ReaderOps, ...ops };
  }

  /**
   * Embeds meta infromation relative to registry root.
   * Meta information that looks like:
   *
   * */
  private readonly embeddedGlobalMetaCache = new LRUCache<
    string,
    BlockPackMetaEmbeddedBytes,
    { meta: BlockPackMetaManifest; relativeTo?: BlockPackId }
  >({
    max: 500,
    fetchMethod: async (_key, _staleValue, options) =>
      await retry(async () => {
        const contentReader =
          options.context.relativeTo !== undefined
            ? this.v2RootFolderReader
                .relativeReader(packageContentPrefixInsideV2(options.context.relativeTo))
                .getContentReader()
            : this.v2RootFolderReader.getContentReader();
        return await embedBlockPackMetaBytes(options.context.meta, contentReader);
      }, Retry2TimesWithDelay),
  });

  private async embedMetaContent(
    id: BlockPackId,
    sha256: string,
    absolutePath: boolean,
    meta: BlockPackMetaManifest,
  ): Promise<BlockPackMetaEmbeddedBytes> {
    return await this.embeddedGlobalMetaCache.forceFetch(
      canonicalize({ id, sha256, absolutePath })!,
      { context: { meta, relativeTo: absolutePath ? undefined : id } },
    );
  }

  private listCacheTimestamp: number = 0;
  private listCache: BlockPackOverviewNoRegistryId[] | undefined = undefined;

  public async listBlockPacks(options?: {
    signal?: AbortSignal;
  }): Promise<BlockPackOverviewNoRegistryId[]> {
    if (
      this.listCache !== undefined &&
      Date.now() - this.listCacheTimestamp <= this.ops.cacheBlockListFor
    )
      return this.listCache;
    try {
      return await retry(async () => {
        // const rootContentReader = this.v2RootFolderReader.getContentReader();
        const globalOverview = parseGlobalOverviewReg(
          JSON.parse(
            Buffer.from(
              await this.v2RootFolderReader.readFile(GlobalOverviewFileName, {
                signal: options?.signal,
              }),
            ).toString(),
          ),
        );

        const result = await Promise.all(
          globalOverview.packages.map(async (p) => {
            const byChannelEntries = await Promise.all(
              Object.entries(p.latestByChannel).map(async ([channel, data]) => [
                channel,
                {
                  id: data.description.id,
                  meta: await this.embedMetaContent(
                    data.description.id,
                    data.manifestSha256,
                    true,
                    data.description.meta,
                  ),
                  featureFlags: data.description.featureFlags,
                  spec: {
                    type: "from-registry-v2",
                    id: data.description.id,
                    registryUrl: this.registryReader.rootUrl.toString(),
                    channel,
                  },
                },
              ]),
            );
            return {
              id: p.id,
              latestByChannel: Object.fromEntries(
                byChannelEntries,
              ) as BlockPackOverviewNoRegistryId["latestByChannel"],
              allVersions: p.allVersionsWithChannels,
            } satisfies BlockPackOverviewNoRegistryId;
          }),
        );

        this.listCache = result;
        this.listCacheTimestamp = Date.now();

        return result;
      }, Retry2TimesWithDelay);
    } catch (e: unknown) {
      if (
        this.listCache !== undefined &&
        Date.now() - this.listCacheTimestamp <= this.ops.keepStaleBlockListFor
      )
        return this.listCache;
      throw e;
    }
  }

  public async getLatestOverview(
    id: BlockPackIdNoVersion,
    channel: string,
  ): Promise<SingleBlockPackOverview | undefined> {
    const overview = (await this.listBlockPacks()).find((e) =>
      blockPackIdNoVersionEquals(id, e.id),
    );
    if (overview === undefined) return undefined;
    return overview.latestByChannel[channel];
  }

  public async getUpdateSuggestions(
    id: BlockPackId,
    channel: string,
  ): Promise<UpdateSuggestions<string> | undefined> {
    const overview = (await this.listBlockPacks()).find((e) =>
      blockPackIdNoVersionEquals(id, e.id),
    );
    if (overview === undefined) return undefined;

    const versionCandidates = overview.allVersions
      .filter((v) => channel === AnyChannel || v.channels.indexOf(channel) >= 0)
      .map((v) => v.version);

    // versions are sorted
    versionCandidates.reverse(); // changing sorting order to opposite

    return inferUpdateSuggestions(id.version, versionCandidates);
  }

  public async getSpecificOverview(
    id: BlockPackId,
    channel: string,
  ): Promise<SingleBlockPackOverview> {
    return await retry(async () => {
      const manifestContent = await this.v2RootFolderReader.readFile(
        packageContentPrefixInsideV2(id) + ManifestSuffix,
      );
      const overview = BlockPackManifest.parse(JSON.parse(Buffer.from(manifestContent).toString()));
      return {
        id: id,
        meta: await this.embedMetaContent(
          id,
          await calculateSha256(manifestContent),
          false,
          overview.description.meta,
        ),
        spec: {
          type: "from-registry-v2",
          id,
          registryUrl: this.registryReader.rootUrl.toString(),
          channel,
        },
      };
    }, Retry2TimesWithDelay);
  }

  private readonly componentsCache = new LRUCache<string, BlockComponentsAbsoluteUrl, BlockPackId>({
    max: 500,
    fetchMethod: async (_key, _staleValue, { context: id }) =>
      await retry(async () => {
        const packageFolderReader = this.v2RootFolderReader.relativeReader(
          packageContentPrefixInsideV2(id),
        );
        const manifest = BlockPackManifest.parse(
          JSON.parse(Buffer.from(await packageFolderReader.readFile(ManifestFileName)).toString()),
        );
        return blockComponentsManifestToAbsoluteUrl(
          manifest.description.components,
          packageFolderReader.rootUrl.toString(),
        );
      }, Retry2TimesWithDelay),
  });

  public async getComponents(id: BlockPackId): Promise<BlockComponentsAbsoluteUrl> {
    return await this.componentsCache.forceFetch(canonicalize(id)!, { context: id });
  }

  /**
   * Read the kind projection at `kinds/{org}/{name}/overview.json` for a kind
   * npm package name. Single, no-LIST read against the `kinds/` sibling tree
   * (rooted separately from `v2/`). Returns `undefined` when the overview is
   * absent — a kind with zero implementing blocks has no overview by design.
   *
   * Client-side selector→version resolution is left to the §6 resolution
   * concern; this method only fetches and parses.
   *
   * @throws RegistryReadError when the overview is there but cannot be read or parsed, so an
   * outage is not reported as a missing kind.
   */
  public async getKindOverview(
    kindNpmName: string,
    options?: { signal?: AbortSignal },
  ): Promise<KindOverview | undefined> {
    const { org, name } = npmNameToKindPath(kindNpmName);
    const relPath = `${org}/${name}/${KindOverviewFileName}`;
    const signal = options?.signal;
    try {
      // Only the read is retried: content that does not parse would not parse again.
      const bytes = await retry(
        async () => await this.kindsRootFolderReader.readFile(relPath, { signal }),
        Retry2TimesWithDelay,
        (e) => isRetriableRead(e, signal),
      );
      return KindOverview.parse(JSON.parse(Buffer.from(bytes).toString()));
    } catch (e: unknown) {
      if (isFileNotFound(e)) return undefined;
      if (isAbortError(e) || signal?.aborted === true) throw e;
      throw new RegistryReadError(
        `Reading the overview of kind ${kindNpmName} from the registry failed: ${errorText(e)}`,
        { cause: e },
      );
    }
  }

  /**
   * Kind files by `{name}@{version}/{file}`. Versions are immutable, so a file read is kept; its
   * absence is kept for {@link RegistryV2ReaderOps.cacheAbsentKindFileFor} only, since a
   * publish can add a file. A fetch is shared by every caller waiting for it, so it takes no
   * caller's signal: each caller stops waiting on its own ({@link readKindFile}).
   */
  private readonly kindFileCache = new LRUCache<string, KindFileEntry, { path: string }>({
    max: 200,
    maxSize: 32 * 1024 * 1024,
    sizeCalculation: (entry) => Math.max(1, entry.bytes?.length ?? 0),
    fetchMethod: async (_key, _stale, { context: { path }, signal, options }) => {
      try {
        return {
          bytes: await retry(
            async () => await this.kindsRootFolderReader.readFile(path, { signal }),
            Retry2TimesWithDelay,
            (e) => isRetriableRead(e, signal),
          ),
        };
      } catch (e: unknown) {
        if (isFileNotFound(e)) {
          options.ttl = this.ops.cacheAbsentKindFileFor;
          return { bytes: undefined };
        }
        throw new RegistryReadError(`Reading ${path} from the registry failed: ${errorText(e)}`, {
          cause: e,
        });
      }
    },
  });

  /**
   * Reads one file of a published kind version, `kinds/{org}/{name}/{version}/{fileName}`, such
   * as `kind.d.ts`. Returns `undefined` when the version has no such file.
   *
   * `options.signal` stops this caller's wait, not the read, which other callers may share.
   *
   * @param ref an exact kind reference, `{name}@{version}`
   * @throws RegistryReadError when the file cannot be read for another reason
   */
  public async readKindFile(
    ref: BlockKindReference,
    fileName: string,
    options?: { signal?: AbortSignal },
  ): Promise<Buffer | undefined> {
    const path = kindFilePath(ref, fileName);
    options?.signal?.throwIfAborted();
    const entry = await untilAborted(
      this.kindFileCache.forceFetch(path, { context: { path } }),
      options?.signal,
    );
    return entry.bytes;
  }

  /**
   * The URL of one file of a published kind version, as {@link readKindFile} reads it, without
   * credentials or query.
   *
   * @param ref an exact kind reference, `{name}@{version}`
   */
  public kindFileUrl(ref: BlockKindReference, fileName: string): string {
    return util.redactUrl(new URL(kindFilePath(ref, fileName), this.kindsRootFolderReader.rootUrl));
  }

  /**
   * The homepage a published block names in its meta (`url`), `undefined` when it names none.
   * Reads the block's manifest on every call.
   */
  public async getBlockHomepage(id: BlockPackId): Promise<string | undefined> {
    return await retry(async () => {
      const manifestContent = await this.v2RootFolderReader.readFile(
        packageContentPrefixInsideV2(id) + ManifestSuffix,
      );
      return BlockPackManifest.parse(JSON.parse(Buffer.from(manifestContent).toString()))
        .description.meta.url;
    }, Retry2TimesWithDelay);
  }

  /**
   * Resolve a kind reference (`{name}@{selector}`) to a concrete implementing
   * block, returning the **byte-identical** `from-registry-v2` spec shape that
   * {@link getSpecificOverview} emits — so the resolved block flows through the
   * unchanged add-block / `getComponents` / `prepareBlockPack` path.
   *
   * One projection read ({@link getKindOverview}) + client-side semver
   * ({@link resolveKindOverview}); kind and its implementing blocks share this
   * one registry, so no cross-registry intersection is needed. Throws a typed
   * {@link KindResolutionError} on any failure (absent projection or no
   * satisfying version/implementation) — the caller maps it to a spec error.
   */
  public async resolveKind(
    ref: BlockKindReference,
    { allowUnstable }: { allowUnstable: boolean },
    options?: { signal?: AbortSignal },
  ): Promise<BlockPackFromRegistryV2> {
    const { name, version } = parseKindRef(ref);
    const overview = await this.getKindOverview(name, options);
    if (overview === undefined) throw new KindResolutionError("no-matching-kind-version", ref);

    const r = resolveKindOverview(overview, version, { allowUnstable });
    if (!r.ok) throw new KindResolutionError(r.reason, ref);

    return {
      type: "from-registry-v2",
      id: r.blockId,
      registryUrl: this.registryReader.rootUrl.toString(),
      channel: r.channel,
    };
  }
}
