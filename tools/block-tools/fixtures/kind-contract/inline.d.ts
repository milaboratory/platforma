declare namespace external_d_exports {
  export { AnyZodObject, AnyZodTuple, ArrayCardinality, ArrayKeys, AssertArray, AsyncParseReturnType, BRAND, CatchallInput, CatchallOutput, CustomErrorParams, DIRTY, DenormalizedError, EMPTY_PATH, Effect, EnumLike, EnumValues, ErrorMapCtx, FilterEnum, INVALID, Indices, InnerTypeOfFunction, InputTypeOfTuple, InputTypeOfTupleWithRest, IpVersion, IssueData, KeySchema, NEVER, OK, ObjectPair, OuterTypeOfFunction, OutputTypeOfTuple, OutputTypeOfTupleWithRest, ParseContext, ParseInput, ParseParams, ParsePath, ParsePathComponent, ParseResult, ParseReturnType, ParseStatus, PassthroughType, PreprocessEffect, Primitive, ProcessedCreateParams, RawCreateParams, RecordType, Refinement, RefinementCtx, RefinementEffect, SafeParseError, SafeParseReturnType, SafeParseSuccess, Scalars, ZodType as Schema, SomeZodObject, StringValidation, SuperRefinement, SyncParseReturnType, TransformEffect, TypeOf, UnknownKeysParam, Values, Writeable, ZodAny, ZodAnyDef, ZodArray, ZodArrayDef, ZodBigInt, ZodBigIntCheck, ZodBigIntDef, ZodBoolean, ZodBooleanDef, ZodBranded, ZodBrandedDef, ZodCatch, ZodCatchDef, ZodCustomIssue, ZodDate, ZodDateCheck, ZodDateDef, ZodDefault, ZodDefaultDef, ZodDiscriminatedUnion, ZodDiscriminatedUnionDef, ZodDiscriminatedUnionOption, ZodEffects, ZodEffectsDef, ZodEnum, ZodEnumDef, ZodError, ZodErrorMap, ZodFirstPartySchemaTypes, ZodFirstPartyTypeKind, ZodFormattedError, ZodFunction, ZodFunctionDef, ZodIntersection, ZodIntersectionDef, ZodInvalidArgumentsIssue, ZodInvalidDateIssue, ZodInvalidEnumValueIssue, ZodInvalidIntersectionTypesIssue, ZodInvalidLiteralIssue, ZodInvalidReturnTypeIssue, ZodInvalidStringIssue, ZodInvalidTypeIssue, ZodInvalidUnionDiscriminatorIssue, ZodInvalidUnionIssue, ZodIssue, ZodIssueBase, ZodIssueCode, ZodIssueOptionalMessage, ZodLazy, ZodLazyDef, ZodLiteral, ZodLiteralDef, ZodMap, ZodMapDef, ZodNaN, ZodNaNDef, ZodNativeEnum, ZodNativeEnumDef, ZodNever, ZodNeverDef, ZodNonEmptyArray, ZodNotFiniteIssue, ZodNotMultipleOfIssue, ZodNull, ZodNullDef, ZodNullable, ZodNullableDef, ZodNullableType, ZodNumber, ZodNumberCheck, ZodNumberDef, ZodObject, ZodObjectDef, ZodOptional, ZodOptionalDef, ZodOptionalType, ZodParsedType, ZodPipeline, ZodPipelineDef, ZodPromise, ZodPromiseDef, ZodRawShape, ZodReadonly, ZodReadonlyDef, ZodRecord, ZodRecordDef, ZodType as ZodSchema, ZodSet, ZodSetDef, ZodString, ZodStringCheck, ZodStringDef, ZodSymbol, ZodSymbolDef, ZodTooBigIssue, ZodTooSmallIssue, ZodEffects as ZodTransformer, ZodTuple, ZodTupleDef, ZodTupleItems, ZodType, ZodTypeAny, ZodTypeDef, ZodUndefined, ZodUndefinedDef, ZodUnion, ZodUnionDef, ZodUnionOptions, ZodUnknown, ZodUnknownDef, ZodUnrecognizedKeysIssue, ZodVoid, ZodVoidDef, addIssueToContext, anyType as any, arrayType as array, arrayOutputType, baseObjectInputType, baseObjectOutputType, bigIntType as bigint, booleanType as boolean, coerce, custom, dateType as date, datetimeRegex, errorMap as defaultErrorMap, deoptional, discriminatedUnionType as discriminatedUnion, effectsType as effect, enumType as enum, functionType as function, getErrorMap, getParsedType, TypeOf as infer, inferFlattenedErrors, inferFormattedError, input, instanceOfType as instanceof, intersectionType as intersection, isAborted, isAsync, isDirty, isValid, late, lazyType as lazy, literalType as literal, makeIssue, mapType as map, mergeTypes, nanType as nan, nativeEnumType as nativeEnum, neverType as never, noUnrecognized, nullType as null, nullableType as nullable, numberType as number, objectType as object, objectInputType, objectOutputType, objectUtil, oboolean, onumber, optionalType as optional, ostring, output, pipelineType as pipeline, preprocessType as preprocess, promiseType as promise, quotelessJson, recordType as record, setType as set, setErrorMap, strictObjectType as strictObject, stringType as string, symbolType as symbol, effectsType as transformer, tupleType as tuple, typeToFlattenedError, typecast, undefinedType as undefined, unionType as union, unknownType as unknown, util, voidType as void };
}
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
//#region src/drivers/ls.d.ts
type ImportFileHandleUpload = `upload://upload/${string}`;
type ImportFileHandleIndex = `index://index/${string}`;
type ImportFileHandle = ImportFileHandleUpload | ImportFileHandleIndex;
declare const PlId: ZodString;
type PlId = Branded<TypeOf<typeof PlId>, "PlId">;
/**
 * This block's init-params contract — the study setup a creator or a project
 * template supplies to seed a new instance: which metadata columns the study
 * collects, how the sample column is named, how its datasets are configured,
 * and whichever of its files can be resolved from where the block lands.
 *
 * A file travels only when it is a storage reference: `index://` names a
 * `{storageId, path}` any installation carrying that storage can resolve, while
 * `upload://` carries a local path signed with the installation's own secret.
 * Samples travel with the files that produced them and not otherwise — samples
 * are created by importing files, so a sample arriving without its file would
 * be a row with metadata and no data, for the user to delete.
 *
 * Which of the two a given dataset gets is the exporting block's call, not this
 * contract's: both a fully populated dataset and a bare shell are ordinary
 * states of the block, so both are valid params.
 *
 * Every field is optional because a block may be created without a template, so
 * `init` keeps a default for each.
 */
