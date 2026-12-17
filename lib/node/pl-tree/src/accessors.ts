import type { PlTreeResource, PlTreeState } from "./state";
import type {
  AccessorProvider,
  ComputableCtx,
  ComputableHooks,
  UsageGuard,
} from "@milaboratories/computable";
import {
  resourceIdToString,
  resourceTypesEqual,
  resourceTypeToString,
  ResourceType,
  OptionalSignedResourceId,
  SignedResourceId,
} from "@milaboratories/pl-client";
import type { ValueAndError } from "./value_and_error";
import { mapValueAndError } from "./value_and_error";
import type {
  CommonFieldTraverseOps,
  FieldTraversalStep,
  GetFieldStep,
  ResourceTraversalOps,
} from "./traversal_ops";
import type { ValueOrError } from "./value_or_error";
import { parsePlError } from "@milaboratories/pl-errors";
import { notEmpty } from "@milaboratories/ts-helpers";
/** Error encountered during traversal in field or resource. */
export class PlError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export type TreeAccessorData = {
  readonly treeProvider: () => PlTreeState;
  readonly hooks?: ComputableHooks;
};

export type TreeAccessorInstanceData = {
  readonly guard: UsageGuard;
  readonly ctx: ComputableCtx;
};

export function isPlTreeEntry(obj: unknown): obj is PlTreeEntry {
  return (
    typeof obj === "object" &&
    obj !== null &&
    (obj as any)["__pl_tree_type_marker__"] === "PlTreeEntry"
  );
}

export function isPlTreeEntryAccessor(obj: unknown): obj is PlTreeEntryAccessor {
  return (
    typeof obj === "object" &&
    obj !== null &&
    (obj as any)["__pl_tree_type_marker__"] === "PlTreeEntryAccessor"
  );
}

export function isPlTreeNodeAccessor(obj: unknown): obj is PlTreeNodeAccessor {
  return (
    typeof obj === "object" &&
    obj !== null &&
    (obj as any)["__pl_tree_type_marker__"] === "PlTreeNodeAccessor"
  );
}

/** Main entry point for using PlTree in reactive setting */
export class PlTreeEntry implements AccessorProvider<PlTreeEntryAccessor> {
  private readonly __pl_tree_type_marker__ = "PlTreeEntry";

  constructor(
    private readonly accessorData: TreeAccessorData,
    public readonly rid: SignedResourceId, // only for runtime. Not exposing rid at all causes too much pain. Never persist this anywhere.
  ) {}

  public createAccessor(ctx: ComputableCtx, guard: UsageGuard): PlTreeEntryAccessor {
    return new PlTreeEntryAccessor(this.accessorData, this.accessorData.treeProvider(), this.rid, {
      ctx,
      guard,
    });
  }

  /**
   * Tree TreeEntry ID suitable for persistence and use in names (files/objects/whatever), as it does not
   * contain signature which can change from session to session.
   */
  public get id(): string {
    return resourceIdToString(this.rid);
  }

  public toJSON(): string {
    return this.toString();
  }

  public toString(): string {
    return `[ENTRY:${resourceIdToString(this.rid)}]`;
  }
}

function getResourceFromTree(
  accessorData: TreeAccessorData,
  tree: PlTreeState,
  instanceData: TreeAccessorInstanceData,
  rid: SignedResourceId,
  ops: ResourceTraversalOps,
): PlTreeNodeAccessor {
  const acc = new PlTreeNodeAccessor(
    accessorData,
    tree,
    tree.get(instanceData.ctx.watcher, rid),
    instanceData,
  );

  if (!ops.ignoreError) {
    const err = acc.getError();
    if (err !== undefined)
      throw parsePlError(notEmpty(err.getDataAsString()), acc.id, acc.resourceType);
  }

  if (
    ops.assertResourceType !== undefined &&
    (Array.isArray(ops.assertResourceType)
      ? ops.assertResourceType.findIndex((rt) => resourceTypesEqual(rt, acc.resourceType)) === -1
      : !resourceTypesEqual(ops.assertResourceType, acc.resourceType))
  )
    throw new Error(
      `wrong resource type ${resourceTypeToString(acc.resourceType)} but expected ${ops.assertResourceType}`,
    );

  return acc;
}

