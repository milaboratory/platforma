import { listingSizeCheck } from "./checks/listing_checks";
import { grpcResolutionCheck } from "./checks/resolution_checks";
import { ssoCallbackCheck } from "./checks/sso_checks";
import { certificateChainCheck, sameRouteCheck } from "./checks/route_checks";
import { setTimeout as sleep } from "node:timers/promises";
import type { CheckDefinition, CheckId } from "./check_catalog";
import { instanceCheckCatalog } from "./check_catalog";
import type { CheckOutcome, CheckResult } from "./check_result";
import { errorText, failed, skipped } from "./check_result";
import type { InstanceCheck, PendingCheckReason } from "./instance_check";
import { pendingReasonDesktopApp, pendingReasonNotBuilt } from "./instance_check";
import { backendCapabilitiesCheck, backendHealthCheck } from "./checks/backend_checks";
import { parallelJobsCheck } from "./checks/compute_checks";
import { projectLifecycleCheck } from "./checks/data_checks";
import {
  cancelledJobCheck,
  failingCommandCheck,
  verificationWorkflowCheck,
} from "./checks/workflow_checks";
import {
  leavesNothingBehindCheck,
  othersDataCheck,
  sessionLifetimeCheck,
} from "./checks/safety_checks";
import {
  adminExistsCheck,
  authProviderCheck,
  contextErrorsCheck,
  dataLibrariesCheck,
  databaseBackupCheck,
  jobWaitCheck,
  migrationCheck,
  runnerSettingsCheck,
  uncleanStopsCheck,
  userCountCheck,
  volumeSpaceCheck,
} from "./checks/status_checks";
import { licenceCheck, signInCheck } from "./checks/sign_in_checks";
import { signedUploadDownloadCheck } from "./checks/storage_checks";
import {
  addressCheck,
  blockRegistryCheck,
  callTimeLimitsCheck,
  externalServicesCheck,
  sameInstanceCheck,
} from "./checks/user_network_checks";
import type { VerifyInstanceOptions } from "./verify_context";
import { defaultColdStartWaitMs, VerifyContext } from "./verify_context";

/** defaultRunBudgetMs is the limit of the whole run, so a rollback fits one hour (D4). */
export const defaultRunBudgetMs = 20 * 60_000;

/** defaultCheckTimeoutMs is the limit of one attempt of one check. */
export const defaultCheckTimeoutMs = 5 * 60_000;

/** implementedInstanceChecks returns the checks that have an implementation, by ID. */
export function implementedInstanceChecks(): Map<CheckId, InstanceCheck> {
  const checks = [
    backendHealthCheck,
    backendCapabilitiesCheck,
    signInCheck,
    licenceCheck,
    signedUploadDownloadCheck,
    parallelJobsCheck,
    projectLifecycleCheck,
    verificationWorkflowCheck,
    cancelledJobCheck,
    failingCommandCheck,
    blockRegistryCheck,
    addressCheck,
    callTimeLimitsCheck,
    sameInstanceCheck,
    certificateChainCheck,
    sameRouteCheck,
    ssoCallbackCheck,
    grpcResolutionCheck,
    listingSizeCheck,
    externalServicesCheck,
    leavesNothingBehindCheck,
    uncleanStopsCheck,
    authProviderCheck,
    adminExistsCheck,
    userCountCheck,
    volumeSpaceCheck,
    dataLibrariesCheck,
    databaseBackupCheck,
    migrationCheck,
    contextErrorsCheck,
    runnerSettingsCheck,
    jobWaitCheck,
    othersDataCheck,
    sessionLifetimeCheck,
  ];
  return new Map(checks.map((c) => [c.id, c]));
}

/** pendingInstanceChecks returns why each check without an implementation is not built yet. */
export function pendingInstanceChecks(): Map<CheckId, PendingCheckReason> {
  return new Map<CheckId, PendingCheckReason>([["INS-USR-11", pendingReasonDesktopApp]]);
}

/**
 * verifyInstance runs the checks of `verify instance` against one instance and returns
 * a result for every check of the catalog, in catalog order. It never throws for a check:
 * a check that throws fails.
 */