export type BlockParams = Partial<{
  datasets: DSAny[];
  metadata: MTColumn[];
  sampleIds: PlId[];
  sampleLabelColumnLabel: string;
  sampleLabels: Record<PlId, string>;
  h5adFilesToPreprocess: ImportFileHandle[];
  seuratFilesToPreprocess: ImportFileHandle[];
}>;
/** *****  Metadata *******/
export type MTValueTypeLong = "Long";
export type MTValueTypeDouble = "Double";
export type MTValueTypeString = "String";
export interface MTColumnInfo {
  /**
   * Id of the metadata column, that is assigned when column is created and never changes.
   * Value of this field will also used in resulting PColumn domain, if global option is false.
   * If global is set to true, normalized label will be used.
   */
  id: string;
  /**
   * Human readable name of the metadata column.
   * Value of this field will be used in resulting PColumn domain, if global option is true.
   * String normalization proceduyre will be applied before setting the domain.
   */
  label: string;
  /**
   * Regulates identifier derivation, see description of the fields above.
   */
  global: boolean;
}
export interface MTDataDouble {
  valueType: MTValueTypeDouble;
  data: Record<PlId, number>;
}
export interface MTDataLong {
  valueType: MTValueTypeLong;
  data: Record<PlId, number>;
}
export interface MTDataString {
  valueType: MTValueTypeString;
  data: Record<PlId, string>;
}
export type MTColumn = (MTDataDouble | MTDataLong | MTDataString) & MTColumnInfo;
export type MTValueType = MTColumn["valueType"];
export interface IDSContent {
  gzipped: boolean;
}
/** Datasets that have data per sample */
export interface WithPerSampleData<T> extends IDSContent {
  data: Record<PlId, T>;
}
export type ReadIndex = "R1" | "R2" | "I1" | "I2";
export type ReadIndices = ReadIndex[];
export type FastqFileGroup = Partial<Record<ReadIndex, ImportFileHandle>>;
export interface DSContentFastq extends WithPerSampleData<FastqFileGroup> {
  type: "Fastq";
  readIndices: ReadIndex[];
}
export interface DSContentFasta extends WithPerSampleData<ImportFileHandle | null> {
  type: "Fasta";
}
export type Lane = string;
export interface DSContentMultilaneFastq extends WithPerSampleData<Record<Lane, FastqFileGroup>> {
  type: "MultilaneFastq";
  readIndices: ReadIndex[];
}
export interface TaggedDatasetRecord {
  lane?: string;
  tags: Record<string, string>;
  files: FastqFileGroup;
}
export interface DSContentTaggedFastq extends WithPerSampleData<TaggedDatasetRecord[]> {
  type: "TaggedFastq";
  readIndices: ReadIndex[];
  hasLanes: boolean;
  tags: string[];
}
export interface DSContentXsv extends WithPerSampleData<ImportFileHandle | null> {
  type: "Xsv";
  xsvType: "csv" | "tsv";
}
export interface TaggedXsvDatasetRecord {
  tags: Record<string, string>;
  file: ImportFileHandle;
}
export interface DSContentTaggedXsv extends WithPerSampleData<TaggedXsvDatasetRecord[]> {
  type: "TaggedXsv";
  xsvType: "csv" | "tsv";
  tags: string[];
}
export interface TaggedAb1DatasetRecord {
  tags: Record<string, string>;
  file: ImportFileHandle;
}
/** Sanger chromatograms. Tags carry whatever distinguishes traces of one sample, e.g. the sequencing primer. */
export interface DSContentTaggedAb1 extends WithPerSampleData<TaggedAb1DatasetRecord[]> {
  type: "TaggedAb1";
  tags: string[];
}
export type CellRangerMtxRole = "matrix.mtx" | "features.tsv" | "barcodes.tsv";
export type CellRangerMtxFileGroup = Partial<Record<CellRangerMtxRole, ImportFileHandle>>;
export interface DSContentCellRangerMtx extends WithPerSampleData<CellRangerMtxFileGroup> {
  type: "CellRangerMTX";
}
export interface DSContentH5ad extends WithPerSampleData<ImportFileHandle | null> {
  type: "H5AD";
}
export interface DSContentH5 extends WithPerSampleData<ImportFileHandle | null> {
  type: "H5";
}
export interface DSContentSeurat extends WithPerSampleData<ImportFileHandle | null> {
  type: "Seurat";
}
/** Datasets that have data per sample */
export interface WithSampleGroupsData<T> extends IDSContent {
  data: Record<PlId, T>;
  sampleGroups: Record<PlId, Record<PlId, string>> | undefined;
  groupLabels: Record<PlId, string>;
}
export interface DSContentBulkCountMatrix extends WithSampleGroupsData<ImportFileHandle | null> {
  type: "BulkCountMatrix";
  xsvType: "csv" | "tsv";
}
/**
 * One row in the Multiplexing Rules table. The same `(sampleGroupId, sampleId)`
 * pair may appear multiple times — those entries represent per-sample
 * alternatives (outer OR). `barcodes` keys are the dataset's declared
 * `barcodeTags`; a multi-key record is an AND combination across tags.
 *
 * `ruleId` is a stable, block-local identifier used for ag-grid row identity,
 * selection state across re-renders, and rule deletion. Plain string — these
 * ids never leave the block, so they don't need to be globally unique PlIds.
 */