export class PlTreeEntryAccessor {
  private readonly __pl_tree_type_marker__ = "PlTreeEntryAccessor";

  constructor(
    private readonly accessorData: TreeAccessorData,
    private readonly tree: PlTreeState,
    private readonly rid: SignedResourceId,
    private readonly instanceData: TreeAccessorInstanceData,
  ) {}

  node(ops: ResourceTraversalOps = {}): PlTreeNodeAccessor {
    this.instanceData.guard();

    // this is the only entry point to acquire a PlTreeNodeAccessor,
    // so this is the only point where we should attach the hooks
    if (this.accessorData.hooks !== undefined)
      this.instanceData.ctx.attacheHooks(this.accessorData.hooks);

    return getResourceFromTree(this.accessorData, this.tree, this.instanceData, this.rid, ops);
  }
}

/**
 * Helper type to simplify implementation of APIs requiring type information.
 * */
export type ResourceInfo = {
  readonly id: SignedResourceId;
  readonly type: ResourceType;
};

/**
 * Can be called only when a ctx is provided, because pl tree entry is a computable entity.
 * @deprecated
 * */
export function treeEntryToResourceInfo(res: PlTreeEntry | ResourceInfo, ctx: ComputableCtx) {
  if (res instanceof PlTreeEntry) return ctx.accessor(res).node().resourceInfo;

  return res;
}

/**
 * API contracts:
 *   - API never return {@link NullSignedResourceId}, absence of link is always modeled as `undefined`
 *
 * Important: never store instances of this class, always get fresh instance from {@link PlTreeState} accessor.
 * */
export class PlTreeNodeAccessor {
  private readonly __pl_tree_type_marker__ = "PlTreeNodeAccessor";

  constructor(
    private readonly accessorData: TreeAccessorData,
    private readonly tree: PlTreeState,
    private readonly resource: PlTreeResource,
    private readonly instanceData: TreeAccessorInstanceData,
  ) {}

  public get id(): SignedResourceId {
    this.instanceData.guard();
    return this.resource.id;
  }

  public get originalId(): OptionalSignedResourceId {
    this.instanceData.guard();
    return this.resource.originalResourceId;
  }

  public get resourceType(): ResourceType {
    this.instanceData.guard();
    return this.resource.type;
  }

  public get resourceInfo(): ResourceInfo {
    return { id: this.id, type: this.resourceType };
  }

  private getResourceFromTree(
    rid: SignedResourceId,
    ops: ResourceTraversalOps,
  ): PlTreeNodeAccessor {
    return getResourceFromTree(this.accessorData, this.tree, this.instanceData, rid, ops);
  }

  public traverse(
    ...steps: [
      Omit<FieldTraversalStep, "errorIfFieldNotSet"> & {
        errorIfFieldNotSet: true;
      },
    ]
  ): PlTreeNodeAccessor;
  public traverse(...steps: (FieldTraversalStep | string)[]): PlTreeNodeAccessor | undefined;
  public traverse(...steps: (FieldTraversalStep | string)[]): PlTreeNodeAccessor | undefined {
    return this.traverseWithCommon({}, ...steps);
  }

  public traverseOrError(
    ...steps: [
      Omit<FieldTraversalStep, "errorIfFieldNotSet"> & {
        errorIfFieldNotSet: true;
      },
    ]
  ): ValueOrError<PlTreeNodeAccessor, Error>;
  public traverseOrError(
    ...steps: (FieldTraversalStep | string)[]
  ): ValueOrError<PlTreeNodeAccessor, Error> | undefined;
  public traverseOrError(
    ...steps: (FieldTraversalStep | string)[]
  ): ValueOrError<PlTreeNodeAccessor, Error> | undefined {
    return this.traverseOrErrorWithCommon({}, ...steps);
  }

