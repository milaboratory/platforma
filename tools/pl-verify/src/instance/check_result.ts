import type { CheckDefinition, CheckId } from "./check_catalog";

/** CheckStatus is the outcome of one check. */
export type CheckStatus = "pass" | "warn" | "fail" | "skip";

/** CheckOutcome is what a check implementation returns. */
export interface CheckOutcome {
  status: CheckStatus;
  /** What happened, in plain words. */
  message: string;
  /** For warn and fail: what the operator does next. */
  next?: string;
}

/** CheckResult is the outcome of one check with its definition and the time it took. */
export interface CheckResult extends CheckOutcome {
  check: CheckDefinition;
  elapsedMs: number;
}

/** VerifyResultEntry is one entry of the lists of the JSON result (D5). */
export interface VerifyResultEntry {
  id: CheckId;
  name: string;
  reason?: string;
}

/** VerifyResultJson is the machine result of `verify instance --json` (D5). */
export interface VerifyResultJson {
  ok: boolean;
  failed: VerifyResultEntry[];
  warnings: VerifyResultEntry[];
  skipped: VerifyResultEntry[];
}

/** CheckVerdictError is thrown by a check to end it with a status other than fail. */
export class CheckVerdictError extends Error {
  constructor(public readonly outcome: CheckOutcome) {
    super(outcome.message);
    this.name = "CheckVerdictError";
  }
}

/** passed ends a check as passed. */
export function passed(message: string): CheckOutcome {
  return { status: "pass", message };
}

/** warned ends a check with a warning: it works now, but breaks soon. */
export function warned(message: string, next?: string): CheckOutcome {
  return { status: "warn", message, next };
}

/** failed ends a check as failed. */
export function failed(message: string, next?: string): CheckOutcome {
  return { status: "fail", message, next };
}

/** skipped ends a check as skipped, with the reason. */
export function skipped(reason: string): CheckOutcome {
  return { status: "skip", message: reason };
}

/** buildVerifyResultJson turns the results into the JSON result of D5. */
export function buildVerifyResultJson(results: CheckResult[]): VerifyResultJson {
  const entry = (r: CheckResult, withReason: boolean): VerifyResultEntry => ({
    id: r.check.id,
    name: r.check.name,
    ...(withReason ? { reason: r.message } : {}),
  });
  const failedResults = results.filter((r) => r.status === "fail");
  return {
    ok: failedResults.length === 0,
    failed: failedResults.map((r) => entry(r, false)),
    warnings: results.filter((r) => r.status === "warn").map((r) => entry(r, false)),
    skipped: results.filter((r) => r.status === "skip").map((r) => entry(r, true)),
  };
}

/** errorText returns the message of an error for a result line. */
export function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
