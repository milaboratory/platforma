---
"@platforma-sdk/workflow-tengo": patch
---

Accept fractional memory requests such as `4.5GiB` when planning out-of-memory retries. The original request stays unchanged and the retry planner rounds fractional bytes up before scaling.
