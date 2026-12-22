---
"@platforma-sdk/workflow-tengo": minor
---

The table imports and exports accept `memSlope`, `memIntercept` and `memFloor`, so their RAM request can follow the input size instead of a fixed `mem`:

- `xsv.importFile` with `Binary` or `Json` storage, as with `Parquet` storage. Files imported from server storage are sized too.
- `xsv.importFileMap`.
- Xsv outputs of `pframes.processColumn`, per output or for every Xsv output of the call.
- `xsv.exportFrame`, and `pframes.tsvFileBuilder()`, `pframes.csvFileBuilder()` and `pframes.tableBuilder()` through `.memFloor()`, `.memSlope()` and `.memIntercept()`. A block can ask for "at least this much, more for a larger input" and keep the out-of-memory retry, which a fixed `mem` turns off.

A fixed `mem` still wins. Steps that set none of the three options request what they did before.
