---
"@milaboratories/pl-client": patch
---

A streamed transaction response cut off mid-way, by a cancel or a broken stream, now fails its reader instead of leaving it waiting for good, which hung a project close that landed while its tree was being read.