export async function verifyInstance(options: VerifyInstanceOptions): Promise<CheckResult[]> {
  let ctx: VerifyContext;
  try {
    ctx = new VerifyContext(options);
  } catch (e: unknown) {
    return unusableAddressResults(errorText(e));
  }
  const implemented = implementedInstanceChecks();
  const pending = pendingInstanceChecks();
  const runStarted = Date.now();
  const runBudgetMs = options.runBudgetMs ?? defaultRunBudgetMs;

  const results: CheckResult[] = [];
  let backendOk = false;
  let sessionOk = false;

  try {
    for (const definition of instanceCheckCatalog()) {
      const started = Date.now();
      const outcome = await (async (): Promise<CheckOutcome> => {
        const skipReason = skipReasonForCheck(
          definition,
          options,
          backendOk,
          sessionOk,
          implemented,
        );
        if (skipReason !== undefined) return skipped(skipReason);
        if (options.signal?.aborted) return skipped("the run was cancelled");

        const impl = implemented.get(definition.id);
        if (impl === undefined) return skipped(pending.get(definition.id) ?? pendingReasonNotBuilt);

        const budgetLeftMs = runBudgetMs - (Date.now() - runStarted);
        if (budgetLeftMs <= 0) {
          return failed(
            `the run went over its limit of ${Math.round(runBudgetMs / 60_000)} minutes before this check`,
            "run verify instance again; if it repeats, the instance is too slow",
          );
        }
        return await runCheckWithRetry(ctx, impl, options, budgetLeftMs);
      })();

      const result: CheckResult = {
        ...applyWarningOnly(definition, outcome),
        check: definition,
        elapsedMs: Date.now() - started,
      };
      results.push(result);
      options.onCheckDone?.(result);

      if (definition.id === "INS-BE-01") backendOk = result.status === "pass";
      if (definition.id === "INS-AUTH-01") sessionOk = result.status === "pass";
    }
  } finally {
    if (ctx.leftRoot()) {
      await ctx.removeAlternativeRoot().catch((e: unknown) => {
        options.logger.warn(`verify: removing the root of the run failed: ${errorText(e)}`);
      });
    }
    await ctx.close();
  }
  return results;
}

/**
 * unusableAddressResults is the result of a run on an address the client cannot use: INS-USR-02 fails
 * and names why, and every other check is skipped.
 */
function unusableAddressResults(reason: string): CheckResult[] {
  return instanceCheckCatalog().map((check) => ({
    ...(check.id === "INS-USR-02"
      ? failed(`the client cannot use the address: ${reason}`, "give the address as https://host[:port]")
      : skipped("the client cannot use the address (INS-USR-02)")),
    check,
    elapsedMs: 0,
  }));
}

/** skipReasonForCheck returns why a check does not run in this run, or undefined when it runs. */
function skipReasonForCheck(
  definition: CheckDefinition,
  options: VerifyInstanceOptions,
  backendOk: boolean,
  sessionOk: boolean,
  implemented: Map<CheckId, InstanceCheck>,
): string | undefined {
  if (definition.userNetworkOnly && !options.userNetwork) {
    return "runs only from the network of the users, in the Desktop App";
  }
  if (definition.afterUpdate && options.before === undefined) return "no snapshot";
  if (!implemented.has(definition.id)) return undefined;

  const needs = implemented.get(definition.id)?.needs ?? "session";
  if (needs !== "nothing" && !backendOk) return "the backend is not healthy (INS-BE-01)";
  if (needs === "session" && !sessionOk) return "verify could not sign in (INS-AUTH-01)";
  return undefined;
}

/** applyWarningOnly turns the failure of a warning-only check into a warning. */
function applyWarningOnly(definition: CheckDefinition, outcome: CheckOutcome): CheckOutcome {
  if (definition.warningOnly && outcome.status === "fail") return { ...outcome, status: "warn" };
  return outcome;
}

/**
 * runCheckWithRetry runs one check. A failed attempt waits one cold start and runs once more,
 * then says "no" (D4). Each attempt has a time limit, so a hang becomes a failure.
 */
async function runCheckWithRetry(
  ctx: VerifyContext,
  impl: InstanceCheck,
  options: VerifyInstanceOptions,
  budgetLeftMs: number,
): Promise<CheckOutcome> {
  const attemptLimitMs = Math.min(options.checkTimeoutMs ?? defaultCheckTimeoutMs, budgetLeftMs);
  const first = await runCheckAttempt(ctx, impl, attemptLimitMs, options.signal);
  if (first.status !== "fail" || !impl.retryOnFail) return first;

  const coldStartWaitMs = options.coldStartWaitMs ?? defaultColdStartWaitMs;
  const leftAfterWaitMs = budgetLeftMs - attemptLimitMs - coldStartWaitMs;
  if (leftAfterWaitMs <= 0) return first;
  ctx.logger.info(
    `verify: ${impl.id} failed (${first.message}), retrying after ${coldStartWaitMs} ms`,
  );
  try {
    await sleep(coldStartWaitMs, undefined, { signal: options.signal });
  } catch {
    return first;
  }
  return await runCheckAttempt(
    ctx,
    impl,
    Math.min(attemptLimitMs, leftAfterWaitMs),
    options.signal,
  );
}

/** runCheckAttempt runs one attempt of a check within a time limit. */
async function runCheckAttempt(
  ctx: VerifyContext,
  impl: InstanceCheck,
  limitMs: number,
  parentSignal: AbortSignal | undefined,
): Promise<CheckOutcome> {
  const timeoutSignal = AbortSignal.timeout(limitMs);
  const signal = parentSignal ? AbortSignal.any([parentSignal, timeoutSignal]) : timeoutSignal;
  const aborted = new Promise<CheckOutcome>((resolve) => {
    const onAbort = () =>
      resolve(
        timeoutSignal.aborted
          ? failed(`the check did not finish in ${Math.round(limitMs / 1000)} s`)
          : failed("the run was cancelled"),
      );
    // A signal that is already aborted sends no abort event.
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([impl.run(ctx, signal), aborted]);
  } catch (e: unknown) {
    return failed(`the check failed with an error: ${errorText(e)}`);
  }
}
