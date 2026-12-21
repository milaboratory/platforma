# @platforma-sdk/tengo-builder

## 4.1.42

### Patch Changes

- @milaboratories/pl-model-backend@1.4.67

## 4.1.41

### Patch Changes

- @milaboratories/pl-model-backend@1.4.66

## 4.1.40

### Patch Changes

- @milaboratories/pl-model-backend@1.4.65

## 4.1.39

### Patch Changes

- @milaboratories/pl-model-backend@1.4.64

## 4.1.38

### Patch Changes

- @milaboratories/ts-helpers@1.9.2
- @milaboratories/pl-model-backend@1.4.63

## 4.1.37

### Patch Changes

- @milaboratories/pl-model-backend@1.4.62

## 4.1.36

### Patch Changes

- @milaboratories/pl-model-backend@1.4.61

## 4.1.35

### Patch Changes

- @milaboratories/pl-model-backend@1.4.60

## 4.1.34

### Patch Changes

- @milaboratories/pl-model-backend@1.4.59
- @milaboratories/ts-helpers@1.9.1

## 4.1.33

### Patch Changes

- @milaboratories/pl-model-backend@1.4.58

## 4.1.32

### Patch Changes

- @milaboratories/pl-model-backend@1.4.57

## 4.1.31

### Patch Changes

- @milaboratories/pl-model-backend@1.4.56

## 4.1.30

### Patch Changes

- @milaboratories/pl-model-backend@1.4.55

## 4.1.29

### Patch Changes

- @milaboratories/pl-model-backend@1.4.54

## 4.1.28

### Patch Changes

- @milaboratories/pl-model-backend@1.4.53

## 4.1.27

### Patch Changes

- @milaboratories/pl-model-backend@1.4.52

## 4.1.26

### Patch Changes

- @milaboratories/pl-model-backend@1.4.51

## 4.1.25

### Patch Changes

- @milaboratories/pl-model-backend@1.4.50

## 4.1.24

### Patch Changes

- @milaboratories/pl-model-backend@1.4.49

## 4.1.23

### Patch Changes

- @milaboratories/pl-model-backend@1.4.48

## 4.1.22

### Patch Changes

- @milaboratories/pl-model-backend@1.4.47

## 4.1.21

### Patch Changes

- @milaboratories/pl-model-backend@1.4.46

## 4.1.20

### Patch Changes

- b278e85: Build on windows, iter 1. Technical release
- Updated dependencies [b278e85]
  - @milaboratories/ts-helpers@1.9.1
  - @milaboratories/pl-model-backend@1.4.45
  - @milaboratories/resolve-helper@1.1.3

## 4.1.19

### Patch Changes

- @milaboratories/pl-model-backend@1.4.44

## 4.1.18

### Patch Changes

- @milaboratories/pl-model-backend@1.4.43

## 4.1.17

### Patch Changes

- @milaboratories/pl-model-backend@1.4.42

## 4.1.16

### Patch Changes

- @milaboratories/pl-model-backend@1.4.41

## 4.1.15

### Patch Changes

- @milaboratories/pl-model-backend@1.4.40

## 4.1.14

### Patch Changes

- 4cc1e4e: Require Node 24 (`engines.node` `>=24`).
- Updated dependencies [4cc1e4e]
- Updated dependencies [615bd8c]
  - @milaboratories/ts-helpers@1.9.0
  - @milaboratories/pl-model-backend@1.4.39

## 4.1.13

### Patch Changes

- @milaboratories/pl-model-backend@1.4.38

## 4.1.12

### Patch Changes

- @milaboratories/pl-model-backend@1.4.37

## 4.1.11

### Patch Changes

- @milaboratories/pl-model-backend@1.4.36

## 4.1.10

### Patch Changes

- @milaboratories/pl-model-backend@1.4.35

## 4.1.9

### Patch Changes

- @milaboratories/pl-model-backend@1.4.34

## 4.1.8

### Patch Changes

- @milaboratories/pl-model-backend@1.4.33

## 4.1.7

### Patch Changes

- @milaboratories/pl-model-backend@1.4.32

## 4.1.6

### Patch Changes

- @milaboratories/pl-model-backend@1.4.31

## 4.1.5

### Patch Changes

- @milaboratories/pl-model-backend@1.4.30

## 4.1.4

### Patch Changes

- @milaboratories/pl-model-backend@1.4.29

## 4.1.3

### Patch Changes

- @milaboratories/pl-model-backend@1.4.28

## 4.1.2

### Patch Changes

