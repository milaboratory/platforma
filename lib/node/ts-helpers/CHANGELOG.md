# @milaboratories/ts-helpers

## 1.9.2

### Patch Changes

- Updated dependencies [3232c73]
  - @milaboratories/helpers@1.15.0

## 1.9.1

### Patch Changes

- b278e85: Build on windows, iter 1. Technical release
- Updated dependencies [b278e85]
  - @milaboratories/helpers@1.14.7

## 1.9.0

### Minor Changes

- 615bd8c: Replace `decompress` (path traversal advisories, no fixed release) with `yauzl` for zip archives and `tar` for the block boilerplate. Zip extraction now fails on entries and symlinks that lead outside the target folder, on entries written through a symlink, and on duplicate entries.

### Patch Changes

- 4cc1e4e: Require Node 24 (`engines.node` `>=24`).
- Updated dependencies [4cc1e4e]
  - @milaboratories/helpers@1.14.6

## 1.8.6

### Patch Changes

- 27600c3: Escape including label columns for non primary columns
- Updated dependencies [27600c3]
  - @milaboratories/helpers@1.14.5

## 1.8.5

### Patch Changes

- Updated dependencies [3314d0c]
  - @milaboratories/helpers@1.14.4

## 1.8.4

### Patch Changes

- Updated dependencies [c07d2bb]
  - @milaboratories/helpers@1.14.3

## 1.8.3

### Patch Changes

- 8cbe874: Fix `ConcurrencyLimitingExecutor` permanently wedging the queue when a cancelled
  task never settles. `run` now accepts an optional `AbortSignal`: a task cancelled
  while queued gives up its slot at admission without running its body, and a running
  task is raced against the signal so the slot is always released on abort — even if
  the underlying operation ignores the signal. The pf-driver table/frame operations
  (`getShape`, `getData`, `writePTableToFs`, `exportPTable`, `calculateTableData`,
  `getUniqueValues`) now pass their abort signal to the limiter, so a cancelled or
  disposed request can no longer block all subsequent requests behind the single
  concurrency slot.

## 1.8.2

### Patch Changes

- Updated dependencies [6bac267]
  - @milaboratories/helpers@1.14.2

## 1.8.1

### Patch Changes

- 6dc9e0d: Move browser-safe types (MiLogger, RefCountPoolBase, isDisposable) from ts-helpers to helpers to fix Vite browser bundling error in ui-vue
- Updated dependencies [6dc9e0d]
  - @milaboratories/helpers@1.14.1

## 1.8.0

### Minor Changes

- 74a2ffa: Add block-level services infrastructure (PFrameSpec, PFrame)

  - Introduce `Services` registry in pl-model-common with service definitions, feature flags, and typed driver interfaces
  - Add `PFrameSpec` service: synchronous WASM-based spec operations (createSpecFrame, discoverColumns, evaluateQuery)
  - Wire services through block model, plugin model, and UI layers with compile-time `RequireServices` constraints
  - Add `ColumnCollection` with `dispose()` for deterministic spec frame cleanup. **Breaking:** `ColumnCollection` and `AnchoredColumnCollection` now extend `Disposable` — custom implementations must add a `dispose()` method
  - Add `createPlDataTable` v3 API using `ColumnCollectionBuilder` with include/exclude column selectors
  - Auto-dispose leaked SpecFrame handles via `addOnDestroy` in computable lifecycle. **Breaking:** `PFrameSpecDriver.createSpecFrame` now returns `PoolEntry<SpecFrameHandle>` instead of `SpecFrameHandle`; `disposeSpecFrame` removed — use `entry.unref()` instead
  - Add `PoolEntry`, `PoolEntryGuard` to pl-model-common for cross-package pool entry lifecycle management
  - Add `ServiceRegistryBase.dispose()` for proper service cleanup; wire disposal in middle layer and UI
  - Migrate `PFramePool` from `RefCountManualPoolBase` to `RefCountPoolBase` with idempotent unref; remove `RefCountManualPoolBase`
  - Add `requireComputableCtx` getter to centralize computable context guards; migrate `createPFrame`/`createPTable`/`createPTableV2` to use `PoolEntryGuard` for leak-safe resource handling
  - Move pf-spec-driver logging before WASM calls for better crash diagnostics
  - Fix outputWithStatus in plugin model
  - Fix table row selection not propagating to selection model
  - Fix linker columns with `pl7.app/parents` annotation failing WASM validation ("must have exactly 2 connected components") by resolving annotation-based parents to numeric `parentAxes` before passing specs to Rust/WASM engine

