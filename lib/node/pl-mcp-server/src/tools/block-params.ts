import type { BlockId } from "@milaboratories/pl-model-common";
import type {
  BlockPackSpecAny,
  BlockParamsModel,
  DescribedBlockPack,
  VersionedBlockData,
} from "@milaboratories/pl-middle-layer";
import { BlockKindRef } from "@milaboratories/pl-middle-layer";
import type { BlockKindReference } from "@platforma-sdk/model";
import { z } from "zod";
import { blockSpecInput, centralBlockRegistryUrl } from "./blocks";
import { sdkTypesOf } from "./sdk-types";
import { projectIdInput, blockIdInput } from "./ids";
import { expressionTimeoutText, safeEval } from "./sandbox";
import type { AuthorMarker, ToolContext, ToolRegistrar } from "./types";
import { errorResult, hints, textResult, transformFailedResult } from "./types";
import { findBlock } from "./readiness";
import {
  type BlockDataProject,
  type ComputeNext,
  DEFAULT_EXPRESSION_TIMEOUT,
  refuse,
  settleAfterChange,
  type WriteOutcome,
  type WriteRefused,
  WRITE_WAIT_DEFAULT_MS,
  WRITE_WAIT_MAX_MS,
  WRITE_WAIT_MIN_MS,
  writeBlockData,
} from "./block-state";
import { type DataVersion, deepEqual, diffValues, readStorageView } from "./block-storage";
import { clampWait } from "./settle";
import { unsupportedBlockApiResult } from "./block-api";
import { mergeThreeWay } from "./params-merge";

/** The most conflicting or differing paths a refusal of set_block_params names. */
const MAX_NAMED_PATHS = 20;

/** Where a refusal of set_block_params sends the agent. */
const USE_SET_BLOCK_DATA =
  "Write the block's data with set_block_data instead: read it with get_block_state, change it " +
  "and write it back.";