- b60883e: `pl-tengo imports` no longer reports an import whose alias is called or passed as a value

  `findUnusedImports` counted an import as used only when its alias was followed by a dot.
  A lib exporting a bare function and called directly — `calculateExportSpecs(x)` rather than
  `lib.calculateExportSpecs(x)` — never matched, so `pl-tengo imports` deleted the import line
  and the `pl-tengo check` that follows it failed to compile the file it had just edited.

  An alias now counts as used wherever it appears as a name of its own: dereferenced, called,
  or passed as a value. Only a longer name ending with the alias (`xtext`) and a declaration
  that shadows it (`text := ...`) are excluded. The predicate is wider than the previous one at
  every point, so this release can only report fewer unused imports, never more — verified as a
  differential over 560 `.tengo` files across the block repositories: 0 newly reported, 14 files
  no longer reported.

## 4.1.1

### Patch Changes

- @milaboratories/pl-model-backend@1.4.27
- @milaboratories/resolve-helper@1.1.3
- @milaboratories/ts-helpers@1.8.6

## 4.1.0

### Minor Changes

- 17536f5: `pl-tengo imports` replaces the clean-imports shell script.

  Unused tengo imports used to be found by a bash script that only `workflow-tengo` could run.
  It needed bash, `mapfile` and a GNU-ish `grep` and `awk`, so no block had access to it, and it
  read the source with a plain text search. That search had no idea what a comment is, so an
  alias left behind in a comment counted as a usage and the import survived. It also had no word
  boundary, so `ll` looked used whenever an unrelated `xll.` appeared, and it only looked at
  Platforma artifact imports — the whole tengo standard library was invisible to it.

  The check now runs inside the builder, on the parser the compiler itself uses. Comments come
  back empty from that parser, so an alias mentioned only in a comment is correctly reported as
  unused. Every import is checked, the standard library included.

  An import counts as used when its alias appears with a dot somewhere else in the code:
  `text.split(...)`. A module passed around as a plain value is not recognised as a usage, so
  such an import is reported. This is deliberate. Keeping an import the source no longer needs
  costs nothing at runtime, while dropping one it does need breaks the build.

  The command has three modes. `--check` reports and fails without touching a file, `--fix`
  removes the unused imports, and with neither option it fixes the sources for a person and
  checks them for CI. CI must report the problem, not make a change nobody reviewed.

  A source the parser cannot read is reported and left as it is, while the other sources are
  still cleaned and the command exits with an error. One broken source no longer blocks the
  cleanup of everything else, and `pl-tengo check` reports the parse problem in full right after.

  `workflow-tengo` now calls the command instead of the script, so both `scripts/clean-imports.sh`
  and the `scripts/build.sh` wrapper around it are gone.

## 4.0.28

### Patch Changes

- @milaboratories/pl-model-backend@1.4.26

## 4.0.27

### Patch Changes

- @milaboratories/pl-model-backend@1.4.25

## 4.0.26

### Patch Changes

- @milaboratories/pl-model-backend@1.4.24

## 4.0.25

### Patch Changes

- @milaboratories/pl-model-backend@1.4.23

## 4.0.24

### Patch Changes

- @milaboratories/pl-model-backend@1.4.22

## 4.0.23

### Patch Changes

- @milaboratories/pl-model-backend@1.4.21
- @milaboratories/ts-helpers@1.8.6

## 4.0.22

### Patch Changes

- @milaboratories/pl-model-backend@1.4.20

## 4.0.21

### Patch Changes

- @milaboratories/pl-model-backend@1.4.19

## 4.0.20

### Patch Changes

- @milaboratories/pl-model-backend@1.4.18

## 4.0.19

### Patch Changes

- 27600c3: Escape including label columns for non primary columns
- Updated dependencies [27600c3]
  - @milaboratories/ts-helpers@1.8.6
  - @milaboratories/pl-model-backend@1.4.17
  - @milaboratories/resolve-helper@1.1.3

## 4.0.18

### Patch Changes

- @milaboratories/ts-helpers@1.8.5
- @milaboratories/pl-model-backend@1.4.16

## 4.0.17

### Patch Changes

- @milaboratories/pl-model-backend@1.4.15

## 4.0.16

### Patch Changes

- @milaboratories/pl-model-backend@1.4.14

## 4.0.15

### Patch Changes

- @milaboratories/ts-helpers@1.8.4
- @milaboratories/pl-model-backend@1.4.13

## 4.0.14

### Patch Changes

- @milaboratories/pl-model-backend@1.4.12

## 4.0.13

