import type { BlockId } from "@milaboratories/pl-model-common";
import type {
  BlockPackSpecAny,
  BlockParamsRefusal,
  DescribedBlockPack,
  NewBlockParams,
  SetBlockParamsOps,
  SetBlockParamsResult,
} from "@milaboratories/pl-middle-layer";
import { BlockKindRef, KindContractFileName } from "@milaboratories/pl-middle-layer";
import type { BlockKindReference } from "@platforma-sdk/model";
import { z } from "zod";
import type { Tool } from "./define";
import { defineTool } from "./define";
import { errorMessage } from "./errors";
import { blockSpecInput, centralBlockRegistryUrl } from "./blocks";
import { SDK_TYPES } from "./sdk-types";
import { projectIdInput, blockIdInput } from "./ids";
import { expressionTimeoutText, safeEval } from "./sandbox";
import type { AuthorMarker, ToolContext } from "./types";
import { errorResult, hints, textResult, transformFailedResult } from "./types";
import { findBlock } from "./readiness";
import {
  type BlockDataProject,
  DEFAULT_EXPRESSION_TIMEOUT,
  type ImportHandleChecker,
  oneAtATime,
  refuse,
  settleAfterChange,
  unwritableBlock,
  type WriteRefused,
  WRITE_WAIT_DEFAULT_MS,
  WRITE_WAIT_MAX_MS,
  WRITE_WAIT_MIN_MS,
} from "./block-state";
import { invalidHandlesResult, invalidNewImportHandles } from "./files";
import { clampWait } from "./settle";
import { unsupportedBlockApiResult } from "./block-api";

/** Where a refusal of set_block_params sends the agent. */
const USE_SET_BLOCK_DATA =
  "Write the block's data with set_block_data instead: read it with get_block_state, change it " +
  "and write it back.";

/** What {@link writeBlockParams} needs of a project; a `Project` of the middle layer has it. */
export type BlockParamsProject = Pick<BlockDataProject, "overview"> & {
  setBlockParams(
    blockId: BlockId,
    params: NewBlockParams,
    ops?: SetBlockParamsOps,
  ): Promise<SetBlockParamsResult>;
};

const setBlockParamsInput = z.object({
  projectId: projectIdInput.describe("Project ID"),
  blockId: blockIdInput.describe("Block ID"),
  params: z
    .unknown()
    .optional()
    .describe(
      "The whole new params of the block's kind: the value get_block_params returned, changed. " +
        "Not a patch. Give `params` or `update`, not both.",
    ),
  update: z
    .string()
    .optional()
    .describe(
      "Instead of `params`: a JS expression evaluated in the server against the current params, " +
        "available as `params`; its value is the whole new params. " +
        "Example: `({ ...params, threshold: 2 })`.",
    ),
  updateTimeout: z
    .number()
    .optional()
    .describe(expressionTimeoutText("the `update` expression", DEFAULT_EXPRESSION_TIMEOUT)),
  wait: z
    .boolean()
    .optional()
    .describe(
      "Wait for the block's outputs to settle on the new data before answering (default true).",
    ),
  timeout: z
    .number()
    .optional()
    .describe(
      `The longest wait in ms (default ${WRITE_WAIT_DEFAULT_MS}, at most ${WRITE_WAIT_MAX_MS}).`,
    ),
});

/** Input of the `set_block_params` tool. */
export type SetBlockParamsInput = z.infer<typeof setBlockParamsInput>;

/** The arguments of {@link writeBlockParams}. */
export type WriteBlockParamsArgs = {
  project: BlockParamsProject;
  /** The author marker the write carries. */
  author: AuthorMarker;
  /** The tool's input, without the project and the wait. */
  input: Omit<SetBlockParamsInput, "projectId" | "wait" | "timeout">;
  /** When given, the import handles the new data adds must check out. */
  importHandles?: ImportHandleChecker;
};

