---
"@milaboratories/ts-builder": minor
"@platforma-sdk/block-tools": minor
---

`--target block-kind` builds `contract.d.ts` for agents to read: one file with the kind's own types written out and the SDK types they use imported from `@platforma-sdk/*` and `@milaboratories/*` by name. Third-party types the kind uses are written out too. It replaces `kind.d.ts`, the kind's declarations with every dependency inlined (48–99 KB for typical kinds); `contract.d.ts` is 1–11 KB. `kind.js` stays self-contained; `get_block_contract` returns `contract.d.ts` whole.

Only `/** */` docs reach `contract.d.ts`; `//` comments do not.

`block-tools build-kind-manifest` lists `kind.js` and `contract.d.ts` in the kind's manifest, so the registry publishes both. It fails when `contract.d.ts` is missing, naming the `ts-builder build --target block-kind` build that writes it: a kind needs this `ts-builder` to build its manifest.
