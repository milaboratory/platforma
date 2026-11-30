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
//#region ../node_modules/.pnpm/@milaboratories+pl-model-common@1.53.0/node_modules/@milaboratories/pl-model-common/dist/json.d.ts
//#region src/json.d.ts
type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonValue[] | {
  [key: string]: JsonValue;
};
type NotAssignableToJson = bigint | symbol | Function;
type JsonCompatible<T> = unknown extends T ? unknown : [T] extends [JsonValue] ? T : [T] extends [NotAssignableToJson] ? never : { [P in keyof T]: [Exclude<T[P], undefined>] extends [JsonValue] ? T[P] : [Exclude<T[P], undefined>] extends [NotAssignableToJson] ? never : JsonCompatible<T[P]>; };
type CanonicalizedJson<T = unknown> = JsonCompatible<T> extends never ? never : string & {
  __json_canonicalized: T;
};
//#endregion
//#region ../node_modules/.pnpm/@milaboratories+helpers@1.14.5/node_modules/@milaboratories/helpers/dist/types/brand.d.ts
//#region src/types/brand.d.ts
/**
 * Phantom-property brand. The key is a plain string literal rather than a
 * `unique symbol` so the resulting type stays fully nameable across packages.
 *
 * A `unique symbol` key forces TS, when forced to expand `Branded<T, B>` into
 * its structural form (e.g. inside `Record<BrandedUnion, V>` index signatures
 * during dts emit), to write out `typeof __brand` — a value-level reference
 * to the symbol. If the symbol's declaring module isn't reachable from the
 * compilation root, dts emit fails with TS4023 ("cannot be named"). Using a
 * string key sidesteps this entirely: `{ __brand: B }` is a plain structural
 * type, nameable from anywhere.
 *
 * Phantom keys provide compile-time discrimination only — two different brand
 * tags `B1 ≠ B2` make `Branded<T, B1>` and `Branded<T, B2>` mutually
 * incompatible regardless of whether the key is a symbol or a string.
 */
type Branded<T, B> = T & {
  readonly __brand: B;
};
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
/** Primary dataset reference with an optional filter. */
type PrimaryRef = {
  readonly __isPrimaryRef: "v1";
  readonly column: PlRef;
  readonly filter?: PlRef;
};
/** Many-to-one linker hop. */
type EnrichmentLinkerStep = {
  readonly type: "linker";
  readonly linker: PObjectId;
};
/** Step from primary to hit. `path[0]` applied first. */
type EnrichmentStep = EnrichmentLinkerStep;
/**
 * Enrichment column reached via {@link path} linker hops; omitted means zero-hop.
 * `hit` and `path[].linker` are global-form {@link PObjectId}s
 * (`canonicalize({ __isRef: true, blockId, name })`) which the workflow decodes
 * to a PlRef before resolving. For a prerun-sourced hop, supply a resolved
 * `{spec, data}` map in place of the id — `tableBuilder` accepts both.
 */
