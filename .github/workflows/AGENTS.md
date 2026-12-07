# CI workflows

## Quality gate

The branch protection requires one check: `quality-gate`. The `quality-gate` job in `pr.yaml` and in `merge-queue.yaml` fails when any job in its `needs` does not pass.

- Add every new check job to the `needs` of `quality-gate` in each workflow that runs the job. A check outside `needs` does not block a merge.
- Do not add a check job to the branch protection. Add it to `quality-gate`.
- A job that runs only with a PR label MUST have a row in `LABEL_GATED` of `pr.yaml`: the job name, then the expression that is true when the label is on the PR. The gate then accepts `skipped` only when the PR has no label. With the label, the job MUST pass.
- A job that is not in `LABEL_GATED` MUST pass. The gate does not accept `skipped`, `failure`, or `cancelled`.
- Do not put a helper job in `needs`, for example `debug` or `monitor-merge-queue`. A helper job does not check the code.

Current label-gated jobs:

| Job | Label |
|---|---|
| `test-k8s-s3` | `test-k8s` |
