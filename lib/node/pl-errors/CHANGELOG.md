# @milaboratories/pl-errors

## 1.5.9

### Patch Changes

- @milaboratories/pl-client@3.29.1

## 1.5.8

### Patch Changes

- Updated dependencies [8235be7]
  - @milaboratories/pl-client@3.29.0

## 1.5.7

### Patch Changes

- @milaboratories/pl-client@3.28.9

## 1.5.6

### Patch Changes

- @milaboratories/pl-client@3.28.8

## 1.5.5

### Patch Changes

- @milaboratories/ts-helpers@1.9.2
- @milaboratories/pl-client@3.28.7

## 1.5.4

### Patch Changes

- Updated dependencies [2fa2d1f]
  - @milaboratories/pl-client@3.28.6

## 1.5.3

### Patch Changes

- @milaboratories/pl-client@3.28.5

## 1.5.2

### Patch Changes

- Updated dependencies [6ed24dc]
  - @milaboratories/pl-client@3.28.4

## 1.5.1

### Patch Changes

- Updated dependencies [337792c]
  - @milaboratories/pl-client@3.28.3
  - @milaboratories/ts-helpers@1.9.1

## 1.5.0

### Minor Changes

- d71bf58: MCP: create a block from initialization params.

  - `add_block` takes `params` (the initialization params of the block's kind), `blockIds` (ids used inside the params mapped to block ids of the project) and `before`, and accepts a block kind reference as `spec`. It adds only blocks on the current block API; a refused block creates nothing. The record-typed arguments `params` and `blockIds` carry `propertyNames: {"type":"string"}` in their advertised schema.
  - New tool `get_block_params` returns a block's configuration as its kind's initialization params.
  - `Project.addBlock` takes `AddBlockOps` (`init`, `requireModelAPIVersion`); new `Project.getBlockInitializationParams`. Both take block ids as `BlockId` (pl-model-common): `init.blockIds` maps to `BlockId` values.
  - New error `BlockInitParamsRejectedError`.

## 1.4.73

### Patch Changes

- @milaboratories/pl-client@3.28.2

## 1.4.72

### Patch Changes

- @milaboratories/pl-client@3.28.1

## 1.4.71

### Patch Changes

- Updated dependencies [2bcfded]
  - @milaboratories/pl-client@3.28.0

## 1.4.70

### Patch Changes

- @milaboratories/pl-client@3.27.2

## 1.4.69

### Patch Changes

- @milaboratories/pl-client@3.27.1

## 1.4.68

### Patch Changes

- Updated dependencies [30071dc]
  - @milaboratories/pl-client@3.27.0

## 1.4.67

### Patch Changes

- Updated dependencies [c1869c8]
  - @milaboratories/pl-client@3.26.1

## 1.4.66

### Patch Changes

- Updated dependencies [8cc6580]
  - @milaboratories/pl-client@3.26.0

## 1.4.65

### Patch Changes

- Updated dependencies [fda52f0]
  - @milaboratories/pl-client@3.25.0

## 1.4.64

### Patch Changes

- Updated dependencies [41cdddf]
  - @milaboratories/pl-client@3.24.0

## 1.4.63

### Patch Changes

- Updated dependencies [af78d3a]
  - @milaboratories/pl-client@3.23.0

## 1.4.62

### Patch Changes

- @milaboratories/pl-client@3.22.2

## 1.4.61

### Patch Changes

- Updated dependencies [9aea514]
  - @milaboratories/pl-client@3.22.1

## 1.4.60

### Patch Changes

- b278e85: Build on windows, iter 1. Technical release
- Updated dependencies [efac5cc]
- Updated dependencies [b278e85]
  - @milaboratories/pl-client@3.22.0
  - @milaboratories/ts-helpers@1.9.1

## 1.4.59

### Patch Changes

- Updated dependencies [5adb3c8]
- Updated dependencies [f08961f]
- Updated dependencies [0692c00]
  - @milaboratories/pl-client@3.21.1

## 1.4.58

### Patch Changes

- Updated dependencies [f7d4c98]
  - @milaboratories/pl-client@3.21.0

## 1.4.57

### Patch Changes

- Updated dependencies [9089e12]
  - @milaboratories/pl-client@3.20.0

## 1.4.56

### Patch Changes

- @milaboratories/pl-client@3.19.4

## 1.4.55

### Patch Changes

- @milaboratories/pl-client@3.19.3

## 1.4.54

### Patch Changes

- Updated dependencies [91af6ad]
- Updated dependencies [4cc1e4e]
- Updated dependencies [615bd8c]
  - @milaboratories/pl-client@3.19.2
  - @milaboratories/ts-helpers@1.9.0

## 1.4.53

### Patch Changes

- @milaboratories/pl-client@3.19.1

## 1.4.52

### Patch Changes

- Updated dependencies [7d9925e]
  - @milaboratories/pl-client@3.19.0

## 1.4.51

### Patch Changes

- @milaboratories/pl-client@3.18.2

## 1.4.50

### Patch Changes

- Updated dependencies [41f0c56]
  - @milaboratories/pl-client@3.18.1

## 1.4.49

### Patch Changes

- Updated dependencies [f4567dd]
  - @milaboratories/pl-client@3.18.0

## 1.4.48

### Patch Changes

- Updated dependencies [90073ff]
  - @milaboratories/pl-client@3.17.7

## 1.4.47

### Patch Changes

- Updated dependencies [fd9f892]
  - @milaboratories/pl-client@3.17.6

## 1.4.46

### Patch Changes

- Updated dependencies [9c97fb0]
  - @milaboratories/pl-client@3.17.5

## 1.4.45

### Patch Changes

- Updated dependencies [7b19fcc]
  - @milaboratories/pl-client@3.17.4

## 1.4.44

### Patch Changes

- @milaboratories/pl-client@3.17.3

## 1.4.43

### Patch Changes

- @milaboratories/pl-client@3.17.2

## 1.4.42

### Patch Changes

- Updated dependencies [a8e1308]
  - @milaboratories/pl-client@3.17.1
  - @milaboratories/ts-helpers@1.8.6

## 1.4.41

### Patch Changes

- Updated dependencies [13aff26]
- Updated dependencies [ddc7746]
  - @milaboratories/pl-client@3.17.0

## 1.4.40

### Patch Changes

- @milaboratories/pl-client@3.16.2

## 1.4.39

### Patch Changes

- Updated dependencies [0aa8615]
  - @milaboratories/pl-client@3.16.1

## 1.4.38

### Patch Changes

- Updated dependencies [5c588be]
  - @milaboratories/pl-client@3.16.0

## 1.4.37

### Patch Changes

- Updated dependencies [fd0ae2c]
  - @milaboratories/pl-client@3.15.0

## 1.4.36

### Patch Changes

- @milaboratories/pl-client@3.14.7
- @milaboratories/ts-helpers@1.8.6

## 1.4.35

### Patch Changes

- Updated dependencies [a666e0d]
- Updated dependencies [1a17259]
- Updated dependencies [00a46f7]
- Updated dependencies [fa18a18]
  - @milaboratories/pl-client@3.14.6

## 1.4.34

### Patch Changes

- Updated dependencies [8f77fbc]
  - @milaboratories/pl-client@3.14.5

## 1.4.33

### Patch Changes

- @milaboratories/pl-client@3.14.4

## 1.4.32

### Patch Changes

- 27600c3: Escape including label columns for non primary columns
- Updated dependencies [27600c3]
  - @milaboratories/ts-helpers@1.8.6
  - @milaboratories/pl-client@3.14.3

## 1.4.31

### Patch Changes

- @milaboratories/ts-helpers@1.8.5
- @milaboratories/pl-client@3.14.2

## 1.4.30

### Patch Changes

- @milaboratories/pl-client@3.14.1

## 1.4.29

### Patch Changes

- Updated dependencies [dbe7fdb]
  - @milaboratories/pl-client@3.14.0

## 1.4.28

### Patch Changes

- @milaboratories/ts-helpers@1.8.4
- @milaboratories/pl-client@3.13.2

## 1.4.27

### Patch Changes

- Updated dependencies [effca5f]
  - @milaboratories/pl-client@3.13.1

## 1.4.26

### Patch Changes

- Updated dependencies [ffa04e7]
  - @milaboratories/pl-client@3.13.0

## 1.4.25

### Patch Changes

- Updated dependencies [3df748f]
  - @milaboratories/pl-client@3.12.1

## 1.4.24

### Patch Changes

- Updated dependencies [528f66d]
  - @milaboratories/pl-client@3.12.0

## 1.4.23

### Patch Changes

- @milaboratories/pl-client@3.11.5

## 1.4.22

### Patch Changes

- @milaboratories/pl-client@3.11.4

## 1.4.21

### Patch Changes

- Updated dependencies [8cbe874]
  - @milaboratories/ts-helpers@1.8.3
  - @milaboratories/pl-client@3.11.3

## 1.4.20

### Patch Changes

- @milaboratories/pl-client@3.11.2

## 1.4.19

### Patch Changes

- @milaboratories/pl-client@3.11.1

## 1.4.18

### Patch Changes

- Updated dependencies [e61785b]
  - @milaboratories/pl-client@3.11.0

## 1.4.17

### Patch Changes

- @milaboratories/pl-client@3.10.2

## 1.4.16

### Patch Changes

- @milaboratories/pl-client@3.10.1

## 1.4.15

### Patch Changes

- Updated dependencies [0a3af02]
  - @milaboratories/pl-client@3.10.0

## 1.4.14

### Patch Changes

- Updated dependencies [0c317f5]
  - @milaboratories/pl-client@3.9.2

## 1.4.13

### Patch Changes

- Updated dependencies [a0a909c]
  - @milaboratories/pl-client@3.9.1

## 1.4.12

### Patch Changes

- Updated dependencies [0ce161f]
  - @milaboratories/pl-client@3.9.0

## 1.4.11

### Patch Changes

- Updated dependencies [af6f1c0]
  - @milaboratories/pl-client@3.8.1

## 1.4.10

### Patch Changes

- Updated dependencies [c097727]
  - @milaboratories/pl-client@3.8.0

## 1.4.9

### Patch Changes

- Updated dependencies [030e8c2]
  - @milaboratories/pl-client@3.7.0

## 1.4.8

### Patch Changes

- Updated dependencies [6066082]
  - @milaboratories/pl-client@3.6.0
  - @milaboratories/ts-helpers@1.8.2

## 1.4.7

### Patch Changes

- Updated dependencies [b1ea44e]
  - @milaboratories/pl-client@3.5.0

## 1.4.6

### Patch Changes

- @milaboratories/pl-client@3.4.2

## 1.4.5

### Patch Changes

- Updated dependencies [bcf1107]
  - @milaboratories/pl-client@3.4.1

## 1.4.4

### Patch Changes

- Updated dependencies [e65c3b9]
  - @milaboratories/pl-client@3.4.0

## 1.4.3

### Patch Changes

- @milaboratories/pl-client@3.3.3

## 1.4.2

### Patch Changes

- @milaboratories/ts-helpers@1.8.2
- @milaboratories/pl-client@3.3.2

## 1.4.1

### Patch Changes

- @milaboratories/pl-client@3.3.1

## 1.4.0

### Minor Changes

- 72a9e61: Support signatures tracking and strict security mode of backend

### Patch Changes

- Updated dependencies [72a9e61]
  - @milaboratories/pl-client@3.3.0
  - @milaboratories/ts-helpers@1.8.1

## 1.3.13

### Patch Changes

- @milaboratories/pl-client@3.2.5

## 1.3.12

### Patch Changes

- @milaboratories/pl-client@3.2.4

## 1.3.11

### Patch Changes

- @milaboratories/pl-client@3.2.3

## 1.3.10

### Patch Changes

- f28bb32: mark node libs with type: module annotation in package.json
  - @milaboratories/pl-client@3.2.2

## 1.3.9

### Patch Changes

- @milaboratories/pl-client@3.2.1

## 1.3.8

### Patch Changes

- Updated dependencies [58a28bc]
  - @milaboratories/pl-client@3.2.0

## 1.3.7

### Patch Changes

- @milaboratories/pl-client@3.1.8

## 1.3.6

### Patch Changes

- @milaboratories/pl-client@3.1.7

## 1.3.5

### Patch Changes

- @milaboratories/pl-client@3.1.6

## 1.3.4

### Patch Changes

- @milaboratories/pl-client@3.1.5

## 1.3.3

### Patch Changes

- @milaboratories/pl-client@3.1.4

## 1.3.2

### Patch Changes

- @milaboratories/pl-client@3.1.3

## 1.3.1

### Patch Changes

- @milaboratories/pl-client@3.1.2

## 1.3.0

### Minor Changes

- 9942557: Publish the `ModelAPIVersionMismatchError` class from `pl-errors`, which was added in #1563 but missed in that PR's changeset. `pl-mcp-server@2.1.0` imports the class (`src/tools/block-state.ts`), so downstream bundling against `pl-errors@1.2.8` (the version pinned by the current release) fails with `MISSING_EXPORT`. Bumping `pl-errors` publishes the class; the `pl-mcp-server` patch bump re-resolves its `workspace:*` dep so the next release pins the fixed `pl-errors`.

## 1.2.8

### Patch Changes

- @milaboratories/pl-client@3.1.1

## 1.2.7

### Patch Changes

- Updated dependencies [96b0516]
  - @milaboratories/pl-client@3.1.0

## 1.2.6

### Patch Changes

- Updated dependencies [de415f7]
  - @milaboratories/pl-client@3.0.0

## 1.2.5

### Patch Changes

- Updated dependencies [6dc9e0d]
  - @milaboratories/ts-helpers@1.8.1
  - @milaboratories/pl-client@2.18.5

## 1.2.4

### Patch Changes

- @milaboratories/pl-client@2.18.4

## 1.2.3

### Patch Changes

- Updated dependencies [74a2ffa]
  - @milaboratories/ts-helpers@1.8.0
  - @milaboratories/pl-client@2.18.3

## 1.2.2

### Patch Changes

- @milaboratories/pl-client@2.18.2

## 1.2.1

### Patch Changes

- @milaboratories/pl-client@2.18.1

## 1.2.0

### Minor Changes

- d59f5fe: New collection columns implementation

### Patch Changes

- Updated dependencies [d59f5fe]
  - @milaboratories/pl-client@2.18.0

## 1.1.74

### Patch Changes

- @milaboratories/pl-client@2.17.12

## 1.1.73

### Patch Changes

- @milaboratories/pl-client@2.17.11

## 1.1.72

### Patch Changes

- @milaboratories/pl-client@2.17.10

## 1.1.71

### Patch Changes

- Updated dependencies [c19a02b]
  - @milaboratories/pl-client@2.17.9

## 1.1.70

### Patch Changes

- 79156bc: fix dense axis
- Updated dependencies [79156bc]
  - @milaboratories/pl-client@2.17.8
  - @milaboratories/ts-helpers@1.7.3

## 1.1.69

### Patch Changes

- @milaboratories/pl-client@2.17.7

## 1.1.68

### Patch Changes

- @milaboratories/pl-client@2.17.6

## 1.1.67

### Patch Changes

- @milaboratories/pl-client@2.17.5

## 1.1.66

### Patch Changes

- @milaboratories/pl-client@2.17.4

## 1.1.65

### Patch Changes

- @milaboratories/pl-client@2.17.3

## 1.1.64

### Patch Changes

- @milaboratories/pl-client@2.17.2

## 1.1.63

### Patch Changes

- @milaboratories/pl-client@2.17.1
- @milaboratories/ts-helpers@1.7.2

## 1.1.62

### Patch Changes

- Updated dependencies [f37108b]
  - @milaboratories/pl-client@2.17.0

## 1.1.61

### Patch Changes

- Updated dependencies [c620234]
  - @milaboratories/pl-client@2.16.29
  - @milaboratories/ts-helpers@1.7.2

## 1.1.60

### Patch Changes

- a6ea24f: silent ci tests
- Updated dependencies [a6ea24f]
  - @milaboratories/pl-client@2.16.28
  - @milaboratories/ts-helpers@1.7.2

## 1.1.59

### Patch Changes

- f89a883: full integration oxc
- Updated dependencies [f89a883]
  - @milaboratories/ts-helpers@1.7.1
  - @milaboratories/pl-client@2.16.27

## 1.1.58

### Patch Changes

- @milaboratories/pl-client@2.16.26

## 1.1.57

### Patch Changes

- @milaboratories/pl-client@2.16.25

## 1.1.56

### Patch Changes

- @milaboratories/pl-client@2.16.24

## 1.1.55

### Patch Changes

- Updated dependencies [a267fe8]
  - @milaboratories/ts-helpers@1.7.0
  - @milaboratories/pl-client@2.16.23

## 1.1.54

### Patch Changes

- Updated dependencies [0044f7f]
  - @milaboratories/pl-client@2.16.22

## 1.1.53

### Patch Changes

- Updated dependencies [1694d1a]
  - @milaboratories/ts-helpers@1.6.0
  - @milaboratories/pl-client@2.16.21

## 1.1.52

### Patch Changes

- @milaboratories/pl-client@2.16.20

## 1.1.51

### Patch Changes

- @milaboratories/pl-client@2.16.19

## 1.1.50

### Patch Changes

- Updated dependencies [edbbd2e]
  - @milaboratories/pl-client@2.16.18

## 1.1.49

### Patch Changes

- Updated dependencies [2762d16]
  - @milaboratories/pl-client@2.16.17

## 1.1.48

### Patch Changes

- Updated dependencies [2dc3476]
  - @milaboratories/pl-client@2.16.16

## 1.1.47

### Patch Changes

- Updated dependencies [4fceb9d]
  - @milaboratories/pl-client@2.16.15

## 1.1.46

### Patch Changes

- Updated dependencies [6b35c32]
  - @milaboratories/pl-client@2.16.14

## 1.1.45

### Patch Changes

- @milaboratories/pl-client@2.16.13

## 1.1.44

### Patch Changes

- Updated dependencies [ebc6664]
  - @milaboratories/pl-client@2.16.12

## 1.1.43

### Patch Changes

- Updated dependencies [ba792d4]
  - @milaboratories/pl-client@2.16.11

## 1.1.42

### Patch Changes

- @milaboratories/pl-client@2.16.10

## 1.1.41

### Patch Changes

- @milaboratories/pl-client@2.16.9

## 1.1.40

### Patch Changes

- @milaboratories/pl-client@2.16.8

## 1.1.39

### Patch Changes

- @milaboratories/pl-client@2.16.7

## 1.1.38

### Patch Changes

- Updated dependencies [8996bed]
  - @milaboratories/ts-helpers@1.5.4
  - @milaboratories/pl-client@2.16.6

## 1.1.37

### Patch Changes

- Updated dependencies [6af87a6]
  - @milaboratories/ts-helpers@1.5.3
  - @milaboratories/pl-client@2.16.5

## 1.1.36

### Patch Changes

- Updated dependencies [c3ce3ce]
  - @milaboratories/pl-client@2.16.4

## 1.1.35

### Patch Changes

- Updated dependencies [55b218b]
  - @milaboratories/ts-helpers@1.5.2
  - @milaboratories/pl-client@2.16.3

## 1.1.34

### Patch Changes

- Updated dependencies [99be920]
  - @milaboratories/pl-client@2.16.2

## 1.1.33

### Patch Changes

- @milaboratories/pl-client@2.16.1

## 1.1.32

### Patch Changes

- Updated dependencies [7af7faf]
  - @milaboratories/pl-client@2.16.0

## 1.1.31

### Patch Changes

- @milaboratories/pl-client@2.15.1

## 1.1.30

### Patch Changes

- Updated dependencies [d5a8713]
  - @milaboratories/pl-client@2.15.0

## 1.1.29

### Patch Changes

- Updated dependencies [a9517a8]
  - @milaboratories/pl-client@2.14.0

## 1.1.28

### Patch Changes

- Updated dependencies [25c0fed]
  - @milaboratories/ts-helpers@1.5.1
  - @milaboratories/pl-client@2.13.3

## 1.1.27

### Patch Changes

- @milaboratories/pl-client@2.13.2

## 1.1.26

### Patch Changes

- Updated dependencies [ee46338]
  - @milaboratories/pl-client@2.13.1

## 1.1.25

### Patch Changes

- Updated dependencies [916de57]
  - @milaboratories/ts-helpers@1.5.0
  - @milaboratories/pl-client@2.13.0

## 1.1.24

### Patch Changes

- Updated dependencies [349375b]
  - @milaboratories/pl-client@2.12.2

## 1.1.23

### Patch Changes

- Updated dependencies [0432c59]
  - @milaboratories/pl-client@2.12.1

## 1.1.22

### Patch Changes

- Updated dependencies [fc0eb68]
  - @milaboratories/pl-client@2.12.0

## 1.1.21

### Patch Changes

- Updated dependencies [3d9638e]
  - @milaboratories/ts-helpers@1.4.7
  - @milaboratories/pl-client@2.11.13

## 1.1.20

### Patch Changes

- 0ff2a1b: **Registry Overview Snapshots & Enhanced Schema Backward Compatibility**

  Added comprehensive snapshot functionality for registry overviews and improved Zod schema compatibility across the entire codebase.

  ## Registry Snapshots (minor)

  - **Automatic backup creation**: Overview files are automatically backed up during every registry update with gzipped compression
  - **Organized storage structure**: Snapshots stored in `_overview_snapshots_v2/global/` and `per_package/` folders mirroring main hierarchy
  - **Security features**: Millisecond timestamps with random suffixes prevent CDN retrieval attacks
  - **CLI management tools**: Added `list-overview-snapshots` and `restore-overview-from-snapshot` commands with safety confirmations
  - **Configurable behavior**: `skipSnapshotCreation` setting allows disabling snapshots when needed
  - **Comprehensive testing**: Full test coverage ensures reliability

  ## Schema Backward Compatibility (patch)

  - **Strategic schema improvements**: Enhanced Zod schemas to prevent data loss during version transitions
  - **Smart classification**: Applied `.passthrough()` to evolving data structures (overviews, manifests, registries, errors) while maintaining `.strict()` for closed types (content types, identifiers)
  - **Wide compatibility coverage**: Updated schemas across block metadata, registry specifications, error structures, and deployment configurations
  - **Forward compatibility**: Older versions will now preserve unknown fields instead of stripping them during parsing

  These improvements ensure robust registry management with automatic backup capabilities and seamless schema evolution without breaking changes.

## 1.1.19

### Patch Changes

- Updated dependencies [10a5439]
  - @milaboratories/ts-helpers@1.4.6
  - @milaboratories/pl-client@2.11.12

## 1.1.18

### Patch Changes

- Updated dependencies [d1ad23e]
  - @milaboratories/pl-client@2.11.11

## 1.1.17

### Patch Changes

- b14b2fb: update dist builder
- Updated dependencies [b14b2fb]
  - @milaboratories/pl-client@2.11.10
  - @milaboratories/ts-helpers@1.4.5

## 1.1.16

### Patch Changes

- 3f93434: Packages configuration normalization
- Updated dependencies [3f93434]
  - @milaboratories/ts-helpers@1.4.4
  - @milaboratories/pl-client@2.11.9

## 1.1.15

### Patch Changes

- Updated dependencies [d1b00dc]
- Updated dependencies [ca79a4e]
  - @milaboratories/pl-client@2.11.8

## 1.1.14

### Patch Changes

- Updated dependencies [4306ff2]
  - @milaboratories/pl-client@2.11.7

## 1.1.13

### Patch Changes

- Updated dependencies [ff4a709]
  - @milaboratories/ts-helpers@1.4.3
  - @milaboratories/pl-client@2.11.6

## 1.1.12

### Patch Changes

- Updated dependencies [188ee1e]
  - @milaboratories/ts-helpers@1.4.2
  - @milaboratories/pl-client@2.11.5

## 1.1.11

### Patch Changes

- Updated dependencies [54e22c2]
  - @milaboratories/pl-client@2.11.4

## 1.1.10

### Patch Changes

- Updated dependencies [4666cae]
  - @milaboratories/pl-client@2.11.3

## 1.1.9

### Patch Changes

- 37800c5: Public tools packages
- Updated dependencies [37800c5]
  - @milaboratories/ts-helpers@1.4.1
  - @milaboratories/pl-client@2.11.2

## 1.1.8

### Patch Changes

- Updated dependencies [3d34876]
  - @milaboratories/pl-client@2.11.1

## 1.1.7

### Patch Changes

- Updated dependencies [c243d64]
- Updated dependencies [c7894c2]
- Updated dependencies [babb3eb]
  - @milaboratories/pl-client@2.11.0
  - @milaboratories/ts-helpers@1.4.0

## 1.1.6

### Patch Changes

- 49cf7ee: Standard Error serialization/deserialization
- Updated dependencies [49cf7ee]
  - @milaboratories/ts-helpers@1.3.3
  - @milaboratories/pl-client@2.10.2

## 1.1.5

### Patch Changes

- Updated dependencies [f191f2a]
  - @milaboratories/ts-helpers@1.3.2
  - @milaboratories/pl-client@2.10.1

## 1.1.4

### Patch Changes

- Updated dependencies [f7dedbe]
  - @milaboratories/pl-client@2.10.0

## 1.1.3

### Patch Changes

- Updated dependencies [2d5ee55]
  - @milaboratories/pl-client@2.9.3

## 1.1.2

### Patch Changes

- Updated dependencies [0f511ff]
  - @milaboratories/ts-helpers@1.3.1
  - @milaboratories/pl-client@2.9.2

## 1.1.1

### Patch Changes

- Updated dependencies [ce87da7]
  - @milaboratories/ts-helpers@1.3.0
  - @milaboratories/pl-client@2.9.1

## 1.1.0

### Minor Changes

- 3cfc320: support error trace separator

## 1.0.9

### Patch Changes

- Updated dependencies [01a558e]
- Updated dependencies [01a558e]
  - @milaboratories/pl-client@2.9.0
  - @milaboratories/ts-helpers@1.2.0

## 1.0.8

### Patch Changes

- Updated dependencies [5240867]
  - @milaboratories/ts-helpers@1.1.7
  - @milaboratories/pl-client@2.8.2

## 1.0.7

### Patch Changes

- Updated dependencies [56d021e]
  - @milaboratories/ts-helpers@1.1.6
  - @milaboratories/pl-client@2.8.1

## 1.0.6

### Patch Changes

- ba0f7d4: pass errors if we couldn't parse them

## 1.0.5

### Patch Changes

- Updated dependencies [e65a1a6]
  - @milaboratories/pl-client@2.8.0

## 1.0.4

### Patch Changes

- 6e3329e: extract parsed_errors from pl-tree for future using it in computable

## 1.0.3

### Patch Changes

- 9e9a70f: Configure eslint to all "node" packages
- Updated dependencies [9e9a70f]
  - @milaboratories/pl-client@2.7.14

## 1.0.2

### Patch Changes

- Updated dependencies [a505bdb]
  - @milaboratories/pl-client@2.7.13

## 1.0.1

### Patch Changes

- d6a49b2: extract parsed_errors from pl-tree for future using it in computable
