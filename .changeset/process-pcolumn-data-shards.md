---
"@platforma-sdk/workflow-tengo": patch
---

`pframes.processColumn` splits inputs with many groups over child template runs, so one run no longer exceeds the backend's 1-minute template limit. Option `maxGroupsPerShard` overrides the shard size.