### Patch Changes

- @milaboratories/pl-model-backend@1.4.11

## 4.0.12

### Patch Changes

- @milaboratories/pl-model-backend@1.4.10

## 4.0.11

### Patch Changes

- @milaboratories/pl-model-backend@1.4.9

## 4.0.10

### Patch Changes

- 2200034: Migrate the tengo-builder (`pl-tengo`) CLI framework from oclif to commander.
  CLI-only, internal change — the full command surface (`build`, `check`, `test`,
  `dump artifacts`, `dump software`), all flags (`--log-level`, `--generate-tags`,
  `--tags-file`, `--tags-additional-args`, `-t/--type`), their defaults/choices,
  and variadic path args for `check`/`test` are preserved. Drops `@oclif/core`,
  `@milaboratories/oclif-index`, and the generated command index.

## 4.0.9

### Patch Changes

- @milaboratories/pl-model-backend@1.4.8

## 4.0.8

### Patch Changes

- @milaboratories/pl-model-backend@1.4.7

## 4.0.7

### Patch Changes

- Updated dependencies [8cbe874]
  - @milaboratories/ts-helpers@1.8.3
  - @milaboratories/pl-model-backend@1.4.6

## 4.0.6

### Patch Changes

- @milaboratories/pl-model-backend@1.4.5

## 4.0.5

### Patch Changes

- @milaboratories/pl-model-backend@1.4.4

## 4.0.4

### Patch Changes

- @milaboratories/pl-model-backend@1.4.3

## 4.0.3

### Patch Changes

- @milaboratories/pl-model-backend@1.4.2

## 4.0.2

### Patch Changes

- c179f25: MILAB-6145: per-call memory-cap override on `assets.importWasm`.

  - `assets.importWasm(name, opts?)` — new optional `opts` argument. Today
    `opts.memoryLimit` (bytes) overrides the install-time per-instance
    memory cap for just this sandbox; backend silently clamps to
    `[16 MiB, 64 MiB]`. Omit `opts` (or omit the option) to keep the
    install-time default (32 MiB unless the WasmV1 resource was created
    with a different value).
  - `pl-tengo` regex/substitution now passes multi-arg `import*` calls
    through untouched. Previously the substitution rewrote
    `assets.importWasm("name", opts)` into `assets.importWasm("normalized") opts)`
    — a syntax error. Single-arg call sites are unchanged.

  Tengo parser quirk worth knowing: `assets.importWasm("name", { ... })`
  inline trips a parse error around `{`. Hoist the opts map into a local
  first:

  ```go
  opts := { memoryLimit: 50 * 1024 * 1024 }
  api := assets.importWasm("name", opts)["iface"]
  ```

- 906587b: MILAB-6324: gzip WASM artefacts in the template pack.

  - `pl-tengo` now gzips every `.wasm` file (level 9) before base64-encoding it
    into the pack's `hashToSource`. Real wasm components compress to ~30-40 % of
    their raw size, so a `pframes-rs` build that was approaching the 2 MiB raw
    ceiling now uses a fraction of the per-WASM resource cap and the on-wire
    pack stays correspondingly smaller.
  - The `MAX_WASM_FILE_BYTES` guard now applies to the gzipped payload. The
    numeric cap is unchanged (2 MiB), so the check stays in sync with the
    backend's 3 MiB value-resource limit; in practice each `.wasm` file can
    now be several MiB raw before hitting it.
  - Requires a backend built from `MILAB-6324-wasm-gzip` (or later): the
    workflow controller sniffs the gzip header at precompile time and gunzips
    before handing bytes to wasmtime. Older WASM-aware backends would reject
    the gzip header as "not a valid wasm component" — there are no
    WASM-using installations in the wild yet, so no compatibility window is
    needed.

## 4.0.1

### Patch Changes

- @milaboratories/pl-model-backend@1.4.1

## 4.0.0

### Major Changes

