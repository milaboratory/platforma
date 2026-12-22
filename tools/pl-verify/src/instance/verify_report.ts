import type { CheckResult, CheckStatus } from "./check_result";

/** VerifyVerdict is the one-line result of the run (D5). */
export type VerifyVerdict = "PASS" | "PASS with warnings" | "FAIL";

/** verifyVerdict returns PASS, PASS with warnings, or FAIL for the results of a run. */
export function verifyVerdict(results: CheckResult[]): VerifyVerdict {
  if (results.some((r) => r.status === "fail")) return "FAIL";
  if (results.some((r) => r.status === "warn")) return "PASS with warnings";
  return "PASS";
}

const statusWord: Record<CheckStatus, string> = {
  pass: "OK",
  warn: "WARN",
  fail: "FAIL",
  skip: "SKIP",
};

/** formatCheckLine formats one result as a line: status, group, the message, and what to do next. */
export function formatCheckLine(result: CheckResult): string {
  const head = `${statusWord[result.status].padEnd(5)} ${result.check.group}: ${result.message}`;
  const lines = [head, `      ${result.check.id} ${result.check.name}`];
  if (result.next !== undefined && (result.status === "fail" || result.status === "warn")) {
    lines.push(`      Next: ${result.next}`);
  }
  return lines.join("\n");
}

/**
 * formatVerifyReport formats the result of a run for the operator. By default it shows the
 * failures and warnings only; verbose shows every check.
 */
export function formatVerifyReport(results: CheckResult[], verbose: boolean): string {
  const shown = verbose
    ? results
    : results.filter((r) => r.status === "fail" || r.status === "warn");
  const count = (status: CheckStatus) => results.filter((r) => r.status === status).length;
  const summary =
    `${verifyVerdict(results)}: ${count("pass")} passed, ${count("warn")} warnings, ` +
    `${count("fail")} failed, ${count("skip")} skipped`;
  return [...shown.map(formatCheckLine), summary].join("\n");
}
