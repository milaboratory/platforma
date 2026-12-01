import type {
  BlockPackSpecAny,
  DescribedBlockPack,
  ParamsContract,
  TypeDeclarations,
} from "@milaboratories/pl-middle-layer";
import {
  BlockKindRef,
  extractParamsContract,
  extractTypeDeclarations,
  PARAMS_CONTRACT_CAP_BYTES,
} from "@milaboratories/pl-middle-layer";
import { BLOCK_STORAGE_FACADE_VERSION, type BlockKindReference } from "@platforma-sdk/model";
import { z } from "zod";
import { blockSpecInput, centralBlockRegistryUrl } from "./blocks";
import type { ToolContext, ToolRegistrar } from "./types";
import { errorResult, hints, textResult } from "./types";
import { findBlock } from "./readiness";

/** The most type names one `get_block_contract` call takes. */
const MAX_TYPES = 50;

const getBlockContractInput = z.object({
  spec: blockSpecInput.describe("The block, named as for add_block"),
  types: z
    .array(z.string().min(1).max(200))
    .min(1)
    .max(MAX_TYPES)
    .optional()
    .describe(
      "Names of types to declare instead of the params type: names from `omittedTypes` of an " +
        "earlier answer. Each answer keeps to the same size limit, so a large kind is read a " +
        "step at a time.",
    ),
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

const REGISTRY_HINT =
  "The registry could not be read; this says nothing about the kind. Try again.";

/**
 * Returns the params declaration of the kind the block in `input` implements: what `params` of
 * add_block accepts for it.
 */
export async function getBlockContract(deps: GetBlockContractDeps, input: GetBlockContractInput) {
  const { spec, types } = input;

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
  if (described.declaration === undefined)
    return textResult({
      kind: described.kind,
      notes: [
        ...notes,
        described.declaredKind === undefined
          ? "Kind declarations are read only for registry and dev blocks."
          : `No declaration is published with kind ${described.declaredKind}.`,
      ],
    });

  const { declaration } = described;
  const notUnderstood = (e: unknown) =>
    errorResult(
      `The ${declaration.fileName} of kind ${described.declaredKind} was not ` +
        `understood: ${errorMessage(e)}`,
    );
  const outlineNote = (fullBytes: number) =>
    `The full declaration is ${fullBytes} bytes, over the limit of ` +
    `${PARAMS_CONTRACT_CAP_BYTES}: this is an outline of the top-level fields. Call again with ` +
    "`types` set to names from omittedTypes to read their declarations.";

  if (types !== undefined) {
    let declared: TypeDeclarations;
    try {
      declared = extractTypeDeclarations(declaration.text, types);
    } catch (e: unknown) {
      return notUnderstood(e);
    }
    if (declared.types.length === 0)
      return errorResult(
        `Kind ${described.declaredKind} declares no type named ${types.join(", ")}.`,
        "Pass names listed in omittedTypes of an earlier get_block_contract answer.",
      );
    if (declared.notFound.length > 0)
      notes.push(`No type of these names is declared: ${declared.notFound.join(", ")}.`);
    if (!declared.complete) notes.push(outlineNote(declared.fullBytes));
    return textResult({
      kind: described.kind,
      ...(described.declaredKind !== described.kind
        ? { declaredKind: described.declaredKind }
        : {}),
      source: declaration.fileName,
      types: declared.types,
      complete: declared.complete,
      ...(notes.length > 0 ? { notes } : {}),
      declaration: declared.declaration,
      sdkTypes: declared.sdkTypes,
      omittedTypes: declared.omittedTypes,
      ...(declared.notFound.length > 0 ? { notFound: declared.notFound } : {}),
    });
  }

  let contract: ParamsContract;
  try {
    contract = extractParamsContract(declaration.text);
  } catch (e: unknown) {
    return notUnderstood(e);
  }
  if (!contract.complete) notes.push(outlineNote(contract.fullBytes));

  return textResult({
    kind: described.kind,
    ...(described.declaredKind !== described.kind ? { declaredKind: described.declaredKind } : {}),
    source: declaration.fileName,
    typeName: contract.typeName,
    complete: contract.complete,
    ...(notes.length > 0 ? { notes } : {}),
    declaration: contract.declaration,
    sdkTypes: contract.sdkTypes,
    omittedTypes: contract.omittedTypes,
  });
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
        "Returns `{ kind, params }`. `kind` is absent for a block that declares none.",
      inputSchema: z.object({
        projectId: z.string().describe("Project ID"),
        blockId: z.string().describe("Block ID"),
      }),
    },
    async ({ projectId, blockId }) => {
      return await ctx.withProject(projectId, async (project) => {
        const { error } = await findBlock(project, projectId, blockId);
        if (error) return error;
        return textResult(await project.getBlockInitializationParams(blockId));
      });
    },
  );

  server.registerTool(
    "get_block_contract",
    {
      title: "Get Block Contract",
      annotations: hints.read,
      description:
        "Get the params a block kind accepts at creation: the TypeScript declaration of the " +
        "`params` of add_block for that block. `spec` names the block as add_block does. " +
        "This describes creation params only; the data of an existing block is read with " +
        "get_block_state.\n\n" +
        "Returns `{ kind, typeName, declaration, complete, sdkTypes, omittedTypes, notes? }`. " +
        "`declaration` declares `typeName` and the types it uses. SDK types (`sdkTypes`, such as " +
        "PlRef) are declared in short form at the top; their values are copied from tool " +
        "results. `omittedTypes` names the types `declaration` uses but does not declare. " +
        "When the declaration is too large, `complete` is false and `declaration` is an " +
        "outline of the top-level fields; call again with `types` set to names from " +
        "`omittedTypes` to get the declarations of those types (`{ kind, types, declaration, " +
        "complete, sdkTypes, omittedTypes, notFound? }`, outlined again when they are too " +
        "large too), and so on until you have what you need.",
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