/** What {@link writeBlockParams} did. */
export type ParamsWriteOutcome = WriteRefused | { kind: "written"; unchanged: boolean };

/** A refusal of the tool's own, thrown out of the middle layer's write to stop it. */
class ToolRefusal extends Error {
  constructor(readonly refused: WriteRefused) {
    super("Refused by set_block_params");
  }
}

/**
 * Writes a block's configuration as its kind's params, with the middle layer's
 * `Project.setBlockParams`: it puts the new params onto the block's data (by the block's
 * `applyParams`, or a merge), checks that the new data gives them back and writes it. This adds
 * what is the tool's own: the input, the `update` expression, the check of the import handles
 * the new data adds (as for set_block_data), and the wording of refusals.
 *
 * Writes of this server to one block run one at a time ({@link oneAtATime}).
 */
export async function writeBlockParams({
  project,
  author,
  input,
  importHandles,
}: WriteBlockParamsArgs): Promise<ParamsWriteOutcome> {
  const { blockId, params, update, updateTimeout } = input;
  if ((params === undefined) === (update === undefined))
    return refuse(
      errorResult(
        "Give either `params` or `update`. Nothing was changed.",
        "`params` is the whole new params; `update` is an expression computing them from the " +
          "current ones.",
      ),
    );

  const newParams: NewBlockParams =
    update === undefined
      ? { params }
      : { update: async (current) => await evaluateUpdate(update, current, updateTimeout) };
  const check =
    importHandles === undefined
      ? undefined
      : async (current: unknown, next: unknown) => {
          const invalid = await invalidNewImportHandles(importHandles, current, next);
          if (invalid.length > 0) throw new ToolRefusal(refuse(invalidHandlesResult(invalid)));
        };

  return await oneAtATime(project, blockId, async () => {
    const notWritable = await unwritableBlock(project, blockId);
    if (notWritable) return notWritable;
    let result: SetBlockParamsResult;
    try {
      result = await project.setBlockParams(blockId, newParams, { author, check });
    } catch (e: unknown) {
      if (e instanceof ToolRefusal) return e.refused;
      const unsupported = unsupportedBlockApiResult(e);
      if (unsupported) return refuse(unsupported);
      throw e;
    }
    if (result.kind === "refused") return refuse(refusalResult(result));
    return { kind: "written", unchanged: result.unchanged };
  });
}

/** The tool's error result for a refusal of the middle layer. */
function refusalResult(refusal: BlockParamsRefusal): ReturnType<typeof errorResult> {
  const text = `${refusal.message} Nothing was changed.`;
  switch (refusal.code) {
    case "params-rejected":
      return errorResult(
        text,
        "get_block_params gives the current params; change them and send them whole.",
      );
    case "data-version-changed":
      return errorResult(
        text,
        "The block's data was migrated meanwhile: read the params again with get_block_params " +
          "and send them again.",
      );
    default:
      return errorResult(text, USE_SET_BLOCK_DATA);
  }
}

/** The value of the `update` expression over the current params; a refusal is thrown. */
async function evaluateUpdate(
  update: string,
  current: unknown,
  updateTimeout: number | undefined,
): Promise<unknown> {
  let value: unknown;
  try {
    value = await safeEval(
      update,
      { params: current },
      updateTimeout ?? DEFAULT_EXPRESSION_TIMEOUT,
    );
  } catch (e: unknown) {
    throw new ToolRefusal(
      refuse(
        transformFailedResult(
          e,
          "Nothing was changed. The expression gets the current params as `params` and must " +
            "return the whole new params, e.g. `({ ...params, key: 1 })`.",
        ),
      ),
    );
  }
  if (value === undefined || value === null)
    throw new ToolRefusal(
      refuse(
        errorResult(
          "The `update` expression returned no value. Nothing was changed.",
          "Return the whole new params, e.g. `({ ...params, key: 1 })`.",
        ),
      ),
    );
  return value;
}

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

