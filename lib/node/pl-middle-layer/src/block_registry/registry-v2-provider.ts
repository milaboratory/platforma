import { folderReaderByUrl, RegistryV2Reader } from "@platforma-sdk/block-tools";
import { LRUCache } from "lru-cache";
import type { Dispatcher } from "undici";

/**
 * The most registry readers kept. Registry URLs can come from agents (the MCP server's
 * `registryUrl`), so the readers are kept in an LRU: the configured registries, read often, stay;
 * one evicted is only its caches lost, and a new reader is made on its next use.
 */
const MAX_REGISTRY_READERS = 16;

export class V2RegistryProvider {
  private readonly registries = new LRUCache<string, RegistryV2Reader>({
    max: MAX_REGISTRY_READERS,
  });

  constructor(private readonly http: Dispatcher) {}

  public getRegistry(url: string): RegistryV2Reader {
    const fromCache = this.registries.get(url);
    if (fromCache) return fromCache;
    const newRegistry = new RegistryV2Reader(folderReaderByUrl(url, this.http));
    this.registries.set(url, newRegistry);
    return newRegistry;
  }
}