## 1.7.3

### Patch Changes

- 79156bc: fix dense axis

## 1.7.2

### Patch Changes

- a6ea24f: silent ci tests

## 1.7.1

### Patch Changes

- f89a883: full integration oxc

## 1.7.0

### Minor Changes

- a267fe8: Add common error unwrapper

## 1.6.0

### Minor Changes

- 1694d1a: Platforma API v3

## 1.5.4

### Patch Changes

- 8996bed: Publish again, previous publish failed

## 1.5.3

### Patch Changes

- 6af87a6: Node json helpers moved, new type exports from PFrameDriverDouble

## 1.5.2

### Patch Changes

- 55b218b: PFrameDriver decomposed

## 1.5.1

### Patch Changes

- 25c0fed: PFrames driver - limit disk footprint

## 1.5.0

### Minor Changes

- 916de57: node version bump

## 1.4.7

### Patch Changes

- 3d9638e: PFramesDriver run HTTP parquet server

## 1.4.6

### Patch Changes

- 10a5439: Ref counting pool moved to ts-helpers

## 1.4.5

### Patch Changes

- b14b2fb: update dist builder

## 1.4.4

### Patch Changes

- 3f93434: Packages configuration normalization

## 1.4.3

### Patch Changes

- ff4a709: Improve atomic file creation with random suffixes
  - Enhanced `createPathAtomically()` to use random suffixes for temporary files
  - Prevents race conditions when multiple processes create files concurrently
  - Added proper cleanup of temporary files on errors
  - Uses crypto.randomBytes() for unique temporary file names

## 1.4.2

### Patch Changes

- 188ee1e: PFramesDriver - assume setDataInfo will become asynchronous

## 1.4.1

### Patch Changes

- 37800c5: Public tools packages

## 1.4.0

### Minor Changes

- c7894c2: - gzipped serialization and deserialization of jsons
  - cached string decoding

## 1.3.3

### Patch Changes

- 49cf7ee: Standard Error serialization/deserialization

## 1.3.2

### Patch Changes

- f191f2a: drivers: download: add sparse cache for ranges

## 1.3.1

### Patch Changes

- 0f511ff: Support for logging from the block model

## 1.3.0

### Minor Changes

- ce87da7: Allow to limit max delay between attempts for poller

## 1.2.0

### Minor Changes

- 01a558e: - cachedDeserialize
  - fixes for deepFreeze to avoid non-plain structures

## 1.1.7

### Patch Changes

- 5240867: Method to create an empty directory or empty the existing one

## 1.1.6

### Patch Changes

- 56d021e: added deepFreeze

## 1.1.5

### Patch Changes

- 9e9a70f: Configure eslint to all "node" packages

## 1.1.4

### Patch Changes

- a77b40a: add `any` everywhere, ssh: persistent connection; upload: dynamic part chooser

## 1.1.3

### Patch Changes

- dac7e27: retry(...) helper method

## 1.1.2

### Patch Changes

- 3dd3a5c: add test blocks

## 1.1.1

### Patch Changes

- 75b1646: Fixed bug in ConcurrencyLimitingExecutor

## 1.1.0

### Minor Changes

- 9e6e912: Concurrency limiting executor

## 1.0.30

### Patch Changes

- 7a04201: export of msToHumanReadable function

## 1.0.29

### Patch Changes

- 1e10161: new pl-local package that launches platforma

## 1.0.28

### Patch Changes

- e65f21d: withTimeout & sleep refactoring

## 1.0.27

### Patch Changes

- fa6d0f2: V2 Registry API

## 1.0.26

### Patch Changes

- fcbc2df: fixes for proper bundling and require/import compatibility

## 1.0.25

### Patch Changes

- da1e029: add isolatedModules true to the root tsonfig

## 1.0.24

### Patch Changes

- 0f3f25f: fallback "types", "main" and "module" in package.json

## 1.0.23

### Patch Changes

- 244e3dc: Migration to vite-based build & downgrading lib packages to commonjs package.json type
