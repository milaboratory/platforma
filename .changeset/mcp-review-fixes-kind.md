---
"@platforma-sdk/block-tools": minor
"@milaboratories/pl-middle-layer": minor
"@milaboratories/pl-mcp-server": minor
---

Kind files are read more robustly, and fixes from review.

Block tools:

- `RegistryV2Reader.readKindFile`: the absence of a kind file is kept for 10 minutes (`cacheAbsentKindFileFor`), not for the life of the reader, since a publish in progress uploads a version's files one by one. A caller's `signal` stops that caller's wait only; the read, shared with other callers, goes on. An aborted read is not retried. `getKindOverview` retries the read only, not content that does not parse, and an abort is not retried and not reported as a registry error.

Middle layer:

- `V2RegistryProvider` keeps the readers of at most 16 registries, the least recently used dropped. Registry URLs can come from agents; a configured registry that is dropped only loses its caches and gets a new reader on its next use.
- The deprecated `openProject` and `closeProject` of one project take effect in the order they are called: a `closeProject` while `openProject` is still loading the project waits for it and releases its hold, instead of doing nothing and leaving the project held.

MCP server:

- Declares `@milaboratories/pl-errors` and `@milaboratories/pl-model-common`, which it imports at run time, as dependencies (they were dev dependencies).