  public traverseWithCommon(
    commonOptions: CommonFieldTraverseOps,
    ...steps: (FieldTraversalStep | string)[]
  ): PlTreeNodeAccessor | undefined {
    const result = this.traverseOrErrorWithCommon(commonOptions, ...steps);
    if (result === undefined) return undefined;

    if (!result.ok) throw result.error;
    return result.value;
  }

  public traverseOrErrorWithCommon(
    commonOptions: CommonFieldTraverseOps,
    ...steps: (FieldTraversalStep | string)[]
  ): ValueOrError<PlTreeNodeAccessor, Error> | undefined {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    let current: PlTreeNodeAccessor = this;

    for (const _step of steps) {
      const step: FieldTraversalStep =
        typeof _step === "string"
          ? {
              ...commonOptions,
              field: _step,
            }
          : { ...commonOptions, ..._step };

      const next = current.getField(step);

      if (next === undefined) return undefined;

      if (step.pureFieldErrorToUndefined && next.value === undefined && next.error !== undefined)
        return undefined;

      if ((!step.ignoreError || next.value === undefined) && next.error !== undefined)
        return {
          ok: false,

          // FIXME: in next tickets we'll allow Errors to be thrown.
          error: parsePlError(
            notEmpty(next.error.getDataAsString()),
            current.id,
            current.resourceType,
            step.field,
          ),
        };

      if (next.value === undefined) {
        if (step.errorIfFieldNotSet)
          return {
            ok: false,
            error: new Error(
              `field have no assigned value ${step.field} of ${resourceIdToString(current.id)}`,
            ),
          };
        // existing but unpopulated field is unstable because it must be resolved at some point,
        // unless its resource is final and so never will be
        if (!current.resource.finalState && !step.stableIfNotResolved) {
          this.onUnstableLambda("unpopulated_field:" + step.field);
        }
        return undefined;
      }

      current = next.value;
    }
    return { ok: true, value: current };
  }

  private readonly onUnstableLambda = (marker: string) => {
    this.instanceData.ctx.markUnstable(marker);
  };

  public getField(
    _step:
      | (Omit<GetFieldStep, "errorIfFieldNotFound"> & { errorIfFieldNotFound: true })
      | (Omit<GetFieldStep, "errorIfFieldNotSet"> & { errorIfFieldNotSet: true }),
  ): ValueAndError<PlTreeNodeAccessor>;
  public getField(_step: GetFieldStep | string): ValueAndError<PlTreeNodeAccessor> | undefined;
  public getField(_step: GetFieldStep | string): ValueAndError<PlTreeNodeAccessor> | undefined {
    this.instanceData.guard();
    const step: GetFieldStep = typeof _step === "string" ? { field: _step } : _step;

    const ve = this.resource.getField(this.instanceData.ctx.watcher, step, this.onUnstableLambda);

    if (ve === undefined) return undefined;

    return mapValueAndError(ve, (rid) => this.getResourceFromTree(rid, { ignoreError: true }));
  }

  public getInputsLocked(): boolean {
    this.instanceData.guard();
    const result = this.resource.getInputsLocked(this.instanceData.ctx.watcher);
    if (!result) this.instanceData.ctx.markUnstable("inputs_unlocked:" + this.resourceType.name);
    return result;
  }

  public getOutputsLocked(): boolean {
    this.instanceData.guard();
    const result = this.resource.getOutputsLocked(this.instanceData.ctx.watcher);
    if (!result) this.instanceData.ctx.markUnstable("outputs_unlocked:" + this.resourceType.name);
    return result;
  }

