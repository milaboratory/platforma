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
  /** For fail: a cold start can cure it, so a check with retry "transient" runs once more (D4). */
  transient?: boolean;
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
/** failedTransient is a failure that a cold start can cure, such as a backend that still starts. */
export function failedTransient(message: string, next?: string): CheckOutcome {
  return { status: "fail", message, next, transient: true };
}

/** failedFrom is a failure caused by the error e; it is transient when e is a network error. */
export function failedFrom(e: unknown, message: string, next?: string): CheckOutcome {
  return { status: "fail", message, next, transient: isTransientError(e) };
}

/** transientErrorCodes are the codes of node, undici and gRPC that a cold start can cure. */
const transientErrorCodes = new Set<string | number>([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "EPIPE",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_SOCKET",
  "UNAVAILABLE",
  "DEADLINE_EXCEEDED",
  // gRPC status numbers of grpc-js: 14 UNAVAILABLE, 4 DEADLINE_EXCEEDED.
  14,
  4,
]);

/**
 * isTransientError tells if e, or an error in its cause chain, is a network error or a time limit:
 * a failure that the next attempt can pass. A refused sign-in or a missing resource is not.
 */
export function isTransientError(e: unknown): boolean {
  for (let cur: unknown = e, depth = 0; cur !== undefined && cur !== null && depth < 8; depth++) {
    if (typeof cur !== "object") return false;
    const err = cur as { code?: unknown; name?: unknown; cause?: unknown };
    if (
      (typeof err.code === "string" || typeof err.code === "number") &&
      transientErrorCodes.has(err.code)
    )
      return true;
    if (err.name === "TimeoutError") return true;
    cur = err.cause;
  }
  return false;
}

export function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
