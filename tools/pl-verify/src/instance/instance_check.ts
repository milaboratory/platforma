import type { CheckId } from "./check_catalog";
import type { CheckOutcome } from "./check_result";
import type { VerifyContext } from "./verify_context";

/**
 * InstanceCheckNeeds is what a check needs before it runs:
 * - "backend": the backend answers (INS-BE-01 passed);
 * - "session": a signed-in client (INS-AUTH-01 passed too).
 */
export type InstanceCheckNeeds = "nothing" | "backend" | "session";

/** InstanceCheck is the implementation of one check of the catalog. */
export interface InstanceCheck {
  id: CheckId;
  needs: InstanceCheckNeeds;
  /** retryOnFail: a failed attempt waits one cold start and runs once more (D4).
   * Off for checks whose result does not change with time. */
  retryOnFail: boolean;
  run(ctx: VerifyContext, signal: AbortSignal): Promise<CheckOutcome>;
}

/** pendingReasonDesktopApp: the check needs the verification panel of the Desktop App (D23). */
export const pendingReasonDesktopApp =
  "runs in the verification panel of the Desktop App (D23), not built yet";

/** pendingReasonNotBuilt: the check can be built on this backend, but is not built yet. */
export const pendingReasonNotBuilt = "not built in this version of verify yet";
