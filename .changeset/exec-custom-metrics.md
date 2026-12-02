---
"@platforma-sdk/workflow-tengo": minor
"@platforma-sdk/workflow-tengo-tests": patch
---

Custom metrics for resource formulas. `exec.formula.customMetric(name, tag | files, tpl, { default }?)` is a
formula leaf like `size` / `lineCount`, computed before the sized job by the author's template over input
files. The template gets `files` and returns `output`: a JSON object with a non-negative number per metric
(a float is floored), or one number when a single metric reads it. Metrics of one template over the same files
share one run, so one run can feed several metrics. Fallback plans read custom metrics too. A backend that
cannot evaluate formulas uses the dimension's `.staticFallback()`, so the template never runs there.

The metric outputs are meta inputs, like the formulas: neither the metric values nor which formula a block
picks change the exec's identity, so a finished job is reused. exec-impl waits for them and evaluates the
formulas that read them. `exec.formula.evaluateWith(formula, values)` evaluates a formula with given metric
values, for block tests. Ephemeral templates can await an optional input (`awaitState("name,?", ...)`), and
find meta inputs by name.