  /**
   * Whether the resource is ready or failed. A resource not yet ready makes the computable unstable,
   * unless `stableIfNotReady` is set: for a reader that reports the readiness itself, such as a
   * status, a resource still being computed is a stable answer, not a value still loading.
   */
  public getIsReadyOrError(opts: { stableIfNotReady?: boolean } = {}): boolean {
    this.instanceData.guard();
    const result = this.resource.getIsReadyOrError(this.instanceData.ctx.watcher);
    if (!result && !opts.stableIfNotReady) {
      this.instanceData.ctx.markUnstable("not_ready:" + this.resourceType.name);
    }
    return result;
  }

  public getIsFinal() {
    this.instanceData.guard();
    return this.resource.getIsFinal(this.instanceData.ctx.watcher);
  }

  public getError(): PlTreeNodeAccessor | undefined {
    this.instanceData.guard();
    const rid = this.resource.getError(this.instanceData.ctx.watcher);
    if (rid === undefined)
      // absence of error always considered as stable
      return undefined;
    return this.getResourceFromTree(rid, {});
  }

  public hasData(): boolean {
    this.instanceData.guard();
    return this.resource.data !== undefined;
  }

  public getData(): Uint8Array | undefined {
    this.instanceData.guard();
    return this.resource.data;
  }

  public getDataAsString(): string | undefined {
    this.instanceData.guard();
    return this.resource.getDataAsString();
  }

  public getDataAsJson<T = unknown>(): T | undefined {
    this.instanceData.guard();
    return this.resource.getDataAsJson<T>();
  }

  public listInputFields(): string[] {
    this.instanceData.guard();
    this.getInputsLocked(); // will set unstable if not locked
    return this.resource.listInputFields(this.instanceData.ctx.watcher);
  }

  public listOutputFields(): string[] {
    this.instanceData.guard();
    this.getOutputsLocked(); // will set unstable if not locked
    return this.resource.listOutputFields(this.instanceData.ctx.watcher);
  }

  public listDynamicFields(): string[] {
    this.instanceData.guard();
    return this.resource.listDynamicFields(this.instanceData.ctx.watcher);
  }

  /**
   * Every field of the resource, whatever its type, for a reader that does not know which type the
   * backend gave them. Watches the field list of all three types.
   *
   * Marks the computable unstable while the lists can still grow, as {@link listInputFields} and
   * {@link listOutputFields} do, so `awaitStableValue` does not settle on a partial list.
   */
  public listFields(): string[] {
    this.instanceData.guard();
    this.getInputsLocked(); // will set unstable if not locked
    this.getOutputsLocked(); // will set unstable if not locked
    return this.resource.listFields(this.instanceData.ctx.watcher);
  }

  public getKeyValue(key: string, unstableIfNotFound: boolean = false): Uint8Array | undefined {
    this.instanceData.guard();
    const result = this.resource.getKeyValue(this.instanceData.ctx.watcher, key);
    if (result === undefined && unstableIfNotFound)
      this.instanceData.ctx.markUnstable("key_not_found_b:" + key);
    return result;
  }

  /** @deprecated */
  public getKeyValueString(key: string): string | undefined {
    return this.getKeyValueAsString(key);
  }

  public getKeyValueAsString(key: string, unstableIfNotFound: boolean = false): string | undefined {
    this.instanceData.guard();
    const result = this.resource.getKeyValueString(this.instanceData.ctx.watcher, key);
    if (result === undefined && unstableIfNotFound)
      this.instanceData.ctx.markUnstable("key_not_found_s:" + key);
    return result;
  }

  /**
   * Every KV entry whose key starts with `prefix`, values as UTF-8 text. Watches the key set under
   * `prefix` and every entry returned, so an entry under the prefix appearing, disappearing or
   * changing value re-runs the reader, and one outside it does not. See
   * {@link PlTreeResource.listKeyValues} on ordering and on stability.
   */
  public listKeyValuesAsString(prefix: string = ""): { key: string; value: string }[] {
    this.instanceData.guard();
    return this.resource.listKeyValuesString(this.instanceData.ctx.watcher, prefix);
  }

