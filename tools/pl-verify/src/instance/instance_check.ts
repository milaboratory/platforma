import type { CheckId } from "./check_catalog";
import type { CheckOutcome } from "./check_result";
import type { VerifyContext } from "./verify_context";

/**
 * InstanceCheckNeeds is what a check needs before it runs:
 * - "backend": the backend answers (INS-BE-01 passed);
 * - "session": a signed-in client (INS-AUTH-01 passed too).
 */
export type InstanceCheckNeeds = "nothing" | "backend" | "session";

/**
 * InstanceCheckRetry tells which failures a cold start can cure (D4):
 * - "always": every failure, for checks that run jobs, which wait for compute to scale up;
 * - "transient": only a failure marked transient (a time limit, a network error, a backend that
 *   is still starting); a definite answer, such as a rejected sign-in, fails at once;
 * - "never": the result does not change with time.
 */
export type InstanceCheckRetry = "always" | "transient" | "never";

/** InstanceCheck is the implementation of one check of the catalog. */
export interface InstanceCheck {
  id: CheckId;
  needs: InstanceCheckNeeds;
  /** retry tells which failed attempt waits one cold start and runs once more (D4). */
  retry: InstanceCheckRetry;
  run(ctx: VerifyContext, signal: AbortSignal): Promise<CheckOutcome>;
}

/** pendingReasonNotBuilt: the check can be built on this backend, but is not built yet. */
export const pendingReasonNotBuilt = "not built in this version of verify yet";
