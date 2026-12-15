---
"@platforma-sdk/pl-cli": minor
"@milaboratories/pl-client": minor
"@milaboratories/pl-middle-layer": patch
---

`pl-cli admin snapshot create [--description <text>] [--watch]` starts a snapshot create on a Backend with `snapshotCreate:v1` and prints the snapshot ID. `pl-cli admin snapshot watch <snapshot-id>` prints the progress of a create until it ends, and exits with code 1 if it fails. `pl-client` gains `PlClient.createSnapshot` and `PlClient.watchSnapshotCreate`.