- 0a3af02: MILAB-6145: tengo-builder learns a `wasm` artefact type; declare WASM runtime requirement on packed blocks.

  - `pl-tengo` detects `assets.importWasm("@pkg:id")` in tengo sources (regex-based, like the other `import*` calls) and resolves the bytes from each dependency's `package.json` `exports[*].wasm` condition. Subpath `.` maps to id `main`; `./foo` maps to id `foo`.
  - `@platforma-sdk/workflow-tengo`'s `assets` lib gains `importWasm(name)`, a thin wrapper over the new `plapi.loadWasm` host builtin. Returns the component's WIT-interface map directly — block authors index by canonical WIT interface name and JSON-marshal arguments / results at the call site. No SDK-side wrapper per consumer; the consuming file mentions the package id directly (same pattern as `importSoftware` / `importAsset`).
  - `BlockPackMeta` gains `requiredCapabilities?: string[]` — Desktop matches it
    against the backend's `serverInfo.capabilities` at install time. Forward-
    compatible with old Desktops (Zod's `z.object` strips unknown keys).
  - `pl-client`'s `MaintenanceAPI.Ping.Response` exposes the new `capabilities` field added in pl backend (proto field 9).
  - `pl-middle-layer` exposes a `serverCapabilities` getter alongside the existing `serverPlatform`.
  - `pl-tengo` enforces two build-time size guards that mirror backend ingest caps: each `.wasm` file must be ≤ 2 MiB raw (the backend stores it as a value resource, capped at 3 MiB after base64+JSON marshal), and each gzipped template pack must be ≤ ~3.4 MiB (backend `TemplatePackSizeLimit` is 3.5 MiB). Failures point at the offending artefact and, for over-large packs, list each WASM in the tree by size — so block authors see the cause at build time instead of getting an opaque "resource too large" error at publish or render.
  - `pl-client`'s `TestHelpers.getTestClient` JWT cache now keys on the live backend `instanceId` in addition to address / user / password / expiration. Prevents a stale JWT issued by a previous backend run (rotated `instanceId`) being handed to the first authenticated call after a restart — the test fixture re-logs in instead of surfacing `failed to authenticate request using any of available methods`.

### Patch Changes

- Updated dependencies [0a3af02]
  - @milaboratories/pl-model-backend@1.4.0

## 3.0.5

### Patch Changes

- @milaboratories/pl-model-backend@1.3.5

## 3.0.4

### Patch Changes

- @milaboratories/pl-model-backend@1.3.4

## 3.0.3

### Patch Changes

- @milaboratories/pl-model-backend@1.3.3

## 3.0.2

### Patch Changes

- @milaboratories/pl-model-backend@1.3.2

## 3.0.1

### Patch Changes

- @milaboratories/pl-model-backend@1.3.1

## 3.0.0

### Major Changes

- 030e8c2: MILAB-6145: tengo-builder learns a `wasm` artefact type; declare WASM runtime requirement on packed blocks.

  - `pl-tengo` detects `assets.importWasm("@pkg:id")` in tengo sources (regex-based, like the other `import*` calls) and resolves the bytes from each dependency's `package.json` `exports[*].wasm` condition. Subpath `.` maps to id `main`; `./foo` maps to id `foo`.
  - `@platforma-sdk/workflow-tengo` ships a new opt-in lib `:pframes-rs` that wraps `assets.importWasm("@milaboratories/pframes-rs-wasip2:main")`. Blocks that import `:pframes-rs` automatically pull the 1.7 MB pframes-rs wasm into their templates' packs; blocks that don't stay lean.
  - `BlockPackMeta` gains `requiredCapabilities?: string[]` — Desktop matches it
    against the backend's `serverInfo.capabilities` at install time. Forward-
    compatible with old Desktops (Zod's `z.object` strips unknown keys).
  - `pl-client`'s `MaintenanceAPI.Ping.Response` exposes the new `capabilities` field added in pl backend (proto field 9).
  - `pl-middle-layer` exposes a `serverCapabilities` getter alongside the existing `serverPlatform`.
  - `pl-tengo` enforces two build-time size guards that mirror backend ingest caps: each `.wasm` file must be ≤ 2 MiB raw (the backend stores it as a value resource, capped at 3 MiB after base64+JSON marshal), and each gzipped template pack must be ≤ ~3.4 MiB (backend `TemplatePackSizeLimit` is 3.5 MiB). Failures point at the offending artefact and, for over-large packs, list each WASM in the tree by size — so block authors see the cause at build time instead of getting an opaque "resource too large" error at publish or render.

### Patch Changes

- Updated dependencies [030e8c2]
  - @milaboratories/pl-model-backend@1.3.0

## 2.5.30

### Patch Changes

- @milaboratories/pl-model-backend@1.2.30
- @milaboratories/ts-helpers@1.8.2

## 2.5.29

### Patch Changes

- @milaboratories/pl-model-backend@1.2.29

## 2.5.28

### Patch Changes

- @milaboratories/pl-model-backend@1.2.28

## 2.5.27

### Patch Changes

- @milaboratories/pl-model-backend@1.2.27

## 2.5.26

### Patch Changes

- @milaboratories/pl-model-backend@1.2.26

## 2.5.25

### Patch Changes

- @milaboratories/pl-model-backend@1.2.25

## 2.5.24

### Patch Changes

- @milaboratories/ts-helpers@1.8.2
- @milaboratories/pl-model-backend@1.2.24

## 2.5.23

### Patch Changes

- @milaboratories/pl-model-backend@1.2.23

## 2.5.22

### Patch Changes

- @milaboratories/pl-model-backend@1.2.22
- @milaboratories/ts-helpers@1.8.1

## 2.5.21

### Patch Changes

- @milaboratories/pl-model-backend@1.2.21

## 2.5.20

### Patch Changes

- @milaboratories/pl-model-backend@1.2.20

## 2.5.19

### Patch Changes

- @milaboratories/pl-model-backend@1.2.19

## 2.5.18

### Patch Changes

- @milaboratories/pl-model-backend@1.2.18

## 2.5.17

### Patch Changes

- @milaboratories/pl-model-backend@1.2.17

## 2.5.16

### Patch Changes

- @milaboratories/pl-model-backend@1.2.16

## 2.5.15

### Patch Changes

- @milaboratories/pl-model-backend@1.2.15

## 2.5.14

### Patch Changes

- @milaboratories/pl-model-backend@1.2.14

## 2.5.13

### Patch Changes

- @milaboratories/pl-model-backend@1.2.13

## 2.5.12

### Patch Changes

- @milaboratories/pl-model-backend@1.2.12

## 2.5.11

### Patch Changes

- @milaboratories/pl-model-backend@1.2.11

## 2.5.10

### Patch Changes

- @milaboratories/pl-model-backend@1.2.10

## 2.5.9

### Patch Changes

- @milaboratories/pl-model-backend@1.2.9

## 2.5.8

### Patch Changes

- @milaboratories/pl-model-backend@1.2.8

## 2.5.7

### Patch Changes

- @milaboratories/pl-model-backend@1.2.7

## 2.5.6

### Patch Changes

- @milaboratories/pl-model-backend@1.2.6

## 2.5.5

### Patch Changes

- Updated dependencies [6dc9e0d]
  - @milaboratories/ts-helpers@1.8.1
  - @milaboratories/pl-model-backend@1.2.5

## 2.5.4

### Patch Changes

- @milaboratories/pl-model-backend@1.2.4

## 2.5.3

### Patch Changes

- Updated dependencies [74a2ffa]
  - @milaboratories/ts-helpers@1.8.0
  - @milaboratories/pl-model-backend@1.2.3

## 2.5.2

### Patch Changes

- @milaboratories/pl-model-backend@1.2.2

## 2.5.1

### Patch Changes

- @milaboratories/pl-model-backend@1.2.1

## 2.5.0

### Minor Changes

- d59f5fe: New collection columns implementation

### Patch Changes

- Updated dependencies [d59f5fe]
  - @milaboratories/pl-model-backend@1.2.0

## 2.4.30

### Patch Changes

- @milaboratories/pl-model-backend@1.1.59

## 2.4.29

### Patch Changes

- @milaboratories/pl-model-backend@1.1.58

## 2.4.28

### Patch Changes

- @milaboratories/pl-model-backend@1.1.57

## 2.4.27

### Patch Changes

- @milaboratories/pl-model-backend@1.1.56

## 2.4.26

### Patch Changes

- 79156bc: fix dense axis
- Updated dependencies [79156bc]
  - @milaboratories/pl-model-backend@1.1.55
  - @milaboratories/resolve-helper@1.1.3
  - @milaboratories/ts-helpers@1.7.3

## 2.4.25

### Patch Changes

- @milaboratories/pl-model-backend@1.1.54

## 2.4.24

### Patch Changes

- @milaboratories/pl-model-backend@1.1.53

## 2.4.23

### Patch Changes

- @milaboratories/pl-model-backend@1.1.52

## 2.4.22

### Patch Changes

- @milaboratories/pl-model-backend@1.1.51

## 2.4.21

### Patch Changes

- @milaboratories/pl-model-backend@1.1.50

## 2.4.20

### Patch Changes

- @milaboratories/pl-model-backend@1.1.49

## 2.4.19

### Patch Changes

- @milaboratories/pl-model-backend@1.1.48
- @milaboratories/resolve-helper@1.1.2
- @milaboratories/ts-helpers@1.7.2

## 2.4.18

### Patch Changes

- @milaboratories/pl-model-backend@1.1.47

## 2.4.17

### Patch Changes

- c620234: remove unused packages
  - @milaboratories/pl-model-backend@1.1.46
  - @milaboratories/resolve-helper@1.1.2
  - @milaboratories/ts-helpers@1.7.2

## 2.4.16

### Patch Changes

- a6ea24f: silent ci tests
- Updated dependencies [a6ea24f]
  - @milaboratories/pl-model-backend@1.1.45
  - @milaboratories/resolve-helper@1.1.2
  - @milaboratories/ts-helpers@1.7.2

## 2.4.15

### Patch Changes

- f89a883: full integration oxc
- Updated dependencies [f89a883]
  - @milaboratories/ts-helpers@1.7.1
  - @milaboratories/pl-model-backend@1.1.44
  - @milaboratories/resolve-helper@1.1.1

## 2.4.14

### Patch Changes

- @milaboratories/pl-model-backend@1.1.43

## 2.4.13

### Patch Changes

- @milaboratories/pl-model-backend@1.1.42

## 2.4.12

### Patch Changes

- @milaboratories/pl-model-backend@1.1.41

## 2.4.11

### Patch Changes

- Updated dependencies [a267fe8]
  - @milaboratories/ts-helpers@1.7.0
  - @milaboratories/pl-model-backend@1.1.40

## 2.4.10

### Patch Changes

- @milaboratories/pl-model-backend@1.1.39

## 2.4.9

### Patch Changes

- Updated dependencies [1694d1a]
  - @milaboratories/ts-helpers@1.6.0
  - @milaboratories/pl-model-backend@1.1.38

## 2.4.8

### Patch Changes

- @milaboratories/pl-model-backend@1.1.37

## 2.4.7

### Patch Changes

- @milaboratories/pl-model-backend@1.1.36

## 2.4.6

### Patch Changes

- @milaboratories/pl-model-backend@1.1.35

## 2.4.5

### Patch Changes

- @milaboratories/pl-model-backend@1.1.34

## 2.4.4

### Patch Changes

- @milaboratories/pl-model-backend@1.1.33

## 2.4.3

### Patch Changes

- @milaboratories/pl-model-backend@1.1.32

## 2.4.2

### Patch Changes

- @milaboratories/pl-model-backend@1.1.31

## 2.4.1

### Patch Changes

- @milaboratories/pl-model-backend@1.1.30

## 2.4.0

### Minor Changes

- 978bf86: Tengo-builder now detects imports even when they are in multiline statements.
  It also checks code for import-like statements and produces errors to show user that the code would not work as expected,
  i.e.:
  assets.
  importSoftware("a:b") // works now

  assets.importSoftware(myAssetIdVariable) // does not work, produces an error now

## 2.3.14

### Patch Changes

- @milaboratories/pl-model-backend@1.1.29

## 2.3.13

### Patch Changes

- @milaboratories/pl-model-backend@1.1.28

## 2.3.12

### Patch Changes

- @milaboratories/pl-model-backend@1.1.27

## 2.3.11

### Patch Changes

- @milaboratories/pl-model-backend@1.1.26

## 2.3.10

### Patch Changes

- @milaboratories/pl-model-backend@1.1.25

## 2.3.9

### Patch Changes

- @milaboratories/pl-model-backend@1.1.24

## 2.3.8

### Patch Changes

- Updated dependencies [8996bed]
  - @milaboratories/ts-helpers@1.5.4
  - @milaboratories/pl-model-backend@1.1.23

## 2.3.7

### Patch Changes

- Updated dependencies [6af87a6]
  - @milaboratories/ts-helpers@1.5.3
  - @milaboratories/pl-model-backend@1.1.22

## 2.3.6

### Patch Changes

- @milaboratories/pl-model-backend@1.1.21

## 2.3.5

### Patch Changes

- Updated dependencies [55b218b]
  - @milaboratories/ts-helpers@1.5.2
  - @milaboratories/pl-model-backend@1.1.20

## 2.3.4

### Patch Changes

- @milaboratories/pl-model-backend@1.1.19

## 2.3.3

### Patch Changes

- @milaboratories/pl-model-backend@1.1.18

## 2.3.2

### Patch Changes

- @milaboratories/pl-model-backend@1.1.17

## 2.3.1

### Patch Changes

- @milaboratories/pl-model-backend@1.1.16

## 2.3.0

### Minor Changes

- 8c66270: Allow to dump all software used by tengo code (with transitive dependencies)

## 2.2.5

### Patch Changes

- @milaboratories/pl-model-backend@1.1.15

## 2.2.4

### Patch Changes

- @milaboratories/pl-model-backend@1.1.14

## 2.2.3

### Patch Changes

- Updated dependencies [25c0fed]
  - @milaboratories/ts-helpers@1.5.1
  - @milaboratories/pl-model-backend@1.1.13

## 2.2.2

### Patch Changes

- @milaboratories/pl-model-backend@1.1.12

## 2.2.1

### Patch Changes

- @milaboratories/pl-model-backend@1.1.11

## 2.2.0

### Minor Changes

- 916de57: node version bump

### Patch Changes

- Updated dependencies [916de57]
  - @milaboratories/ts-helpers@1.5.0
  - @milaboratories/pl-model-backend@1.1.10

## 2.1.21

### Patch Changes

- @milaboratories/pl-model-backend@1.1.9

## 2.1.20

### Patch Changes

- @milaboratories/pl-model-backend@1.1.8

## 2.1.19

### Patch Changes

- @milaboratories/pl-model-backend@1.1.7

## 2.1.18

### Patch Changes

- Updated dependencies [3d9638e]
  - @milaboratories/ts-helpers@1.4.7
  - @milaboratories/pl-model-backend@1.1.6

## 2.1.17

### Patch Changes

- Updated dependencies [10a5439]
  - @milaboratories/ts-helpers@1.4.6
  - @milaboratories/pl-model-backend@1.1.5

## 2.1.16

### Patch Changes

- Updated dependencies [b14b2fb]
  - @milaboratories/pl-model-backend@1.1.4
  - @milaboratories/ts-helpers@1.4.5

## 2.1.15

### Patch Changes

- 3f93434: Packages configuration normalization
- Updated dependencies [3f93434]
  - @milaboratories/resolve-helper@1.1.1
  - @milaboratories/ts-helpers@1.4.4
  - @milaboratories/pl-model-backend@1.1.3

## 2.1.14

### Patch Changes

- Updated dependencies [ff4a709]
  - @milaboratories/ts-helpers@1.4.3

## 2.1.13

### Patch Changes

- Updated dependencies [188ee1e]
  - @milaboratories/ts-helpers@1.4.2

## 2.1.12

### Patch Changes

- d60b0fe: Chore: fix linter errors
- Updated dependencies [d60b0fe]
  - @milaboratories/pl-model-backend@1.1.2

## 2.1.11

### Patch Changes

- 37800c5: Public tools packages
- Updated dependencies [37800c5]
  - @milaboratories/ts-helpers@1.4.1
  - @milaboratories/pl-model-backend@1.1.1

## 2.1.10

### Patch Changes

- Updated dependencies [c7894c2]
  - @milaboratories/ts-helpers@1.4.0

## 2.1.9

### Patch Changes

- Updated dependencies [49cf7ee]
  - @milaboratories/ts-helpers@1.3.3

## 2.1.8

### Patch Changes

- f771d67: bump tengo-tester

## 2.1.7

### Patch Changes

- Updated dependencies [f191f2a]
  - @milaboratories/ts-helpers@1.3.2

## 2.1.6

### Patch Changes

- Updated dependencies [0f511ff]
  - @milaboratories/ts-helpers@1.3.1

## 2.1.5

### Patch Changes

- Updated dependencies [ce87da7]
  - @milaboratories/ts-helpers@1.3.0

## 2.1.4

### Patch Changes

- a7024c8: pl-tengo: ctags: fix generation if we have a big dir tree

## 2.1.3

### Patch Changes

- Updated dependencies [01a558e]
  - @milaboratories/ts-helpers@1.2.0

## 2.1.2

### Patch Changes

- Updated dependencies [5240867]
  - @milaboratories/ts-helpers@1.1.7

## 2.1.1

### Patch Changes

- Updated dependencies [56d021e]
  - @milaboratories/ts-helpers@1.1.6

## 2.1.0

### Minor Changes

- 6506dec: templates: support v3 version where we store source code in a hash map rather than in every leaf of the template tree. It will help a lot with build times and loading times of "Add Block" button

### Patch Changes

- Updated dependencies [6506dec]
  - @milaboratories/pl-model-backend@1.1.0

## 2.0.3

### Patch Changes

- Updated dependencies [2e8b782]
  - @milaboratories/pl-model-backend@1.0.4

## 2.0.2

### Patch Changes

- Updated dependencies [4812a12]
  - @milaboratories/pl-model-backend@1.0.3

## 2.0.1

### Patch Changes

- a505bdb: Upgrade network and tool dependencies:
  - undici: ~7.4.0 → ~7.5.0
  - @grpc/grpc-js: ~1.12.6 → ~1.13.1
  - @protobuf-ts/plugin: 2.9.5 → 2.9.6
  - @aws-sdk/client-s3: 3.758.0 → 3.775.0
  - lru-cache: ^11.0.2 → ^11.1.0
  - yaml: ^2.6.1 → ^2.7.0
  - remeda: ^2.21.1 → ^2.21.2
  - vite-plugin-dts: ^4.4.0 → ^4.5.3
  - eslint: ^9.22.0 → ^9.23.0
  - @vitejs/plugin-vue: ^5.2.1 → ^5.2.3
  - @milaboratories/pl-model-backend@1.0.2

## 2.0.0

### Major Changes

- af43efe: Fixes dependency resolution logic (now it is closer to what it supposed to be, better utilizing node's resolve mechanism)

### Patch Changes

- Updated dependencies [af43efe]
  - @milaboratories/resolve-helper@1.1.0

## 1.19.2

### Patch Changes

- 8e5de8b: Provide 'math' and 'hex' in pl-tengo check

## 1.19.1

### Patch Changes

- 7ba7308: Important fix for inline comment matching

## 1.19.0

### Minor Changes

- 2c75b72: Now comment lines are removed during compilation to save space

## 1.18.0

### Minor Changes

- 38bdbc1: Provide 'math' and 'hex' packages in pl-tengo check

## 1.17.8

### Patch Changes

- e06efcd: Pin and standardize dependency versions for network and utility libraries to ensure consistent builds and prevent unexpected behavior from minor version changes. Changes include:

  - Pin `@protobuf-ts/*` packages to version 2.9.4 using YAML anchors
  - Pin AWS SDK packages to version 3.750.0
  - Change `undici` from `^7.2.3` to `~7.2.3` (only patch updates)
  - Change `@grpc/grpc-js` from `^1.12.6` to `~1.12.6` (only patch updates)
  - Change `cacheable-lookup` from `^6.1.0` to `~6.1.0` (only patch updates)
  - Change `canonicalize` from `^2.0.0` to `~2.0.0` (only patch updates)
  - Pin `quickjs-emscripten` to exact version 0.31.0

- Updated dependencies [e06efcd]
  - @milaboratories/pl-model-backend@1.0.2

## 1.17.7

### Patch Changes

- ee1eb99: Use fresher version of tengo-tester package to check tengo scripts (largeer buffer size + more informative error report)

## 1.17.6

### Patch Changes

- f5f8f00: Linter code changes and tiny fixes in command help messages

## 1.17.5

### Patch Changes

- 87790da: Middle layer now renders template tree on its own instead of uploading template pack to the server
- Updated dependencies [87790da]
  - @milaboratories/pl-model-backend@1.0.1

## 1.17.4

### Patch Changes

- 69b15fe: Increased compression level in compiled templates

## 1.17.3

### Patch Changes

- b5ff687: Use fresher version of tengo-tester with recursive search

## 1.17.2

### Patch Changes

- 7034bdb: Produce correct library import names when facing deep index.lib.tengo file (depth > 1)

## 1.17.1

### Patch Changes

- a974567: Strict tengo compiler options control

## 1.17.0

### Minor Changes

- 3098292: Add compiler options (//tengo:<option>) with hash_override as the first option available

## 1.16.1

### Patch Changes

- 50f7459: Dep upgrade, vitest in particular

## 1.16.0

### Minor Changes

- d49c764: Support static asset packages in execution pipelines

## 1.15.1

### Patch Changes

- 89eaf3e: Support \*.as.json asset files

## 1.15.0

### Minor Changes

- fb9ed15: Teach tengo builder to find assets and detect asset imports

## 1.14.13

### Patch Changes

- 05cd19b: Use oclif-index script to build index file with commands

## 1.14.12

### Patch Changes

- 7cd0fa6: regression: add missing commands after transfering to monorepo

## 1.14.11

### Patch Changes

- 902b21f: tengo builder moved to @platforma-sdk scope

## 1.14.10

### Patch Changes

- fcbc2df: fixes for proper bundling and require/import compatibility
- 41b10cd: another set of fixes for ESM / CJS compatibility

## 1.14.9

### Patch Changes

- c52a9a2: Warn instead of error if universal-ctags failed

## 1.14.8

### Patch Changes

- da1e029: add isolatedModules true to the root tsonfig

## 1.14.7

### Patch Changes

- 244e3dc: Migration to vite-based build & downgrading lib packages to commonjs package.json type
