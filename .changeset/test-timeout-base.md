---
"@milaboratories/test-helpers": patch
"@milaboratories/pl-client": patch
---

Add `TEST_TIMEOUT`, the base test budget from `PL_TEST_TIMEOUT`. A slow test sets a multiple of it, so one env var retunes the test budgets of one backend.