/** What {@link writeBlockParams} needs of a project; a `Project` of the middle layer has it. */
export type BlockParamsProject = BlockDataProject & {
  getBlockParamsModel(blockId: BlockId): Promise<BlockParamsModel>;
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

/**
 * Writes a block's configuration as its kind's params and returns the result of the tool:
 * {@link writeBlockParams} without waiting for the block.
 */
export async function setBlockParams(
  project: BlockParamsProject,
  author: AuthorMarker,
  input: Omit<SetBlockParamsInput, "projectId" | "wait" | "timeout">,
) {
  const outcome = await writeBlockParams(project, author, input);
  if (outcome.kind === "refused") return outcome.result;
  return textResult({ ok: true, ...(outcome.unchanged ? { unchanged: true } : {}) });
}

/**
 * Writes a block's configuration as its kind's params (D-040, Q-047, D-045). A block whose model
 * declares `applyParams` puts the new params `p1` onto its current data itself. For any other
 * block the new data is a three-way merge ({@link mergeThreeWay}): base `init(p0)` from the current
 * params `p0 = templateParams(data)`, theirs `init(p1)` from the new params, ours the current data.
 * Refused, with nothing written, when the block gives no params, its data waits for a migration,
 * the kind rejects `p1`, the merge conflicts, or the new data does not give back the params of
 * `init(p1)`.
 *
 * The write is {@link writeBlockData}'s: one at a time per block, on the condition that the data
 * is still the one the merge was computed from; a retry derives `p0` and merges again on the newer
 * data, and runs `update` again on the newer params.
 */
export async function writeBlockParams(
  project: BlockParamsProject,
  author: AuthorMarker,
  input: Omit<SetBlockParamsInput, "projectId" | "wait" | "timeout">,
): Promise<WriteOutcome> {
  const { blockId, params, update, updateTimeout } = input;
  if ((params === undefined) === (update === undefined))
    return refuse(
      errorResult(
        "Give either `params` or `update`. Nothing was changed.",
        "`params` is the whole new params; `update` is an expression computing them from the " +
          "current ones.",
      ),
    );

  let model: Promise<BlockParamsModel> | undefined;
  const computeNext: ComputeNext = async (current, rawStorage) => {
    let found: BlockParamsModel;
    try {
      model ??= project.getBlockParamsModel(blockId);
      found = await model;
    } catch (e: unknown) {
      const unsupported = unsupportedBlockApiResult(e);
      if (unsupported) return refuse(unsupported);
      throw e;
    }
    return await mergeParams(found, blockId, current, readStorageView(rawStorage).dataVersion, {
      params,
      update,
      updateTimeout,
    });
  };
  return await writeBlockData(project, author, { blockId, computeNext });
}

/** The data set_block_params writes over `current` (at `dataVersion`), or why it writes none. */
async function mergeParams(
  model: BlockParamsModel,
  blockId: BlockId,
  current: unknown,
  dataVersion: DataVersion,
  input: Pick<SetBlockParamsInput, "params" | "update" | "updateTimeout">,
): Promise<WriteRefused | { kind: "next"; next: unknown }> {
  if (!model.givesParams)
    return refuse(
      errorResult(
        `Block ${blockId} gives no params: this version of the block was built before blocks ` +
          "had them. Nothing was changed.",
        USE_SET_BLOCK_DATA,
      ),
    );
  if (dataVersion === undefined)
    return refuse(
      errorResult(
        `Block ${blockId} keeps no versioned data yet, so its params cannot be merged into it. ` +
          "Nothing was changed.",
        USE_SET_BLOCK_DATA,
      ),
    );
  if (typeof dataVersion !== "string")
    return refuse(
      errorResult(
        `Block ${blockId} keeps its data in the format of an early SDK release, so its params ` +
          "cannot be merged into it. Nothing was changed.",
        USE_SET_BLOCK_DATA,
      ),
    );

  const p0 = model.paramsOf({ dataVersion, data: current });
  if (p0.error !== undefined)
    return refuse(
      errorResult(
        `The block's model could not derive its params from its data: ${p0.error.message}. ` +
          "Nothing was changed.",
        USE_SET_BLOCK_DATA,
      ),
    );

  const p1 = await newParams(p0.value, input);
  if (p1.kind === "refused") return p1;

  if (model.appliesParams) return appliedParams(model, current, dataVersion, p1.params);

  const base = model.dataOf(p0.value);
  if (base.error !== undefined)
    return refuse(
      errorResult(
        "The block's model cannot build its data from its own current params: " +
          `${base.error.message}. Nothing was changed.`,
        USE_SET_BLOCK_DATA,
      ),
    );
  if (base.value.dataVersion !== dataVersion)
    return refuse(
      errorResult(
        `The block's data is at version ${dataVersion}; its model builds version ` +
          `${base.value.dataVersion}, so the data waits for a migration. Nothing was changed.`,
        USE_SET_BLOCK_DATA,
      ),
    );

  const theirs = model.dataOf(p1.params);
  if (theirs.error !== undefined)
    return refuse(
      errorResult(
        `The block does not accept these params: ${theirs.error.message}. Nothing was changed.`,
        "get_block_params gives the current params; change them and send them whole.",
      ),
    );

  const { merged, conflicts } = mergeThreeWay(base.value.data, theirs.value.data, current);
  if (conflicts.length > 0)
    return refuse(
      errorResult(
        "The new params change parts of the block's data that also hold changes the params do " +
          `not describe: ${named(conflicts)}. Nothing was changed.`,
        USE_SET_BLOCK_DATA,
      ),
    );

  // The merged data must give back what the new params alone give: otherwise the merge kept
  // something of the current data that overrides the new params.
  const refused = givesParamsBack(model, theirs.value, { dataVersion, data: merged }, (paths) =>
    errorResult(
      "The block's data merged with the new params would not give these params back; they " +
        `differ at ${paths}. Nothing was changed.`,
      USE_SET_BLOCK_DATA,
    ),
  );
  if (refused !== undefined) return refused;

  return { kind: "next", next: merged };
}

/**
 * The data a block that declares `applyParams` writes: `applyParams(current, p1)`, by the block's
 * own model (D-045). Refused, as the merge is, when the block rejects the params, its data waits
 * for a migration, or the new data does not give back the params `init(p1)` gives.
 */
function appliedParams(
  model: BlockParamsModel,
  current: unknown,
  dataVersion: string,
  p1: unknown,
): WriteRefused | { kind: "next"; next: unknown } {
  const theirs = model.dataOf(p1);
  if (theirs.error !== undefined)
    return refuse(
      errorResult(
        `The block does not accept these params: ${theirs.error.message}. Nothing was changed.`,
        "get_block_params gives the current params; change them and send them whole.",
      ),
    );
  if (theirs.value.dataVersion !== dataVersion)
    return refuse(
      errorResult(
        `The block's data is at version ${dataVersion}; its model builds version ` +
          `${theirs.value.dataVersion}, so the data waits for a migration. Nothing was changed.`,
        USE_SET_BLOCK_DATA,
      ),
    );

  const next = model.applyParams({ dataVersion, data: current }, p1);
  if (next.error !== undefined)
    return refuse(
      errorResult(
        `The block's applyParams could not put these params onto its data: ${next.error.message}. ` +
          "Nothing was changed.",
        USE_SET_BLOCK_DATA,
      ),
    );

  // The law the server keeps checking: params put onto any data project back as they do onto
  // the defaults. A block that breaks it would write data that does not say what was asked.
  const refused = givesParamsBack(model, theirs.value, next.value, (paths) =>
    errorResult(
      "The block's applyParams does not give its params back: the data it builds from the " +
        `current data and these params gives other params than these, at ${paths}. Nothing was ` +
        "changed.",
      USE_SET_BLOCK_DATA,
    ),
  );
  if (refused !== undefined) return refused;

  return { kind: "next", next: next.value.data };
}

/**
 * Nothing when `next` gives back the params `theirs` (the data of the new params alone) gives;
 * otherwise the refusal `differ` makes of the named paths where they differ, or one naming why
 * params could not be derived.
 */
function givesParamsBack(
  model: BlockParamsModel,
  theirs: VersionedBlockData,
  next: VersionedBlockData,
  differ: (paths: string) => ReturnType<typeof errorResult>,
): WriteRefused | undefined {
  const wanted = model.paramsOf(theirs);
  const got = model.paramsOf(next);
  if (wanted.error !== undefined || got.error !== undefined)
    return refuse(
      errorResult(
        "The block's model could not derive params from the new data: " +
          `${(wanted.error ?? got.error)?.message}. Nothing was changed.`,
        USE_SET_BLOCK_DATA,
      ),
    );
  if (!deepEqual(wanted.value, got.value))
    return refuse(
      differ(
        named(diffValues(wanted.value, got.value, MAX_NAMED_PATHS).changes.map((c) => c.path)),
      ),
    );
  return undefined;
}

/** The new params: `params`, or the value of `update` over the current params `p0`. */
async function newParams(
  p0: unknown,
  input: Pick<SetBlockParamsInput, "params" | "update" | "updateTimeout">,
): Promise<WriteRefused | { kind: "params"; params: unknown }> {
  if (input.update === undefined) return { kind: "params", params: input.params };
  let value: unknown;
  try {
    value = await safeEval(
      input.update,
      { params: p0 },
      input.updateTimeout ?? DEFAULT_EXPRESSION_TIMEOUT,
    );
  } catch (e: unknown) {
    return refuse(
      transformFailedResult(
        e,
        "Nothing was changed. The expression gets the current params as `params` and must " +
          "return the whole new params, e.g. `({ ...params, key: 1 })`.",
      ),
    );
  }
  if (value === undefined || value === null)
    return refuse(
      errorResult(
        "The `update` expression returned no value. Nothing was changed.",
        "Return the whole new params, e.g. `({ ...params, key: 1 })`.",
      ),
    );
  return { kind: "params", params: value };
}

/** The first {@link MAX_NAMED_PATHS} of `paths`, and how many more there are. */
function named(paths: string[]): string {
  const shown = paths.slice(0, MAX_NAMED_PATHS).join(", ");
  return paths.length > MAX_NAMED_PATHS
    ? `${shown} and ${paths.length - MAX_NAMED_PATHS} more`
    : shown;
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
  if (declaration === undefined)
    return textResult({
      ...identity,
      notes: [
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
        `The declaration is ${bytes} bytes, over the ${DECLARATION_CAP_BYTES} this tool ` +
          "returns. Read it at `declarationUrl`.",
      ],
    });

  const sdkTypes = sdkTypesOf(declaration.text);
  return textResult({
    ...identity,
    source: KIND_DECLARATION_FILE,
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
        "Change them with set_block_params. Pass the result as `params` of add_block, with a " +
        "block of the same kind, to create a block configured the same way. Params leave out " +
        "view state (table filters, plot settings) and values that do not travel in a template, " +
        "such as file handles and per-sample values. The kind may still accept them: " +
        "set_block_params writes them, get_block_state shows them.\n\n" +
        "Returns `{ kind, params }`. `kind` is absent for a block that declares none. Read " +
        "part of large params with `transform`, e.g. `params.settings`.",
      inputSchema: z.object({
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
        "those in short form. For a column or value id it names the form (PlRef object, " +
        "GlobalPObjectId string, leaf PObjectId, any ColumnUniversalId, ColumnValueId) and the " +
        "tool that gives it; ids go into params as written, the server never narrows one to its " +
        "leaf. Over 16 KB, `declaration` is replaced by `declarationBytes` and `declarationUrl`. " +
        "A kind published before kinds carried this declaration returns no `declaration`: a " +
        "note says so, with `declarationUrl` of its published file and the block's `homepage` " +
        "when it names one.",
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

  server.registerTool(
    "set_block_params",
    {
      title: "Set Block Params",
      annotations: hints.destructive,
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
        "also holds other changes, or the new data would not give the params back; the error " +
        "names the paths. set_block_data writes the data directly then. Keys the kind accepts " +
        "but its params leave out are written too and do not show in get_block_params " +
        "afterwards: file handles (from get_file_handles), per-sample values, resource " +
        "settings. Give files here when the kind accepts them; set_block_data only when it " +
        "does not.\n\n" +
        "By default the call then waits (up to `timeout`) for the block's outputs to settle on " +
        "the new data, as set_block_data does; a wait that runs out is not an error.\n\n" +
        "Result: `{ ok, unchanged?, settled, waitedMs, readiness, outputs, outputsNote?, superseded?, " +
        "note? }`, " +
        "as set_block_data gives them, without the changed paths.",
      inputSchema: setBlockParamsInput,
    },
    async ({ projectId, wait, timeout, ...input }, call) => {
      return await ctx.withProject(projectId, async (project) => {
        const author = ctx.getAuthorMarker();
        const outcome = await writeBlockParams(project, author, input);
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
            // A skipped write leaves no marker to wait for.
            expectAuthor: outcome.unchanged ? undefined : author,
            call,
            notePrerun: true,
          })),
        });
      });
    },
  );
}