/** Thrown by the block registry reader when the registry answered, but not with the file. */
function isRegistryReadError(e: unknown): boolean {
  return e instanceof Error && e.name === "RegistryReadError";
}

/** The size over which `get_block_contract` returns where the declaration is, not its text. */
export const DECLARATION_CAP_BYTES = 16 * 1024;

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

  if (described.kind === undefined)
    return textResult({
      notes: ["This block declares no kind, so add_block takes no params for it."],
    });
  const declaredKind = described.declaredKind;
  const identity = {
    kind: described.kind,
    ...(declaredKind !== undefined && declaredKind !== described.kind ? { declaredKind } : {}),
  };
  const declaration = described.declaration;
  if (declaration === undefined) {
    if (declaredKind === undefined)
      return textResult({
        ...identity,
        notes: ["Kind declarations are read only for registry and dev blocks."],
      });
    const { legacyDeclarationUrl: url, homepage } = described;
    return textResult({
      ...identity,
      ...(url !== undefined ? { declarationUrl: url } : {}),
      ...(homepage !== undefined ? { homepage } : {}),
      notes: [
        `Kind ${declaredKind} has no ${KindContractFileName}: it was built before kinds carried ` +
          "a declaration agents can read. " +
          (spec.type === "dev-v2"
            ? "Rebuilding the kind package with a current @milaboratories/ts-builder adds one."
            : "One comes with the next release of the block.") +
          (url !== undefined
            ? " `declarationUrl` is its kind.d.ts, with every dependency inlined (tens of KB); " +
              "the params are the type argument of `kind`."
            : "") +
          (homepage !== undefined ? " The block's homepage is `homepage`." : ""),
      ],
    });
  }

  const bytes = Buffer.byteLength(declaration.text, "utf8");
  if (bytes > DECLARATION_CAP_BYTES)
    return textResult({
      ...identity,
      source: KindContractFileName,
      declarationBytes: bytes,
      declarationUrl: declaration.url,
      notes: [
        `The declaration is ${bytes} bytes, over the ${DECLARATION_CAP_BYTES} this tool ` +
          "returns. Read it at `declarationUrl`.",
      ],
    });

  return textResult({
    ...identity,
    source: KindContractFileName,
    declaration: declaration.text,
    sdkTypes: SDK_TYPES,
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
      ),
    );
  } catch (e: unknown) {
    return transformFailedResult(
      e,
      "Check your JS expression syntax. Available variables: kind, params.",
    );
  }
}

