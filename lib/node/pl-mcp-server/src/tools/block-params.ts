import type { BlockPackSpecAny, DescribedBlockPack } from "@milaboratories/pl-middle-layer";
import { BlockKindRef } from "@milaboratories/pl-middle-layer";
import { BLOCK_STORAGE_FACADE_VERSION, type BlockKindReference } from "@platforma-sdk/model";
import { z } from "zod";
import { blockSpecInput, centralBlockRegistryUrl } from "./blocks";
import { sdkTypesOf } from "./sdk-types";
import type { ToolContext, ToolRegistrar } from "./types";
import { expressionTimeoutText, safeEval } from "./sandbox";
import { errorResult, hints, textResult, transformFailedResult } from "./types";
import { findBlock } from "./readiness";

const getBlockContractInput = z.object({
  spec: blockSpecInput.describe("The block, named as for add_block"),
});

/** Input of the `get_block_contract` tool. */
export type GetBlockContractInput = z.infer<typeof getBlockContractInput>;

/** What `get_block_contract` needs from the application. */
export type GetBlockContractDeps = {
  /** Resolves a kind reference to the block implementing it; throws when there is none. */
  resolveKind: (
    kind: BlockKindReference,
    registryUrl: string | undefined,
    allowUnstable: boolean,
  ) => Promise<BlockPackSpecAny>;
  describeBlockPack: (spec: BlockPackSpecAny) => Promise<DescribedBlockPack>;
};

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Thrown by the block registry reader when the registry answered, but not with the file. */
function isRegistryReadError(e: unknown): boolean {
  return e instanceof Error && e.name === "RegistryReadError";
}

/** The size over which `get_block_contract` returns where the declaration is, not its text. */
export const DECLARATION_CAP_BYTES = 16 * 1024;

/** The file the declaration is read from: the kind's `kind.d.ts`. */
const KIND_DECLARATION_FILE = "kind.d.ts";

const REGISTRY_HINT =
  "The registry could not be read; this says nothing about the kind. Try again.";

/**
 * Returns the declaration of the kind the block in `input` implements, whose type argument of
 * `kind` is what `params` of add_block accepts. A kind built before kinds carried a declaration
 * agents read gets a note and where to look instead.
 */
export async function getBlockContract(deps: GetBlockContractDeps, input: GetBlockContractInput) {
  const { spec } = input;

  let blockPackSpec: BlockPackSpecAny;
  if (spec.type === "kind") {
    try {
      blockPackSpec = await deps.resolveKind(
        BlockKindRef.parse(spec.kind),
        spec.registryUrl,
        spec.allowUnstable ?? false,
      );
    } catch (e: unknown) {
      return isRegistryReadError(e)
        ? errorResult(`Kind "${spec.kind}" was not resolved: ${errorMessage(e)}`, REGISTRY_HINT)
        : errorResult(
            `Kind "${spec.kind}" was not resolved to a block: ${errorMessage(e)}`,
            "Check the kind name and version. Pass allowUnstable: true if the block is not " +
              "published to the stable channel, or registryUrl if it lives in another registry.",
          );
    }
  } else {
    blockPackSpec = spec;
  }

  let described: DescribedBlockPack;
  try {
    described = await deps.describeBlockPack(blockPackSpec);
  } catch (e: unknown) {
    return errorResult(
      `The block was not read: ${errorMessage(e)}`,
      isRegistryReadError(e) ? REGISTRY_HINT : undefined,
    );
  }

  const notes: string[] = [];
  if (described.modelAPIVersion !== BLOCK_STORAGE_FACADE_VERSION)
    notes.push("This block is built on the legacy block API: add_block does not accept it.");

  if (described.kind === undefined)
    return textResult({
      notes: [...notes, "This block declares no kind, so add_block takes no params for it."],
    });
  const declaredKind = described.declaredKind;
  const identity = {
    kind: described.kind,
    ...(declaredKind !== undefined && declaredKind !== described.kind ? { declaredKind } : {}),
  };
  const declaration = described.declaration;
  if (declaration === undefined)
    return textResult({
      ...identity,
      notes: [
        ...notes,
        declaredKind === undefined
          ? "Kind declarations are read only for registry and dev blocks."
          : `No declaration is published with kind ${declaredKind}.`,
      ],
    });

  if (declaration.format === "legacy") {
    const where = described.homepage !== undefined ? " The block's homepage is `homepage`." : "";
    return textResult({
      ...identity,
      declarationUrl: declaration.url,
      ...(described.homepage !== undefined ? { homepage: described.homepage } : {}),
      notes: [
        ...notes,
        `Kind ${declaredKind} was built before kinds carried a declaration agents can read, ` +
          "so no declaration is returned. " +
          (spec.type === "dev-v2"
            ? "Rebuilding the kind package with a current @milaboratories/ts-builder adds one. "
            : "One comes with the next release of the block. ") +
          `\`declarationUrl\` is its ${KIND_DECLARATION_FILE}, with every dependency inlined ` +
          "(tens of KB); the params are the type argument of `kind`." +
          where,
      ],
    });
  }

  const bytes = Buffer.byteLength(declaration.text, "utf8");
  if (bytes > DECLARATION_CAP_BYTES)
    return textResult({
      ...identity,
      source: KIND_DECLARATION_FILE,
      declarationBytes: bytes,
      declarationUrl: declaration.url,
      notes: [
        ...notes,
        `The declaration is ${bytes} bytes, over the ${DECLARATION_CAP_BYTES} this tool ` +
          "returns. Read it at `declarationUrl`.",
      ],
    });

  const sdkTypes = sdkTypesOf(declaration.text);
  return textResult({
    ...identity,
    source: KIND_DECLARATION_FILE,
    ...(notes.length > 0 ? { notes } : {}),
    declaration: declaration.text,
    ...(Object.keys(sdkTypes).length > 0 ? { sdkTypes } : {}),
  });
}

