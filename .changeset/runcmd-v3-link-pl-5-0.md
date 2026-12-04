---
'@platforma-sdk/workflow-tengo': patch
---

Fix every exec on backends 5.0.0–5.0.6 failing with `PermissionDenied: writing "Service" field in "RunCommand/executor:3" is restricted`. An exec uses RunCommand v3 only on backends that report `oomFailReason` (5.1.0 and later), whose v3 schema takes the action context link. On 5.0.x an exec runs on RunCommand v2, without the v3 fallbacks and the restarts after an infrastructure failure.
