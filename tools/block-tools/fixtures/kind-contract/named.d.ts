//#region ../node_modules/.pnpm/@platforma-sdk+block-kind@1.1.0/node_modules/@platforma-sdk/block-kind/dist/descriptor.d.ts
//#region src/descriptor.d.ts
/**
 * Compiled block-kind descriptor, schema version 1.
 *
 * The `kindSchema` discriminant lets future phases (template engine, sandbox)
 * introduce a `"v2"` arm; consumers narrow on `kindSchema`, so v1 descriptors
 * keep compiling untouched.
 *
 * `name` is the FULL npm package name of the kind, exactly as the template YAML
 * writes it (e.g. `@platforma-open/milaboratories.mixcr-clonotyping.kind`). The
 * S3 `{org, name}` path is always DERIVED from this npm name via the single
 * `npmNameToKindPath` helper — there is no separate `organization` field.
 *
 * A descriptor is not a types-only object: it carries `parseInitializationParams`, the
 * required runtime check of its params, so a kind package ships executable code.
 *
 * `BlockParams` is additionally pinned by a contravariant phantom slot (a
 * function-parameter position). Under `strictFunctionTypes` this blocks silent
 * structural widening between kinds of different param shapes: a kind typed for
 * `{ ref: PlRef; k: number }` is not assignable to one typed for `{ ref: PlRef }`.
 * The slot carries zero runtime bytes.
 */
interface CompiledBlockKindV1<BlockParams> {
  readonly kindSchema: "v1";
  readonly name: string;
  readonly version: string;
  /**
   * Runtime check of the params a block is initialized with, whenever they did not come from
   * a typed caller. Today that means params read out of a template file someone wrote by
   * hand, but the slot is not the template engine's: anything that initializes a block from
   * data it did not type — a wizard, a generated pipeline — arrives the same way.
   *
   * REQUIRED. Without it a bad value is not caught at the entry that carries it but
   * much later, or never — params typed `number[]` arriving as `["3","1","2"]` reach
   * the block's init and the workflow with no error anywhere, and a numeric sort
   * silently becomes a lexicographic one. A kind whose params are genuinely empty
   * still declares a parser; it just has no field to read, and returns none.
   *
   * Must THROW to reject, and must RETURN the params to use. Returning rather than
   * validating in place is what lets a parser strip keys the kind does not declare
   * and coerce what it chooses to coerce — its output is what the block receives.
   *
   * The signature is a plain function, so this package needs no validation library of its
   * own and a kind author picks their own tool. Plain TypeScript is the default, and what
   * the scaffold generates — `assertParamsObject` covers the part every kind shares, and each
   * field the contract requires is then read and checked in the open:
   *
   * ```ts
   * function parseInitializationParams(value: unknown): BlockParams {
   *   assertParamsObject(value);
   *
   *   const { numbers } = value;
   *   if (numbers !== undefined && !isNumberArray(numbers)) {
   *     throw new Error("'numbers' must be an array of numbers.");
   *   }
   *   return { numbers };
   * }
   * ```
   *
   * TypeScript checks the parser against the declared type, since it must return
   * `BlockParams` — so a check that forgets a required field does not compile. The reverse
   * (a check that accepts less than the type allows) is not caught, which is the honest
   * limit of this slot. Nor is a cast: `value as BlockParams` satisfies the signature and
   * verifies nothing, which is the one way to hold this slot open and get no value from it.
   *
   * Params reach it with references already in live `PlRef` form; on the pre-flight
   * check that happens before any block exists, the reference ids are placeholders,
   * so a parser must not treat a specific id as meaningful.
   */
  readonly parseInitializationParams: (value: unknown) => BlockParams;
  readonly __PHANTOM_BLOCK_PARAMS__?: (p: BlockParams) => void;
}
/** Current compiled-kind envelope. A discriminated union once later schemas land. */
type CompiledBlockKind<BlockParams> = CompiledBlockKindV1<BlockParams>;
//#endregion
//#region ../node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/helpers/typeAliases.d.cts
type Primitive = string | number | symbol | bigint | boolean | null | undefined;
type Scalars = Primitive | Primitive[];
//#endregion
//#region ../node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/types.d.cts
interface RefinementCtx {
  addIssue: (arg: IssueData) => void;
  path: (string | number)[];
}
type ZodRawShape = {
  [k: string]: ZodTypeAny;
};
type ZodTypeAny = ZodType<any, any, any>;
type TypeOf<T extends ZodType<any, any, any>> = T["_output"];
type input<T extends ZodType<any, any, any>> = T["_input"];
type output<T extends ZodType<any, any, any>> = T["_output"];
type CustomErrorParams = Partial<util.Omit<ZodCustomIssue, "code">>;
interface ZodTypeDef {
  errorMap?: ZodErrorMap | undefined;
  description?: string | undefined;
}
//#endregion
//#region ../node_modules/.pnpm/@milaboratories+pl-model-common@1.53.0/node_modules/@milaboratories/pl-model-common/dist/ref.d.ts
//#region src/ref.d.ts
declare const PlRef: ZodReadonly<ZodObject<{
  __isRef: ZodLiteral<true>;
  blockId: ZodString;
  name: ZodString;
  requireEnrichments: ZodOptional<ZodLiteral<true>>;
}, "strip", ZodTypeAny, {
  __isRef: true;
  blockId: string;
  name: string;
  requireEnrichments?: true | undefined;
}, {
  __isRef: true;
  blockId: string;
  name: string;
  requireEnrichments?: true | undefined;
}>>;
type PlRef = TypeOf<typeof PlRef>;
//#endregion
//#region src/types.d.ts
/**
 * This block's init-params contract — the shape a block of this kind receives
 * at creation, and exactly what a project template serializes for it: which
 * dataset the curves are drawn from (and an optional subset of it), the knobs that decide what gets computed,
 * and the naming shown on the block.
 *
 * Every field is optional. A block with no dataset picked is an ordinary state
 * the UI reaches, so export has to be able to write it and apply has to be able
 * to take it back; a contract that demanded `datasetRef` would make export and
 * apply stop being inverses. Whether a configuration is runnable is settled by
 * the model's `args` lambda, not here.
 *
 * `tableState` and `graphState` are absent: they are view state, which the
 * projection never hands out.
 */
type BlockParams = {
  datasetRef?: PlRef;
  /** A subset column (`pl7.app/isSubset`) the dataset is restricted to before the analysis. */
  filterRef?: PlRef;
  numPoints?: string;
  numIterations?: string;
  extrapolation?: boolean;
  mem?: number;
  cpu?: number;
  datasetLabel?: string;
  customBlockLabel?: string;
};
//#endregion
//#region src/index.d.ts
export declare const kind: CompiledBlockKind<BlockParams>;
//#endregion
export type { BlockParams };