export interface BarcodeRule {
  ruleId: string;
  sampleGroupId: PlId;
  sampleId: PlId;
  barcodes: Record<string, string>;
}
export interface DSContentMultiplexedFastq extends WithSampleGroupsData<FastqFileGroup> {
  type: "MultiplexedFastq";
  readIndices: ReadIndex[];
  /** Ordered, user-declared list of barcode tag names. */
  barcodeTags: string[];
  /** Flat per-sample multiplexing rules. */
  barcodeRules: BarcodeRule[];
}
export interface DSContentMultiSampleH5ad extends WithSampleGroupsData<ImportFileHandle | null> {
  type: "MultiSampleH5AD";
  sampleColumnName?: string;
}
export interface DSContentMultiSampleSeurat extends WithSampleGroupsData<ImportFileHandle | null> {
  type: "MultiSampleSeurat";
  sampleColumnName?: string;
}
/** A long CSV/TSV table: one row per sample × record, samples told apart by one column. */
export interface DSContentMultiSampleXsv extends WithSampleGroupsData<ImportFileHandle | null> {
  type: "MultiSampleXsv";
  xsvType: "csv" | "tsv";
  sampleColumnName: string;
}
export type DSContent = DSContentFastq | DSContentMultilaneFastq | DSContentTaggedFastq | DSContentFasta | DSContentXsv | DSContentTaggedXsv | DSContentTaggedAb1 | DSContentBulkCountMatrix | DSContentCellRangerMtx | DSContentMultiplexedFastq | DSContentH5ad | DSContentH5 | DSContentSeurat | DSContentMultiSampleH5ad | DSContentMultiSampleSeurat | DSContentMultiSampleXsv;
export interface Dataset<ContentType> {
  id: PlId;
  label: string;
  content: ContentType;
}
export type DSAny = Dataset<DSContent>;
export type DSFasta = Dataset<DSContentFasta>;
export type DSFastq = Dataset<DSContentFastq>;
export type DSMultilaneFastq = Dataset<DSContentMultilaneFastq>;
export type DSTaggedFastq = Dataset<DSContentTaggedFastq>;
export type DSXsv = Dataset<DSContentXsv>;
export type DSTaggedXsv = Dataset<DSContentTaggedXsv>;
export type DSTaggedAb1 = Dataset<DSContentTaggedAb1>;
export type DSCellRangerMtx = Dataset<DSContentCellRangerMtx>;
export type DSBulkCountMatrix = Dataset<DSContentBulkCountMatrix>;
export type DSMultiplexedFastq = Dataset<DSContentMultiplexedFastq>;
export type DSH5ad = Dataset<DSContentH5ad>;
export type DSH5 = Dataset<DSContentH5>;
export type DSSeurat = Dataset<DSContentSeurat>;
export type DSMultiSampleH5ad = Dataset<DSContentMultiSampleH5ad>;
export type DSMultiSampleSeurat = Dataset<DSContentMultiSampleSeurat>;
export type DSMultiSampleXsv = Dataset<DSContentMultiSampleXsv>;
export type DSType = DSAny["content"]["type"];
export type DSGrouped = DSBulkCountMatrix | DSMultiSampleH5ad | DSMultiplexedFastq | DSMultiSampleSeurat | DSMultiSampleXsv;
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
export declare const kind: CompiledBlockKind<Partial<{
  datasets: DSAny[];
  metadata: MTColumn[];
  sampleIds: PlId[];
  sampleLabelColumnLabel: string;
  sampleLabels: Record<PlId, string>;
  h5adFilesToPreprocess: ImportFileHandle[];
  seuratFilesToPreprocess: ImportFileHandle[];
}>>;
export type { ImportFileHandle, PlId };
