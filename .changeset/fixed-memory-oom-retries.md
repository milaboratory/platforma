---
"@platforma-sdk/workflow-tengo": minor
---

Opt in to OOM retries for fixed memory requests with `.mem("1GiB").oomRetry()` on PTabler workflows, XSV file builders and table builders. XSV imports, exports and `processColumn` Xsv outputs accept `oomRetry: true`. Supported queues keep the initial request and retry at 2× and 4×. Automatic PTabler sizing is unchanged. Converters using the queue's default RAM still run once. With retries on, changing `mem` reruns finished Json and Binary imports. Fractional requests such as `4.5GiB` can be retried too.