type EnrichmentRef = {
  readonly __isEnrichment: "v1";
  readonly hit: PObjectId;
  readonly path?: readonly EnrichmentStep[];
  readonly qualifications?: readonly AxisQualification[];
};
/** {@link EnrichmentRef} plus the export header label. */
type LabeledEnrichmentRef = {
  readonly ref: EnrichmentRef;
  readonly label: string;
};
/** Auto-attached enrichment payload; not user-picked. */
type LabeledEnrichmentRefs = readonly LabeledEnrichmentRef[];
//#endregion
//#region ../node_modules/.pnpm/@milaboratories+pl-model-common@1.53.0/node_modules/@milaboratories/pl-model-common/dist/drivers/pframe/spec/selectors.d.ts
/** Single axis selector */
interface SingleAxisSelector {
  /** Axis name (required) */
  name: string;
  /** Axis type (optional) */
  type?: AxisValueType;
  /** Domain requirements (optional) */
  domain?: Domain;
  /** Context-domain requirements (optional) */
  contextDomain?: Domain;
  /** Parent axes requirements (optional) */
  parentAxes?: SingleAxisSelector[];
}
/** Qualification applied to a single axis to make it compatible during integration. */
interface AxisQualification {
  /** Axis selector identifying which axis is qualified. */
  readonly axis: SingleAxisSelector;
  /** Additional context domain entries applied to the axis. */
  readonly contextDomain: Record<string, string>;
}
//#endregion
//#region ../node_modules/.pnpm/@milaboratories+pl-model-common@1.53.0/node_modules/@milaboratories/pl-model-common/dist/pool/spec.d.ts
type LocalPObjectKey = {
  resolvePath: string[];
  name: string;
};
type LocalPObjectId = Branded<CanonicalizedJson<LocalPObjectKey>, "LocalPObjectId">;
type GlobalPObjectKey = PlRef;
type GlobalPObjectId = Branded<CanonicalizedJson<GlobalPObjectKey>, "GlobalPObjectId">;
/** Stable PObject id */
type PObjectId = LocalPObjectId | GlobalPObjectId;
//#endregion
//#region ../node_modules/.pnpm/@milaboratories+pl-model-common@1.53.0/node_modules/@milaboratories/pl-model-common/dist/drivers/pframe/spec/spec.d.ts
//#region src/drivers/pframe/spec/spec.d.ts
declare const ValueType: {
  readonly Int: "Int";
  readonly Long: "Long";
  readonly Float: "Float";
  readonly Double: "Double";
  readonly String: "String";
  readonly Bytes: "Bytes";
};
type AxisValueType = Extract<ValueType, "Int" | "Long" | "String">;
/** PFrame columns and axes within them may store one of these types. */
type ValueType = (typeof ValueType)[keyof typeof ValueType];
type Metadata = Record<string, string>;
declare const Domain: {
  readonly Alphabet: "pl7.app/alphabet";
  readonly BlockId: "pl7.app/blockId";
  readonly VDJ: {
    readonly Clustering: {
      readonly BlockId: "pl7.app/vdj/clustering/blockId";
    };
    readonly ScClonotypeChain: {
      readonly Index: "pl7.app/vdj/scClonotypeChain/index";
    };
  };
};
type Domain = Metadata & Partial<{
  [Domain.Alphabet]: "nucleotide" | "aminoacid" | (string & {});
  [Domain.BlockId]: string;
  [Domain.VDJ.ScClonotypeChain.Index]: "primary" | "secondary" | (string & {});
}>;
//#endregion
//#region ../node_modules/.pnpm/@platforma-sdk+model@1.85.2/node_modules/@platforma-sdk/model/dist/components/PlDatasetSelector/dataset_selection.d.ts
/**
 * Picked dataset bundle emitted by `PlDatasetSelector`. Stored opaquely in
 * block data; block authors unbundle inside their args resolver.
 */
type DatasetSelection = {
  readonly __isDatasetSelection: "v1";
  readonly primary: PrimaryRef;
  readonly enrichments?: LabeledEnrichmentRefs;
};
//#endregion
//#region src/index.d.ts
/**
 * This block's init-params contract — what a project template supplies to seed a
 * new instance.
 *
 * The dataset the block scores, and the two confidence gates: they decide which
 * residues are trusted enough to score, so they are real configuration.
 *
 * `dataset` is the selection the dataset picker made: a reference to the
 * predicted structures of an upstream block. A project template names its
 * blocks, and a block created from one receives the reference pointing at the
 * block made from the same entry, so a project made from a template scores the
 * structures the original one did. A template may leave it out and have the
 * dataset picked afterwards.
 *
 * `tableState` is view state, and `customBlockLabel` is a label the user types
 * over a derived default — neither is configuration, and both are absent.
 *
 * Every field is optional so a template can seed any of them alone; the model's
 * `init` keeps a default behind each gate.
 */
export type BlockParams = {
  /** The predicted structures to score, as the dataset picker emits them. */
  dataset?: DatasetSelection;
  /** Framework-region confidence gate, in ångström. */
  frConfThresh?: number;
  /** CDR confidence gate, in ångström. */
  cdrConfThresh?: number;
};
export declare const kind: CompiledBlockKind<BlockParams>;
//#endregion
