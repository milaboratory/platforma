import type { BlockPackSpecAny, MiddleLayer } from "@milaboratories/pl-middle-layer";
import { CentralBlockRegistry } from "@milaboratories/pl-middle-layer";
import type { BlockKindReference } from "@platforma-sdk/model";
import { z } from "zod";

/** Where a kind is resolved when the caller names no registry. */
export function centralBlockRegistryUrl(): string {
  if (CentralBlockRegistry.type !== "remote-v2")
    throw new Error("The central block registry is expected to be a v2 remote registry.");
  return CentralBlockRegistry.url;
}

/** The ways a tool input names a block: by kind, as an exact registry block, or a dev folder. */
export const blockSpecInput = z.union([
  z.object({
    type: z.literal("kind"),
    kind: z
      .string()
      .describe(
        'Block kind reference "<package name>@<version or range>", ' +
          'e.g. "@platforma-open/milaboratories.samples-and-data.kind@1.2.0"',
      ),
    registryUrl: z
      .string()
      .optional()
      .describe("Registry to resolve the kind in (default: the central block registry)"),
    allowUnstable: z
      .boolean()
      .optional()
      .describe("Also consider blocks not published to the stable channel"),
  }),
  z.object({
    type: z.literal("from-registry-v2"),
    registryUrl: z.string().describe("Registry URL"),
    id: z.object({
      organization: z.string(),
      name: z.string(),
      version: z.string(),
    }),
  }),
  z.object({
    type: z.literal("dev-v2"),
    folder: z.string().describe("Path to block folder"),
  }),
]);

/** The block packs `update_block` and `update_blocks` move a block to: a registry block or a dev folder. */
export const updateBlockSpecInput = z.union([
  z.object({
    type: z.literal("from-registry-v2"),
    registryUrl: z.string().describe("Registry URL"),
    id: z.object({
      organization: z.string(),
      name: z.string(),
      version: z.string(),
    }),
    channel: z
      .string()
      .optional()
      .describe(
        "The registry channel the block follows for its updates; keep the one of the spec " +
          "list_block_updates gives.",
      ),
  }),
  z.object({
    type: z.literal("dev-v2"),
    folder: z.string().describe("Path to block folder"),
  }),
]);

/** Resolves a kind reference to the block implementing it; throws when there is none. */
export type KindResolver = (
  kind: BlockKindReference,
  registryUrl: string | undefined,
  allowUnstable: boolean,
) => Promise<BlockPackSpecAny>;

/**
 * Resolves kinds in the registries of the middle layer: in `registryUrl`, or in the central block
 * registry when the caller names none.
 */
export function kindResolver(ml: Pick<MiddleLayer, "blockRegistryProvider">): KindResolver {
  return (kind, registryUrl, allowUnstable) =>
    ml.blockRegistryProvider
      .getRegistry(registryUrl ?? centralBlockRegistryUrl())
      .resolveKind(kind, { allowUnstable });
}
