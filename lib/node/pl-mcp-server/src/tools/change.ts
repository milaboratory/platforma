import type { Refusal } from "./errors";
import { refusalResult, textResult, type TextResultOptions } from "./types";

/** A change that was refused: nothing was changed, `refusal` says why. */
export type Refused = { kind: "refused"; refusal: Refusal };

/** A change that was made: `change` holds the fields of the answer that say what it did. */
export type Changed<C> = { kind: "changed"; change: C };

/**
 * What a tool that changes a project (adds, writes, updates, removes, runs or stops a block) did:
 * refused, or the change made, with the block's readiness after it where the tool gives one.
 */
export type ChangeOutcome<C> = Refused | Changed<C>;

/** A refused change. */
export function refused(refusal: Refusal): Refused {
  return { kind: "refused", refusal };
}

/** A change made. */
export function changed<C>(change: C): Changed<C> {
  return { kind: "changed", change };
}

/**
 * The answer of a tool that changes a project: the error result of its refusal (see
 * `refusalResult`), or the JSON of what it changed (see `textResult`, which `options` go to).
 * Every changing tool answers through here.
 */
export function changeResult<C>(outcome: ChangeOutcome<C>, options?: TextResultOptions) {
  return outcome.kind === "refused"
    ? refusalResult(outcome.refusal)
    : textResult(outcome.change, options);
}
