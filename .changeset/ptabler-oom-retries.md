---
"@platforma-sdk/workflow-tengo": minor
---

PTabler runs retry on OOM. The first attempt asks for half the RAM request, each retry for twice the last: 0.5x, 1x, 2x (the backend caps attempts per job, 3 by default).