export function blockParamsTools(ctx: ToolContext): Tool[] {
  return [
    defineTool({
      name: "get_block_params",
      title: "Get Block Params",
      hints: hints.read,
      description:
        "Get a block's configuration as the initialization params of its kind: what a project " +
        "template stores for this block. The block's own model derives them from its current data. " +
        "Change them with set_block_params. Pass the result as `params` of add_block, with a " +
        "block of the same kind, to create a block configured the same way. Params leave out " +
        "view state (table filters, plot settings) and values that do not travel in a template, " +
        "such as file handles and per-sample values. The kind may still accept them: " +
        "set_block_params writes them, get_block_state shows them.\n\n" +
        "Returns `{ kind, params }`. `kind` is absent for a block that declares none. Read " +
        "part of large params with `transform`, e.g. `params.settings`.",
      input: z.object({
        projectId: projectIdInput.describe("Project ID"),
        blockId: blockIdInput.describe("Block ID"),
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
      handler: async ({ projectId, blockId, transform, transformTimeout }) => {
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
    }),
    defineTool({
      name: "get_block_contract",
      title: "Get Block Contract",
      hints: hints.read,
      description:
        "Get the params a block kind accepts at creation: the kind's TypeScript declaration " +
        `(\`${KindContractFileName}\`), ` +
        "where `params` of add_block is the type argument of the exported `kind` " +
        "(usually `BlockParams`). `spec` names the block as add_block does. This describes " +
        "creation params only; the data of an existing block is read with get_block_state.\n\n" +
        "Returns `{ kind, source, declaration, sdkTypes, notes? }`. `declaration` is the whole " +
        "file: the kind's own types, with the SDK types they use imported; `sdkTypes` declares " +
        "the SDK types kinds use in short form. For a column or value id it names the form (PlRef object, " +
        "GlobalPObjectId string, leaf PObjectId, any ColumnUniversalId, ColumnValueId) and the " +
        "tool that gives it; ids go into params as written, the server never narrows one to its " +
        "leaf. Over 16 KB, `declaration` is replaced by `declarationBytes` and `declarationUrl`. " +
        "A kind published before kinds carried this declaration returns no `declaration`: a " +
        "note says so, with `declarationUrl` of its published file and the block's `homepage` " +
        "when it names one.",
      input: getBlockContractInput,
      handler: async (input) => {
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
    }),
    defineTool({
      name: "set_block_params",
      title: "Set Block Params",
      hints: hints.destructive,
      description:
        "Configure a block through its kind's params, the values get_block_params returns. " +
        "Send the whole new `params`, or `update`, an expression the server evaluates against " +
        "the current params. A block that puts params onto its data itself does so; for any " +
        "other, its model builds data from the new params and the server merges it into the " +
        "current data. Either way what the params changed is written, the rest " +
        "(view state such as table filters and plot settings) is kept. Elements of lists that " +
        "carry an `id` follow their id in the merge. A write equal to the current data is skipped " +
        "(`unchanged: true`). The write re-derives the block's args; the block's results, and " +
        "those of blocks below it, become stale until they run again.\n\n" +
        "Refused, with nothing changed, when the block is not on the current block API, gives no " +
        "params, its data waits for a " +
        "migration, the block rejects the params, the new params change a part of the data that " +
        "also holds other changes, the new data would not give the params back (the error " +
        "names the paths), or the model builds data that is not an object from the params " +
        "while the current data is one. set_block_data writes the data directly then. Refused " +
        "too when the block's data was migrated meanwhile: read the params again and send them " +
        "again. " +
        "Keys the kind accepts but its params leave out are written too and do not show in get_block_params " +
        "afterwards: file handles (from get_file_handles), per-sample values, resource " +
        "settings. Give files here when the kind accepts them; set_block_data only when it " +
        "does not. A file handle the current data does not hold yet must check out (a local " +
        "file that exists unchanged since the handle was made), or the write is refused.\n\n" +
        "By default the call then waits (up to `timeout`) for the block's outputs to settle on " +
        "the new data, as set_block_data does; a wait that runs out is not an error.\n\n" +
        "Result: `{ ok, unchanged?, settled, waitedMs, readiness, outputs, outputsNote?, " +
        "note? }`, " +
        "as set_block_data gives them, without the changed paths.",
      input: setBlockParamsInput,
      // Waits for the outputs to settle, unless asked not to.
      traits: { waits: ({ wait }) => wait !== false },
      handler: async ({ projectId, wait, timeout, ...input }, call) => {
        return await ctx.withProject(projectId, async (project) => {
          const author = ctx.getAuthorMarker();
          const outcome = await writeBlockParams({
            project,
            author,
            input,
            importHandles: ctx.requireMl().internalDriverKit.lsDriver,
          });
          if (outcome.kind === "refused") return outcome.result;
          return textResult({
            ok: true,
            ...(outcome.unchanged ? { unchanged: true } : {}),
            ...(await settleAfterChange(project, input.blockId, {
              wait: wait ?? true,
              timeoutMs: clampWait(
                timeout,
                WRITE_WAIT_DEFAULT_MS,
                WRITE_WAIT_MIN_MS,
                WRITE_WAIT_MAX_MS,
              ),
              call,
              notePrerun: true,
            })),
          });
        });
      },
    }),
  ];
}
