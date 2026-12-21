import type { ServiceRequireFlags } from "../services";
import type { ArrayTypeUnion, Assert, Is, IsSubtypeOf } from "./type_utils";

/**
 * Block-specific feature flags. Define flags that are interpreted by the desktop app to select
 * appropriate API to expose into Model and UI runtimes.
 *
 * Flags are split into two categories:
 *   - supports... - those flags tells the desktop app that the block supports certain APIs, but can without them as well
 *   - requires... - those flags tells the desktop app that the block requires certain APIs, and if desktop app doesn't support it, it can't be used in the block
 */
export type BlockCodeFeatureFlags = Record<`supports${string}`, boolean | number | undefined> &
  Record<`requires${string}`, boolean | number | undefined>;

/**
 * Known block flags. Flags are set during model compilation, see `BlockModelV3` feature flags for more details and for initial values.
 */
export type BlockCodeKnownFeatureFlags = {
  readonly supportsLazyState?: boolean;
  readonly supportsPframeQueryRanking?: boolean;
  /** The block UI reads `columnLinks` from the block state, so the app computes them for it. */
  readonly supportsColumnLinks?: boolean;
  readonly requiresModelAPIVersion?: number;
  readonly requiresUIAPIVersion?: number;
  /**
   * Version of the host's `createPTable` the block needs:
   * - `2`: the host offers `createPTableV2`.
   * - `3`: `createPTableV2` loads only the partitions that the slices of a split column read,
   *   except for slices above a join.
   */
  readonly requiresCreatePTable?: number;
  readonly requiresPFramesVersion?: number;
  /**
   * The block may derive args while they are incomplete and keep them from running with
   * `argsIssues`. Set for every block the SDK builds. A runtime that does not know this flag
   * would run such incomplete args, so it must refuse the block.
   */
  readonly requiresArgsIssues?: boolean;
  /**
   * The block model reads a field of a resource together with its error. A runtime that does
   * not offer this read refuses the block. The SDK no longer sets it: a model checks the
   * runtime's `fieldErrorsSupport` and falls back to the old read. Blocks built with model 1.98.0 to 1.98.5 still carry it.
   */
  readonly requiresFieldErrors?: boolean;
} & ServiceRequireFlags;

/**
 * Required PFrames version. Bump this in lockstep with the `@milaboratories/pframes-rs-*`
 * version in `pnpm-workspace.yaml` so blocks built against the new SDK refuse to load on
 * older desktop apps.
 */
export const REQUIRES_PFRAMES_VERSION = 1_001_031;

export const AllSupportsFeatureFlags = [
  "supportsLazyState",
  "supportsPframeQueryRanking",
  "supportsColumnLinks",
] as const;

export const AllRequiresFeatureFlags = [
  "requiresUIAPIVersion",
  "requiresCreatePTable",
  "requiresPFramesVersion",
  "requiresModelAPIVersion",
  "requiresArgsIssues",
  "requiresFieldErrors",
] as const;

//
// Assertions
//

// This assertion ensures that BlockConfigV3KnownFeatureFlags is a subtype of BlockConfigV3FeatureFlags.
// It will produce a compile-time error if there's a mismatch.
type _KnownFlagsAreValidFlags = Assert<
  IsSubtypeOf<BlockCodeKnownFeatureFlags, BlockCodeFeatureFlags>
>;

// This check ensures that all keys in BlockConfigV3FeatureFlags are covered in the arrays above.
// It will produce a compile-time error if there's a mismatch.
// Adding a service to Services automatically satisfies this assertion via ServiceRequireFlags.
type _AllFlagsAreCovered = Assert<
  Is<
    keyof BlockCodeKnownFeatureFlags,
    | ArrayTypeUnion<typeof AllRequiresFeatureFlags, typeof AllSupportsFeatureFlags>
    | keyof ServiceRequireFlags
  >
>;
