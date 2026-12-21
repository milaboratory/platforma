# @milaboratories/helpers

## 1.15.0

### Minor Changes

- 3232c73: Computable errors now carry the text of a thrown string (or any other non-Error value) in their message instead of "undefined". The text of a thrown value is now available as `thrownMessage` in `@milaboratories/helpers`, which computable uses.

## 1.14.7

### Patch Changes

- b278e85: Build on windows, iter 1. Technical release

## 1.14.6

### Patch Changes

- 4cc1e4e: Require Node 24 (`engines.node` `>=24`).

## 1.14.5

### Patch Changes

- 27600c3: Escape including label columns for non primary columns

## 1.14.4

### Patch Changes

- 3314d0c: Release the nameable string-key `Branded` fix. The brand key was changed from a
  `unique symbol` to a plain string literal (`{ readonly __brand: B }`) in the new
  column access work so branded types stay nameable during cross-package `.d.ts`
  emit. That source change shipped in #1739, but `@milaboratories/helpers@1.14.3`
  was published before it merged, so the fix never reached consumers.

  Without this, any package that lets a `Branded`-based id (e.g. the
  `ColumnUniversalId` union: `LocalPObjectId | GlobalPObjectId | ColumnFilteredId |
ColumnDiscoveredId | ColumnOverriddenId`) flow into an inferred exported type
  fails declaration emit with TS4023 ("has or is using name '\_\_brand' ... but
  cannot be named"). Bumping helpers republishes the fix and cascades to
  pl-model-common / model / ui-vue.

## 1.14.3

### Patch Changes

- c07d2bb: Fix `DeepReadonly` / `DeepMutable` mangling branded primitive types. The old `keyof T extends never` guard treated a branded string (`string & { [__brand] }`) as an object and mapped over its prototype keys, destroying the brand. The new implementation checks `Primitive | AnyFunction` first (branded primitives and functions pass through untouched), then recurses only into `object` types, leaving `unknown` and other non-object types intact. Union types are now handled correctly too.

## 1.14.2

### Patch Changes

- 6bac267: Release helpers

## 1.14.1

### Patch Changes

- 6dc9e0d: Move browser-safe types (MiLogger, RefCountPoolBase, isDisposable) from ts-helpers to helpers to fix Vite browser bundling error in ui-vue

## 1.14.0

### Minor Changes

- d59f5fe: New collection columns implementation

## 1.13.7

### Patch Changes

- a93de45: Fix table filters bugs

## 1.13.6

### Patch Changes

- 79156bc: fix dense axis

## 1.13.5

### Patch Changes

- cb28fde: FilterSpec strict types, fast table search

## 1.13.4

### Patch Changes

- 0ae1854: createPTableV2 + Advanced filter in AgTable

## 1.13.3

### Patch Changes

- 2dc3b33: Update oxc setup

## 1.13.2

### Patch Changes

- a6ea24f: silent ci tests

## 1.13.1

### Patch Changes

- f89a883: full integration oxc

## 1.13.0

### Minor Changes

- fc75a16: Added OmitOverUnion helper

## 1.12.1

### Patch Changes

- f62e11c: Proper sparse cache disposal

## 1.12.0

### Minor Changes

- 18203d0: Move test utilities (test_jitter, test_timeouts) to dedicated package

## 1.11.0

### Minor Changes

- ef22c49: Moved HTTP Authorization header parser/serializer from helpers to pl-model-common

## 1.10.0

### Minor Changes

- 261a742: Fixed: [blocks/mixcr-clonotyping] in the end of calculations results table starts to blink
- a9517a8: Added a HTTP Authorization header parser/serializer

### Patch Changes

- d5cbbd8: Fix lint issue

## 1.9.0

### Minor Changes

- 916de57: node version bump

## 1.8.1

### Patch Changes

- 5cc2e06: Blob download time logging

## 1.8.0

### Minor Changes

- fc0eb68: Vitest Worker Jitter

## 1.7.0

### Minor Changes

- b2e7c82: - Introduce `getTestTimeout(fallback = 60_000)` that reads `TEST_TIMEOUT` from env.

## 1.6.22

### Patch Changes

- c792469: Set type to module for packages used by PFrames

## 1.6.21

### Patch Changes

- b14b2fb: update dist builder

## 1.6.20

### Patch Changes

- 3f93434: Packages configuration normalization

## 1.6.19

### Patch Changes

- c29b40f: use uniq custom condition

## 1.6.18

### Patch Changes

- 5e69d64: Add annotations components and model

## 1.6.17

### Patch Changes

- e210414: Reimplement interface for PlElementList

## 1.6.16

### Patch Changes

- 8236387: Add a correct Prettify helper type (for debugging)

## 1.6.15

### Patch Changes

- 37800c5: Public tools packages

## 1.6.14

### Patch Changes

- e9d02ae: Correct clear icon color

## 1.6.13

### Patch Changes

- 45badc9: PlElementList implementation

## 1.6.12

### Patch Changes

- 4ccd249: Implementation PlErrorBoundary over reusable PlErrorAlert + PlClibpboard

## 1.6.11

### Patch Changes

- 29c0b22: ui-vue: do not save unchanged model

## 1.6.10

### Patch Changes

- 7734966: Typing fix in debounce

## 1.6.9

### Patch Changes

- ec3bffe: Create a shareable eslint config as an npm package (and use it)

## 1.6.8

### Patch Changes

- 401f5f4: Add new component PlSearchField + some PlFileDialog css fixes

## 1.6.7

### Patch Changes

- 680e8b8: Add "deep patch" mode to app.model (configurable)

## 1.6.6

### Patch Changes

- 612a9be: escapeRegExp

## 1.6.5

### Patch Changes

- 7a12b39: Add useWatchFetch usable

## 1.6.4

### Patch Changes

- 8db877c: Implement "output" prop for PlLogView component

## 1.6.3

### Patch Changes

- 95f1b0d: Make any dropdown option accept "label" or "text" fields (for backward compatibility)

## 1.6.2

### Patch Changes

- da1e029: add isolatedModules true to the root tsonfig

## 1.6.1

### Patch Changes

- 2d5a79b: moved to monorepo