/** Default timeout of a `transform` of `get_block_params`, in milliseconds. */
const DEFAULT_TRANSFORM_TIMEOUT = 5000;

/**
 * The answer of `get_block_params`: the block's kind and params, or, with `transform`, the value
 * of that expression evaluated in the sandbox against them (variables `kind` and `params`).
 */
export async function blockParamsResult(
  initialization: { kind: BlockKindReference | undefined; params: unknown },
  transform: string | undefined,
  transformTimeout: number,
) {
  if (!transform)
    return textResult(initialization, {
      hint: "Read part of the params with `transform`, e.g. `params.<key>`.",
    });
  try {
    return textResult(
      await safeEval(
        transform,
        { kind: initialization.kind, params: initialization.params },
        transformTimeout,
        { narrow: ["params"] },
      ),
    );
  } catch (e: unknown) {
    return transformFailedResult(
      e,
      "Check your JS expression syntax. Available variables: kind, params.",
    );
  }
}

export function registerBlockParamsTools(server: ToolRegistrar, ctx: ToolContext): void {
  server.registerTool(
    "get_block_params",
    {
      title: "Get Block Params",
      annotations: hints.read,
      description:
        "Get a block's configuration as the initialization params of its kind: what a project " +
        "template stores for this block. The block's own model derives them from its current data. " +
        "Pass the result as `params` of add_block, with a block of the same kind, to create a " +
        "block configured the same way. Read-only: params usually leave out view state, so to " +
        "change an existing block use get_block_state and set_block_data.\n\n" +
        "Returns `{ kind, params }`. `kind` is absent for a block that declares none. Read " +
        "part of large params with `transform`, e.g. `params.settings`.",
      inputSchema: z.object({
        projectId: z.string().describe("Project ID"),
        blockId: z.string().describe("Block ID"),
        transform: z
          .string()
          .optional()
          .describe(
            "JS expression evaluated server-side against the params. Available variables: " +
              "`kind` (the block's kind), `params` (its params). Omit for `{ kind, params }`.",
          ),
        transformTimeout: z
          .number()
          .optional()
          .default(DEFAULT_TRANSFORM_TIMEOUT)
          .describe(expressionTimeoutText("transform evaluation", DEFAULT_TRANSFORM_TIMEOUT)),
      }),
    },
    async ({ projectId, blockId, transform, transformTimeout }) => {
      return await ctx.withProject(projectId, async (project) => {
        const { error } = await findBlock(project, projectId, blockId);
        if (error) return error;
        return await blockParamsResult(
          await project.getBlockInitializationParams(blockId),
          transform,
          transformTimeout,
        );
      });
    },
  );

  server.registerTool(
    "get_block_contract",
    {
      title: "Get Block Contract",
      annotations: hints.read,
      description:
        "Get the params a block kind accepts at creation: the kind's TypeScript declaration " +
        "(`kind.d.ts`), where `params` of add_block is the type argument of the exported `kind` " +
        "(usually `BlockParams`). `spec` names the block as add_block does. This describes " +
        "creation params only; the data of an existing block is read with get_block_state.\n\n" +
        "Returns `{ kind, source, declaration, sdkTypes?, notes? }`. `declaration` is the whole " +
        "file: the kind's own types, with the SDK types they use imported; `sdkTypes` declares " +
        "those in short form, and their values are copied from tool results. Over 16 KB, " +
        "`declaration` is replaced by `declarationBytes` and `declarationUrl`. A kind published " +
        "before kinds carried this declaration returns no `declaration`: a note says so, with " +
        "`declarationUrl` of its published file and the block's `homepage` when it names one.",
      inputSchema: getBlockContractInput,
    },
    async (input) => {
      const ml = ctx.requireMl();
      return await getBlockContract(
        {
          resolveKind: (kind, registryUrl, allowUnstable) =>
            ml.blockRegistryProvider
              .getRegistry(registryUrl ?? centralBlockRegistryUrl())
              .resolveKind(kind, { allowUnstable }),
          describeBlockPack: (spec) => ml.describeBlockPack(spec),
        },
        input,
      );
    },
  );
}