  public getKeyValueAsJson<T = unknown>(
    key: string,
    unstableIfNotFound: boolean = false,
  ): T | undefined {
    this.instanceData.guard();
    const result = this.resource.getKeyValueAsJson<T>(this.instanceData.ctx.watcher, key);
    if (result === undefined) {
      if (unstableIfNotFound) this.instanceData.ctx.markUnstable("key_not_found_j:" + key);
      return undefined;
    }
    return result;
  }

  /**
   * Can be used to pass a higher level accessor that will wrap the resource and throw its
   * errors on node resolution.
   * */
  public toEntryAccessor(): PlTreeEntryAccessor {
    return new PlTreeEntryAccessor(this.accessorData, this.tree, this.id, this.instanceData);
  }

  /** Can be passed to nested computable. */
  public persist(): PlTreeEntry {
    return new PlTreeEntry(this.accessorData, this.resource.id);
  }
}

/** Reactive provider for the current root SET of a multi-root tree. Mirrors {@link PlTreeEntry}:
 * reading it inside a Computable tracks the root set as a dependency, so the Computable
 * recomputes when discovered roots appear or disappear. */
export class PlTreeRootsEntry implements AccessorProvider<PlTreeRootsAccessor> {
  private readonly __pl_tree_type_marker__ = "PlTreeRootsEntry";

  constructor(private readonly accessorData: TreeAccessorData) {}

  public createAccessor(ctx: ComputableCtx, guard: UsageGuard): PlTreeRootsAccessor {
    return new PlTreeRootsAccessor(this.accessorData, this.accessorData.treeProvider(), {
      ctx,
      guard,
    });
  }

  public toJSON(): string {
    return "[ROOTS-ENTRY]";
  }

  public toString(): string {
    return "[ROOTS-ENTRY]";
  }
}

export function isPlTreeRootsEntry(obj: unknown): obj is PlTreeRootsEntry {
  return (
    typeof obj === "object" &&
    obj !== null &&
    (obj as any)["__pl_tree_type_marker__"] === "PlTreeRootsEntry"
  );
}

/** Accessor over the current roots of a multi-root tree. Reading any of its methods tracks
 * the root set as a dependency (via {@link PlTreeState.getRoots}). */
export class PlTreeRootsAccessor {
  private readonly __pl_tree_type_marker__ = "PlTreeRootsAccessor";

  constructor(
    private readonly accessorData: TreeAccessorData,
    private readonly tree: PlTreeState,
    private readonly instanceData: TreeAccessorInstanceData,
  ) {}

  /** Current root ids. */
  public rootIds(): SignedResourceId[] {
    this.instanceData.guard();
    return this.tree.getRoots(this.instanceData.ctx.watcher);
  }

  /** Current roots as node accessors, ready to traverse. */
  public nodes(ops: ResourceTraversalOps = {}): PlTreeNodeAccessor[] {
    this.instanceData.guard();

    // mirror PlTreeEntryAccessor.node(): attach polling hooks on first node acquisition
    if (this.accessorData.hooks !== undefined)
      this.instanceData.ctx.attacheHooks(this.accessorData.hooks);

    return this.tree
      .getRoots(this.instanceData.ctx.watcher)
      .map((rid) => getResourceFromTree(this.accessorData, this.tree, this.instanceData, rid, ops));
  }

  /** Current roots as entries, for persisting per-root sub-Computables. */
  public entries(): PlTreeEntry[] {
    this.instanceData.guard();
    return this.tree
      .getRoots(this.instanceData.ctx.watcher)
      .map((rid) => new PlTreeEntry(this.accessorData, rid));
  }
}

export function isPlTreeRootsAccessor(obj: unknown): obj is PlTreeRootsAccessor {
  return (
    typeof obj === "object" &&
    obj !== null &&
    (obj as any)["__pl_tree_type_marker__"] === "PlTreeRootsAccessor"
  );
}
