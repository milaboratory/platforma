---
"@platforma-sdk/workflow-tengo": minor
---

Send the resource formula of a command, and the values of the built-in and custom metrics it was evaluated against, with the command's compute quota, so the backend's run record carries them. File names and resource ids stay out: metrics are keyed `size:<tag>`, `lineCount:<tag>`, `custom:<name>[:<tag>]` and `output:<name>`.
