---
'@platforma-sdk/workflow-tengo': patch
---

Fix every exec on backends 5.0.0–5.0.6 failing with `PermissionDenied: writing "Service" field in "RunCommand/executor:3" is restricted`. A RunCommand v3 is linked to the action context only on backends 5.1.0 and later, whose v3 schema takes the link. On 5.0.x the v3 run telemetry has no block identity.
