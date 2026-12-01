---
"@milaboratories/ts-builder": minor
---

`--target block-kind` builds `kind.d.ts` for agents to read: one file that starts with `// @platforma-kind-declaration v1`, with the kind's own types written out and the SDK types they use imported from `@platforma-sdk/*` and `@milaboratories/*` by name. Third-party types the kind uses are written out too. It was the kind's declarations with every dependency inlined (48–99 KB for typical kinds); it is now 1–11 KB. `kind.js` stays self-contained, and the registry publishes both files as before; `get_block_contract` returns this file whole.

Only `/** */` docs reach `kind.d.ts`; `//` comments do not.
