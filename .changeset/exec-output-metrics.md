---
"@platforma-sdk/workflow-tengo": minor
---

Output metrics for resource formulas. An exec result's `metric(name, fileName, { key, default })`
(`exec.formula.outputMetric`) reads a number from a JSON file the exec saved with `saveFileContent()`,
for the resources of a later exec: no template, no extra job. `stdoutMetric(name, opts)` does the same over
stdout saved with `saveStdoutContent()`. Like custom metrics, the saved output is a meta input of the later
exec, so its value stays out of the exec's identity.

A formula's `.times()` takes a decimal multiplier (3 places, product rounded up), so coefficients like 8.3
need no integer scaling. `exec.formula.planMetrics()` resolves the formulas of one exec and lists the metric
inputs it needs.
